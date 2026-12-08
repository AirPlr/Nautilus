// La parte dietro Nyxa: privati e abbonamenti, pagamenti online con incasso automatico delle fatture, cassa,
// solleciti (via Nyxa e registrati), assistenza (ticket da Nyxa e locali, SLA, risposte) e mailing list.
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db, impostaAzienda, pivaValida } = require('./helper');
const { crea } = require('../server/index');

let base, server, srvNyxa, cookie = '';
const chiama = async (metodo, url, body) => {
  const res = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', 'X-Nautilus': '1', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  return { status: res.status, data };
};

const giorni = (n) => new Date(Date.now() + n * 86400e3).toISOString();
const TOKEN = 'nyxa_lla_GESTIONALE';
const visti = [];
const nyxa = {
  subscribers: [
    { id: 'p1', name: 'Mario Rossi', email: 'mario@test.it', fiscalCode: 'RSSMRA80A01H501U', phone: '3331234567', plan: 'completo', billingPeriod: 'monthly', status: 'past_due', payer: true, price: 10.99,
      autoRenew: true, paidUntil: giorni(-4), nextRenewal: null, subscriptionStartedAt: giorni(-60), createdAt: giorni(-60), paymentState: { dueAt: giorni(-4), nextAttemptAt: giorni(2), deleteAt: giorni(11), failures: 1 } },
    { id: 'p2', name: 'Anna Bianchi', email: 'anna@test.it', fiscalCode: '', plan: 'base', billingPeriod: 'monthly', status: 'active', payer: true, price: 5.49,
      autoRenew: true, paidUntil: giorni(10), nextRenewal: { date: giorni(10), amount: 5.49, period: 'monthly' }, subscriptionStartedAt: giorni(-20), createdAt: giorni(-20) },
    { id: 'p3', name: 'Luca Verdi', email: 'luca@test.it', plan: 'totale', billingPeriod: 'annual', status: 'active', payer: true, price: 179.88,
      autoRenew: true, paidUntil: giorni(40), nextRenewal: { date: giorni(40), amount: 179.88, period: 'annual' }, createdAt: giorni(-325) },
    { id: 'g1', name: 'Invitato Gratis', email: 'gratis@test.it', plan: 'completo', status: 'active', payer: false, price: 0, createdAt: giorni(-5) },
  ],
  ledger: [
    { id: 'pay1', provider: 'revolut', reference: 'R-1', kind: 'subscription', amount: 5.49, status: 'paid', createdAt: giorni(-20), paidAt: giorni(-20), subject: { type: 'private', id: 'p2' } },
    { id: 'pay2', provider: 'revolut', reference: 'R-2', kind: 'invoice', invoiceId: 'i1', amount: 292.8, status: 'paid', createdAt: giorni(-1), paidAt: giorni(-1), subject: { type: 'company', id: 'az9' } },
  ],
  support: [
    { id: 's1', name: 'Giulia Neri', email: 'anna@test.it', message: 'Non riesco ad accedere alla Suite', source: 'contatti', category: 'contatti', topic: 'account', status: 'new', createdAt: giorni(-1) },
    { id: 's2', name: 'Paolo', email: 'paolo@test.it', company: 'Studio Omega', message: 'Quanto costa per 40 persone?', source: 'pre-iscrizione', category: 'pre_iscrizione', topic: 'prezzi', status: 'replied', createdAt: giorni(-3), replies: [{ at: giorni(-2), by: 'admin@nyxa.it', text: 'Ecco il listino.' }] },
  ],
  campaigns: [{ id: 'c1', title: 'Novità di dicembre', subject: 'Le novità', body: 'Testo', status: 'draft', updatedAt: giorni(-1) }],
};

test.before(async () => {
  const finto = express();
  finto.use(express.json());
  finto.use((req, res, next) => { visti.push(`${req.method} ${req.originalUrl}`); if (req.get('Authorization') !== `Bearer ${TOKEN}`) return res.status(401).json({ error: 'no' }); next(); });
  finto.get('/api/admin/companies', (req, res) => res.json([{ id: 'az9', name: 'Omega Srl', contactEmail: 'amm@omega.it', billing: { legalName: 'Omega S.r.l.', vat: pivaValida('4444444444'), sdi: 'KRRH6B9', billingAddress: 'Via Po 4, 20121 Milano (MI)' } }]));
  finto.get('/api/admin/companies/az9/invoices', (req, res) => res.json({ invoices: [{ id: 'i1', number: '2026/0011', description: 'Canone annuale', amount: 240, issuedAt: giorni(-40), dueAt: giorni(-10), paidAt: null }] }));
  finto.post('/api/admin/companies/az9/invoices/i1/remind', (req, res) => res.json({ id: 'i1', reminders: [{ at: new Date().toISOString() }] }));
  finto.get('/api/admin/billing/subscribers', (req, res) => res.json({ subscribers: nyxa.subscribers }));
  finto.get('/api/admin/billing/ledger', (req, res) => res.json({ payments: nyxa.ledger }));
  let ultimoSollecito = null;
  finto.post('/api/admin/billing/subscribers/:id/remind', (req, res) => {
    if (ultimoSollecito) return res.status(429).json({ error: 'Sollecito già inviato oggi', code: 'too_soon' });
    ultimoSollecito = new Date().toISOString();
    res.json({ ok: true, lastPaymentReminderAt: ultimoSollecito });
  });
  finto.get('/api/admin/support', (req, res) => res.json(nyxa.support));
  finto.put('/api/admin/support/:id', (req, res) => res.json({ id: req.params.id, ...req.body }));
  finto.post('/api/admin/support/:id/reply', (req, res) => res.json({ id: req.params.id, status: 'replied' }));
  finto.get('/api/admin/mailing/campaigns', (req, res) => res.json({ campaigns: nyxa.campaigns, active: 42 }));
  finto.get('/api/admin/mailing/subscribers', (req, res) => res.json({ stats: { total: 45, active: 42, unsubscribed: 3 }, subscribers: [] }));
  finto.post('/api/admin/mailing/campaigns', (req, res) => res.status(201).json({ id: 'c2', ...req.body, status: 'draft' }));
  finto.post('/api/admin/mailing/campaigns/:id/send', (req, res) => res.json({ started: true, total: 42 }));
  srvNyxa = await new Promise((ok) => { const s = finto.listen(0, '127.0.0.1', () => ok(s)); });
  server = await new Promise((ok) => { const s = crea().listen(0, '127.0.0.1', () => ok(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
  await chiama('POST', '/setup', { username: 'titolare', password: 'password-lunga', nome: 'Lorena Titolare', azienda: 'Nyxa', canali: ['online'] });
  impostaAzienda();
  await chiama('PUT', '/nyxa', { attivo: true, url: `http://127.0.0.1:${srvNyxa.address().port}`, token: TOKEN });
});

test.after(() => { server.close(); srvNyxa.close(); });

test('sincronizzazione: privati paganti con abbonamento, pagamenti, ticket', async () => {
  const s = (await chiama('POST', '/nyxa/sincronizza')).data;
  assert.deepStrictEqual(s.errori, []);
  assert.strictEqual(s.privati.nuovi, 3, 'l\'account gratuito non diventa cliente');
  assert.strictEqual(s.pagamenti.nuovi, 2);
  assert.strictEqual(s.ticket.nuovi, 2);
  const mario = db.get("SELECT * FROM clienti WHERE nyxa_id = 'u:p1'");
  assert.deepStrictEqual([mario.tipo, mario.nome, mario.cognome, mario.codice_fiscale, mario.cellulare], ['privato', 'Mario', 'Rossi', 'RSSMRA80A01H501U', '3331234567']);
  const ab = db.get("SELECT * FROM abbonamenti WHERE nyxa_id = 'p1'");
  assert.ok(ab.stato === 'past_due' && ab.prezzo === 10.99 && ab.chiusura_il);
  // Il secondo giro non duplica nulla.
  const s2 = (await chiama('POST', '/nyxa/sincronizza')).data;
  assert.deepStrictEqual([s2.privati.nuovi, s2.pagamenti.nuovi, s2.ticket.nuovi], [0, 0, 0]);
  assert.ok(visti.some((v) => v.startsWith('GET /api/admin/billing/ledger?since=')), 'dal secondo giro solo i pagamenti recenti');
});

test('fattura pagata online su Nyxa: risulta incassata in Nautilus', async () => {
  const bozza = db.get("SELECT id FROM documenti WHERE nyxa_ref IS NOT NULL");
  // Il pagamento online è già nel registro: la fattura nasce incassata appena emessa.
  const em = await chiama('POST', `/documenti/${bozza.id}/emetti`);
  assert.strictEqual(em.status, 200, JSON.stringify(em.data));
  assert.ok(em.data.scadenze.length && em.data.scadenze.every((x) => x.pagato_il), 'incassata all\'emissione');
  const pag = (await chiama('GET', '/pagamenti-online')).data;
  assert.strictEqual(pag.find((p) => p.nyxa_id === 'pay2').documento_id, bozza.id);
  // La sincronizzazione successiva non la incassa due volte.
  db.setSetting('nyxa', { ...db.getSetting('nyxa'), ultimo_ledger: null });
  const s = (await chiama('POST', '/nyxa/sincronizza')).data;
  assert.strictEqual(s.incassate, 0);
});

test('abbonamenti e cassa: MRR, sospesi, rinnovi previsti', async () => {
  const a = (await chiama('GET', '/abbonamenti')).data;
  assert.strictEqual(a.abbonamenti.length, 3);
  assert.strictEqual(a.kpi.attivi, 2);
  assert.strictEqual(a.kpi.mrr, Math.round((5.49 + 179.88 / 12) * 100) / 100);
  assert.strictEqual(a.kpi.in_sospeso, 1);
  assert.strictEqual((await chiama('GET', '/abbonamenti?stato=sospesi')).data.abbonamenti.length, 1);
  await chiama('PUT', '/cassa/saldo', { importo: '1000,50' });
  const c = (await chiama('GET', '/cassa?settimane=8')).data;
  assert.strictEqual(c.saldo_iniziale.importo, 1000.5);
  assert.strictEqual(c.previsione.length, 8);
  const entrateAbb = c.previsione.reduce((t, w) => t + w.entrate_abbonamenti, 0);
  assert.ok(entrateAbb >= 5.49 * 2 + 179.88 - 0.01, `rinnovi mensili ripetuti e l'annuale: ${entrateAbb}`);
  assert.ok(c.mesi.at(-1).incassato_online >= 0);
  const csv = await chiama('GET', '/pagamenti-online.csv');
  assert.match(csv.data, /Imponibile \(IVA 22%\)/);
  assert.match(csv.data, /;5,49;4,5;0,99;/);
});

test('fattura a richiesta per un pagamento online di un privato', async () => {
  const anna = db.get("SELECT id FROM clienti WHERE nyxa_id = 'u:p2'");
  const pag = db.get("SELECT id FROM pagamenti_online WHERE nyxa_id = 'pay1'");
  const r = await chiama('POST', `/pagamenti-online/${pag.id}/fattura`, {});
  assert.strictEqual(r.status, 201, JSON.stringify(r.data));
  assert.strictEqual(r.data.cliente_id, anna.id);
  assert.strictEqual(r.data.totale, 5.49);
  assert.strictEqual((await chiama('POST', `/pagamenti-online/${pag.id}/fattura`, {})).status, 409, 'una volta sola');
});

test('solleciti: chi deve pagare, sollecito via Nyxa, limite di Nyxa, telefonata registrata', async () => {
  const doc = db.get("SELECT id FROM documenti WHERE nyxa_ref IS NOT NULL");
  db.run("UPDATE scadenze SET pagato_il = NULL, data = date('now','-12 days') WHERE documento_id = ?", doc.id);
  const elenco = (await chiama('GET', '/solleciti')).data;
  assert.strictEqual(elenco.fatture.length, 1);
  assert.ok(elenco.fatture[0].via_nyxa && elenco.fatture[0].giorni_ritardo === 12);
  assert.strictEqual(elenco.abbonamenti.length, 1);
  const r1 = await chiama('POST', '/solleciti', { documento_id: doc.id, nota: 'Grazie' });
  assert.strictEqual(r1.status, 201, JSON.stringify(r1.data));
  assert.ok(visti.includes('POST /api/admin/companies/az9/invoices/i1/remind'));
  const ab = db.get("SELECT id FROM abbonamenti WHERE nyxa_id = 'p1'");
  assert.strictEqual((await chiama('POST', '/solleciti', { abbonamento_id: ab.id })).status, 201);
  const troppo = await chiama('POST', '/solleciti', { abbonamento_id: ab.id });
  assert.strictEqual(troppo.status, 429, 'l\'errore di Nyxa arriva così com\'è');
  assert.match(troppo.data.errore, /già inviato/);
  assert.strictEqual((await chiama('POST', '/solleciti', { abbonamento_id: ab.id, canale: 'telefono', nota: 'Promette di pagare venerdì' })).status, 201);
  const storico = (await chiama('GET', '/solleciti/storico')).data;
  assert.strictEqual(storico.length, 3);
  const mario = (await chiama('GET', `/clienti/${db.get("SELECT id FROM clienti WHERE nyxa_id = 'u:p1'").id}`)).data;
  assert.strictEqual(mario.solleciti.length, 2);
  assert.strictEqual(mario.abbonamenti[0].piano, 'completo');
  // Giro automatico: la soglia dei 7 giorni è passata, quella dei 15 no.
  db.setSetting('solleciti', { automatici: true, giorni: [7, 15] });
  const giro = (await chiama('POST', '/solleciti/giro')).data;
  assert.strictEqual(giro.inviati, 1);
  assert.strictEqual((await chiama('POST', '/solleciti/giro')).data.inviati, 0, 'una volta per soglia');
});

test('assistenza: ticket da Nyxa con priorità e cliente, ticket locale, risposte, SLA', async () => {
  const lista = (await chiama('GET', '/ticket?vista=tutti')).data;
  assert.strictEqual(lista.ticket.length, 2);
  const accesso = lista.ticket.find((t) => t.nyxa_id === 's1');
  assert.strictEqual(accesso.priorita, 'alta', 'i problemi di accesso passano davanti');
  assert.strictEqual(accesso.cliente_id, db.get("SELECT id FROM clienti WHERE nyxa_id = 'u:p2'").id, 'collegato al cliente dall\'email');
  const commerciale = lista.ticket.find((t) => t.nyxa_id === 's2');
  assert.strictEqual(commerciale.stato, 'in_attesa');
  assert.ok(commerciale.prima_risposta_il);
  assert.strictEqual((await chiama('GET', `/ticket/${commerciale.id}`)).data.messaggi.filter((m) => m.tipo === 'risposta').length, 1);

  // Presa in carico: su Nyxa diventa letto.
  const me = (await chiama('GET', '/me')).data;
  const mod = await chiama('PUT', `/ticket/${accesso.id}`, { assegnato_a: me.id, priorita: 'urgente' });
  assert.strictEqual(mod.data.stato, 'aperto');
  assert.ok(mod.data.messaggi.some((m) => m.tipo === 'sistema' && /urgente/.test(m.testo)));
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(visti.includes('PUT /api/admin/support/s1'));
  // Nota interna: non esce. Risposta: parte da Nyxa.
  await chiama('POST', `/ticket/${accesso.id}/messaggi`, { tipo: 'nota', testo: 'Controllare il 2FA' });
  assert.ok(!visti.includes('POST /api/admin/support/s1/reply'));
  const risp = await chiama('POST', `/ticket/${accesso.id}/messaggi`, { testo: 'Abbiamo reimpostato l\'accesso.' });
  assert.strictEqual(risp.status, 201, JSON.stringify(risp.data));
  assert.ok(visti.includes('POST /api/admin/support/s1/reply'));
  assert.strictEqual(risp.data.stato, 'in_attesa');
  assert.ok(risp.data.prima_risposta_il);

  // Ticket aperto da Nautilus (telefonata), scaduto lo SLA.
  const nuovo = await chiama('POST', '/ticket', { oggetto: 'Fattura doppia', messaggio: 'Il cliente dice di aver ricevuto due fatture', priorita: 'bassa', canale: 'telefono', cliente_id: db.get("SELECT id FROM clienti WHERE nyxa_id = 'az9'").id });
  assert.strictEqual(nuovo.status, 201, JSON.stringify(nuovo.data));
  assert.strictEqual(nuovo.data.numero, 3);
  db.run("UPDATE ticket SET scade_il = datetime('now','-1 hour') WHERE id = ?", nuovo.data.id);
  const c = (await chiama('GET', '/ticket?vista=scaduti')).data;
  assert.deepStrictEqual(c.ticket.map((t) => t.id), [nuovo.data.id]);
  assert.strictEqual(c.contatori.scaduti, 1);
  const senzaEmail = await chiama('POST', `/ticket/${nuovo.data.id}/messaggi`, { testo: 'Risposta' });
  assert.strictEqual(senzaEmail.status, 400, 'nessuna posta configurata o email mancante: non si finge l\'invio');
  const chiuso = await chiama('PUT', `/ticket/${nuovo.data.id}`, { stato: 'chiuso' });
  assert.ok(chiuso.data.chiuso_il && chiuso.data.risolto_il);
  assert.strictEqual((await chiama('PUT', `/ticket/${nuovo.data.id}`, { priorita: 'altissima' })).status, 400);
  const cr = (await chiama('GET', '/cruscotto')).data;
  assert.ok(cr.assistenza && cr.abbonamenti.mrr > 0 && cr.solleciti.abbonamenti === 1);
});

test('mailing list: campagne e iscritti da Nyxa', async () => {
  const m = (await chiama('GET', '/mailing')).data;
  assert.strictEqual(m.attivi, 42);
  assert.strictEqual(m.campagne[0].title, 'Novità di dicembre');
  const nuova = await chiama('POST', '/mailing/campagne', { title: 'Gennaio', subject: 'Ciao', body: 'Testo' });
  assert.strictEqual(nuova.status, 201);
  const inv = await chiama('POST', '/mailing/campagne/c1/invia');
  assert.strictEqual(inv.data.total, 42);
});
