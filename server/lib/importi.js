// Calcoli dei documenti: righe, riepilogo IVA per aliquota/natura, bollo, split payment e rate di pagamento.
// Tutti gli importi si arrotondano al centesimo come richiede la fattura elettronica.

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v, d = 0) => (v === '' || v == null || Number.isNaN(Number(v)) ? d : Number(v));

const SOGLIA_BOLLO = 77.47;
const IMPORTO_BOLLO = 2;
// Nature su cui si applica il bollo (operazioni senza IVA): N1, N2.x, N3.x, N4. Non sul reverse charge (N6) né sull'IVA assolta.
const NATURE_CON_BOLLO = /^N(1|2(\.\d)?|3(\.\d)?|4)$/;

/** Totale di una riga: quantità × prezzo, meno lo sconto in percentuale. */
const totaleRiga = (r) => r2(num(r.quantita, 1) * num(r.prezzo) * (1 - num(r.sconto_perc) / 100));

/**
 * Calcola totali e riepilogo IVA. `righe`: [{ quantita, prezzo, sconto_perc, aliquota_perc, natura, riferimento_normativo }].
 * Opzioni: splitPayment (l'IVA la versa il cliente PA), bollo (importo del bollo da aggiungere al totale, 0 se non c'è).
 */
function calcolaTotali(righe, { splitPayment = false, bollo = 0 } = {}) {
  const gruppi = new Map();
  const righeCalc = righe.map((r) => ({ ...r, totale: totaleRiga(r) }));
  for (const r of righeCalc) {
    const aliquota = num(r.aliquota_perc);
    const natura = aliquota > 0 ? '' : r.natura || 'N2.2';
    const key = `${aliquota}|${natura}`;
    const g = gruppi.get(key) || { aliquota, natura, riferimento_normativo: r.riferimento_normativo || '', imponibile: 0 };
    g.imponibile = r2(g.imponibile + r.totale);
    gruppi.set(key, g);
  }
  const riepilogo = [...gruppi.values()].map((g) => ({ ...g, imposta: r2((g.imponibile * g.aliquota) / 100), esigibilita: g.aliquota > 0 ? (splitPayment ? 'S' : 'I') : '' }));
  const imponibile = r2(riepilogo.reduce((s, g) => s + g.imponibile, 0));
  const iva = r2(riepilogo.reduce((s, g) => s + g.imposta, 0));
  const totale = r2(imponibile + iva + num(bollo));
  const daPagare = r2(splitPayment ? totale - iva : totale);
  return { righe: righeCalc, riepilogo, imponibile, iva, bollo: num(bollo), totale, da_pagare: daPagare };
}

/** Il bollo serve se le operazioni senza IVA (N1–N4) superano 77,47 €. */
function serveBollo(righe) {
  const senzaIva = righe.filter((r) => num(r.aliquota_perc) === 0 && NATURE_CON_BOLLO.test(r.natura || 'N2.2') && !r.bollo);
  return senzaIva.reduce((s, r) => s + totaleRiga(r), 0) > SOGLIA_BOLLO;
}

const isoDate = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const parseDate = (s) => {
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};

/**
 * Rate di pagamento dalla condizione: [{ giorni, fine_mese, perc }] → [{ data, importo }].
 * "Fine mese": si va all'ultimo giorno del mese della data + giorni (convenzione d.f.f.m.).
 * L'ultima rata assorbe i centesimi dell'arrotondamento.
 */
function calcolaRate(dataDocumento, importo, rate) {
  const elenco = Array.isArray(rate) && rate.length ? rate : [{ giorni: 0, fine_mese: false, perc: 100 }];
  const base = parseDate(dataDocumento);
  let assegnato = 0;
  return elenco.map((r, i) => {
    const d = new Date(base);
    d.setDate(d.getDate() + num(r.giorni));
    if (r.fine_mese) { d.setMonth(d.getMonth() + 1, 0); }
    const quota = i === elenco.length - 1 ? r2(importo - assegnato) : r2((importo * num(r.perc, 100)) / 100);
    assegnato = r2(assegnato + quota);
    return { data: isoDate(d), importo: quota };
  });
}

module.exports = { r2, num, totaleRiga, calcolaTotali, serveBollo, calcolaRate, isoDate, parseDate, SOGLIA_BOLLO, IMPORTO_BOLLO };
