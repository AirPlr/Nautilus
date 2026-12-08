// Piattaforma Nyxa da Nautilus: solo le operazioni in elenco, ruoli rispettati, campi filtrati, file in multipart.
const test = require('node:test');
const assert = require('node:assert');
const { db } = require('./helper');
const nyxa = require('../server/lib/nyxa');
const piattaforma = require('../server/lib/piattaforma');

const risposta = (status, body) => ({ status, ok: status >= 200 && status < 300, headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) }, json: async () => body });
const admin = { id: 1, ruolo: 'admin' };
const ufficio = { id: 2, ruolo: 'ufficio' };
let viste = [];
const finto = async (url, o) => { viste.push({ url, ...o }); return risposta(200, { ok: true }); };

test.beforeEach(() => { viste = []; nyxa.salvaConfig({ attivo: true, url: 'https://nyxa.example', token: 'nyxa_lla_PROVA' }); });

test('operazioni fuori elenco: rifiutate senza chiamare Nyxa', async () => {
  for (const [metodo, percorso] of [['DELETE', '/companies/c1'], ['DELETE', '/companies/c1/employees/e1'], ['GET', '/db/tables'], ['PUT', '/pricing'], ['GET', '/companies/../db']]) {
    await assert.rejects(piattaforma.inoltra({ metodo, percorso, utente: admin }, finto), /non disponibile da Nautilus/);
  }
  assert.strictEqual(viste.length, 0);
});

test('ruoli: le operazioni pesanti solo agli amministratori', async () => {
  await assert.rejects(piattaforma.inoltra({ metodo: 'POST', percorso: '/companies/c1/suspend', body: { reason: 'Mancato pagamento ripetuto' }, utente: ufficio }, finto), /amministratore/);
  await piattaforma.inoltra({ metodo: 'POST', percorso: '/companies/c1/suspend', body: { reason: 'Mancato pagamento ripetuto' }, utente: admin }, finto);
  assert.strictEqual(viste.length, 1);
  assert.strictEqual(viste[0].url, 'https://nyxa.example/api/admin/companies/c1/suspend');
});

test('campi: passano solo quelli ammessi, niente simulazioni né eliminazioni in blocco', async () => {
  await piattaforma.inoltra({ metodo: 'POST', percorso: '/companies/c1/scan', body: { simulate: true }, utente: ufficio }, finto);
  assert.strictEqual(viste[0].body, '{}');
  await piattaforma.inoltra({ metodo: 'PUT', percorso: '/companies/c1', body: { name: 'Nuova Srl', pricePerUser: 0, isDemo: true }, utente: ufficio }, finto);
  assert.deepStrictEqual(JSON.parse(viste[1].body), { name: 'Nuova Srl' });
  await assert.rejects(piattaforma.inoltra({ metodo: 'POST', percorso: '/promo-codes/bulk', body: { action: 'delete', ids: ['p1'] }, utente: admin }, finto), /usa Nyxa/);
  assert.strictEqual(viste.length, 2);
});

test('query: solo i filtri noti', async () => {
  await piattaforma.inoltra({ metodo: 'GET', percorso: '/private-users', query: { search: 'rossi', status: 'active', token: 'x' }, utente: ufficio }, finto);
  assert.strictEqual(viste[0].url, 'https://nyxa.example/api/admin/private-users?search=rossi&status=active');
  assert.strictEqual(viste[0].body, undefined);
});

test('import persone: il file parte in multipart, senza intestazione JSON', async () => {
  const csv = Buffer.from('email,nome\nmario@esempio.it,Mario\n').toString('base64');
  await piattaforma.inoltra({ metodo: 'POST', percorso: '/companies/c1/import', body: { file: { nome: 'persone.csv', base64: csv }, mapping: { email: ['email'] }, sendOnboarding: false }, utente: admin }, finto);
  const v = viste[0];
  assert.ok(v.body instanceof FormData);
  assert.strictEqual(v.headers['Content-Type'], undefined);
  assert.strictEqual(v.body.get('mapping'), '{"email":["email"]}');
  assert.strictEqual(v.body.get('sendOnboarding'), 'false');
  assert.strictEqual(await v.body.get('file').text(), 'email,nome\nmario@esempio.it,Mario\n');
  await assert.rejects(piattaforma.inoltra({ metodo: 'POST', percorso: '/companies/c1/import/preview', body: {}, utente: ufficio }, finto), /Scegli il file/);
});

test('registro: le modifiche restano con il nome di chi le ha fatte', async () => {
  await piattaforma.inoltra({ metodo: 'POST', percorso: '/companies/c1/employees', body: { email: 'a@esempio.it', name: 'Anna' }, utente: ufficio }, finto);
  const riga = db.get("SELECT * FROM registro WHERE area = 'nyxa' ORDER BY id DESC LIMIT 1");
  assert.match(riga.messaggio, /Persona aggiunta/);
  assert.strictEqual(riga.utente_id, 2);
});

test('permesso mancante sul token: si dice quale', async () => {
  const negato = async () => risposta(403, { error: 'Forbidden', permission: 'promo.manage' });
  await assert.rejects(piattaforma.inoltra({ metodo: 'POST', percorso: '/promo-codes', body: { code: 'NATALE' }, utente: ufficio }, negato), /permesso promo\.manage/);
});

test('connettore spento: niente chiamate', async () => {
  nyxa.salvaConfig({ attivo: false });
  await assert.rejects(piattaforma.inoltra({ metodo: 'GET', percorso: '/companies', utente: admin }, finto), /spento/);
});
