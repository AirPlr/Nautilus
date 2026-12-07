// Richiami dopo la vendita (assistenza e fidelizzazione), ripresi da SimpCRM: alla vendita si pianificano
// i richiami dello schema in Impostazioni → Follow-up (di default 14, fino alla fine della garanzia di 3 anni).
const db = require('../db');
const { isoDate, parseDate } = require('./importi');

function dataPrevista(base, voce) {
  const d = parseDate(base);
  if (voce.mesi) {
    const giorno = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + Number(voce.mesi));
    d.setDate(Math.min(giorno, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  if (voce.giorni) d.setDate(d.getDate() + Number(voce.giorni));
  return isoDate(d);
}

/** Pianifica i richiami per un appuntamento venduto. Non duplica quelli già presenti. Restituisce quanti ne ha creati. */
function pianifica(appuntamentoId) {
  const conf = db.getSetting('followup', {});
  if (conf.attivo === false) return 0;
  const a = db.get('SELECT * FROM appuntamenti WHERE id = ?', appuntamentoId);
  if (!a || !a.venduto) return 0;
  let creati = 0;
  for (const voce of conf.schema || []) {
    const r = db.run(
      'INSERT OR IGNORE INTO followup (appuntamento_id, cliente_id, numero, descrizione, data_prevista) VALUES (?,?,?,?,?)',
      [a.id, a.cliente_id, voce.numero, voce.descrizione || `Richiamo ${voce.numero}`, dataPrevista(a.inizio, voce)],
    );
    creati += Number(r.changes);
  }
  return creati;
}

/** Se la vendita viene annullata si tolgono i richiami non ancora fatti. */
const annulla = (appuntamentoId) => Number(db.run("DELETE FROM followup WHERE appuntamento_id = ? AND stato = 'da_fare'", appuntamentoId).changes);

module.exports = { pianifica, annulla, dataPrevista };
