// Piccolo costruttore di XML (escape sicuro, niente dipendenze) e lettore basato su fast-xml-parser.
const { XMLParser } = require('fast-xml-parser');

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
  // caratteri di controllo non ammessi in XML 1.0
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

/**
 * Nodo XML: el('Nome', { attr: 'x' }, figli...) — i figli sono stringhe (già XML), numeri/testo via `t()`, array o null (saltati).
 * Gli elementi senza contenuto e senza attributi si omettono: comodo per i campi facoltativi.
 */
function el(name, attrs, ...children) {
  if (attrs == null || typeof attrs !== 'object' || Array.isArray(attrs) || attrs.__xml) { children.unshift(attrs); attrs = {}; }
  const inner = children.flat(Infinity).filter((c) => c != null && c !== '' && c !== false).map((c) => (c && c.__xml ? c.s : esc(c))).join('');
  const a = Object.entries(attrs).filter(([, v]) => v != null && v !== '').map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
  if (!inner && !a) return null;
  return { __xml: true, s: `<${name}${a}>${inner}</${name}>` };
}
/** Come el() ma scrive l'elemento anche se vuoto. */
const elAlways = (name, value) => ({ __xml: true, s: `<${name}>${esc(value)}</${name}>` });
const raw = (s) => ({ __xml: true, s });
const render = (node) => (node ? node.s : '');

const parser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: '@', removeNSPrefix: true, parseTagValue: false, trimValues: true,
  isArray: (name) => ['DettaglioLinee', 'DatiRiepilogo', 'DettaglioPagamento', 'DatiPagamento', 'FatturaElettronicaBody', 'Document', 'Row', 'Payment', 'Errore', 'ListaErrori'].includes(name),
});
const parse = (xml) => parser.parse(xml);
const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

module.exports = { el, elAlways, raw, render, esc, parse, asArray };
