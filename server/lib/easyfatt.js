// Collegamento con Danea Easyfatt tramite il formato di scambio ufficiale «Easyfatt-XML» (EasyfattDocuments).
//
// Verso Easyfatt: Nautilus scrive un file .DefXml nella cartella di scambio; in Easyfatt si importa da
//   Strumenti → Importa → Documenti da file Easyfatt-XML (fatture, note di credito, preventivi, con il cliente).
//   Easyfatt crea o aggiorna l'anagrafica del cliente, registra il documento e da lì lo invia allo SdI.
// Da Easyfatt: si leggono i file Easyfatt-XML esportati (documenti e relativi clienti) e i CSV/Excel delle anagrafiche
//   esportati da Anagrafiche → Clienti → Esporta, per allineare la rubrica di Nautilus.
//
// Nota: i nomi dei campi seguono le specifiche Easyfatt-XML pubblicate da Danea. Il primo import in Easyfatt
// va provato su un archivio di prova (vedi docs/easyfatt.md).
const { el, elAlways, raw, render, parse, asArray } = require('./xml');
const { calcolaTotali, r2 } = require('./importi');
const { nomeCliente } = require('./validazione');

const TIPO_EASYFATT = { fattura: 'I', nota_credito: 'N', preventivo: 'Q', proforma: 'P' };
const TIPO_DA_EASYFATT = { I: 'fattura', N: 'nota_credito', Q: 'preventivo', P: 'proforma', C: 'ordine', D: 'ddt' };
const MODALITA_EASYFATT = { MP01: 'Contanti', MP02: 'Assegno', MP05: 'Bonifico', MP08: 'Carta di pagamento', MP12: 'RIBA', MP19: 'SEPA Direct Debit' };

const f2 = (n) => r2(n).toFixed(2);
const bool = (b) => (b ? 'true' : 'false');

const codiceCliente = (c, opts = {}) => c.easyfatt_codice || (opts.codiceDaNautilus !== false && c.id ? `NAU${String(c.id).padStart(5, '0')}` : '');

function classeIva(r) {
  const perc = Number(r.aliquota_perc);
  if (perc > 0) return { codice: String(perc), classe: 'Imponibile', descrizione: `Aliquota ${perc}%` };
  const natura = r.natura || 'N2.2';
  const classe = /^N4/.test(natura) ? 'Esente' : /^N3/.test(natura) ? 'Non imponibile' : /^N1/.test(natura) ? 'Escluso' : /^N6/.test(natura) ? 'Non imponibile' : 'Fuori campo IVA';
  return { codice: natura, classe, descrizione: r.riferimento_normativo || natura };
}

function documentoXml(d, opts) {
  const c = d.cliente || {};
  const tot = calcolaTotali(d.righe, { splitPayment: !!d.split_payment, bollo: d.bollo });
  const rate = opts.rate?.[d.id] || [];
  return el('Document',
    elAlways('DocumentType', TIPO_EASYFATT[d.tipo] || 'I'),
    elAlways('Date', d.data),
    d.numero != null ? elAlways('Number', String(d.numero)) : null,
    d.sezionale ? el('Numbering', `/${d.sezionale}`) : null,
    el('CustomerCode', codiceCliente({ ...c, id: d.cliente_id }, opts)),
    elAlways('CustomerName', nomeCliente(c)),
    el('CustomerAddress', c.indirizzo), el('CustomerPostcode', c.cap), el('CustomerCity', c.comune),
    el('CustomerProvince', c.provincia), el('CustomerCountry', c.nazione && c.nazione !== 'IT' ? c.nazione : 'Italia'),
    el('CustomerFiscalCode', c.codice_fiscale), el('CustomerVatCode', c.partita_iva),
    el('CustomerTel', c.telefono), el('CustomerCellPhone', c.cellulare), el('CustomerEmail', c.email),
    el('CustomerPec', c.pec), el('CustomerEInvoiceDestCode', c.codice_destinatario),
    elAlways('PricesIncludeVat', 'false'),
    elAlways('TotalWithoutTax', f2(tot.imponibile)), elAlways('VatAmount', f2(tot.iva)), elAlways('Total', f2(d.totale ?? tot.totale)),
    d.split_payment ? elAlways('SplitPayment', 'true') : null,
    d.bollo > 0 ? el('StampDuty', f2(d.bollo)) : null,
    el('PaymentName', opts.nomePagamento?.[d.id] || MODALITA_EASYFATT[d.modalita_pagamento] || ''),
    opts.iban ? el('PaymentBank', opts.iban) : null,
    rate.length ? el('Payments', rate.map((p) => el('Payment', elAlways('Advance', 'false'), elAlways('Date', p.data), elAlways('Amount', f2(p.importo)), elAlways('Paid', bool(p.pagato))))) : null,
    el('InternalComment', [d.note_interne, `Nautilus #${d.id}`].filter(Boolean).join(' — ')),
    el('Notes', d.note),
    d.causale ? el('CustomField1', d.causale) : null,
    el('Rows', tot.righe.map((r) => {
      const iva = classeIva(r);
      return el('Row',
        el('Code', r.codice), elAlways('Description', r.descrizione), elAlways('Qty', String(Number(r.quantita ?? 1))),
        el('Um', r.um), elAlways('Price', String(Number(r.prezzo))),
        Number(r.sconto_perc) ? el('Discounts', `${Number(r.sconto_perc)}%`) : null,
        el('VatCode', { Perc: String(Number(r.aliquota_perc)), Class: iva.classe, Description: iva.descrizione }, iva.codice),
        elAlways('Total', f2(r.totale)), elAlways('Stock', 'false'));
    })));
}

/**
 * File Easyfatt-XML con uno o più documenti.
 * @param documenti [{ id, tipo, data, numero, sezionale, cliente_id, cliente:{...}, righe:[...], ... }]
 * @param azienda impostazioni dell'emittente
 * @param opts { rate: { [docId]: [{data, importo, pagato}] }, nomePagamento: { [docId]: '...' }, iban, codiceDaNautilus }
 */
function esportaDocumenti(documenti, azienda = {}, opts = {}) {
  const company = el('Company',
    el('Name', azienda.ragione_sociale), el('Address', azienda.indirizzo), el('Postcode', azienda.cap), el('City', azienda.comune),
    el('Province', azienda.provincia), el('Country', 'Italia'), el('FiscalCode', azienda.codice_fiscale), el('VatCode', azienda.partita_iva),
    el('Tel', azienda.telefono), el('Email', azienda.email));
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + render(el('EasyfattDocuments', { AppVersion: '2', Creator: 'Nautilus CRM', CreatorUrl: '' },
    company ? raw(render(company)) : null,
    raw(render(el('Documents', documenti.map((d) => documentoXml(d, opts)))))));
}

/** Nome file per l'export: nautilus_YYYYMMDD-HHMMSS_<descrizione>.DefXml */
const nomeFileExport = (descr, quando = new Date()) => {
  const p = (x) => String(x).padStart(2, '0');
  const stamp = `${quando.getFullYear()}${p(quando.getMonth() + 1)}${p(quando.getDate())}-${p(quando.getHours())}${p(quando.getMinutes())}${p(quando.getSeconds())}`;
  return `nautilus_${stamp}_${String(descr).replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 40)}.DefXml`;
};

// ── Lettura da Easyfatt ────────────────────────────────────────────────────────

const txt = (v) => (v == null ? '' : typeof v === 'object' ? String(v['#text'] ?? '') : String(v)).trim();
// "1.234,50" (formato italiano) oppure "1234.50"
const num = (v) => {
  let s = txt(v);
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return s === '' || Number.isNaN(Number(s)) ? 0 : Number(s);
};

function clienteDaDocumento(d) {
  const vat = txt(d.CustomerVatCode);
  const nazione = txt(d.CustomerCountry);
  return {
    easyfatt_codice: txt(d.CustomerCode),
    tipo: vat ? 'azienda' : 'privato',
    ragione_sociale: txt(d.CustomerName),
    partita_iva: vat, codice_fiscale: txt(d.CustomerFiscalCode),
    indirizzo: txt(d.CustomerAddress), cap: txt(d.CustomerPostcode), comune: txt(d.CustomerCity), provincia: txt(d.CustomerProvince),
    nazione: !nazione || /^ital/i.test(nazione) ? 'IT' : nazione.slice(0, 2).toUpperCase(),
    telefono: txt(d.CustomerTel), cellulare: txt(d.CustomerCellPhone), email: txt(d.CustomerEmail),
    pec: txt(d.CustomerPec), codice_destinatario: txt(d.CustomerEInvoiceDestCode),
  };
}

/** Legge un file Easyfatt-XML → { documenti:[{ tipo, numero, sezionale, data, totale, cliente, righe }] } */
function leggiDocumenti(xml) {
  const root = parse(xml).EasyfattDocuments;
  if (!root) throw new Error('Il file non è un Easyfatt-XML (manca EasyfattDocuments)');
  const documenti = asArray(root.Documents?.Document).map((d) => ({
    tipo: TIPO_DA_EASYFATT[txt(d.DocumentType)] || txt(d.DocumentType) || 'fattura',
    numero: txt(d.Number), sezionale: txt(d.Numbering).replace(/^\//, ''), data: txt(d.Date),
    imponibile: num(d.TotalWithoutTax), iva: num(d.VatAmount), totale: num(d.Total),
    cliente: clienteDaDocumento(d),
    righe: asArray(d.Rows?.Row).map((r) => ({
      codice: txt(r.Code), descrizione: txt(r.Description), quantita: num(r.Qty) || 1, um: txt(r.Um), prezzo: num(r.Price),
      aliquota_perc: num(r.VatCode?.['@Perc'] ?? r.VatCode), totale: num(r.Total),
    })),
  }));
  return { documenti };
}

// ── CSV delle anagrafiche esportate da Easyfatt (separatore ; o tab, intestazioni in italiano) ──
const COLONNE = [
  ['easyfatt_codice', /^cod(\.|ice)?( cliente)?$/i],
  ['ragione_sociale', /^(denominazione|ragione sociale|cliente|nome e cognome|nominativo)$/i],
  ['indirizzo', /^indirizzo$/i], ['cap', /^c\.?a\.?p\.?$/i], ['comune', /^(citt[aà]|comune|localit[aà])$/i],
  ['provincia', /^prov(\.|incia)?$/i], ['nazione', /^(nazione|paese)$/i],
  ['partita_iva', /^(partita iva|p\.? ?iva|p\.iva)$/i], ['codice_fiscale', /^(codice fiscale|cod\.? ?fiscale|c\.?f\.?)$/i],
  ['telefono', /^(tel\.?|telefono)$/i], ['cellulare', /^(cell\.?|cellulare)$/i], ['email', /^(e-?mail|email)$/i],
  ['pec', /^(pec|e-?mail pec|indirizzo pec)$/i], ['codice_destinatario', /^(cod\.? ?destinatario.*|codice destinatario.*|codice sdi|cod\. sdi)$/i],
  ['note', /^note$/i], ['referente', /^referente$/i],
];

function righeCsv(testo) {
  const t = testo.replace(/^﻿/, '');
  const primaRiga = t.split(/\r?\n/)[0];
  const sep = primaRiga.includes('\t') ? '\t' : (primaRiga.split(';').length >= primaRiga.split(',').length ? ';' : ',');
  const out = [];
  let riga = [], campo = '', virgolette = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (virgolette) {
      if (ch === '"' && t[i + 1] === '"') { campo += '"'; i++; } else if (ch === '"') virgolette = false; else campo += ch;
    } else if (ch === '"') virgolette = true;
    else if (ch === sep) { riga.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; riga.push(campo); out.push(riga); riga = []; campo = ''; }
    else campo += ch;
  }
  if (campo || riga.length) { riga.push(campo); out.push(riga); }
  return out.filter((r) => r.some((c) => c.trim() !== ''));
}

/** CSV delle anagrafiche → [clienti] con i campi di Nautilus. Le colonne si riconoscono dal nome. */
function leggiAnagraficheCsv(testo) {
  const [intest, ...righe] = righeCsv(testo);
  if (!intest) return [];
  const mappa = intest.map((h) => (COLONNE.find(([, re]) => re.test(h.trim())) || [null])[0]);
  if (!mappa.includes('ragione_sociale')) throw new Error('Nel file manca la colonna con il nome del cliente (Denominazione)');
  return righe.map((r) => {
    const c = {};
    mappa.forEach((k, i) => { if (k && r[i] != null) c[k] = r[i].trim(); });
    c.tipo = c.partita_iva ? 'azienda' : 'privato';
    if (c.nazione) c.nazione = /^ital/i.test(c.nazione) || !c.nazione ? 'IT' : c.nazione.slice(0, 2).toUpperCase();
    return c;
  }).filter((c) => c.ragione_sociale);
}

/** Anagrafiche in Easyfatt-XML: un documento-contenitore non serve, Easyfatt importa i clienti dai CSV. */
function esportaAnagraficheCsv(clienti) {
  const cols = ['Cod.', 'Denominazione', 'Indirizzo', 'Cap', 'Città', 'Prov.', 'Nazione', 'Partita Iva', 'Codice fiscale', 'Tel.', 'Cell', 'e-mail', 'Pec', 'Cod. destinatario Fatt. elettr.', 'Note'];
  const q = (v) => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const righe = clienti.map((c) => [codiceCliente(c), nomeCliente(c), c.indirizzo, c.cap, c.comune, c.provincia, c.nazione === 'IT' ? 'Italia' : c.nazione, c.partita_iva, c.codice_fiscale, c.telefono, c.cellulare, c.email, c.pec, c.codice_destinatario, c.note].map(q).join(';'));
  return '﻿' + [cols.join(';'), ...righe].join('\r\n') + '\r\n';
}

module.exports = { esportaDocumenti, leggiDocumenti, leggiAnagraficheCsv, esportaAnagraficheCsv, nomeFileExport, codiceCliente, TIPO_EASYFATT };
