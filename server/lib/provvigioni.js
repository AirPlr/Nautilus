// Provvigioni della rete vendita: quando un appuntamento è venduto, ogni consulente presente matura la
// provvigione diretta (percentuale personale o della sua posizione) sulla propria quota del venduto, e il
// responsabile diretto di ciascuno matura l'override della sua posizione sulla stessa quota.
const db = require('../db');
const { r2 } = require('./importi');

function calcola(appuntamentoId) {
  const a = db.get('SELECT * FROM appuntamenti WHERE id = ?', appuntamentoId);
  const voci = [];
  if (!a || !a.venduto || !(a.importo_venduto > 0)) return voci;
  const consulenti = db.all(`SELECT c.*, p.provvigione_perc AS pos_perc FROM appuntamento_consulenti ac
    JOIN consulenti c ON c.id = ac.consulente_id LEFT JOIN posizioni p ON p.id = c.posizione_id WHERE ac.appuntamento_id = ?`, a.id);
  if (!consulenti.length) return voci;
  const quota = r2(a.importo_venduto / consulenti.length);
  const data = String(a.inizio).slice(0, 10);
  for (const c of consulenti) {
    const perc = c.provvigione_perc ?? c.pos_perc ?? 0;
    if (perc > 0) voci.push({ consulente_id: c.id, ruolo: 'diretta', base: quota, perc, importo: r2((quota * perc) / 100), maturata_il: data });
    if (c.responsabile_id) {
      const resp = db.get('SELECT c.id, p.provvigione_resp_perc AS perc FROM consulenti c LEFT JOIN posizioni p ON p.id = c.posizione_id WHERE c.id = ?', c.responsabile_id);
      if (resp && resp.perc > 0) {
        const esistente = voci.find((v) => v.consulente_id === resp.id && v.ruolo === 'responsabile');
        if (esistente) { esistente.base = r2(esistente.base + quota); esistente.importo = r2((esistente.base * esistente.perc) / 100); }
        else voci.push({ consulente_id: resp.id, ruolo: 'responsabile', base: quota, perc: resp.perc, importo: r2((quota * resp.perc) / 100), maturata_il: data });
      }
    }
  }
  return voci;
}

/** Ricalcola le provvigioni di un appuntamento. Quelle già liquidate non si toccano. */
function aggiorna(appuntamentoId) {
  return db.tx(() => {
    db.run('DELETE FROM provvigioni WHERE appuntamento_id = ? AND liquidata_il IS NULL', appuntamentoId);
    const liquidate = new Set(db.all('SELECT consulente_id, ruolo FROM provvigioni WHERE appuntamento_id = ?', appuntamentoId).map((p) => `${p.consulente_id}|${p.ruolo}`));
    const voci = calcola(appuntamentoId).filter((v) => !liquidate.has(`${v.consulente_id}|${v.ruolo}`));
    for (const v of voci) db.insert('provvigioni', { ...v, appuntamento_id: appuntamentoId });
    return voci;
  });
}

module.exports = { calcola, aggiorna };
