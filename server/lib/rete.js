// Ricerca nella rete locale: il programma «Nautilus» degli altri PC (cartella client/) trova il server da solo.
// Il client manda in broadcast UDP il messaggio «NAUTILUS-CERCA 1» sulla porta del server + 1 (di default 4781);
// ogni Nautilus aperto alla rete risponde a chi ha chiesto con { servizio, versione, porta, azienda }.
// Si attiva solo quando il server ascolta sulla rete (NAUTILUS_HOST diverso da 127.0.0.1 / localhost):
// un Nautilus usato solo su questo computer resta invisibile. Nessun dato oltre al nome dell'azienda.
const dgram = require('dgram');
const db = require('../db');

const DOMANDA = 'NAUTILUS-CERCA 1';
const locale = (host) => ['127.0.0.1', 'localhost', '::1'].includes(String(host || '').toLowerCase());

/** Risposta alla domanda di ricerca (esportata per i test). */
function risposta(porta, versione) {
  return Buffer.from(JSON.stringify({ servizio: 'nautilus', versione, porta, azienda: db.getSetting('azienda', {}).ragione_sociale || '' }));
}

/**
 * Avvia il risponditore. → il socket (o null se il server è solo locale o la porta è occupata).
 * @param {{ host: string, porta: number, versione: string, portaRicerca?: number }} o
 */
function avviaRicerca({ host, porta, versione, portaRicerca = porta + 1 }) {
  if (locale(host)) return null;
  const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  s.on('message', (msg, da) => {
    if (msg.length > 64 || msg.toString('utf8').trim() !== DOMANDA) return;
    s.send(risposta(porta, versione), da.port, da.address);
  });
  s.on('error', (e) => { db.log('rete', `Ricerca in rete non disponibile (porta UDP ${portaRicerca}: ${e.code || e.message}). I PC si collegano scrivendo l'indirizzo.`, 'avviso'); try { s.close(); } catch { /* già chiuso */ } });
  s.bind(portaRicerca, host === '0.0.0.0' ? undefined : host);
  s.unref();
  return s;
}

module.exports = { avviaRicerca, risposta, DOMANDA };
