// Assistenza: ticket con numero, priorità, tempo di prima risposta (SLA), assegnazione, categorie e storico dei messaggi.
// I ticket nascono qui (telefono, email, a voce) o arrivano da Nyxa (modulo contatti, portale, Suite, bot di assistenza:
// collezione `supportMessages`). Una risposta a un ticket di Nyxa parte da Nyxa, con il suo mittente e il suo flusso
// (partner compresi); una risposta a un ticket nato qui parte dalla posta configurata in Nautilus.
// Le note interne non escono mai.
const db = require('../db');
const email = require('./email');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const STATI = ['nuovo', 'aperto', 'in_attesa', 'risolto', 'chiuso'];
const PRIORITA = ['bassa', 'normale', 'alta', 'urgente'];
const SLA_PREDEFINITE = { urgente: 4, alta: 8, normale: 24, bassa: 72 };

const conf = () => db.getSetting('assistenza', {});
const oreSla = (priorita) => Number((conf().sla_ore || SLA_PREDEFINITE)[priorita] ?? SLA_PREDEFINITE[priorita] ?? 24);
const scadenza = (da, priorita) => new Date(new Date(da).getTime() + oreSla(priorita) * 3600e3).toISOString();
const ora = () => new Date().toISOString();
const prossimoNumero = () => (db.get('SELECT MAX(numero) AS n FROM ticket')?.n || 0) + 1;
const testo = (v, max = 20000) => String(v ?? '').trim().slice(0, max);

// Il cliente si riconosce dall'email (anche quella dei referenti) o, per le aziende, dal nome.
function trovaCliente({ email: em, azienda }) {
  const e = String(em || '').trim().toLowerCase();
  if (e) {
    const c = db.get('SELECT id FROM clienti WHERE lower(email) = ? OR lower(pec) = ?', [e, e]) || db.get('SELECT cliente_id AS id FROM referenti WHERE lower(email) = ?', e);
    if (c) return c.id;
  }
  if (azienda) { const c = db.get("SELECT id FROM clienti WHERE tipo <> 'privato' AND lower(ragione_sociale) = lower(?)", String(azienda).trim()); if (c) return c.id; }
  return null;
}

const SELECT = `SELECT t.*, u.nome AS assegnato_nome,
    CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END AS cliente_nome,
    (SELECT COUNT(*) FROM ticket_messaggi m WHERE m.ticket_id = t.id AND m.tipo IN ('cliente','risposta')) AS messaggi,
    (SELECT m.il FROM ticket_messaggi m WHERE m.ticket_id = t.id ORDER BY m.il DESC, m.id DESC LIMIT 1) AS ultimo_messaggio_il,
    (SELECT m.tipo FROM ticket_messaggi m WHERE m.ticket_id = t.id AND m.tipo IN ('cliente','risposta') ORDER BY m.il DESC, m.id DESC LIMIT 1) AS ultimo_da
  FROM ticket t LEFT JOIN utenti u ON u.id = t.assegnato_a LEFT JOIN clienti c ON c.id = t.cliente_id`;

/** Elenco con filtri: vista (aperti, miei, scaduti, in_attesa, chiusi, tutti), priorità, categoria, cliente, ricerca. */
function elenco(f = {}, utente = null) {
  const where = []; const p = {};
  const vista = f.vista || 'aperti';
  if (vista === 'aperti') where.push("t.stato IN ('nuovo','aperto')");
  else if (vista === 'in_attesa') where.push("t.stato = 'in_attesa'");
  else if (vista === 'chiusi') where.push("t.stato IN ('risolto','chiuso')");
  else if (vista === 'miei') { where.push("t.assegnato_a = @me AND t.stato NOT IN ('risolto','chiuso')"); p.me = utente?.id || 0; }
  else if (vista === 'scaduti') where.push("t.stato IN ('nuovo','aperto') AND t.prima_risposta_il IS NULL AND t.scade_il < @adesso");
  if (vista === 'scaduti') p.adesso = ora();
  if (f.priorita) { where.push('t.priorita = @priorita'); p.priorita = f.priorita; }
  if (f.categoria) { where.push('t.categoria = @categoria'); p.categoria = f.categoria; }
  if (f.cliente_id) { where.push('t.cliente_id = @cliente'); p.cliente = Number(f.cliente_id); }
  if (f.assegnato_a) { where.push('t.assegnato_a = @ass'); p.ass = Number(f.assegnato_a); }
  if (f.q) { where.push("(t.oggetto LIKE @q OR t.nome LIKE @q OR t.email LIKE @q OR t.azienda LIKE @q OR CAST(t.numero AS TEXT) = @qn OR EXISTS (SELECT 1 FROM ticket_messaggi m WHERE m.ticket_id = t.id AND m.testo LIKE @q))"); p.q = `%${f.q}%`; p.qn = String(f.q).replace(/^#/, ''); }
  return db.all(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY t.stato IN ('risolto','chiuso'), CASE t.priorita WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 WHEN 'normale' THEN 2 ELSE 3 END,
      COALESCE(t.prima_risposta_il, t.scade_il), t.creato_il DESC LIMIT ${Math.min(Number(f.limite) || 500, 2000)}`, [p]);
}

/** Contatori per le schede e il cruscotto. */
function contatori(utente = null) {
  const adesso = ora();
  return db.get(`SELECT
      SUM(stato IN ('nuovo','aperto')) AS aperti, SUM(stato = 'nuovo') AS nuovi, SUM(stato = 'in_attesa') AS in_attesa,
      SUM(stato IN ('nuovo','aperto') AND assegnato_a = @me) AS miei,
      SUM(stato IN ('nuovo','aperto') AND prima_risposta_il IS NULL AND scade_il < @adesso) AS scaduti,
      SUM(stato IN ('nuovo','aperto') AND priorita IN ('alta','urgente')) AS prioritari,
      SUM(stato IN ('risolto','chiuso') AND COALESCE(risolto_il, chiuso_il) >= date('now','-30 days')) AS chiusi_30gg
    FROM ticket`, [{ me: utente?.id || 0, adesso }]) || {};
}

/** Tempi medi degli ultimi 30 giorni (ore) e quota di prime risposte entro lo SLA. */
function statistiche() {
  const righe = db.all("SELECT creato_il, prima_risposta_il, scade_il, risolto_il FROM ticket WHERE creato_il >= date('now','-30 days')");
  const ore = (a, b) => (new Date(b) - new Date(a)) / 3600e3;
  const risposte = righe.filter((r) => r.prima_risposta_il);
  const risolti = righe.filter((r) => r.risolto_il);
  const media = (l) => (l.length ? Math.round((l.reduce((t, x) => t + x, 0) / l.length) * 10) / 10 : null);
  return {
    ticket_30gg: righe.length,
    prima_risposta_ore: media(risposte.map((r) => ore(r.creato_il, r.prima_risposta_il))),
    risoluzione_ore: media(risolti.map((r) => ore(r.creato_il, r.risolto_il))),
    entro_sla_perc: risposte.length ? Math.round((risposte.filter((r) => r.prima_risposta_il <= r.scade_il).length / risposte.length) * 100) : null,
  };
}

function carica(id) {
  const t = db.get(`${SELECT} WHERE t.id = ?`, id);
  if (!t) return null;
  t.messaggi = db.all('SELECT * FROM ticket_messaggi WHERE ticket_id = ? ORDER BY il, id', id);
  t.altri = t.cliente_id ? db.all("SELECT id, numero, oggetto, stato, priorita, creato_il FROM ticket WHERE cliente_id = ? AND id <> ? ORDER BY creato_il DESC LIMIT 10", [t.cliente_id, id]) : [];
  t.sla_superato = !t.prima_risposta_il && ['nuovo', 'aperto'].includes(t.stato) && t.scade_il < ora();
  return t;
}

function controlla(input) {
  if (input.stato !== undefined && !STATI.includes(input.stato)) throw errore(400, 'Stato non valido');
  if (input.priorita !== undefined && !PRIORITA.includes(input.priorita)) throw errore(400, 'Priorità non valida');
}

/** Nuovo ticket aperto da Nautilus (telefono, email, di persona). */
/** Oggetto ricavato dal messaggio: la prima frase, tagliata a parola intera. */
function riassunto(m, max = 80) {
  const t = String(m || '').replace(/\s+/g, ' ').trim();
  const frase = t.split(/(?<=[.?!])\s/)[0];
  if (frase.length <= max) return frase;
  const taglio = frase.slice(0, max);
  return `${taglio.slice(0, Math.max(taglio.lastIndexOf(' '), max * 0.6)).replace(/[,;:\s]+$/, '')}…`;
}

function crea(input, utente = null) {
  controlla(input);
  const oggetto = testo(input.oggetto, 200);
  const messaggio = testo(input.messaggio);
  if (!oggetto && !messaggio) throw errore(400, 'Scrivi l\'oggetto o la richiesta');
  let cliente = input.cliente_id ? db.get('SELECT * FROM clienti WHERE id = ?', Number(input.cliente_id)) : null;
  const priorita = input.priorita || 'normale';
  const creato = ora();
  return db.tx(() => {
    const id = db.insert('ticket', {
      numero: prossimoNumero(), oggetto: oggetto || riassunto(messaggio), stato: input.assegnato_a ? 'aperto' : 'nuovo', priorita, categoria: testo(input.categoria, 60),
      canale: ['telefono', 'email', 'di_persona', 'manuale'].includes(input.canale) ? input.canale : 'manuale',
      cliente_id: cliente?.id || null, nome: testo(input.nome, 120) || (cliente ? [cliente.nome, cliente.cognome].join(' ').trim() || cliente.ragione_sociale : ''),
      email: testo(input.email, 200) || cliente?.email || '', azienda: testo(input.azienda, 200) || (cliente && cliente.tipo !== 'privato' ? cliente.ragione_sociale : ''),
      telefono: testo(input.telefono, 40) || cliente?.telefono || cliente?.cellulare || '', assegnato_a: input.assegnato_a ? Number(input.assegnato_a) : null,
      scade_il: scadenza(creato, priorita), creato_il: creato, aggiornato_il: creato,
    });
    if (messaggio) db.insert('ticket_messaggi', { ticket_id: id, tipo: 'cliente', testo: messaggio, autore: 'Richiesta', utente_id: utente?.id || null, il: creato });
    if (cliente) db.insert('attivita', { cliente_id: cliente.id, tipo: 'sistema', testo: `Aperto il ticket #${db.get('SELECT numero FROM ticket WHERE id = ?', id).numero}: ${oggetto || riassunto(messaggio)}`, utente_id: utente?.id || null });
    return carica(id);
  });
}

/** Cambia stato, priorità, categoria, assegnazione, cliente collegato. */
function modifica(id, input, utente = null, fetchImpl) {
  controlla(input);
  const t = db.get('SELECT * FROM ticket WHERE id = ?', id);
  if (!t) throw errore(404, 'Ticket non trovato');
  const patch = { aggiornato_il: ora() };
  const eventi = [];
  if (input.stato && input.stato !== t.stato) {
    patch.stato = input.stato;
    if (input.stato === 'risolto') patch.risolto_il = ora();
    if (input.stato === 'chiuso') { patch.chiuso_il = ora(); if (!t.risolto_il) patch.risolto_il = ora(); }
    if (['nuovo', 'aperto', 'in_attesa'].includes(input.stato)) { patch.risolto_il = null; patch.chiuso_il = null; }
    eventi.push(`Stato: ${t.stato.replace('_', ' ')} → ${input.stato.replace('_', ' ')}`);
  }
  if (input.priorita && input.priorita !== t.priorita) {
    patch.priorita = input.priorita;
    if (!t.prima_risposta_il) patch.scade_il = scadenza(t.creato_il, input.priorita);
    eventi.push(`Priorità: ${t.priorita} → ${input.priorita}`);
  }
  if (input.categoria !== undefined && input.categoria !== t.categoria) { patch.categoria = testo(input.categoria, 60); eventi.push(`Categoria: ${patch.categoria || 'nessuna'}`); }
  if (input.oggetto !== undefined) patch.oggetto = testo(input.oggetto, 200) || t.oggetto;
  if (input.assegnato_a !== undefined) {
    const nuovo = input.assegnato_a ? Number(input.assegnato_a) : null;
    if (nuovo !== t.assegnato_a) {
      patch.assegnato_a = nuovo;
      if (nuovo && t.stato === 'nuovo' && !patch.stato) patch.stato = 'aperto';
      eventi.push(nuovo ? `Assegnato a ${db.get('SELECT nome FROM utenti WHERE id = ?', nuovo)?.nome || 'utente'}` : 'Non più assegnato');
    }
  }
  if (input.cliente_id !== undefined) patch.cliente_id = input.cliente_id ? Number(input.cliente_id) : null;
  db.tx(() => {
    db.update('ticket', id, patch);
    for (const e of eventi) db.insert('ticket_messaggi', { ticket_id: id, tipo: 'sistema', testo: e, autore: utente?.nome || '', utente_id: utente?.id || null });
  });
  // Su Nyxa il messaggio risulta letto appena qualcuno lo prende in carico.
  if (t.nyxa_id && t.nyxa_stato === 'new' && (patch.stato || patch.assegnato_a)) segnaLettoSuNyxa(t, fetchImpl);
  return carica(id);
}

function segnaLettoSuNyxa(t, fetchImpl) {
  require('./nyxa').chiama(`/support/${encodeURIComponent(t.nyxa_id)}`, { method: 'PUT', body: { status: 'read' } }, fetchImpl)
    .then(() => db.update('ticket', t.id, { nyxa_stato: 'read' }))
    .catch((e) => db.log('assistenza', `Ticket #${t.numero}: stato su Nyxa non aggiornato (${e.message})`, 'avviso'));
}

/**
 * Risposta al cliente o nota interna. La risposta parte da Nyxa (ticket di Nyxa) o dalla posta di Nautilus.
 * `stato` facoltativo: dopo la risposta il ticket passa a «in attesa» (del cliente) se non si dice altro.
 */
async function rispondi(id, input, utente = null, fetchImpl) {
  const t = db.get('SELECT * FROM ticket WHERE id = ?', id);
  if (!t) throw errore(404, 'Ticket non trovato');
  const corpo = testo(input.testo, 8000);
  if (!corpo) throw errore(400, 'Scrivi il messaggio');
  const tipo = input.tipo === 'nota' ? 'nota' : input.tipo === 'cliente' ? 'cliente' : 'risposta';
  if (input.stato !== undefined) controlla({ stato: input.stato });
  let inviato = 0;
  if (tipo === 'risposta') {
    const firma = String(conf().firma || '').trim();
    const finale = firma ? `${corpo}\n\n${firma}` : corpo;
    if (t.nyxa_id) {
      await require('./nyxa').chiama(`/support/${encodeURIComponent(t.nyxa_id)}/reply`, { method: 'POST', body: { text: finale } }, fetchImpl);
      db.update('ticket', t.id, { nyxa_stato: 'replied' });
    } else {
      if (!t.email) throw errore(400, 'Il ticket non ha un indirizzo email: registra la risposta come nota o aggiungi l\'email');
      await email.invia({ a: t.email, oggetto: `Re: [Ticket #${t.numero}] ${t.oggetto}`, testo: finale });
    }
    inviato = 1;
  }
  const adesso = ora();
  db.tx(() => {
    db.insert('ticket_messaggi', { ticket_id: t.id, tipo, testo: corpo, autore: tipo === 'cliente' ? (t.nome || 'Cliente') : utente?.nome || '', utente_id: utente?.id || null, inviato, il: adesso });
    const patch = { aggiornato_il: adesso };
    if (tipo === 'risposta') {
      if (!t.prima_risposta_il) patch.prima_risposta_il = adesso;
      patch.stato = input.stato || 'in_attesa';
      if (!t.assegnato_a && utente?.id) patch.assegnato_a = utente.id;
    } else if (tipo === 'cliente' && ['in_attesa', 'risolto'].includes(t.stato)) patch.stato = 'aperto';
    else if (input.stato) patch.stato = input.stato;
    if (patch.stato === 'risolto' && !t.risolto_il) patch.risolto_il = adesso;
    if (patch.stato === 'chiuso') { patch.chiuso_il = adesso; if (!t.risolto_il) patch.risolto_il = adesso; }
    db.update('ticket', t.id, patch);
    if (tipo === 'risposta' && t.cliente_id) {
      db.insert('attivita', { cliente_id: t.cliente_id, tipo: 'email', testo: `Risposta al ticket #${t.numero}: ${corpo.slice(0, 160)}`, utente_id: utente?.id || null });
      db.run("UPDATE clienti SET ultimo_contatto = datetime('now') WHERE id = ?", t.cliente_id);
    }
  });
  return carica(t.id);
}

function elimina(id) {
  if (!db.run('DELETE FROM ticket WHERE id = ?', id).changes) throw errore(404, 'Ticket non trovato');
}

// ── Da Nyxa ───────────────────────────────────────────────────────────────────
// Priorità di partenza: gli avvisi di sicurezza e i problemi di accesso passano davanti.
const CATEGORIA_NYXA = (m) => {
  const t = m.topic || '';
  if (t === 'avviso' || t === 'segnalazione') return ['Avviso di sicurezza', 'alta'];
  if (t === 'account') return ['Account e accesso', 'alta'];
  if (t === 'abbonamento' || t === 'prezzi') return ['Abbonamento', 'normale'];
  if (/partner/.test(m.category || '')) return ['Partner', 'alta'];
  if (m.category === 'pre_iscrizione' || m.category === 'contatti') return ['Commerciale', 'normale'];
  if (m.category === 'bot_primo_livello') return ['Problema tecnico', 'normale'];
  return ['', 'normale'];
};
const CANALE_NYXA = { contatti: 'Modulo contatti', 'pre-iscrizione': 'Sito (pre-iscrizione)', 'assistente-bot': 'Assistente automatico', 'portale-partner': 'Portale partner', 'dashboard-partner': 'Dashboard partner', 'area-personale': 'Area personale' };

/** Scarica da Nyxa i messaggi nuovi o aggiornati e li porta nei ticket. → { nuovi, aggiornati } */
async function daNyxa(fetchImpl) {
  const nx = db.getSetting('nyxa', {});
  const inizio = ora();
  const since = nx.ultimo_ticket ? new Date(new Date(nx.ultimo_ticket).getTime() - 3600e3).toISOString() : null;
  const elenco = await require('./nyxa').chiama(`/support${since ? `?since=${encodeURIComponent(since)}` : ''}`, {}, fetchImpl);
  const esito = { nuovi: 0, aggiornati: 0 };
  db.tx(() => {
    for (const m of Array.isArray(elenco) ? elenco : []) {
      const es = db.get('SELECT * FROM ticket WHERE nyxa_id = ?', String(m.id));
      const risposte = Array.isArray(m.replies) ? m.replies : [];
      if (!es) {
        const [categoria, priorita] = CATEGORIA_NYXA(m);
        const creato = m.createdAt || inizio;
        const id = db.insert('ticket', {
          numero: prossimoNumero(), oggetto: testo(m.subject, 200) || riassunto(m.message), priorita, categoria,
          stato: m.status === 'replied' ? 'in_attesa' : 'nuovo', canale: `Nyxa · ${CANALE_NYXA[m.source] || m.source || 'sito'}`,
          cliente_id: trovaCliente({ email: m.email, azienda: m.company }), nome: testo(m.name, 120), email: testo(m.email, 200), azienda: testo(m.company, 200),
          nyxa_id: String(m.id), nyxa_stato: m.status || 'new', scade_il: scadenza(creato, priorita),
          prima_risposta_il: risposte[0]?.at || null, creato_il: creato, aggiornato_il: m.updatedAt || creato,
        });
        db.insert('ticket_messaggi', { ticket_id: id, tipo: 'cliente', testo: testo(m.message) || '(messaggio vuoto)', autore: m.name || m.email || 'Cliente', il: creato });
        if (m.audience || m.size) db.insert('ticket_messaggi', { ticket_id: id, tipo: 'sistema', testo: [m.audience && `Profilo: ${m.audience}`, m.topic && `Argomento: ${m.topic}`, m.size && `Persone: ${m.size}`].filter(Boolean).join(' · '), il: creato });
        for (const r of risposte) db.insert('ticket_messaggi', { ticket_id: id, tipo: 'risposta', testo: testo(r.text), autore: r.by || 'NYXA Admin', inviato: 1, il: r.at || creato });
        if (m.note) db.insert('ticket_messaggi', { ticket_id: id, tipo: 'nota', testo: testo(m.note), autore: 'Nota da NYXA Admin', il: m.updatedAt || creato });
        esito.nuovi++;
      } else {
        // Risposte date da NYXA Admin dopo l'ultima lettura: si aggiungono allo storico.
        const gia = new Set(db.all("SELECT il FROM ticket_messaggi WHERE ticket_id = ? AND tipo = 'risposta'", es.id).map((x) => x.il));
        const nuove = risposte.filter((r) => r.at && !gia.has(r.at) && !db.get("SELECT 1 FROM ticket_messaggi WHERE ticket_id = ? AND tipo = 'risposta' AND testo = ?", [es.id, testo(r.text)]));
        for (const r of nuove) db.insert('ticket_messaggi', { ticket_id: es.id, tipo: 'risposta', testo: testo(r.text), autore: r.by || 'NYXA Admin', inviato: 1, il: r.at });
        const patch = { nyxa_stato: m.status || es.nyxa_stato };
        if (nuove.length) { patch.aggiornato_il = ora(); if (!es.prima_risposta_il) patch.prima_risposta_il = nuove[0].at; if (['nuovo', 'aperto'].includes(es.stato)) patch.stato = 'in_attesa'; }
        db.update('ticket', es.id, patch);
        if (nuove.length) esito.aggiornati++;
      }
    }
  });
  db.setSetting('nyxa', { ...db.getSetting('nyxa', {}), ultimo_ticket: inizio });
  return esito;
}

module.exports = { elenco, contatori, statistiche, carica, crea, modifica, rispondi, elimina, daNyxa, trovaCliente, STATI, PRIORITA };
