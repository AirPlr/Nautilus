// Collegamento con Sibill (Sibill Integration API v1.1, https://docs.sibill.com): Sibill è l'intermediario verso lo SdI.
//
// Fatture emesse: Nautilus genera l'XML FatturaPA (lib/fatturapa.js) e lo manda a
//   POST /api/v1/companies/{company_id}/documents/invoice?issue=true   (Content-Type: application/xml)
// Sibill assegna nome file e progressivo d'invio, firma e trasmette allo SdI; il numero resta quello di Nautilus.
// Con «emetti subito» spento la fattura arriva in Sibill come bozza (DRAFT) e la si invia dalla WebApp di Sibill.
// Lo stato SdI si rilegge con GET /documents/{id} (campo status: DRAFT, CREATED, PENDING_ISSUE, SENT, DELIVERED,
// NOT_DELIVERED, DISCARDED, REFUSED). Una fattura scartata occupa il numero: per rimandarla la si elimina in Sibill
// (DELETE /documents/{id}) e si rifà il POST con lo stesso numero.
// Fatture ricevute: GET /documents?filter[direction__eq]=RECEIVED (a pagine, con cursore), poi per ognuna
//   GET /documents/{id}/invoice → xml_url (link firmato e temporaneo) → XML FatturaPA, importato come quelli caricati a mano.
//
// Accesso: un token per azienda (Sibill → Impostazioni → Integrazioni → Connettori) che non scade, più il company_id.
//   Authorization: Bearer <token>; serve uno User-Agent proprio, altrimenti il firewall di Sibill risponde 403 (codice 1010).
// Limite: 10 richieste al secondo. I webhook di Sibill non servono: Nautilus gira in ufficio e rilegge lui gli stati.
const db = require('../db');
const { cifra, decifra } = require('./segreti');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const BASI = { production: 'https://integration.sibill.com', development: 'https://integration.dev.sibill.com' };
const USER_AGENT = 'Nautilus-CRM/1.0';
const ELETTRONICI = ['fattura', 'nota_credito'];

// Stato Sibill → stato SdI di Nautilus. «esportato» = la fattura è in Sibill ma non è ancora partita (bozza).
const STATO_DA_SIBILL = {
  DRAFT: 'esportato', PENDING_ISSUE: 'esportato', CREATED: 'inviato', SENT: 'inviato',
  DELIVERED: 'consegnato', NOT_DELIVERED: 'mancata_consegna', DISCARDED: 'scartato', REFUSED: 'rifiutato',
};
// Stati in cui l'esito può ancora cambiare e conviene rileggerlo.
const DA_RILEGGERE = ['esportato', 'inviato'];

const config = () => {
  const c = db.getSetting('sibill', {});
  return { ...c, token: c.token ? decifra(c.token) : '' };
};
const pubblica = () => {
  const c = db.getSetting('sibill', {});
  return { ...c, token: undefined, token_impostato: !!c.token };
};

function salvaConfig(input = {}) {
  const next = { ...db.getSetting('sibill', {}) };
  for (const k of ['attivo', 'ambiente', 'company_id', 'emetti_subito', 'sync_automatico_minuti', 'importa_ricevute', 'ricevute_dal']) if (input[k] !== undefined) next[k] = input[k];
  if (next.ambiente && !BASI[next.ambiente]) throw errore(400, 'Ambiente non valido: production o development');
  if (next.company_id) next.company_id = String(next.company_id).trim();
  if (next.ricevute_dal && !/^\d{4}-\d{2}-\d{2}$/.test(next.ricevute_dal)) throw errore(400, 'Data di partenza delle fatture ricevute non valida (AAAA-MM-GG)');
  if (input.token) next.token = cifra(String(input.token).trim().replace(/^Bearer\s+/i, ''));
  // Cambiando ambiente o azienda i riferimenti salvati non valgono più per le letture incrementali.
  if ((input.ambiente && input.ambiente !== db.getSetting('sibill', {}).ambiente) || (input.company_id && input.company_id !== db.getSetting('sibill', {}).company_id)) delete next.ultima_sincronizzazione;
  db.setSetting('sibill', next);
  return pubblica();
}

/** Messaggio leggibile da una risposta di errore di Sibill ({ errors: [{ code, title, detail, source }] }). */
function messaggioErrore(data, status) {
  const errs = Array.isArray(data?.errors) ? data.errors : [];
  const testo = errs.map((e) => [e.title, e.detail, e.source?.pointer ? `(${e.source.pointer})` : ''].filter(Boolean).join(': ')).filter(Boolean).join('; ');
  if (status === 401) return 'Token di Sibill non valido o revocato: generane uno nuovo in Sibill → Impostazioni → Integrazioni → Connettori';
  if (status === 403 && errs.some((e) => e.code === 'invoicing_not_enabled')) return 'In Sibill non è attivo il modulo di fatturazione per questa azienda';
  if (status === 403) return `Sibill ha rifiutato la richiesta (permessi del token o azienda sbagliata)${testo ? `: ${testo}` : ''}`;
  if (status === 404) return `Sibill: non trovato${testo ? ` — ${testo}` : ' (controlla il company ID)'}`;
  if (status === 429) return 'Sibill: troppe richieste in poco tempo, riprova fra qualche secondo';
  return `Sibill: ${testo || `errore ${status}`}`;
}

/**
 * Chiamata all'API. `corpo` stringa = XML (application/xml), oggetto = JSON. Ritorna il JSON della risposta (o null).
 * Con 429 aspetta un momento e riprova una volta.
 */
async function chiama(percorso, { method = 'GET', query, corpo, fetchImpl = globalThis.fetch } = {}) {
  const c = config();
  if (!c.token || !c.company_id) throw errore(400, 'Inserisci token e company ID di Sibill in Impostazioni → Sibill');
  const base = BASI[c.ambiente || 'production'];
  const qs = query ? new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== '')).toString() : '';
  const url = `${base}/api/v1${percorso.replace('{company}', encodeURIComponent(c.company_id))}${qs ? `?${qs}` : ''}`;
  const headers = { Authorization: `Bearer ${c.token}`, Accept: 'application/json', 'User-Agent': USER_AGENT };
  let body;
  if (typeof corpo === 'string') { headers['Content-Type'] = 'application/xml'; body = corpo; }
  else if (corpo) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(corpo); }
  for (let tentativo = 0; ; tentativo++) {
    let res;
    try {
      res = await fetchImpl(url, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(60000) });
    } catch (e) {
      throw errore(502, `Sibill non raggiungibile da questo computer (${e?.cause?.code || e.name || e.message})`);
    }
    if (res.status === 429 && tentativo === 0) { await new Promise((r) => setTimeout(r, 1500)); continue; }
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) throw Object.assign(errore(502, messaggioErrore(data, res.status)), { statusSibill: res.status });
    return data;
  }
}

/** Prova token e company ID: legge le aziende raggiungibili e controlla che quella indicata ci sia. */
async function prova(fetchImpl) {
  const c = config();
  const r = await chiama('/companies', { fetchImpl });
  const aziende = Array.isArray(r?.data) ? r.data : [];
  const az = aziende.find((a) => a.id === c.company_id);
  if (aziende.length && !az) throw errore(400, `Il company ID non corrisponde alle aziende di questo token (${aziende.map((a) => `${a.name || a.company_name || ''} ${a.id}`.trim()).join(', ')})`);
  return { ok: true, azienda: az?.name || az?.company_name || az?.company_identity?.name || null, ambiente: c.ambiente || 'production' };
}

// ── Fatture emesse ───────────────────────────────────────────────────────────────

/** Fatture e note di credito emesse ancora da mandare a Sibill. */
const daInviare = () => db.all(`SELECT id FROM documenti WHERE stato = 'emesso' AND tipo IN ('fattura','nota_credito')
  AND sibill_id IS NULL AND stato_sdi IN ('da_inviare','scartato') ORDER BY anno, numero`).map((r) => r.id);

/**
 * Manda le fatture a Sibill (e, con «emetti subito», allo SdI). Le scartate già in Sibill vengono prima eliminate lì
 * per liberare il numero. → { inviate, errori: [{ id, numero, errore }] }
 */
async function inviaDocumenti(ids, fetchImpl) {
  const documenti = require('./documenti');
  const c = config();
  if (!c.attivo) throw errore(400, 'Il collegamento con Sibill è spento: accendilo in Impostazioni → Sibill');
  const esito = { inviate: 0, errori: [] };
  for (const id of ids) {
    const d = documenti.carica(id);
    if (!d) { esito.errori.push({ id, errore: 'Documento non trovato' }); continue; }
    const etichetta = `${documenti.etichetta(d.tipo)} ${d.numero_completo}`;
    try {
      if (!ELETTRONICI.includes(d.tipo)) throw errore(400, 'Allo SdI vanno solo fatture e note di credito');
      if (d.stato === 'bozza') throw errore(409, 'Emetti il documento prima di mandarlo a Sibill');
      if (d.sibill_id) {
        if (d.stato_sdi !== 'scartato') throw errore(409, 'La fattura è già in Sibill');
        // Scartata: si elimina in Sibill per liberare il numero, poi si rimanda corretta.
        try { await chiama(`/companies/{company}/documents/${encodeURIComponent(d.sibill_id)}`, { method: 'DELETE', fetchImpl }); } catch (e) { if (e.statusSibill !== 404) throw e; }
        db.update('documenti', id, { sibill_id: null, sibill_stato: null });
      }
      const { xml } = documenti.xmlFatturaPA(id);
      const r = await chiama('/companies/{company}/documents/invoice', { method: 'POST', query: { issue: c.emetti_subito !== false }, corpo: xml, fetchImpl });
      const doc = Array.isArray(r?.data) ? r.data[0] : r?.data;
      if (!doc?.id) throw errore(502, 'Sibill non ha restituito l\'identificativo della fattura');
      const stato = STATO_DA_SIBILL[doc.status] || (c.emetti_subito !== false ? 'inviato' : 'esportato');
      db.update('documenti', id, { sibill_id: doc.id, sibill_stato: doc.status || null, sibill_inviato_il: new Date().toISOString(), stato_sdi: stato, sdi_nome_file: doc.file_name || undefined, aggiornato_il: new Date().toISOString() });
      db.insert('attivita', { cliente_id: d.cliente_id, tipo: 'sistema', testo: `${etichetta[0].toUpperCase()}${etichetta.slice(1)} mandata a Sibill${c.emetti_subito !== false ? ' per l\'invio allo SdI' : ' come bozza'}` });
      esito.inviate++;
    } catch (e) {
      esito.errori.push({ id, numero: d.numero_completo, errore: e.message });
    }
  }
  if (esito.inviate) db.log('sibill', `${esito.inviate} fatture mandate a Sibill${esito.errori.length ? `, ${esito.errori.length} con errori` : ''}`);
  for (const e of esito.errori) db.log('sibill', `Fattura ${e.numero || e.id}: ${e.errore}`, 'avviso');
  return esito;
}

/** Applica a un documento di Nautilus lo stato letto da Sibill. → true se è cambiato. */
function applicaStato(docId, doc) {
  const d = db.get('SELECT stato_sdi, sibill_stato FROM documenti WHERE id = ?', docId);
  if (!d) return false;
  const stato = STATO_DA_SIBILL[doc.status];
  if (d.sibill_stato === doc.status && (!stato || d.stato_sdi === stato)) return false;
  db.update('documenti', docId, { sibill_stato: doc.status || null, stato_sdi: stato || undefined, sdi_nome_file: doc.file_name || undefined, aggiornato_il: new Date().toISOString() });
  if (stato === 'scartato') {
    const x = db.get('SELECT cliente_id, tipo, numero, sezionale FROM documenti WHERE id = ?', docId);
    db.insert('attivita', { cliente_id: x.cliente_id, tipo: 'sistema', testo: `Lo SdI ha scartato la fattura n. ${x.numero}${x.sezionale ? '/' + x.sezionale : ''}: correggi e rimandala a Sibill` });
  }
  return true;
}

/** Rilegge da Sibill lo stato delle fatture non ancora concluse. → { lette, aggiornate } */
async function aggiornaStati(fetchImpl) {
  const aperte = db.all(`SELECT id, sibill_id FROM documenti WHERE sibill_id IS NOT NULL AND stato_sdi IN (${DA_RILEGGERE.map(() => '?').join(',')})
    ORDER BY sibill_inviato_il LIMIT 200`, DA_RILEGGERE);
  const esito = { lette: 0, aggiornate: 0 };
  for (const d of aperte) {
    try {
      const r = await chiama(`/companies/{company}/documents/${encodeURIComponent(d.sibill_id)}`, { fetchImpl });
      esito.lette++;
      if (r?.data && applicaStato(d.id, r.data)) esito.aggiornate++;
    } catch (e) {
      if (e.statusSibill === 404) { db.update('documenti', d.id, { sibill_id: null, sibill_stato: null, stato_sdi: 'da_inviare' }); db.log('sibill', `La fattura ${d.id} non c'è più in Sibill: torna da inviare`, 'avviso'); continue; }
      throw e;
    }
  }
  return esito;
}

/** Aggiorna subito lo stato di una fattura. */
async function aggiornaDocumento(id, fetchImpl) {
  const d = db.get('SELECT id, sibill_id FROM documenti WHERE id = ?', id);
  if (!d) throw errore(404, 'Documento non trovato');
  if (!d.sibill_id) throw errore(409, 'La fattura non è ancora stata mandata a Sibill');
  const r = await chiama(`/companies/{company}/documents/${encodeURIComponent(d.sibill_id)}`, { fetchImpl });
  if (r?.data) applicaStato(d.id, r.data);
  return require('./documenti').carica(id);
}

// ── Fatture ricevute ─────────────────────────────────────────────────────────────

/** Scarica e importa le fatture ricevute nuove. → { lette, importate, doppioni, saltate, errori } */
async function importaRicevute(fetchImpl) {
  const c = config();
  const ricezione = require('./ricezione');
  const dal = c.ricevute_dal || `${new Date().getFullYear()}-01-01`;
  const esito = { lette: 0, importate: 0, doppioni: 0, saltate: 0, errori: 0 };
  const viste = new Set(db.getSetting('sibill_ricevute_viste', []));
  let cursor = null;
  for (let pagina = 0; pagina < 100; pagina++) {
    const r = await chiama('/companies/{company}/documents', { query: { 'filter[direction__eq]': 'RECEIVED', page_size: 100, cursor }, fetchImpl });
    const elenco = Array.isArray(r?.data) ? r.data : [];
    for (const doc of elenco) {
      esito.lette++;
      if (!doc.is_e_invoice || (doc.creation_date && doc.creation_date < dal)) continue;
      if (viste.has(doc.id) || db.get('SELECT 1 FROM fatture_ricevute WHERE sibill_id = ?', doc.id)) continue;
      try {
        const inv = await chiama(`/companies/{company}/documents/${encodeURIComponent(doc.id)}/invoice`, { fetchImpl });
        const xmlUrl = inv?.data?.xml_url;
        if (!xmlUrl) { esito.saltate++; continue; }
        const res = await fetchImpl(xmlUrl, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(60000) });
        if (!res.ok) throw new Error(`XML non scaricabile (${res.status})`);
        const buf = Buffer.from(await res.arrayBuffer());
        const nome = doc.file_name || `sibill_${doc.id}.xml`;
        const out = ricezione.importaFile(buf, nome, 'sibill');
        for (const o of out) {
          if (o.esito === 'importato') { esito.importate++; if (o.id) db.update('fatture_ricevute', o.id, { sibill_id: doc.id }); }
          else if (o.esito === 'doppione') esito.doppioni++;
          else if (o.esito === 'errore' || o.esito === 'sconosciuto') { esito.errori++; db.log('sibill', `Fattura ricevuta ${doc.number || doc.id}: ${o.messaggio}`, 'avviso'); }
          else esito.saltate++;
        }
        // Già presente (doppione) o saltata: si segna lo stesso, così non si riscarica ogni volta.
        if (!out.some((o) => o.esito === 'importato') && !out.some((o) => o.esito === 'errore')) segnaVista(doc.id, buf, nome);
      } catch (e) {
        esito.errori++;
        db.log('sibill', `Fattura ricevuta ${doc.number || doc.id}: ${e.message}`, 'avviso');
      }
    }
    cursor = r?.page?.cursor;
    if (!cursor || !elenco.length) break;
  }
  return esito;
}

// Una fattura già importata in altro modo (es. caricata a mano) si collega al documento Sibill dall'impronta.
function segnaVista(sibillId, buf, nome) {
  try {
    const ricevuta = require('./fatturaRicevuta');
    const imp = ricevuta.impronta(ricevuta.testoXml(buf, nome), 0);
    db.run('UPDATE fatture_ricevute SET sibill_id = ? WHERE impronta = ? AND sibill_id IS NULL', [sibillId, imp]);
  } catch { /* non è una fattura leggibile: niente da collegare */ }
  const visti = new Set(db.getSetting('sibill_ricevute_viste', []));
  visti.add(sibillId);
  db.setSetting('sibill_ricevute_viste', [...visti].slice(-5000));
}

/** Giro completo: stati delle fatture emesse e fatture ricevute. */
async function sincronizza(fetchImpl) {
  const c = config();
  if (!c.attivo) throw errore(400, 'Il collegamento con Sibill è spento: accendilo in Impostazioni → Sibill');
  const esito = { stati: await aggiornaStati(fetchImpl), ricevute: null };
  if (c.importa_ricevute !== false) esito.ricevute = await importaRicevute(fetchImpl);
  db.setSetting('sibill', { ...db.getSetting('sibill', {}), ultima_sincronizzazione: new Date().toISOString() });
  const parti = [];
  if (esito.stati.aggiornate) parti.push(`${esito.stati.aggiornate} stati SdI aggiornati`);
  if (esito.ricevute?.importate) parti.push(`${esito.ricevute.importate} fatture ricevute importate`);
  if (parti.length) db.log('sibill', parti.join(', '));
  return esito;
}

module.exports = { config, pubblica, salvaConfig, chiama, prova, daInviare, inviaDocumenti, aggiornaStati, aggiornaDocumento, importaRicevute, sincronizza, applicaStato, STATO_DA_SIBILL, BASI };
