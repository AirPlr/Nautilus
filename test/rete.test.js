// Ricerca del server nella rete locale (server/lib/rete.js) — `node --test test/rete.test.js`
const test = require('node:test');
const assert = require('node:assert');
const dgram = require('dgram');
const { db } = require('./helper');
const rete = require('../server/lib/rete');

test('solo locale: nessun risponditore', () => {
  assert.strictEqual(rete.avviaRicerca({ host: '127.0.0.1', porta: 4780, versione: '1.0.0' }), null);
});

test('aperto alla rete: risponde alla domanda giusta con porta, versione e azienda, ignora il resto', async () => {
  db.setSetting('azienda', { ragione_sociale: 'Acqua Viva S.r.l.' });
  const portaRicerca = 40000 + Math.floor(Math.random() * 20000);
  const srv = rete.avviaRicerca({ host: '0.0.0.0', porta: 4780, versione: '1.2.3', portaRicerca });
  await new Promise((r) => srv.once('listening', r));
  const cli = dgram.createSocket('udp4');
  const risposte = [];
  cli.on('message', (m) => risposte.push(JSON.parse(m.toString())));
  await new Promise((r) => cli.bind(0, r));
  cli.send('ciao', portaRicerca, '127.0.0.1');
  cli.send(rete.DOMANDA, portaRicerca, '127.0.0.1');
  await new Promise((r) => setTimeout(r, 200));
  cli.close(); srv.close();
  assert.deepStrictEqual(risposte, [{ servizio: 'nautilus', versione: '1.2.3', porta: 4780, azienda: 'Acqua Viva S.r.l.' }]);
});
