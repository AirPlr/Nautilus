// Import dal vecchio SimpCRM (Flask, file instance/appointments.db): posizioni, consulenti con gerarchia, clienti,
// appuntamenti (anche gli «altri appuntamenti»), consulenti degli appuntamenti, follow-up e note del calendario.
// Gli appuntamenti si legano al cliente per nome (in SimpCRM il legame era solo il nome); se il cliente non c'è si crea.
const { DatabaseSync } = require('node:sqlite');
const db = require('../db');
const clienti = require('./clienti');

const STATO = { concluso: 'concluso', 'da richiamare': 'da_richiamare', 'non richiamare': 'non_richiamare' };
const data = (s) => (s ? String(s).replace(' ', 'T').slice(0, 16) : null);

function tabelle(src) { return new Set(src.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)); }

function importa(percorso) {
  const src = new DatabaseSync(percorso, { readOnly: true });
  const t = tabelle(src);
  if (!t.has('appointment') || !t.has('consultant')) { src.close(); throw Object.assign(new Error('Il file non è un database di SimpCRM'), { status: 400 }); }
  const esito = { posizioni: 0, consulenti: 0, clienti: 0, appuntamenti: 0, followup: 0, note: 0 };
  const mappaPos = new Map(); const mappaCons = new Map(); const mappaApp = new Map();
  const leggi = (sql) => src.prepare(sql).all();

  db.tx(() => {
    for (const p of t.has('position') ? leggi('SELECT * FROM position') : []) {
      const es = db.get('SELECT id FROM posizioni WHERE nome = ?', p.nome);
      mappaPos.set(p.id, es ? es.id : (esito.posizioni++, db.insert('posizioni', { nome: p.nome })));
    }
    const cons = leggi('SELECT * FROM consultant');
    for (const c of cons) {
      const es = db.get('SELECT id FROM consulenti WHERE nome = ?', c.nome);
      mappaCons.set(c.id, es ? es.id : (esito.consulenti++, db.insert('consulenti', {
        nome: c.nome, posizione_id: mappaPos.get(c.posizione_id) || null, telefono: c.phone || '', email: c.email || '', codice_fiscale: c.CF || '', residenza: c.residency || '',
      })));
    }
    for (const c of cons) if (c.responsabile_id && mappaCons.get(c.responsabile_id)) db.run('UPDATE consulenti SET responsabile_id = ? WHERE id = ? AND responsabile_id IS NULL', [mappaCons.get(c.responsabile_id), mappaCons.get(c.id)]);

    const clientePerNome = (nome, extra = {}) => {
      const n = String(nome || '').trim();
      if (!n) return null;
      const es = db.get('SELECT id FROM clienti WHERE lower(ragione_sociale) = lower(?)', n);
      if (es) return es.id;
      esito.clienti++;
      const id = db.insert('clienti', { codice: '', tipo: 'privato', ragione_sociale: n, stato: 'prospect', fonte: 'simpcrm', ...extra });
      db.run("UPDATE clienti SET codice = 'C' || printf('%05d', ?) WHERE id = ?", [id, id]);
      return id;
    };
    for (const c of t.has('client') ? leggi('SELECT * FROM client') : []) {
      const r = clienti.unisciDaFonteEsterna({ ragione_sociale: c.nome, indirizzo: c.indirizzo || '', telefono: c.numero_telefono || '', email: c.email || '', note: c.note || '', stato: 'cliente' }, 'simpcrm');
      if (r === 'nuovo') esito.clienti++;
    }
    const importaApp = (a, altri) => {
      const clienteId = clientePerNome(a.nome_cliente, { indirizzo: a.indirizzo || '', telefono: a.numero_telefono || '' });
      const id = db.insert('appuntamenti', {
        cliente_id: clienteId, titolo: altri ? 'Altro appuntamento' : '', tipologia: a.tipologia || 'Altro', inizio: data(a.data_appuntamento),
        stato: STATO[a.stato] || 'concluso', venduto: a.venduto ? 1 : 0, nominativi_raccolti: a.nominativi_raccolti || 0,
        appuntamenti_personali: a.appuntamenti_personali || 0, data_richiamo: data(a.data_richiamo), note: a.note || '',
        includi_report: a.include_in_reports === 0 ? 0 : 1,
      });
      if (a.venduto && clienteId) db.run("UPDATE clienti SET stato = 'cliente' WHERE id = ?", clienteId);
      esito.appuntamenti++;
      return id;
    };
    for (const a of leggi('SELECT * FROM appointment')) mappaApp.set(a.id, importaApp(a, false));
    for (const a of t.has('other_appointment') ? leggi('SELECT * FROM other_appointment') : []) importaApp(a, true);
    for (const ac of t.has('appointment_consultant') ? leggi('SELECT * FROM appointment_consultant') : []) {
      if (mappaApp.get(ac.appointment_id) && mappaCons.get(ac.consultant_id)) db.run('INSERT OR IGNORE INTO appuntamento_consulenti VALUES (?,?)', [mappaApp.get(ac.appointment_id), mappaCons.get(ac.consultant_id)]);
    }
    for (const f of t.has('follow_up') ? leggi('SELECT * FROM follow_up') : []) {
      const appId = mappaApp.get(f.appointment_id);
      if (!appId) continue;
      const cli = db.get('SELECT cliente_id FROM appuntamenti WHERE id = ?', appId)?.cliente_id;
      db.run('INSERT OR IGNORE INTO followup (appuntamento_id, cliente_id, numero, descrizione, data_prevista, stato, note) VALUES (?,?,?,?,?,?,?)',
        [appId, cli, f.numero, `Richiamo ${f.numero}`, String(f.data_prevista).slice(0, 10), f.done ? 'fatto' : 'da_fare', f.note || '']);
      esito.followup++;
    }
    for (const n of t.has('note_event') ? leggi('SELECT * FROM note_event') : []) {
      db.insert('attivita', { tipo: 'promemoria', testo: n.note, scadenza: data(n.data), fatto: n.completato ? 1 : 0, colore: n.colore || '' });
      esito.note++;
    }
  });
  src.close();
  db.log('import', `Import da SimpCRM: ${JSON.stringify(esito)}`);
  // SimpCRM lavorava ad appuntamenti con consulenti: quel canale va acceso
  const v = db.getSetting('vendite', { canali: [] });
  if (v.canali?.length && !v.canali.includes('diretta')) db.setSetting('vendite', { canali: [...v.canali, 'diretta'] });
  return esito;
}

module.exports = { importa };
