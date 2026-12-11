// Avvio di Nautilus: server locale (di default solo su questo computer, 127.0.0.1:4780) che serve l'interfaccia
// e le API, più i controlli periodici (Sibill, connettore Nyxa, banca, solleciti).
const path = require('path');
const fs = require('fs');
const express = require('express');
const db = require('./db');

function crea() {
  db.open();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);

  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'" });
    next();
  });
  // I caricamenti di file (in base64) hanno un limite più alto, impostato sulla rotta.
  const json = express.json({ limit: '5mb' });
  app.use('/api', (req, res, next) => (['/ricezione/carica', '/import/simpcrm'].includes(req.path) || /^\/piattaforma\/.+\/import(\/preview)?$/.test(req.path) ? next() : json(req, res, next)));
  // Protezione CSRF: ogni richiesta che modifica deve arrivare dall'interfaccia (intestazione dedicata + JSON).
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.get('X-Nautilus') !== '1') return res.status(403).json({ errore: 'Richiesta non ammessa' });
    next();
  });
  app.use('/api', require('./routes/api'));
  app.use('/api', (req, res) => res.status(404).json({ errore: 'Indirizzo API sconosciuto' }));
  // eslint-disable-next-line no-unused-vars
  app.use('/api', (err, req, res, next) => {
    const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
    if (status >= 500) { console.error(err); db.log('errore', `${req.method} ${req.path}: ${err.message}`, 'errore'); }
    res.status(status).json({ errore: status >= 500 && !err.status ? 'Errore interno: riprova o guarda il registro' : err.message, campi: err.campi, doppioni: err.doppioni });
  });

  const web = path.join(__dirname, '..', 'web', 'dist');
  if (fs.existsSync(web)) {
    app.use(express.static(web, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(web, 'index.html')));
  } else {
    app.get('/', (req, res) => res.type('text').send('Interfaccia non compilata: esegui «npm run build».'));
  }
  return app;
}

// Controlli periodici: ogni minuto si guarda se è ora di sentire Sibill, sincronizzare Nyxa o leggere la banca.
function avviaControlli() {
  const ultimo = { sibill: 0, nyxa: 0, banca: 0 };
  const giro = async () => {
    const ora = Date.now();
    // Sibill: stati SdI delle fatture inviate e fatture ricevute. A parte, così un errore di Sibill non ferma il resto.
    try {
      const sb = db.getSetting('sibill', {});
      if (sb.attivo && sb.sync_automatico_minuti > 0 && ora - ultimo.sibill >= sb.sync_automatico_minuti * 60e3) { ultimo.sibill = ora; await require('./lib/sibill').sincronizza(); }
    } catch (e) { db.log('sibill', e.message, 'avviso'); }
    try {
      const nx = db.getSetting('nyxa', {});
      if (nx.attivo && nx.sync_automatico_minuti > 0 && ora - ultimo.nyxa >= nx.sync_automatico_minuti * 60e3) { ultimo.nyxa = ora; await require('./lib/nyxa').sincronizza(); }
    } catch (e) { db.log('controlli', e.message, 'avviso'); }
    // Bonifici dalla banca (Revolut Business): a parte, così un errore della banca non ferma il resto.
    try {
      const rv = db.getSetting('revolut', {});
      if (rv.attivo && rv.sync_automatico_minuti > 0 && ora - ultimo.banca >= rv.sync_automatico_minuti * 60e3) { ultimo.banca = ora; await require('./lib/banca').sincronizza(); }
    } catch (e) { db.log('banca', e.message, 'avviso'); }
    // Solleciti automatici: una volta al giorno, dalle 9 (se accesi in Impostazioni → Solleciti).
    try {
      const so = db.getSetting('solleciti', {});
      const adesso = new Date();
      if (so.automatici && adesso.getHours() >= 9 && String(so.ultimo_giro || '').slice(0, 10) !== adesso.toISOString().slice(0, 10)) await require('./lib/solleciti').giroAutomatico();
    } catch (e) { db.log('solleciti', e.message, 'avviso'); }
  };
  return setInterval(giro, 60e3).unref();
}

function apriBrowser(url) {
  const { spawn } = require('child_process');
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref(); } catch { /* nessun browser: si apre a mano */ }
}

if (require.main === module) {
  const HOST = process.env.NAUTILUS_HOST || '127.0.0.1';
  const PORT = Number(process.env.NAUTILUS_PORT) || 4780;
  const app = crea();
  app.listen(PORT, HOST, () => {
    const url = `http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`;
    console.log(`Nautilus è attivo su ${url}  (dati in ${db.DB_FILE})`);
    if (process.env.NAUTILUS_APRI_BROWSER !== '0') apriBrowser(url);
    // Aperto alla rete: gli altri PC lo trovano da soli con il programma Nautilus (server/lib/rete.js).
    if (require('./lib/rete').avviaRicerca({ host: HOST, porta: PORT, versione: require('../package.json').version })) console.log(`Ricerca in rete attiva: i PC dell'ufficio trovano Nautilus da soli (UDP ${PORT + 1})`);
  });
  avviaControlli();
}

module.exports = { crea };
