// QR di pagamento SEPA (EPC069-12) sulla fattura PDF — `node --test test/qr-pagamento.test.js`
const test = require('node:test');
const assert = require('node:assert');
const { db, impostaAzienda, pivaValida } = require('./helper');
const qr = require('../server/lib/qrPagamento');
const clienti = require('../server/lib/clienti');
const documenti = require('../server/lib/documenti');
const pdf = require('../server/lib/pdf');

const IBAN = 'IT60X0542811101000000123456';

test('testo EPC: campi nell\'ordine dello standard, importo con due decimali, causale ripulita', () => {
  const t = qr.testoEpc({ beneficiario: 'Acqua Viva S.r.l.', iban: 'it60 x054 2811 1010 0000 0123 456', importo: 183, causale: 'Fattura 7/2026\ndel 09/12/2026' });
  assert.strictEqual(t, ['BCD', '002', '1', 'SCT', '', 'Acqua Viva S.r.l.', IBAN, 'EUR183.00', '', '', 'Fattura 7/2026 del 09/12/2026'].join('\n'));
  assert.ok(qr.testoEpc({ beneficiario: 'X'.repeat(90), iban: IBAN, importo: 1.005, causale: 'c'.repeat(200) }).split('\n').every((r) => r.length <= 140));
});

test('niente QR se i dati non bastano', () => {
  assert.strictEqual(qr.ibanValido(IBAN), true);
  assert.strictEqual(qr.ibanValido('IT60X0542811101000000123457'), false, 'cifra di controllo sbagliata');
  assert.strictEqual(qr.testoEpc({ beneficiario: 'A', iban: 'IT00X123', importo: 10, causale: '' }), null);
  assert.strictEqual(qr.testoEpc({ beneficiario: 'A', iban: IBAN, importo: 0, causale: '' }), null);
  assert.strictEqual(qr.testoEpc({ beneficiario: '', iban: IBAN, importo: 10, causale: '' }), null);
});

test('PDF della fattura: il QR c\'è con il bonifico e l\'IBAN, si spegne dalle impostazioni', async () => {
  impostaAzienda();
  const c = clienti.crea({ tipo: 'azienda', ragione_sociale: 'Idro Srl', partita_iva: pivaValida('4444444444'), indirizzo: 'Via Mare 2', cap: '16100', comune: 'Genova', provincia: 'GE' }).cliente;
  const d = documenti.crea({ tipo: 'fattura', cliente_id: c.id, modalita_pagamento: 'MP05', righe: [{ descrizione: 'Manutenzione', prezzo: 150, aliquota_perc: 22 }] });
  documenti.emetti(d.id);
  const doc = documenti.carica(d.id);
  // Il QR è fatto di tanti quadratini: il PDF con il QR pesa parecchio di più.
  const conQr = await pdf.genera(doc);
  db.setSetting('documenti', { ...db.getSetting('documenti', {}), qr_pagamento: false });
  const senza = await pdf.genera(doc);
  assert.strictEqual(conQr.subarray(0, 4).toString(), '%PDF');
  assert.ok(conQr.length > senza.length + 1500, `${conQr.length} contro ${senza.length}`);
  // Pagata: niente QR anche se acceso.
  db.setSetting('documenti', { ...db.getSetting('documenti', {}), qr_pagamento: true });
  for (const s of doc.scadenze) db.update('scadenze', s.id, { pagato_il: '2026-12-09' });
  const pagata = await pdf.genera(documenti.carica(d.id));
  assert.ok(Math.abs(pagata.length - senza.length) < 600, `${pagata.length} contro ${senza.length}`);
});
