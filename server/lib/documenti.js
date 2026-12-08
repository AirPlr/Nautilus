// Documenti di vendita: preventivi, proforma, fatture e note di credito.
// Ciclo di vita: bozza (modificabile, senza numero) → emesso (numerato, dati del cliente congelati, scadenze create).
// Una fattura emessa non si modifica: si corregge con una nota di credito (come vuole la normativa).
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { calcolaTotali, serveBollo, calcolaRate, isoDate, IMPORTO_BOLLO, r2, num } = require('./importi');
const { datiFatturazioneMancanti, nomeCliente } = require('./validazione');
const fatturapa = require('./fatturapa');
const easyfatt = require('./easyfatt');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const TIPI = ['preventivo', 'proforma', 'fattura', 'nota_credito'];
const ELETTRONICI = ['fattura', 'nota_credito'];
const CAMPI = ['tipo', 'data', 'cliente_id', 'causale', 'note', 'note_interne', 'condizione_pagamento_id', 'modalita_pagamento', 'split_payment', 'trattativa_id', 'appuntamento_id', 'documento_origine_id', 'sezionale'];
const CAMPI_CLIENTE = ['id', 'tipo', 'ragione_sociale', 'nome', 'cognome', 'partita_iva', 'codice_fiscale', 'codice_destinatario', 'pec', 'indirizzo', 'cap', 'comune', 'provincia', 'nazione', 'email', 'telefono', 'cellulare', 'easyfatt_codice'];

const sezionalePredefinito = (tipo) => {
  const conf = db.getSetting('documenti', {});
  return { fattura: conf.sezionale_fatture, nota_credito: conf.sezionale_note_credito, preventivo: conf.sezionale_preventivi, proforma: conf.sezionale_preventivi }[tipo] || '';
};

function carica(id) {
  const d = db.get('SELECT * FROM documenti WHERE id = ?', id);
  if (!d) return null;
  d.cliente = JSON.parse(d.cliente || '{}');
  d.nyxa_ref = d.nyxa_ref ? JSON.parse(d.nyxa_ref) : null;
  d.righe = db.all('SELECT * FROM documento_righe WHERE documento_id = ? ORDER BY ordine, id', id);
  d.scadenze = db.all('SELECT * FROM scadenze WHERE documento_id = ? ORDER BY data', id);
  d.notifiche = db.all('SELECT * FROM notifiche_sdi WHERE documento_id = ? ORDER BY ricevuta_il', id);
  d.numero_completo = fatturapa.numeroDocumento(d);
  d.cliente_nome = nomeCliente(d.cliente);
  return d;
}

function copiaCliente(clienteId) {
  const c = clienteId ? db.get('SELECT * FROM clienti WHERE id = ?', clienteId) : null;
  if (!c) return {};
  return Object.fromEntries(CAMPI_CLIENTE.map((k) => [k, c[k]]));
}

function normalizzaRighe(righe) {
  return (Array.isArray(righe) ? righe : []).filter((r) => String(r.descrizione || '').trim()).map((r, i) => ({
    ordine: i, articolo_id: r.articolo_id || null, codice: String(r.codice || '').trim(), descrizione: String(r.descrizione).trim(),
    quantita: num(r.quantita, 1), um: String(r.um || '').trim(), prezzo: num(r.prezzo), sconto_perc: num(r.sconto_perc),
    aliquota_perc: num(r.aliquota_perc, 22), natura: num(r.aliquota_perc, 22) > 0 ? '' : String(r.natura || 'N2.2'),
    riferimento_normativo: num(r.aliquota_perc, 22) > 0 ? '' : String(r.riferimento_normativo || ''),
  }));
}

function salvaRigheETotali(id, righe, doc) {
  db.run('DELETE FROM documento_righe WHERE documento_id = ?', id);
  const conf = db.getSetting('documenti', {});
  let bollo = 0;
  if (conf.bollo_automatico !== false && ['fattura', 'nota_credito', 'proforma'].includes(doc.tipo) && serveBollo(righe)) bollo = IMPORTO_BOLLO;
  const tot = calcolaTotali(righe, { splitPayment: !!doc.split_payment, bollo: conf.bollo_addebita_cliente === false ? 0 : bollo });
  for (const r of tot.righe) db.insert('documento_righe', { ...r, documento_id: id });
  db.update('documenti', id, { imponibile: tot.imponibile, iva: tot.iva, totale: tot.totale, da_pagare: tot.da_pagare, bollo, aggiornato_il: new Date().toISOString() });
  return tot;
}

/** Crea una bozza. */
function crea(input, utenteId = null) {
  if (!TIPI.includes(input.tipo)) throw errore(400, 'Tipo di documento non valido');
  return db.tx(() => {
    const id = db.insert('documenti', {
      ...Object.fromEntries(CAMPI.map((k) => [k, input[k]])),
      data: input.data || isoDate(new Date()), sezionale: input.sezionale ?? sezionalePredefinito(input.tipo),
      cliente: JSON.stringify(copiaCliente(input.cliente_id)), split_payment: input.split_payment ? 1 : 0,
      stato_sdi: ELETTRONICI.includes(input.tipo) ? 'da_inviare' : 'non_applicabile', creato_da: utenteId,
      nyxa_ref: input.nyxa_ref ? JSON.stringify(input.nyxa_ref) : undefined,
    }, [...CAMPI, 'cliente', 'stato_sdi', 'creato_da', 'nyxa_ref']);
    salvaRigheETotali(id, normalizzaRighe(input.righe), { ...input, tipo: input.tipo });
    return carica(id);
  });
}

/** Modifica una bozza (o, per i preventivi emessi, solo stato e note). */
function modifica(id, input) {
  const d = carica(id);
  if (!d) throw errore(404, 'Documento non trovato');
  if (d.stato !== 'bozza') {
    const ammessi = d.tipo === 'preventivo' ? ['stato', 'note_interne'] : ['note_interne'];
    const patch = Object.fromEntries(Object.entries(input).filter(([k]) => ammessi.includes(k)));
    if (patch.stato && !['emesso', 'accettato', 'rifiutato'].includes(patch.stato)) throw errore(400, 'Stato non valido');
    db.update('documenti', id, { ...patch, aggiornato_il: new Date().toISOString() });
    return carica(id);
  }
  return db.tx(() => {
    const patch = Object.fromEntries(CAMPI.filter((k) => k !== 'tipo' && input[k] !== undefined).map((k) => [k, input[k]]));
    if (input.cliente_id !== undefined) patch.cliente = JSON.stringify(copiaCliente(input.cliente_id));
    db.update('documenti', id, patch, [...CAMPI, 'cliente']);
    const nuovo = { ...d, ...patch };
    salvaRigheETotali(id, input.righe ? normalizzaRighe(input.righe) : d.righe, nuovo);
    return carica(id);
  });
}

function prossimoNumero(tipo, sezionale, anno) {
  // Le note di credito possono condividere la numerazione delle fatture se hanno lo stesso sezionale: qui restano separate per tipo.
  const r = db.get('SELECT MAX(numero) AS n FROM documenti WHERE tipo = ? AND sezionale = ? AND anno = ?', [tipo, sezionale, anno]);
  return (r?.n || 0) + 1;
}

/** Emette: assegna il numero, congela i dati del cliente, crea le scadenze. */
function emetti(id) {
  return db.tx(() => {
    const d = carica(id);
    if (!d) throw errore(404, 'Documento non trovato');
    if (d.stato !== 'bozza') throw errore(409, 'Il documento è già emesso');
    if (!d.righe.length) throw errore(400, 'Aggiungi almeno una riga');
    const cliente = copiaCliente(d.cliente_id);
    if (!cliente.id) throw errore(400, 'Scegli il cliente');
    if (ELETTRONICI.includes(d.tipo)) {
      const mancanti = datiFatturazioneMancanti(cliente);
      if (mancanti.length) throw errore(400, `Al cliente mancano: ${mancanti.join(', ')}`);
      const az = db.getSetting('azienda', {});
      if (!az.partita_iva || !az.ragione_sociale) throw errore(400, 'Completa i dati della tua azienda in Impostazioni prima di emettere fatture');
      // Le fatture devono avere date non anteriori all'ultima emessa con lo stesso sezionale.
      const ultima = db.get("SELECT MAX(data) AS data FROM documenti WHERE tipo = ? AND sezionale = ? AND anno = ? AND stato <> 'bozza'", [d.tipo, d.sezionale, Number(d.data.slice(0, 4))]);
      if (ultima?.data && ultima.data > d.data) throw errore(400, `La data non può essere precedente all'ultimo documento emesso (${ultima.data})`);
    }
    const anno = Number(d.data.slice(0, 4));
    const numero = prossimoNumero(d.tipo, d.sezionale, anno);
    db.update('documenti', id, { stato: 'emesso', anno, numero, cliente: JSON.stringify(cliente), aggiornato_il: new Date().toISOString() });
    creaScadenze(id);
    if (d.tipo === 'fattura' || d.tipo === 'nota_credito') {
      db.run("UPDATE clienti SET stato = 'cliente', aggiornato_il = datetime('now') WHERE id = ? AND stato IN ('lead','prospect')", d.cliente_id);
    }
    db.insert('attivita', { cliente_id: d.cliente_id, tipo: 'sistema', testo: `Emesso ${etichetta(d.tipo)} n. ${numero}${d.sezionale ? '/' + d.sezionale : ''} — ${d.totale.toFixed(2)} €` });
    return carica(id);
  });
}

function creaScadenze(id) {
  const d = carica(id);
  db.run('DELETE FROM scadenze WHERE documento_id = ? AND pagato_il IS NULL', id);
  if (d.tipo !== 'fattura' || !(d.da_pagare > 0)) return [];
  const cond = d.condizione_pagamento_id ? db.get('SELECT * FROM condizioni_pagamento WHERE id = ?', d.condizione_pagamento_id) : null;
  const rate = calcolaRate(d.data, d.da_pagare, cond ? JSON.parse(cond.rate) : null);
  for (const r of rate) db.insert('scadenze', { direzione: 'entrata', documento_id: id, data: r.data, importo: r.importo, modalita: d.modalita_pagamento || cond?.modalita || 'MP05' });
  return rate;
}

const etichetta = (tipo) => ({ preventivo: 'preventivo', proforma: 'proforma', fattura: 'fattura', nota_credito: 'nota di credito' }[tipo] || tipo);

/** Preventivo/proforma → fattura (bozza); fattura → nota di credito (bozza, stessi importi). */
function converti(id, verso, utenteId) {
  const d = carica(id);
  if (!d) throw errore(404, 'Documento non trovato');
  if (verso === 'fattura' && !['preventivo', 'proforma'].includes(d.tipo)) throw errore(400, 'Si fattura solo da un preventivo o una proforma');
  if (verso === 'nota_credito' && (d.tipo !== 'fattura' || d.stato === 'bozza')) throw errore(400, 'La nota di credito si fa da una fattura emessa');
  const nuovo = crea({
    tipo: verso, cliente_id: d.cliente_id, causale: verso === 'nota_credito' ? `Storno fattura n. ${d.numero_completo} del ${d.data}` : d.causale,
    note: d.note, condizione_pagamento_id: d.condizione_pagamento_id, modalita_pagamento: d.modalita_pagamento, split_payment: d.split_payment,
    trattativa_id: d.trattativa_id, appuntamento_id: d.appuntamento_id, documento_origine_id: d.id, righe: d.righe.filter((r) => !/^Imposta di bollo/.test(r.descrizione)),
  }, utenteId);
  if (d.tipo === 'preventivo') db.update('documenti', d.id, { stato: 'accettato' });
  return nuovo;
}

function elimina(id) {
  const d = db.get('SELECT stato FROM documenti WHERE id = ?', id);
  if (!d) throw errore(404, 'Documento non trovato');
  if (d.stato !== 'bozza') throw errore(409, 'Un documento emesso non si elimina: per una fattura fai una nota di credito');
  db.run('DELETE FROM documenti WHERE id = ?', id);
}

// ── Fattura elettronica ─────────────────────────────────────────────────────────
function xmlFatturaPA(id) {
  const d = carica(id);
  if (!d) throw errore(404, 'Documento non trovato');
  if (d.stato === 'bozza') throw errore(409, 'Emetti il documento prima di generare l\'XML');
  const azienda = db.getSetting('azienda', {});
  const sdi = db.getSetting('sdi', {});
  return db.tx(() => {
    let progressivo = d.sdi_progressivo;
    if (!progressivo) {
      progressivo = Number(sdi.progressivo_invio || 0) + 1;
      db.setSetting('sdi', { ...sdi, progressivo_invio: progressivo });
    }
    const origine = d.documento_origine_id ? carica(d.documento_origine_id) : null;
    const out = fatturapa.genera(d, azienda, {
      progressivo, trasmittente: sdi.trasmittente_cf, rate: d.scadenze.map((s) => ({ data: s.data, importo: s.importo })),
      documentoOrigine: origine && origine.tipo === 'fattura' ? origine : null,
    });
    db.update('documenti', id, { sdi_progressivo: progressivo, sdi_nome_file: out.nomeFile });
    return out;
  });
}

// ── Easyfatt ─────────────────────────────────────────────────────────────────────
/** Scrive un Easyfatt-XML con i documenti indicati (emessi) nella cartella di scambio. → { nomeFile, percorso, xml, documenti } */
function esportaEasyfatt(ids, { scrivi = true } = {}) {
  const docs = ids.map(carica).filter(Boolean);
  if (!docs.length) throw errore(400, 'Nessun documento da esportare');
  const bozze = docs.filter((d) => d.stato === 'bozza');
  if (bozze.length) throw errore(409, 'Emetti i documenti prima di passarli a Easyfatt');
  const conf = db.getSetting('easyfatt', {});
  const azienda = db.getSetting('azienda', {});
  const rate = {}; const nomePagamento = {};
  for (const d of docs) {
    rate[d.id] = d.scadenze.map((s) => ({ data: s.data, importo: s.importo, pagato: !!s.pagato_il }));
    if (d.condizione_pagamento_id) nomePagamento[d.id] = db.get('SELECT nome FROM condizioni_pagamento WHERE id = ?', d.condizione_pagamento_id)?.nome;
  }
  const xml = easyfatt.esportaDocumenti(docs, azienda, { rate, nomePagamento, iban: azienda.iban, codiceDaNautilus: conf.codice_cliente_da_nautilus });
  const nomeFile = easyfatt.nomeFileExport(docs.length === 1 ? `${docs[0].tipo}-${docs[0].numero_completo}` : `${docs.length}-documenti`);
  let percorso = null;
  if (scrivi && conf.cartella_scambio) {
    fs.mkdirSync(conf.cartella_scambio, { recursive: true });
    percorso = path.join(conf.cartella_scambio, nomeFile);
    fs.writeFileSync(percorso, xml, 'utf8');
  }
  const ora = new Date().toISOString();
  db.tx(() => {
    for (const d of docs) {
      db.update('documenti', d.id, { easyfatt_esportato_il: ora, stato_sdi: ELETTRONICI.includes(d.tipo) && d.stato_sdi === 'da_inviare' ? 'esportato' : d.stato_sdi });
      if (d.cliente_id && conf.codice_cliente_da_nautilus !== false) db.run("UPDATE clienti SET easyfatt_codice = ? WHERE id = ? AND easyfatt_codice = ''", [easyfatt.codiceCliente({ id: d.cliente_id }), d.cliente_id]);
    }
  });
  db.log('easyfatt', `Esportati ${docs.length} documenti${percorso ? ' in ' + percorso : ''}`);
  return { nomeFile, percorso, xml, documenti: docs.length };
}

const STATI_SDI = ['da_inviare', 'esportato', 'inviato', 'consegnato', 'mancata_consegna', 'scartato', 'accettato', 'rifiutato', 'decorrenza_termini'];
function impostaStatoSdi(id, stato, identificativo) {
  if (!STATI_SDI.includes(stato)) throw errore(400, 'Stato SdI non valido');
  db.update('documenti', id, { stato_sdi: stato, sdi_identificativo: identificativo || undefined, aggiornato_il: new Date().toISOString() });
  return carica(id);
}

module.exports = { carica, crea, modifica, emetti, converti, elimina, creaScadenze, xmlFatturaPA, esportaEasyfatt, impostaStatoSdi, etichetta, TIPI, STATI_SDI, r2 };
