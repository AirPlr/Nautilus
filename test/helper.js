// Ogni file di test usa una cartella dati temporanea e un DB nuovo.
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nautilus-test-'));
process.env.NAUTILUS_DATA = dir;
process.env.NAUTILUS_DB = path.join(dir, 'test.db');
const db = require('../server/db');
db.open();

const AZIENDA = {
  ragione_sociale: 'Acqua Viva S.r.l.', partita_iva: '12345678903', codice_fiscale: '12345678903', regime_fiscale: 'RF01',
  indirizzo: 'Via Roma 1', cap: '20100', comune: 'Milano', provincia: 'MI', nazione: 'IT', iban: 'IT60X0542811101000000123456', email: 'info@acquaviva.test',
};
function impostaAzienda() { db.setSetting('azienda', { ...db.getSetting('azienda', {}), ...AZIENDA }); }

/** Partita IVA valida a partire da 10 cifre. */
function pivaValida(prime10) {
  let s = 0;
  for (let i = 0; i < 10; i++) { let n = Number(prime10[i]); if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; } s += n; }
  return prime10 + ((10 - (s % 10)) % 10);
}

module.exports = { db, dir, AZIENDA, impostaAzienda, pivaValida };

// Pulizia della cartella temporanea a fine file di test
process.on('exit', () => { try { db.close(); fs.rmSync(dir, { recursive: true, force: true }); } catch { /* niente */ } });
