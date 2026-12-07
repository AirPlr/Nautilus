// Cifratura dei segreti salvati nel DB (token Nyxa, password SMTP) con AES-256-GCM.
// La chiave sta in un file accanto al database (dati/chiave.bin), creato al primo uso: chi copia solo il DB non legge i segreti.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

let chiave;
function getChiave() {
  if (chiave) return chiave;
  const { DATA_DIR } = require('../db');
  const file = process.env.NAUTILUS_KEY_FILE || path.join(DATA_DIR, 'chiave.bin');
  if (fs.existsSync(file)) chiave = fs.readFileSync(file);
  else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    chiave = crypto.randomBytes(32);
    fs.writeFileSync(file, chiave, { mode: 0o600 });
  }
  return chiave;
}

const cifra = (testo) => {
  if (!testo) return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', getChiave(), iv);
  const enc = Buffer.concat([c.update(String(testo), 'utf8'), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64')}`;
};
const decifra = (valore) => {
  if (!valore || !String(valore).startsWith('v1:')) return valore || '';
  const b = Buffer.from(String(valore).slice(3), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', getChiave(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
};
const eCifrato = (v) => String(v || '').startsWith('v1:');

module.exports = { cifra, decifra, eCifrato };
