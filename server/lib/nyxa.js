// Connettore Nyxa: legge dall'API di NYXA Admin le aziende clienti e le loro fatture, e le porta in Nautilus.
// - Aziende → clienti (riconosciute da nyxa_id, poi P.IVA/CF): si completano solo i campi vuoti.
// - Fatture Nyxa → fatture in bozza in Nautilus (una riga con descrizione e importo), da controllare ed emettere:
//   da lì vanno a Easyfatt e allo SdI. Ogni fattura Nyxa si importa una volta sola (nyxa_ref).
// - Facoltativo: quando in Nautilus una fattura importata risulta incassata, la si segna pagata anche in Nyxa.
// Autenticazione: token di accesso di lunga durata di NYXA Admin (nyxa_lla_…) con i permessi
// companies.view e billing.view (più billing.manage per «segna pagate»). Il token si salva cifrato.
const db = require('../db');
const { cifra, decifra } = require('./segreti');
const documenti = require('./documenti');
const clienti = require('./clienti');
const { r2 } = require('./importi');
const { scomponiIndirizzo } = require('./validazione');

const errore = (status, msg) => Object.assign(new Error(msg), { status });

function config() {
  const c = db.getSetting('nyxa', {});
  return { ...c, token: c.token ? decifra(c.token) : '' };
}
function salvaConfig(input) {
  const att = db.getSetting('nyxa', {});
  const next = { ...att };
  for (const k of ['attivo', 'url', 'importa_aziende', 'importa_fatture', 'segna_pagate', 'aliquota_perc', 'importi_iva_inclusa', 'sync_automatico_minuti']) if (input[k] !== undefined) next[k] = input[k];
  if (next.url) next.url = String(next.url).trim().replace(/\/+$/, '');
  if (input.token) {
    if (!/^nyxa_lla_/.test(input.token)) throw errore(400, 'Il token di Nyxa inizia con «nyxa_lla_»: crealo in NYXA Admin → Profilo → Token di accesso');
    next.token = cifra(input.token.trim());
  }
  db.setSetting('nyxa', next);
  return pubblica();
}
const pubblica = () => { const c = db.getSetting('nyxa', {}); return { ...c, token: undefined, token_impostato: !!c.token }; };

async function chiama(percorso, { method = 'GET', body } = {}, fetchImpl = globalThis.fetch) {
  const c = config();
  if (!c.url || !c.token) throw errore(400, 'Configura indirizzo e token di Nyxa in Impostazioni → Connettore Nyxa');
  const res = await fetchImpl(`${c.url}/api/admin${percorso}`, {
    method, headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = res.status === 401 ? 'Token di Nyxa non valido o scaduto' : res.status === 403 ? `Il token non ha il permesso necessario${data.permission ? ` (${data.permission})` : ''}` : data.error || `Errore ${res.status}`;
    throw errore(502, `Nyxa: ${msg}`);
  }
  return data;
}

/** Prova la connessione: chi è il profilo del token. */
async function prova(fetchImpl) {
  const me = await chiama('/me', {}, fetchImpl);
  return { ok: true, profilo: me.name || me.email || 'profilo Nyxa', permessi: me.permissions || [] };
}

// Dati di fatturazione dell'azienda Nyxa: quelli del contratto partner se ci sono, altrimenti i campi generali.
function clienteDaAzienda(a) {
  const b = a.partnerFlow?.contract?.billing || a.billing || {};
  return {
    nyxa_id: String(a.id), tipo: 'azienda',
    ragione_sociale: b.legalName || a.legalName || a.name || '',
    partita_iva: b.vat || a.vatNumber || a.vat || '', codice_fiscale: b.fiscalCode || a.fiscalCode || '',
    codice_destinatario: b.sdi || a.sdi || '', pec: b.pec || a.pec || '',
    ...scomponiIndirizzo(b.billingAddress || b.seat || a.address || ''),
    email: a.contactEmail || '', telefono: a.contactPhone || '', fonte: 'Nyxa', tag: a.kind === 'school' ? 'nyxa,scuola' : 'nyxa',
  };
}

/** Sincronizza: aziende → clienti, fatture → bozze. → { aziende:{nuove,aggiornate}, fatture:{importate}, pagate, errori } */
async function sincronizza(fetchImpl) {
  const c = config();
  if (!c.attivo) throw errore(400, 'Il connettore Nyxa è spento');
  const esito = { aziende: { lette: 0, nuove: 0, aggiornate: 0 }, fatture: { lette: 0, importate: 0 }, pagate: 0, errori: [] };
  const aziende = (await chiama('/companies', {}, fetchImpl)).filter((a) => !a.isDemo && !a.poolOf);
  esito.aziende.lette = aziende.length;
  if (c.importa_aziende !== false) {
    db.tx(() => {
      for (const a of aziende) {
        const r = clienti.unisciDaFonteEsterna(clienteDaAzienda(a), 'nyxa');
        if (r === 'nuovo') esito.aziende.nuove++; else if (r === 'aggiornato') esito.aziende.aggiornate++;
      }
    });
  }
  if (c.importa_fatture !== false) {
    for (const a of aziende) {
      let elenco;
      try { elenco = (await chiama(`/companies/${encodeURIComponent(a.id)}/invoices`, {}, fetchImpl)).invoices || []; }
      catch (e) { esito.errori.push(`${a.name}: ${e.message}`); continue; }
      const cliente = db.get('SELECT id FROM clienti WHERE nyxa_id = ?', String(a.id));
      for (const inv of elenco) {
        esito.fatture.lette++;
        const ref = JSON.stringify({ companyId: String(a.id), invoiceId: String(inv.id) });
        if (!cliente || db.get('SELECT 1 FROM documenti WHERE nyxa_ref = ?', ref)) continue;
        // L'importo in Nyxa è il totale da incassare: se è IVA inclusa (impostazione) si scorpora.
        const aliquota = c.aliquota_perc ?? 22;
        const prezzo = c.importi_iva_inclusa ? r2(inv.amount / (1 + aliquota / 100)) : Number(inv.amount);
        documenti.crea({
          // La data fiscale è quella di emissione in Nautilus (la numerazione deve restare in ordine di data):
          // la data di Nyxa resta nelle note.
          tipo: 'fattura', cliente_id: cliente.id,
          causale: inv.description || `Servizio Nyxa — fattura Nyxa ${inv.number || ''}`.trim(),
          note_interne: `Da Nyxa: fattura ${inv.number || inv.id}${inv.issuedAt ? ` del ${String(inv.issuedAt).slice(0, 10)}` : ''}`,
          righe: [{ descrizione: inv.description || 'Servizio Nyxa', quantita: 1, prezzo, aliquota_perc: aliquota }],
          nyxa_ref: { companyId: String(a.id), invoiceId: String(inv.id) },
        });
        esito.fatture.importate++;
      }
    }
  }
  if (c.segna_pagate) {
    const pagate = db.all(`SELECT d.id, d.nyxa_ref, MAX(s.pagato_il) AS pagato_il FROM documenti d JOIN scadenze s ON s.documento_id = d.id
      WHERE d.nyxa_ref IS NOT NULL AND d.stato = 'emesso' GROUP BY d.id HAVING SUM(s.pagato_il IS NULL) = 0`);
    const fatte = new Set(db.getSetting('nyxa_pagate', []));
    for (const p of pagate) {
      if (fatte.has(p.id)) continue;
      const ref = JSON.parse(p.nyxa_ref);
      try {
        await chiama(`/companies/${encodeURIComponent(ref.companyId)}/invoices/${encodeURIComponent(ref.invoiceId)}`, { method: 'PUT', body: { paidAt: new Date(p.pagato_il).toISOString() } }, fetchImpl);
        fatte.add(p.id); esito.pagate++;
      } catch (e) { esito.errori.push(`Pagamento fattura #${p.id}: ${e.message}`); }
    }
    db.setSetting('nyxa_pagate', [...fatte]);
  }
  db.setSetting('nyxa', { ...db.getSetting('nyxa', {}), ultimo_sync: new Date().toISOString() });
  db.log('nyxa', `Sincronizzazione: ${esito.aziende.nuove} clienti nuovi, ${esito.aziende.aggiornate} aggiornati, ${esito.fatture.importate} fatture importate, ${esito.pagate} pagamenti inviati${esito.errori.length ? `, ${esito.errori.length} errori` : ''}`, esito.errori.length ? 'avviso' : 'info');
  return esito;
}

module.exports = { config, salvaConfig, pubblica, prova, sincronizza, clienteDaAzienda };
