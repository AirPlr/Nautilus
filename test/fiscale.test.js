const test = require('node:test');
const assert = require('node:assert');
const { pivaValida } = require('./helper');
const v = require('../server/lib/validazione');
const { calcolaTotali, serveBollo, calcolaRate } = require('../server/lib/importi');

test('partita IVA e codice fiscale', () => {
  assert.ok(v.partitaIvaValida('12345678903'));
  assert.ok(v.partitaIvaValida('IT 12345678903'));
  assert.ok(!v.partitaIvaValida('12345678901'));
  assert.ok(v.partitaIvaValida(pivaValida('0987654321')));
  assert.ok(v.codiceFiscaleValido('RSSMRA85T10A562S'));
  assert.ok(!v.codiceFiscaleValido('RSSMRA85T10A562X'));
  assert.ok(v.codiceFiscaleValido('12345678903'), 'il CF numerico delle società vale come una P.IVA');
  assert.ok(v.codiceDestinatarioValido('M5UXCR1'));
  assert.ok(!v.codiceDestinatarioValido('M5UXCR'));
  assert.ok(v.codiceDestinatarioValido('UF7XYZ', 'pa'));
});

test('controllo cliente: errori e dati mancanti per fatturare', () => {
  const { errori } = v.controllaCliente({ tipo: 'azienda', ragione_sociale: 'X', partita_iva: '123', cap: '2010', email: 'nope' });
  assert.ok(errori.partita_iva && errori.cap && errori.email);
  assert.deepStrictEqual(v.datiFatturazioneMancanti({ tipo: 'privato', nome: 'Mario', codice_fiscale: 'RSSMRA85T10A562S', indirizzo: 'Via X', cap: '00100', comune: 'Roma' }), []);
  assert.ok(v.datiFatturazioneMancanti({ tipo: 'azienda', ragione_sociale: 'X' }).includes('partita IVA'));
  assert.strictEqual(v.normalizzaCliente({ partita_iva: 'it 12345678903', pec: ' A@B.IT ' }).partita_iva, '12345678903');
});

test('totali, riepilogo IVA, split payment e bollo', () => {
  const t = calcolaTotali([
    { quantita: 2, prezzo: 100, aliquota_perc: 22 },
    { quantita: 1, prezzo: 50, sconto_perc: 10, aliquota_perc: 22 },
    { quantita: 3, prezzo: 10, aliquota_perc: 10 },
  ]);
  assert.strictEqual(t.imponibile, 275);
  assert.strictEqual(t.iva, 56.9); // 245 × 22% = 53.90 + 30 × 10% = 3
  assert.strictEqual(t.totale, 331.9);
  assert.strictEqual(t.riepilogo.length, 2);
  const sp = calcolaTotali([{ quantita: 1, prezzo: 100, aliquota_perc: 22 }], { splitPayment: true });
  assert.strictEqual(sp.da_pagare, 100);
  assert.strictEqual(sp.riepilogo[0].esigibilita, 'S');
  assert.ok(serveBollo([{ quantita: 1, prezzo: 100, aliquota_perc: 0, natura: 'N2.2' }]));
  assert.ok(!serveBollo([{ quantita: 1, prezzo: 70, aliquota_perc: 0, natura: 'N4' }]));
  assert.ok(!serveBollo([{ quantita: 1, prezzo: 1000, aliquota_perc: 0, natura: 'N6.7' }]), 'niente bollo sul reverse charge');
  const b = calcolaTotali([{ quantita: 1, prezzo: 100, aliquota_perc: 0, natura: 'N2.2' }], { bollo: 2 });
  assert.strictEqual(b.totale, 102);
});

test('rate di pagamento: giorni, fine mese, arrotondamento', () => {
  assert.deepStrictEqual(calcolaRate('2026-01-15', 100, [{ giorni: 30, fine_mese: true, perc: 100 }]), [{ data: '2026-02-28', importo: 100 }]);
  const r = calcolaRate('2026-01-31', 100, [{ giorni: 30, fine_mese: false, perc: 33.33 }, { giorni: 60, perc: 33.33 }, { giorni: 90, perc: 33.34 }]);
  assert.strictEqual(r.length, 3);
  assert.strictEqual(r.reduce((s, x) => s + x.importo, 0).toFixed(2), '100.00');
  assert.strictEqual(r[0].data, '2026-03-02');
});

test('indirizzi scritti su una riga (come arrivano da Nyxa)', () => {
  const { scomponiIndirizzo } = require('../server/lib/validazione');
  assert.deepStrictEqual(scomponiIndirizzo('Via Po 4, 20121 Milano (MI)'), { indirizzo: 'Via Po 4', cap: '20121', comune: 'Milano', provincia: 'MI' });
  assert.deepStrictEqual(scomponiIndirizzo('Corso Francia 120 - 10143 Torino TO'), { indirizzo: 'Corso Francia 120', cap: '10143', comune: 'Torino', provincia: 'TO' });
  assert.deepStrictEqual(scomponiIndirizzo('Viale XX Settembre 15/A 34125 Trieste (ts), Italia'), { indirizzo: 'Viale XX Settembre 15/A', cap: '34125', comune: 'Trieste', provincia: 'TS' });
  assert.deepStrictEqual(scomponiIndirizzo('Piazza Duomo'), { indirizzo: 'Piazza Duomo', cap: '', comune: '', provincia: '' }, 'senza CAP resta tutto nell\'indirizzo');
});
