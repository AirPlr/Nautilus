// Appuntamenti (dimostrazioni, assistenze, consumabili…) con uno o più consulenti.
// Quando un appuntamento diventa «venduto» si pianificano i richiami post-vendita e maturano le provvigioni;
// se torna non venduto si tolgono i richiami da fare e le provvigioni non liquidate.
const db = require('../db');
const followup = require('./followup');
const provvigioni = require('./provvigioni');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const CAMPI = ['cliente_id', 'titolo', 'tipologia', 'inizio', 'fine', 'luogo', 'stato', 'venduto', 'importo_venduto', 'nominativi_raccolti', 'appuntamenti_personali', 'data_richiamo', 'includi_report', 'esito', 'note'];
const STATI = ['programmato', 'concluso', 'da_richiamare', 'non_richiamare', 'annullato'];

const BASE_SQL = `SELECT a.*, CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END AS cliente_nome,
  c.telefono AS cliente_telefono, c.cellulare AS cliente_cellulare, c.indirizzo AS cliente_indirizzo, c.comune AS cliente_comune,
  (SELECT json_group_array(ac.consulente_id) FROM appuntamento_consulenti ac WHERE ac.appuntamento_id = a.id) AS consulenti_json,
  (SELECT group_concat(k.nome, ', ') FROM appuntamento_consulenti ac JOIN consulenti k ON k.id = ac.consulente_id WHERE ac.appuntamento_id = a.id) AS consulenti_nomi
  FROM appuntamenti a LEFT JOIN clienti c ON c.id = a.cliente_id`;

const conConsulenti = (a) => a && { ...a, consulenti: JSON.parse(a.consulenti_json || '[]'), consulenti_json: undefined, venduto: !!a.venduto, includi_report: !!a.includi_report };

function visibile(a, utente) {
  if (utente?.ruolo !== 'consulente') return true;
  return a.consulenti.includes(utente.consulente_id);
}

/** Elenco per intervallo (calendario) e filtri. */
function elenco(f = {}, utente = null) {
  const where = [];
  const p = {};
  if (f.dal) { where.push('a.inizio >= @dal'); p.dal = f.dal; }
  if (f.al) { where.push('a.inizio < @al'); p.al = f.al; }
  if (f.stato) { where.push('a.stato = @stato'); p.stato = f.stato; }
  if (f.tipologia) { where.push('a.tipologia = @tip'); p.tip = f.tipologia; }
  if (f.cliente_id) { where.push('a.cliente_id = @cli'); p.cli = Number(f.cliente_id); }
  if (f.venduto !== undefined && f.venduto !== '') { where.push('a.venduto = @v'); p.v = f.venduto === 'true' || f.venduto === true || f.venduto === '1' ? 1 : 0; }
  if (f.richiami) where.push("a.stato = 'da_richiamare'");
  const cons = utente?.ruolo === 'consulente' ? utente.consulente_id : f.consulente_id;
  if (cons) { where.push('EXISTS (SELECT 1 FROM appuntamento_consulenti x WHERE x.appuntamento_id = a.id AND x.consulente_id = @cons)'); p.cons = Number(cons); }
  if (f.q) { where.push("(c.ragione_sociale LIKE @q OR c.nome LIKE @q OR c.cognome LIKE @q OR a.titolo LIKE @q OR a.note LIKE @q)"); p.q = `%${f.q}%`; }
  const ordine = f.richiami ? 'a.data_richiamo IS NULL, a.data_richiamo' : f.dal ? 'a.inizio' : 'a.inizio DESC';
  return db.all(`${BASE_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${ordine} LIMIT ${Math.min(Number(f.limite) || 500, 2000)}`, [p]).map(conConsulenti);
}

function carica(id, utente = null) {
  const a = conConsulenti(db.get(`${BASE_SQL} WHERE a.id = ?`, id));
  if (a && !visibile(a, utente)) throw errore(403, 'Appuntamento di un altro consulente');
  return a;
}

function prepara(input) {
  const d = Object.fromEntries(CAMPI.filter((k) => input[k] !== undefined).map((k) => [k, input[k] === '' && ['cliente_id', 'fine', 'data_richiamo'].includes(k) ? null : input[k]]));
  if (d.stato && !STATI.includes(d.stato)) throw errore(400, 'Stato non valido');
  if (d.inizio !== undefined && !/^\d{4}-\d{2}-\d{2}/.test(String(d.inizio))) throw errore(400, 'Data e ora dell\'appuntamento non valide');
  if (d.stato === 'da_richiamare' && input.data_richiamo === '') throw errore(400, 'Indica quando richiamare');
  for (const k of ['importo_venduto', 'nominativi_raccolti', 'appuntamenti_personali']) if (d[k] !== undefined) d[k] = Number(d[k]) || 0;
  if (d.venduto !== undefined) d.venduto = d.venduto ? 1 : 0;
  if (d.includi_report !== undefined) d.includi_report = d.includi_report ? 1 : 0;
  return d;
}

function impostaConsulenti(id, ids) {
  if (!Array.isArray(ids)) return;
  db.run('DELETE FROM appuntamento_consulenti WHERE appuntamento_id = ?', id);
  for (const c of [...new Set(ids.map(Number).filter(Boolean))]) db.run('INSERT INTO appuntamento_consulenti (appuntamento_id, consulente_id) VALUES (?,?)', [id, c]);
}

function dopoSalvataggio(id, prima) {
  const a = db.get('SELECT * FROM appuntamenti WHERE id = ?', id);
  if (a.venduto && (!prima || !prima.venduto)) {
    followup.pianifica(id);
    if (a.cliente_id) {
      db.run("UPDATE clienti SET stato = 'cliente' WHERE id = ? AND stato IN ('lead','prospect')", a.cliente_id);
      db.insert('attivita', { cliente_id: a.cliente_id, tipo: 'sistema', testo: `Vendita registrata (${a.tipologia})${a.importo_venduto ? ` — ${a.importo_venduto.toFixed(2)} €` : ''}` });
    }
  }
  if (!a.venduto && prima?.venduto) followup.annulla(id);
  if (a.venduto && prima && prima.inizio !== a.inizio) { followup.annulla(id); followup.pianifica(id); }
  provvigioni.aggiorna(id);
  // l'ultimo contatto è l'appuntamento più recente già avvenuto (non quelli in programma)
  if (a.cliente_id) db.run(`UPDATE clienti SET ultimo_contatto = (SELECT max(x) FROM (SELECT max(inizio) AS x FROM appuntamenti WHERE cliente_id = @c AND stato <> 'annullato' AND inizio <= strftime('%Y-%m-%dT%H:%M', 'now', 'localtime')
    UNION ALL SELECT max(creato_il) FROM attivita WHERE cliente_id = @c AND tipo IN ('chiamata','email','incontro')
    UNION ALL SELECT max(chiuso_il) FROM followup WHERE cliente_id = @c AND stato = 'fatto')) WHERE id = @c`, [{ c: a.cliente_id }]);
}

function crea(input, utente = null) {
  const d = prepara(input);
  if (!d.inizio) throw errore(400, 'Indica data e ora');
  if (!d.cliente_id && !d.titolo) throw errore(400, 'Scegli il cliente o scrivi un titolo');
  return db.tx(() => {
    const id = db.insert('appuntamenti', { ...d, creato_da: utente?.id || null });
    const cons = utente?.ruolo === 'consulente' ? [...new Set([...(input.consulenti || []), utente.consulente_id])] : input.consulenti;
    impostaConsulenti(id, cons || []);
    dopoSalvataggio(id, null);
    return carica(id);
  });
}

function modifica(id, input, utente = null) {
  const prima = db.get('SELECT * FROM appuntamenti WHERE id = ?', id);
  if (!prima) throw errore(404, 'Appuntamento non trovato');
  carica(id, utente); // controllo visibilità
  const d = prepara(input);
  return db.tx(() => {
    db.update('appuntamenti', id, { ...d, aggiornato_il: new Date().toISOString() });
    impostaConsulenti(id, input.consulenti);
    dopoSalvataggio(id, prima);
    return carica(id);
  });
}

function elimina(id, utente = null) {
  carica(id, utente);
  if (db.get('SELECT 1 FROM provvigioni WHERE appuntamento_id = ? AND liquidata_il IS NOT NULL', id)) throw errore(409, 'Ci sono provvigioni già liquidate su questo appuntamento');
  db.run('DELETE FROM appuntamenti WHERE id = ?', id);
}

module.exports = { elenco, carica, crea, modifica, elimina, STATI };
