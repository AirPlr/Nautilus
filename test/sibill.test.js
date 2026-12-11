// Collegamento con Sibill (lib/sibill.js) contro un Sibill finto — `node --test test/sibill.test.js`
const test = require('node:test');
const assert = require('node:assert');
const { db, impostaAzienda, pivaValida } = require('./helper');
const sibill = require('../server/lib/sibill');
const clienti = require('../server/lib/clienti');
const documenti = require('../server/lib/documenti');
const fatturapa = require('../server/lib/fatturapa');

// Finto Sibill: documenti emessi e ricevuti in memoria, con lo stesso formato di risposta dell'API v1.
const COMPANY = '11111111-2222-3333-4444-555555555555';
const emessi = new Map(); const ricevuti = [];
const richieste = [];
let progressivo = 0;
const risposta = (status, body) => ({ ok: status < 400, status, json: async () => body, arrayBuffer: async () => Buffer.from(String(body)) });
const finto = async (url, o = {}) => {
  const u = new URL(url);
  richieste.push({ metodo: o.method || 'GET', url: u, headers: o.headers || {}, body: o.body });
  if (u.hostname === 'storage.sibill.test') { const r = ricevuti.find((x) => x.id === u.pathname.slice(1)); return r ? risposta(200, r.xml) : risposta(404, ''); }
  if (o.headers.Authorization !== 'Bearer token-di-prova') return risposta(401, { errors: [{ code: 'unauthorized', title: 'Unauthorized' }] });
  if (!/^Nautilus/.test(o.headers['User-Agent'])) return risposta(403, { errors: [{ code: '1010', title: 'Forbidden' }] });
  const p = u.pathname.replace('/api/v1', '');
  if (p === '/companies') return risposta(200, { data: [{ id: COMPANY, name: 'Acqua Viva S.r.l.' }] });
  const base = `/companies/${COMPANY}/documents`;
  if (p === `${base}/invoice` && o.method === 'POST') {
    assert.strictEqual(o.headers['Content-Type'], 'application/xml');
    const numero = /<Numero>([^<]+)<\/Numero>/.exec(o.body)[1];
    if ([...emessi.values()].some((d) => d.number === numero)) return risposta(422, { errors: [{ code: 'unprocessable_entity', title: 'Numero già usato', detail: numero }] });
    const id = `doc-${++progressivo}`;
    const doc = { id, number: numero, status: u.searchParams.get('issue') === 'true' ? 'CREATED' : 'DRAFT', direction: 'ISSUED', file_name: `IT12345678903_${String(progressivo).padStart(5, '0')}.xml`, is_e_invoice: true };
    emessi.set(id, doc);
    return risposta(200, { data: [doc] });
  }
  if (p === base && (o.method || 'GET') === 'GET') {
    assert.strictEqual(u.searchParams.get('filter[direction__eq]'), 'RECEIVED');
    const da = Number(u.searchParams.get('cursor') || 0), n = Number(u.searchParams.get('page_size'));
    const pagina = ricevuti.slice(da, da + n).map(({ xml, ...d }) => d);
    return risposta(200, { data: pagina, page: { size: n, cursor: da + n < ricevuti.length ? String(da + n) : null } });
  }
  let m = p.match(new RegExp(`^${base}/([^/]+)/invoice$`));
  if (m) return risposta(200, { data: { invoice: {}, xml_url: `https://storage.sibill.test/${m[1]}` } });
  m = p.match(new RegExp(`^${base}/([^/]+)$`));
  if (m && o.method === 'DELETE') {
    const d = emessi.get(m[1]);
    if (!d) return risposta(404, { errors: [{ code: 'not_found', title: 'Not found' }] });
    if (!['DRAFT', 'DISCARDED', 'REFUSED'].includes(d.status)) return risposta(422, { errors: [{ code: 'unprocessable_entity', title: 'Documento non eliminabile' }] });
    emessi.delete(m[1]);
    return { ok: true, status: 204, json: async () => null };
  }
  if (m) { const d = emessi.get(m[1]); return d ? risposta(200, { data: d }) : risposta(404, { errors: [{ code: 'not_found', title: 'Not found' }] }); }
  return risposta(404, { errors: [{ code: 'not_found', title: `Percorso sconosciuto ${p}` }] });
};

let cliente, fattura;
test.before(() => {
  impostaAzienda();
  cliente = clienti.crea({ tipo: 'azienda', ragione_sociale: 'Delta Srl', partita_iva: pivaValida('6666666666'), indirizzo: 'Via Po 3', cap: '10100', comune: 'Torino', provincia: 'TO', codice_destinatario: 'WSTACLH' }).cliente;
  const d = documenti.crea({ tipo: 'fattura', cliente_id: cliente.id, righe: [{ descrizione: 'Impianto', prezzo: 500, aliquota_perc: 22 }] });
  fattura = documenti.emetti(d.id);
});

test('configurazione: token cifrato, mai restituito; prova del collegamento', async () => {
  const pub = sibill.salvaConfig({ attivo: true, ambiente: 'development', company_id: ` ${COMPANY} `, token: 'Bearer token-di-prova' });
  assert.strictEqual(pub.token, undefined);
  assert.strictEqual(pub.token_impostato, true);
  assert.match(db.getSetting('sibill').token, /^v1:/, 'il token si salva cifrato');
  assert.strictEqual(sibill.config().token, 'token-di-prova');
  assert.throws(() => sibill.salvaConfig({ ambiente: 'sandbox' }), /Ambiente/);
  const r = await sibill.prova(finto);
  assert.deepStrictEqual(r, { ok: true, azienda: 'Acqua Viva S.r.l.', ambiente: 'development' });
  assert.match(richieste.at(-1).url.href, /^https:\/\/integration\.dev\.sibill\.com\/api\/v1\/companies$/);
});

test('invio: XML FatturaPA a Sibill, stato «inviata», niente doppioni', async () => {
  assert.deepStrictEqual(sibill.daInviare(), [fattura.id]);
  const esito = await sibill.inviaDocumenti([fattura.id], finto);
  assert.deepStrictEqual(esito, { inviate: 1, errori: [] });
  const post = richieste.find((x) => x.metodo === 'POST');
  assert.strictEqual(post.url.searchParams.get('issue'), 'true');
  assert.match(post.body, /<FatturaElettronica[\s\S]*<CodiceDestinatario>WSTACLH<\/CodiceDestinatario>/);
  const d = documenti.carica(fattura.id);
  assert.strictEqual(d.sibill_id, 'doc-1');
  assert.strictEqual(d.stato_sdi, 'inviato');
  assert.strictEqual(d.sibill_stato, 'CREATED');
  assert.deepStrictEqual(sibill.daInviare(), []);
  const ancora = await sibill.inviaDocumenti([fattura.id], finto);
  assert.match(ancora.errori[0].errore, /già in Sibill/);
});

test('stati SdI: consegnata, poi scartata e rimandata con lo stesso numero', async () => {
  emessi.get('doc-1').status = 'DELIVERED';
  assert.deepStrictEqual(await sibill.aggiornaStati(finto), { lette: 1, aggiornate: 1 });
  assert.strictEqual(documenti.carica(fattura.id).stato_sdi, 'consegnato');
  assert.deepStrictEqual(await sibill.aggiornaStati(finto), { lette: 0, aggiornate: 0 }, 'le consegnate non si rileggono');

  // Una seconda fattura scartata dallo SdI.
  const d2 = documenti.emetti(documenti.crea({ tipo: 'fattura', cliente_id: cliente.id, righe: [{ descrizione: 'Ricambi', prezzo: 80, aliquota_perc: 22 }] }).id);
  await sibill.inviaDocumenti([d2.id], finto);
  const idSibill = documenti.carica(d2.id).sibill_id;
  emessi.get(idSibill).status = 'DISCARDED';
  await sibill.aggiornaDocumento(d2.id, finto);
  assert.strictEqual(documenti.carica(d2.id).stato_sdi, 'scartato');
  assert.ok(sibill.daInviare().includes(d2.id) === false, 'scartata ma ancora collegata: non è nell\'elenco automatico');
  const r = await sibill.inviaDocumenti([d2.id], finto);
  assert.deepStrictEqual(r.errori, []);
  assert.ok(!emessi.has(idSibill), 'la scartata è stata eliminata in Sibill per liberare il numero');
  const dopo = documenti.carica(d2.id);
  assert.notStrictEqual(dopo.sibill_id, idSibill);
  assert.strictEqual(dopo.stato_sdi, 'inviato');
});

test('bozze in Sibill quando «emetti subito» è spento', async () => {
  sibill.salvaConfig({ emetti_subito: false });
  const d3 = documenti.emetti(documenti.crea({ tipo: 'nota_credito', sezionale: 'NC', cliente_id: cliente.id, righe: [{ descrizione: 'Storno', prezzo: 10, aliquota_perc: 22 }] }).id);
  await sibill.inviaDocumenti([d3.id], finto);
  assert.strictEqual(richieste.filter((x) => x.metodo === 'POST').at(-1).url.searchParams.get('issue'), 'false');
  assert.strictEqual(documenti.carica(d3.id).stato_sdi, 'esportato');
  sibill.salvaConfig({ emetti_subito: true });
});

test('fatture ricevute: scaricate a pagine, importate una volta sola', async () => {
  const fornitore = { partita_iva: pivaValida('7777777777'), ragione_sociale: 'Fornitore Filtri S.p.A.', indirizzo: 'Via Lago 9', cap: '22100', comune: 'Como', provincia: 'CO' };
  const xmlFornitore = (numero) => fatturapa.genera({ tipo: 'fattura', data: '2026-02-20', numero, sezionale: '', bollo: 0,
    cliente: { tipo: 'azienda', ragione_sociale: 'Acqua Viva S.r.l.', partita_iva: '12345678903', indirizzo: 'Via Roma 1', cap: '20100', comune: 'Milano', provincia: 'MI' },
    righe: [{ descrizione: 'Cartucce', quantita: 1, prezzo: 100, aliquota_perc: 22 }], modalita_pagamento: 'MP05' }, fornitore, { progressivo: numero }).xml;
  sibill.salvaConfig({ ricevute_dal: '2026-01-01' });
  for (let i = 1; i <= 120; i++) ricevuti.push({ id: `ric-${i}`, number: String(i), direction: 'RECEIVED', is_e_invoice: true, creation_date: '2026-02-20', file_name: `IT77777777770_${i}.xml`, xml: xmlFornitore(i) });
  ricevuti.push({ id: 'vecchia', number: '1', direction: 'RECEIVED', is_e_invoice: true, creation_date: '2025-12-31', xml: xmlFornitore(999) });
  ricevuti.push({ id: 'carta', number: 'X', direction: 'RECEIVED', is_e_invoice: false, creation_date: '2026-03-01', xml: '' });
  const primo = await sibill.importaRicevute(finto);
  assert.strictEqual(primo.lette, 122);
  assert.strictEqual(primo.importate, 120, JSON.stringify(primo));
  assert.strictEqual(db.get("SELECT COUNT(*) AS n FROM fatture_ricevute WHERE origine = 'sibill' AND sibill_id IS NOT NULL").n, 120);
  const scaricate = richieste.filter((x) => x.url.hostname === 'storage.sibill.test').length;
  const secondo = await sibill.importaRicevute(finto);
  assert.strictEqual(secondo.importate, 0);
  assert.strictEqual(richieste.filter((x) => x.url.hostname === 'storage.sibill.test').length, scaricate, 'al secondo giro non riscarica niente');
});

test('errori leggibili: token sbagliato, collegamento spento', async () => {
  sibill.salvaConfig({ token: 'sbagliato' });
  await assert.rejects(sibill.prova(finto), /Token di Sibill non valido/);
  sibill.salvaConfig({ token: 'token-di-prova', attivo: false });
  await assert.rejects(sibill.sincronizza(finto), /spento/);
  await assert.rejects(sibill.inviaDocumenti([fattura.id], finto), /spento/);
});
