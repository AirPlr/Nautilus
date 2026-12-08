// Utenti e sessioni. Password con scrypt (integrato in Node). Sessione = token casuale in un cookie HttpOnly;
// nel DB resta solo l'hash. Ruoli: admin (tutto), ufficio (tutto tranne utenti e impostazioni di sistema),
// consulente (solo i propri clienti e appuntamenti, niente fatturazione).
const crypto = require('crypto');
const db = require('../db');

const DURATA_ORE = 12;
const errore = (status, msg) => Object.assign(new Error(msg), { status });

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}
function verificaPassword(pw, stored) {
  const [alg, s, h] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !s || !h) return false;
  const atteso = Buffer.from(h, 'base64');
  const calc = crypto.scryptSync(String(pw), Buffer.from(s, 'base64'), atteso.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(atteso, calc);
}
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

const pubblico = (u) => u && { id: u.id, username: u.username, nome: u.nome, email: u.email, ruolo: u.ruolo, consulente_id: u.consulente_id, attivo: !!u.attivo, deve_cambiare_password: !!u.deve_cambiare_password, ultimo_accesso: u.ultimo_accesso };

function controllaPassword(pw) {
  if (String(pw || '').length < 8) throw errore(400, 'La password deve avere almeno 8 caratteri');
}

/** Primo avvio: nessun utente → si crea l'amministratore dalla schermata iniziale. */
const servePrimoUtente = () => !db.get('SELECT 1 FROM utenti LIMIT 1');

function creaUtente({ username, nome, email, ruolo = 'ufficio', password, consulente_id = null, deve_cambiare_password = false }) {
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(String(username || ''))) throw errore(400, 'Nome utente: 3-40 caratteri tra lettere, numeri, punto, trattino');
  controllaPassword(password);
  if (!['admin', 'ufficio', 'consulente'].includes(ruolo)) throw errore(400, 'Ruolo non valido');
  if (ruolo === 'consulente' && !consulente_id) throw errore(400, 'Collega l\'utente a un consulente');
  if (db.get('SELECT 1 FROM utenti WHERE username = ?', username)) throw errore(409, 'Nome utente già usato');
  const id = db.insert('utenti', { username, nome: nome || username, email: email || '', ruolo, consulente_id: consulente_id || null, password_hash: hashPassword(password), deve_cambiare_password: deve_cambiare_password ? 1 : 0 });
  return pubblico(db.get('SELECT * FROM utenti WHERE id = ?', id));
}

// Tentativi falliti per nome utente: dopo 5 in 15 minuti si aspetta.
const tentativi = new Map();
function login(username, password) {
  const chiave = String(username || '').toLowerCase();
  const ora = Date.now();
  const recenti = (tentativi.get(chiave) || []).filter((t) => ora - t < 15 * 60 * 1000);
  if (recenti.length >= 5) throw errore(429, 'Troppi tentativi: riprova tra qualche minuto');
  const u = db.get('SELECT * FROM utenti WHERE username = ?', username);
  const ok = u && u.attivo && verificaPassword(password, u.password_hash);
  if (!ok) { recenti.push(ora); tentativi.set(chiave, recenti); throw errore(401, 'Nome utente o password non corretti'); }
  tentativi.delete(chiave);
  const token = crypto.randomBytes(32).toString('base64url');
  db.run('DELETE FROM sessioni WHERE scade_il < ?', new Date().toISOString());
  db.run('INSERT INTO sessioni (token_hash, utente_id, scade_il) VALUES (?,?,?)', [sha(token), u.id, new Date(ora + DURATA_ORE * 3600e3).toISOString()]);
  db.run("UPDATE utenti SET ultimo_accesso = datetime('now') WHERE id = ?", u.id);
  return { token, utente: pubblico(u) };
}

function daToken(token) {
  if (!token) return null;
  const s = db.get('SELECT * FROM sessioni WHERE token_hash = ?', sha(token));
  if (!s || s.scade_il < new Date().toISOString()) return null;
  const u = db.get('SELECT * FROM utenti WHERE id = ? AND attivo = 1', s.utente_id);
  return u ? pubblico(u) : null;
}
const logout = (token) => token && db.run('DELETE FROM sessioni WHERE token_hash = ?', sha(token));

function cambiaPassword(utenteId, attuale, nuova, { forza = false } = {}) {
  const u = db.get('SELECT * FROM utenti WHERE id = ?', utenteId);
  if (!u) throw errore(404, 'Utente non trovato');
  if (!forza && !verificaPassword(attuale, u.password_hash)) throw errore(400, 'La password attuale non è corretta');
  controllaPassword(nuova);
  db.run('UPDATE utenti SET password_hash = ?, deve_cambiare_password = 0 WHERE id = ?', [hashPassword(nuova), utenteId]);
  if (forza) db.run('DELETE FROM sessioni WHERE utente_id = ?', utenteId);
}

const COOKIE = 'nautilus_sessione';
const leggiCookie = (req) => {
  const c = req.headers.cookie || '';
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(c);
  return m ? decodeURIComponent(m[1]) : null;
};

/** Middleware: richiede un utente; `ruoli` limita a quei ruoli. */
const richiedi = (...ruoli) => (req, res, next) => {
  const u = daToken(leggiCookie(req));
  if (!u) return res.status(401).json({ errore: 'Accedi per continuare' });
  if (ruoli.length && !ruoli.includes(u.ruolo)) return res.status(403).json({ errore: 'Il tuo ruolo non consente questa operazione' });
  req.utente = u;
  next();
};

module.exports = { hashPassword, verificaPassword, creaUtente, login, logout, daToken, cambiaPassword, servePrimoUtente, richiedi, leggiCookie, pubblico, COOKIE, DURATA_ORE };
