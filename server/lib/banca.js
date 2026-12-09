// Riconciliazione bancaria: i bonifici in entrata (da Revolut Business, lib/revolut.js) si abbinano alle fatture aperte.
//
// Per ogni bonifico si cercano, tra le scadenze in entrata non pagate delle fatture emesse, quelle che tornano con:
//   - importo: uguale a una rata, o al residuo dell'intera fattura (bonifico unico per più rate);
//   - numero: la causale cita il numero della fattura («Fattura 12 del …», «fatt. n. 12/2026», «FT 12»), con l'anno se c'è;
//   - ordinante: il nome di chi paga somiglia a quello del cliente.
// Si abbina da solo solo quando c'è UN candidato con importo giusto e numero o ordinante che tornano; altrimenti il
// movimento resta «da confermare» con i candidati, o «da abbinare» se non torna niente. Nessun abbinamento su indizi deboli.
// Abbinare = segnare pagate le scadenze (con il movimento nella nota): il resto (cassa, solleciti, «segna pagata» su Nyxa)
// lo fanno le parti che già guardano le scadenze.
const db = require('../db');
const revolut = require('./revolut');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const CENT = 0.005;
const r2 = (n) => Math.round(n * 100) / 100;

const PAROLE_VUOTE = new Set(['srl', 's.r.l.', 'spa', 's.p.a.', 'snc', 'sas', 'srls', 'di', 'e', 'de', 'del', 'della', 'la', 'il', 'societa', 'società', 'ltd', 'gmbh', 'studio']);
const parole = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/)
  .filter((w) => w.length > 1 && !PAROLE_VUOTE.has(w));

/** L'ordinante somiglia al cliente? Almeno metà delle parole significative del nome più corto in comune. */
function nomeSimile(ordinante, cliente) {
  const a = new Set(parole(ordinante)), b = new Set(parole(cliente));
  if (!a.size || !b.size) return false;
  const comuni = [...a].filter((w) => b.has(w)).length;
  return comuni > 0 && comuni >= Math.min(a.size, b.size) / 2;
}

/** La causale cita il numero (e l'anno, se c'è un anno nella causale) della fattura? */
function citaNumero(causale, doc) {
  const t = String(causale || '').toLowerCase();
  const num = String(doc.numero);
  // «fattura 12», «fatt. n. 12», «ft 12», «fattura nr 12/2026», «inv 12»; il numero non deve continuare con altre cifre.
  const re = new RegExp(`(?:fattur[ae]|fatt\\.?|ft\\.?|fat\\.?|inv(?:oice)?\\.?|doc\\.?)\\s*(?:n(?:r|um)?\\.?\\s*|°\\s*)?0*${num}(?![0-9])(?:\\s*[/-]\\s*([0-9a-z]+))?`, 'i');
  const m = t.match(re);
  if (!m) return false;
  const dopo = m[1];
  if (doc.sezionale && dopo && dopo.toLowerCase() === String(doc.sezionale).toLowerCase()) return true;
  const anni = t.match(/\b20\d{2}\b/g);
  if (!anni) return true; // nessun anno in causale: basta il numero
  return anni.includes(String(doc.anno || String(doc.data).slice(0, 4)));
}

function scadenzeAperte() {
  return db.all(`SELECT s.id, s.data, s.importo, s.documento_id, d.numero, d.sezionale, d.anno, d.data AS data_doc, d.cliente_id,
      COALESCE(NULLIF(c.ragione_sociale, ''), trim(c.nome || ' ' || c.cognome), json_extract(d.cliente, '$.ragione_sociale'), '') AS cliente
    FROM scadenze s JOIN documenti d ON d.id = s.documento_id LEFT JOIN clienti c ON c.id = d.cliente_id
    WHERE s.direzione = 'entrata' AND s.pagato_il IS NULL AND d.tipo = 'fattura' AND d.stato = 'emesso'
    ORDER BY s.data`);
}

/**
 * Candidati per un movimento → [{ scadenze:[id], documento_id, importo, numero, cliente, importo_ok, numero_ok, nome_ok }]
 * (funzione pura sulle scadenze passate, per i test).
 */
function candidati(mov, aperte) {
  const perDoc = new Map();
  for (const s of aperte) { if (!perDoc.has(s.documento_id)) perDoc.set(s.documento_id, []); perDoc.get(s.documento_id).push(s); }
  const out = [];
  for (const rate of perDoc.values()) {
    const d = { numero: rate[0].numero, sezionale: rate[0].sezionale, anno: rate[0].anno, data: rate[0].data_doc };
    const numero_ok = citaNumero(mov.causale, d);
    const nome_ok = nomeSimile(mov.ordinante, rate[0].cliente);
    const base = { documento_id: rate[0].documento_id, numero: `${d.numero}${d.sezionale ? '/' + d.sezionale : ''}`, data_doc: d.data, cliente: rate[0].cliente, numero_ok, nome_ok };
    const residuo = r2(rate.reduce((t, s) => t + s.importo, 0));
    // La prima rata aperta (quella del QR), poi l'intero residuo se le rate sono più di una.
    const prima = rate[0];
    out.push({ ...base, scadenze: [prima.id], importo: prima.importo, importo_ok: Math.abs(prima.importo - mov.importo) < CENT });
    if (rate.length > 1) out.push({ ...base, scadenze: rate.map((s) => s.id), importo: residuo, importo_ok: Math.abs(residuo - mov.importo) < CENT, tutte: true });
  }
  return out.filter((c) => c.importo_ok || c.numero_ok).sort((a, b) => (b.importo_ok + b.numero_ok + b.nome_ok) - (a.importo_ok + a.numero_ok + a.nome_ok));
}

/** Decisione: { stato, scelto?, motivo } */
function decidi(mov, cands, automatico = true) {
  const forti = cands.filter((c) => c.importo_ok && (c.numero_ok || c.nome_ok));
  const docsForti = new Set(forti.map((c) => c.documento_id));
  if (automatico && forti.length >= 1 && docsForti.size === 1) {
    const c = forti.sort((a, b) => b.numero_ok - a.numero_ok)[0];
    return { stato: 'abbinato', scelto: c, motivo: [c.numero_ok && 'numero in causale', c.nome_ok && 'ordinante', 'importo'].filter(Boolean).join(' + ') };
  }
  if (cands.length) {
    const motivo = docsForti.size > 1 ? 'più fatture possibili' : cands.some((c) => c.importo_ok) ? 'solo l\'importo torna' : 'numero in causale ma importo diverso (pagamento parziale?)';
    return { stato: 'da_confermare', motivo };
  }
  return { stato: 'da_abbinare', motivo: 'nessuna fattura aperta con questo importo o numero' };
}

function segnaPagate(movId, cand, chi) {
  const mov = db.get('SELECT * FROM movimenti_banca WHERE id = ?', movId);
  const nota = `Bonifico del ${mov.data.split('-').reverse().join('/')}${mov.ordinante ? ` da ${mov.ordinante}` : ''}${mov.causale ? ` («${mov.causale.slice(0, 80)}»)` : ''}`;
  const scelte = cand.scadenze.map((id) => db.get('SELECT * FROM scadenze WHERE id = ? AND pagato_il IS NULL', id)).filter(Boolean);
  const dovuto = r2(scelte.reduce((t, s) => t + s.importo, 0));
  const ids = [...cand.scadenze];
  if (scelte.length === 1 && mov.importo > 0 && mov.importo < dovuto - CENT) {
    // Pagamento parziale: la rata si divide. La parte pagata (importo del bonifico) si chiude, il residuo resta da incassare.
    const s = scelte[0];
    db.update('scadenze', s.id, { importo: r2(s.importo - mov.importo) });
    const pagata = db.insert('scadenze', { direzione: 'entrata', documento_id: s.documento_id, data: s.data, importo: mov.importo, modalita: s.modalita, pagato_il: mov.data, note: `${nota} — acconto` });
    ids.splice(0, 1, pagata);
    db.update('movimenti_banca', movId, { motivo: `acconto: restano ${r2(s.importo - mov.importo).toFixed(2)} € da incassare` });
  } else {
    for (const id of cand.scadenze) db.run('UPDATE scadenze SET pagato_il = ?, note = ? WHERE id = ? AND pagato_il IS NULL', [mov.data, nota, id]);
  }
  cand = { ...cand, scadenze: ids };
  db.update('movimenti_banca', movId, { stato: 'abbinato', scadenze_abbinate: JSON.stringify(cand.scadenze), documento_id: cand.documento_id, abbinato_da: chi, abbinato_il: new Date().toISOString() });
  const d = db.get('SELECT cliente_id, numero, sezionale FROM documenti WHERE id = ?', cand.documento_id);
  if (d?.cliente_id) db.insert('attivita', { cliente_id: d.cliente_id, tipo: 'sistema', testo: `Fattura n. ${d.numero}${d.sezionale ? '/' + d.sezionale : ''} incassata: ${nota}` });
}

/** Rilegge i movimenti e prova ad abbinare quelli nuovi e quelli ancora aperti. → { letti, nuovi, abbinati, da_confermare, da_abbinare } */
async function sincronizza(fetchImpl) {
  const c = revolut.config();
  if (!c.attivo) throw errore(400, 'Il collegamento con la banca è spento: accendilo in Impostazioni → Banca');
  // Si riparte da qualche giorno prima dell'ultimo movimento letto: un bonifico può risultare completato in ritardo.
  const ultimo = db.get("SELECT MAX(data) AS d FROM movimenti_banca WHERE fonte = 'revolut'")?.d;
  const da = ultimo ? new Date(Date.parse(ultimo) - 7 * 864e5).toISOString().slice(0, 10)
    : new Date(Date.now() - (Number(c.giorni_iniziali) || 60) * 864e5).toISOString().slice(0, 10);
  const movimenti = await revolut.entrate(da, fetchImpl);
  const esito = { letti: movimenti.length, nuovi: 0, abbinati: 0, da_confermare: 0, da_abbinare: 0 };
  db.tx(() => {
    for (const m of movimenti) {
      if (db.get("SELECT 1 FROM movimenti_banca WHERE fonte = 'revolut' AND esterno_id = ?", m.esterno_id)) continue;
      db.insert('movimenti_banca', { fonte: 'revolut', ...m });
      esito.nuovi++;
    }
    const r = abbinaAperti({ automatico: c.abbina_automatico !== false });
    Object.assign(esito, r);
  });
  db.setSetting('revolut', { ...db.getSetting('revolut', {}), ultima_sincronizzazione: new Date().toISOString() });
  if (esito.abbinati) db.log('banca', `${esito.abbinati} bonifici abbinati da soli alle fatture`);
  return esito;
}

/** Riprova gli abbinamenti dei movimenti non ancora abbinati (anche dopo aver emesso nuove fatture). */
function abbinaAperti({ automatico = true } = {}) {
  const esito = { abbinati: 0, da_confermare: 0, da_abbinare: 0 };
  const aperte = scadenzeAperte();
  for (const mov of db.all("SELECT * FROM movimenti_banca WHERE stato IN ('da_abbinare','da_confermare') ORDER BY data, id")) {
    const libere = aperte.filter((s) => !s.usata);
    const cands = candidati(mov, libere);
    const dec = decidi(mov, cands, automatico);
    if (dec.stato === 'abbinato') {
      segnaPagate(mov.id, dec.scelto, 'automatico');
      db.update('movimenti_banca', mov.id, { motivo: dec.motivo, candidati: '[]' });
      for (const s of aperte) if (dec.scelto.scadenze.includes(s.id)) s.usata = true;
      esito.abbinati++;
    } else {
      db.update('movimenti_banca', mov.id, { stato: dec.stato, motivo: dec.motivo, candidati: JSON.stringify(cands.slice(0, 6)) });
      esito[dec.stato]++;
    }
  }
  return esito;
}

const leggi = (m) => m && { ...m, candidati: JSON.parse(m.candidati || '[]'), scadenze_abbinate: JSON.parse(m.scadenze_abbinate || '[]') };

function elenco({ stato } = {}) {
  const dove = ['abbinato', 'da_confermare', 'da_abbinare', 'ignorato'].includes(stato) ? 'WHERE m.stato = ?' : '';
  const righe = db.all(`SELECT m.*, d.numero, d.sezionale, d.cliente_id,
      COALESCE(NULLIF(c.ragione_sociale, ''), trim(c.nome || ' ' || c.cognome)) AS cliente
    FROM movimenti_banca m LEFT JOIN documenti d ON d.id = m.documento_id LEFT JOIN clienti c ON c.id = d.cliente_id
    ${dove} ORDER BY m.data DESC, m.id DESC LIMIT 500`, dove ? [stato] : []);
  const conta = Object.fromEntries(db.all('SELECT stato, COUNT(*) AS n FROM movimenti_banca GROUP BY stato').map((r) => [r.stato, r.n]));
  return { movimenti: righe.map(leggi), conta, configurato: revolut.pubblica() };
}

/** Conferma a mano: un candidato proposto (indice) o una scadenza qualsiasi (scadenza_id). */
function conferma(id, { candidato, scadenza_id, documento_intero } = {}, utente = null) {
  const mov = leggi(db.get('SELECT * FROM movimenti_banca WHERE id = ?', id));
  if (!mov) throw errore(404, 'Movimento non trovato');
  if (mov.stato === 'abbinato') throw errore(409, 'Il movimento è già abbinato');
  let scelto = Number.isInteger(candidato) ? mov.candidati[candidato] : null;
  if (!scelto && scadenza_id) {
    const s = db.get(`SELECT s.id, s.documento_id FROM scadenze s JOIN documenti d ON d.id = s.documento_id
      WHERE s.id = ? AND s.pagato_il IS NULL AND s.direzione = 'entrata' AND d.stato = 'emesso'`, Number(scadenza_id));
    if (!s) throw errore(404, 'Scadenza non trovata o già pagata');
    const ids = documento_intero ? db.all('SELECT id FROM scadenze WHERE documento_id = ? AND pagato_il IS NULL', s.documento_id).map((x) => x.id) : [s.id];
    scelto = { scadenze: ids, documento_id: s.documento_id };
  }
  if (!scelto) throw errore(400, 'Scegli la fattura da abbinare');
  db.tx(() => {
    segnaPagate(mov.id, scelto, utente?.nome || utente?.username || 'utente');
    const dopo = db.get('SELECT motivo FROM movimenti_banca WHERE id = ?', mov.id).motivo;
    db.update('movimenti_banca', mov.id, { motivo: dopo.startsWith('acconto') ? `${dopo} (confermato a mano)` : 'confermato a mano', candidati: '[]' });
  });
  return leggi(db.get('SELECT * FROM movimenti_banca WHERE id = ?', id));
}

/** Annulla un abbinamento: le scadenze tornano aperte (solo quelle chiuse da questo movimento). */
function annulla(id) {
  const mov = leggi(db.get('SELECT * FROM movimenti_banca WHERE id = ?', id));
  if (!mov) throw errore(404, 'Movimento non trovato');
  if (mov.stato !== 'abbinato') throw errore(409, 'Il movimento non è abbinato');
  db.tx(() => {
    for (const sid of mov.scadenze_abbinate) {
      const sc = db.get("SELECT * FROM scadenze WHERE id = ? AND note LIKE 'Bonifico del %'", sid);
      if (!sc) continue;
      // Un acconto torna dentro la rata da cui era stato staccato.
      const resto = sc.note.endsWith('— acconto') && db.get('SELECT * FROM scadenze WHERE documento_id = ? AND data = ? AND pagato_il IS NULL AND id <> ? ORDER BY id LIMIT 1', [sc.documento_id, sc.data, sc.id]);
      if (resto) { db.update('scadenze', resto.id, { importo: r2(resto.importo + sc.importo) }); db.run('DELETE FROM scadenze WHERE id = ?', [sc.id]); }
      else db.run("UPDATE scadenze SET pagato_il = NULL, note = '' WHERE id = ?", [sc.id]);
    }
    db.update('movimenti_banca', mov.id, { stato: 'da_confermare', scadenze_abbinate: '[]', documento_id: null, abbinato_da: '', abbinato_il: null, motivo: 'abbinamento annullato' });
  });
  return leggi(db.get('SELECT * FROM movimenti_banca WHERE id = ?', id));
}

/** Non è un incasso da fattura (giroconto, rimborso, contributo…): esce dagli elenchi da sistemare. */
function ignora(id, ignorato = true) {
  const mov = db.get('SELECT * FROM movimenti_banca WHERE id = ?', id);
  if (!mov) throw errore(404, 'Movimento non trovato');
  if (mov.stato === 'abbinato') throw errore(409, 'Prima annulla l\'abbinamento');
  db.update('movimenti_banca', id, { stato: ignorato ? 'ignorato' : 'da_abbinare', motivo: ignorato ? 'non è un incasso da fattura' : '' });
  return leggi(db.get('SELECT * FROM movimenti_banca WHERE id = ?', id));
}

module.exports = { sincronizza, abbinaAperti, candidati, decidi, citaNumero, nomeSimile, elenco, conferma, annulla, ignora };
