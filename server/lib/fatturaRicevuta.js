// Lettura delle fatture elettroniche ricevute (passive): XML FatturaPA in chiaro o firmato CAdES (.p7m, DER o Base64).
// Per il .p7m non si verifica la firma (lo fa già lo SdI prima di consegnare): si estrae solo il contenuto firmato.
const crypto = require('crypto');
const { parse, asArray } = require('./xml');
const { r2 } = require('./importi');

// ── ASN.1 DER minimo: quanto basta per tirare fuori l'eContent di una SignedData ──
function leggiTlv(buf, pos) {
  const tag = buf[pos];
  let len = buf[pos + 1];
  let off = pos + 2;
  if (len === 0x80) return { tag, len: -1, start: off, end: -1 }; // lunghezza indefinita (BER)
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[off + i];
    off += n;
  }
  return { tag, len, start: off, end: off + len };
}

// Figli di un nodo costruito; gestisce anche la lunghezza indefinita (terminata da 00 00).
function figli(buf, start, end) {
  const out = [];
  let p = start;
  while (p < (end < 0 ? buf.length : end)) {
    if (end < 0 && buf[p] === 0 && buf[p + 1] === 0) break;
    const t = leggiTlv(buf, p);
    if (t.len < 0) {
      const sub = figli(buf, t.start, -1);
      const last = sub.length ? sub[sub.length - 1].endAll : t.start;
      t.end = last; t.endAll = last + 2; t.children = sub;
    } else t.endAll = t.end;
    out.push(t);
    p = t.endAll;
  }
  return out;
}

// Contenuto di un OCTET STRING, anche spezzato in più pezzi (forma costruita, frequente nei p7m).
function octetString(buf, t) {
  if (t.tag === 0x04) return buf.subarray(t.start, t.end);
  if (t.tag === 0x24) return Buffer.concat((t.children || figli(buf, t.start, t.end)).map((c) => octetString(buf, c)));
  throw new Error('struttura p7m inattesa');
}

/** Estrae il documento firmato da un CMS SignedData (.p7m). Accetta DER o Base64 (anche con intestazioni PEM). */
function estraiDaP7m(input) {
  let buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buf[0] !== 0x30) {
    const testo = buf.toString('latin1').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    if (/^[A-Za-z0-9+/=]+$/.test(testo)) buf = Buffer.from(testo, 'base64');
  }
  if (buf[0] !== 0x30) throw new Error('Il file non è un p7m valido');
  // ContentInfo ::= SEQUENCE { contentType OID, [0] EXPLICIT SignedData }
  const root = figli(buf, 0, buf.length)[0];
  const ci = root.children || figli(buf, root.start, root.end);
  const explicit0 = ci[1];
  const sd = (explicit0.children || figli(buf, explicit0.start, explicit0.end))[0];
  // SignedData ::= SEQUENCE { version, digestAlgorithms SET, encapContentInfo SEQUENCE, ... }
  const sdFigli = sd.children || figli(buf, sd.start, sd.end);
  const encap = sdFigli[2];
  const encapFigli = encap.children || figli(buf, encap.start, encap.end);
  const eContent = encapFigli[1]; // [0] EXPLICIT OCTET STRING
  if (!eContent) throw new Error('Il p7m non contiene il documento (firma staccata)');
  const inner = (eContent.children || figli(buf, eContent.start, eContent.end))[0];
  return octetString(buf, inner);
}

/** Testo XML da un file ricevuto (xml o p7m), nella codifica dichiarata. */
function testoXml(buf, nomeFile = '') {
  let b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (/\.p7m$/i.test(nomeFile) || (b[0] === 0x30 && b[1] & 0x80) || /^MI/.test(b.subarray(0, 2).toString())) b = estraiDaP7m(b);
  // BOM UTF-8
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
  const head = b.subarray(0, 200).toString('latin1');
  const enc = /encoding=["']([^"']+)["']/i.exec(head);
  return enc && /8859|latin|windows-1252/i.test(enc[1]) ? b.toString('latin1') : b.toString('utf8');
}

const n = (v) => (v == null || v === '' ? 0 : Number(String(v).replace(',', '.')));
const denominazione = (anag = {}) => anag.Denominazione || [anag.Nome, anag.Cognome].filter(Boolean).join(' ');

/**
 * Interpreta una FatturaPA. Un file può contenere più fatture (lotto): restituisce un elemento per ogni body.
 * → [{ fornitore, fornitore_piva, fornitore_cf, cliente_piva, cliente_cf, tipo_documento, numero, data, imponibile, iva, totale, causale, righe, riepilogo, scadenze }]
 */
function interpreta(xml) {
  const doc = parse(xml);
  const root = doc.FatturaElettronica;
  if (!root) throw new Error('Il file non è una fattura elettronica (manca FatturaElettronica)');
  const h = root.FatturaElettronicaHeader || {};
  const ced = h.CedentePrestatore?.DatiAnagrafici || {};
  const ces = h.CessionarioCommittente?.DatiAnagrafici || {};
  return asArray(root.FatturaElettronicaBody).map((b) => {
    const g = b.DatiGenerali?.DatiGeneraliDocumento || {};
    const righe = asArray(b.DatiBeniServizi?.DettaglioLinee).map((l) => ({
      descrizione: l.Descrizione || '', quantita: n(l.Quantita || 1), um: l.UnitaMisura || '', prezzo: n(l.PrezzoUnitario),
      totale: n(l.PrezzoTotale), aliquota_perc: n(l.AliquotaIVA), natura: l.Natura || '',
    }));
    const riepilogo = asArray(b.DatiBeniServizi?.DatiRiepilogo).map((r) => ({
      aliquota: n(r.AliquotaIVA), natura: r.Natura || '', imponibile: n(r.ImponibileImporto), imposta: n(r.Imposta), esigibilita: r.EsigibilitaIVA || '',
    }));
    const imponibile = r2(riepilogo.reduce((s, r) => s + r.imponibile, 0));
    const iva = r2(riepilogo.reduce((s, r) => s + r.imposta, 0));
    const bollo = n(g.DatiBollo?.ImportoBollo);
    const totale = g.ImportoTotaleDocumento != null && g.ImportoTotaleDocumento !== '' ? n(g.ImportoTotaleDocumento) : r2(imponibile + iva + bollo);
    const scadenze = asArray(b.DatiPagamento).flatMap((p) => asArray(p.DettaglioPagamento)).map((d) => ({
      data: d.DataScadenzaPagamento || g.Data, importo: n(d.ImportoPagamento), modalita: d.ModalitaPagamento || '', iban: d.IBAN || '',
    }));
    return {
      fornitore: denominazione(ced.Anagrafica) || 'Fornitore sconosciuto',
      fornitore_piva: ced.IdFiscaleIVA?.IdCodice || '', fornitore_cf: ced.CodiceFiscale || '',
      cliente_piva: ces.IdFiscaleIVA?.IdCodice || '', cliente_cf: ces.CodiceFiscale || '',
      tipo_documento: g.TipoDocumento || 'TD01', numero: String(g.Numero || ''), data: g.Data || '',
      imponibile, iva, totale, valuta: g.Divisa || 'EUR',
      causale: asArray(g.Causale).join(' '), righe, riepilogo, scadenze,
    };
  });
}

const impronta = (xml, indice = 0) => crypto.createHash('sha256').update(xml).update(String(indice)).digest('hex');

module.exports = { estraiDaP7m, testoXml, interpreta, impronta };
