// Collegamento a Nyxa in cloud: indirizzo scritto come capita, reindirizzamento www ↔ dominio, errori di rete leggibili.
const test = require('node:test');
const assert = require('node:assert');
const { db } = require('./helper');
const nyxa = require('../server/lib/nyxa');

const risposta = (status, body, headers = {}) => ({
  status, ok: status >= 200 && status < 300,
  headers: { get: (k) => ({ 'content-type': 'application/json', ...headers })[k.toLowerCase()] ?? null },
  json: async () => body,
});

test('indirizzo: si tiene solo l\'origine, https obbligatorio fuori dalla rete locale', () => {
  assert.strictEqual(nyxa.normalizzaUrl('www.nyxa.it'), 'https://www.nyxa.it');
  assert.strictEqual(nyxa.normalizzaUrl(' https://www.nyxa.it/admin/ '), 'https://www.nyxa.it');
  assert.strictEqual(nyxa.normalizzaUrl('https://www.nyxa.it/accedi?x=1'), 'https://www.nyxa.it');
  assert.strictEqual(nyxa.normalizzaUrl('http://192.168.1.20:3000'), 'http://192.168.1.20:3000');
  assert.throws(() => nyxa.normalizzaUrl('http://www.nyxa.it'), /https/);
});

test('reindirizzamento da www al dominio: seguito una volta, col token, e ricordato', async () => {
  nyxa.salvaConfig({ attivo: true, url: 'https://www.nyxa.example', token: 'nyxa_lla_PROVA' });
  const chiamate = [];
  const finto = async (url, o) => {
    chiamate.push([url, o.headers.Authorization, o.redirect]);
    return url.startsWith('https://www.') ? risposta(301, {}, { location: 'https://nyxa.example/api/admin/me', 'content-type': 'text/html' }) : risposta(200, { name: 'Integrazione', permissions: ['billing.view'] });
  };
  const r = await nyxa.prova(finto);
  assert.strictEqual(r.profilo, 'Integrazione');
  assert.deepStrictEqual(chiamate.map((c) => c[0]), ['https://www.nyxa.example/api/admin/me', 'https://nyxa.example/api/admin/me']);
  assert.ok(chiamate.every((c) => c[1] === 'Bearer nyxa_lla_PROVA' && c[2] === 'manual'));
  assert.strictEqual(db.getSetting('nyxa').url, 'https://nyxa.example', 'la volta dopo va diretto');
});

test('reindirizzamento verso un altro sito: non si segue, il token non esce', async () => {
  nyxa.salvaConfig({ url: 'https://www.nyxa.example' });
  const visti = [];
  const finto = async (url) => { visti.push(url); return risposta(302, {}, { location: 'https://altro.example/login', 'content-type': 'text/html' }); };
  await assert.rejects(nyxa.prova(finto), /rimanda a https:\/\/altro\.example/);
  assert.strictEqual(visti.length, 1);
});

test('errori di rete e indirizzo sbagliato: messaggi comprensibili', async () => {
  nyxa.salvaConfig({ url: 'https://www.nyxa.example' });
  const dns = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); };
  await assert.rejects(nyxa.prova(dns), /Non trovo www\.nyxa\.example/);
  const html = async () => risposta(404, null, { 'content-type': 'text/html' });
  await assert.rejects(nyxa.prova(html), /non risponde il pannello di Nyxa/);
  const scaduto = async () => risposta(401, { error: 'no' });
  await assert.rejects(nyxa.prova(scaduto), /scaduto o revocato/);
});
