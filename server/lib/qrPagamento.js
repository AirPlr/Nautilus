// QR di pagamento SEPA (standard EPC069-12, «QR SEPA» o «GiroCode»): sulla fattura PDF con bonifico.
// Il cliente lo inquadra con l'app della banca e trova già beneficiario, IBAN, importo e causale:
// niente errori di battitura e il bonifico arriva con il numero della fattura nella causale.
const QRCode = require('qrcode');

/** IBAN valido (controllo mod 97). */
function ibanValido(iban) {
  const t = String(iban || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(t)) return false;
  const numeri = (t.slice(4) + t.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let resto = 0;
  for (const cifra of numeri) resto = (resto * 10 + Number(cifra)) % 97;
  return resto === 1;
}

// Nel testo EPC le righe sono separate da \n: niente a capo nei campi, e lunghezze massime dello standard.
const campo = (v, max) => String(v || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Testo EPC del bonifico, o null se mancano i dati (IBAN non valido, importo fuori dai limiti, beneficiario vuoto).
 * @param {{ beneficiario: string, iban: string, bic?: string, importo: number, causale: string }} d
 */
function testoEpc({ beneficiario, iban, bic = '', importo, causale }) {
  const nome = campo(beneficiario, 70);
  const conto = String(iban || '').replace(/\s+/g, '').toUpperCase();
  const euro = Math.round(Number(importo) * 100) / 100;
  if (!nome || !ibanValido(conto) || !(euro >= 0.01 && euro <= 999999999.99)) return null;
  return [
    'BCD', '002', '1', 'SCT',
    campo(bic, 11).toUpperCase(), // facoltativo nello Spazio economico europeo (versione 002)
    nome, conto, `EUR${euro.toFixed(2)}`,
    '', // codice di scopo
    '', // riferimento strutturato (alternativo alla causale libera)
    campo(causale, 140),
  ].join('\n');
}

/** Disegna il QR del testo in (x, y) con lato `lato` punti, in vettoriale. */
function disegna(pdf, testo, x, y, lato) {
  const { modules } = QRCode.create(testo, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  const margine = 2; // zona di rispetto attorno al codice, in moduli
  const m = lato / (n + margine * 2);
  pdf.save().rect(x, y, lato, lato).fill('#ffffff').fillColor('#000000');
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (modules.get(r, c)) pdf.rect(x + (c + margine) * m, y + (r + margine) * m, m, m);
  }
  pdf.fill().restore();
}

module.exports = { testoEpc, ibanValido, disegna };
