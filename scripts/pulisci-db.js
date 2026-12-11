#!/usr/bin/env node
// Pulizia del database di Nautilus (installazione senza Docker). Chiudi Nautilus prima di lanciarlo.
//
//   node scripts/pulisci-db.js            toglie i resti di Danea Easyfatt (colonne, impostazioni, stato «In Easyfatt»),
//                                         le sessioni scadute e compatta il file. Nessun dato di lavoro viene toccato.
//   node scripts/pulisci-db.js --dati     come sopra e in più cancella i dati di lavoro: clienti, documenti, fatture
//                                         ricevute, scadenze, appuntamenti, ticket, movimenti… Restano utenti,
//                                         impostazioni (collegamenti compresi), consulenti, listino, aliquote e pagamenti.
//   node scripts/pulisci-db.js --tutto    cancella il database: al prossimo avvio Nautilus riparte come appena installato.
//
// Prima di qualunque modifica si salva una copia in dati/backup/. Aggiungi --si per non dover confermare.
// Il database è quello di NAUTILUS_DB / NAUTILUS_DATA se impostati, altrimenti dati/nautilus.db.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.NAUTILUS_DATA || path.join(__dirname, '..', 'dati');
const DB_FILE = process.env.NAUTILUS_DB || path.join(DATA_DIR, 'nautilus.db');
const PORTA = Number(process.env.NAUTILUS_PORT) || 4780;

const args = new Set(process.argv.slice(2));
const modo = args.has('--tutto') ? 'tutto' : args.has('--dati') ? 'dati' : 'easyfatt';
const senzaConferma = args.has('--si');

// Dati di lavoro cancellati con --dati (l'ordine non conta: i vincoli sono sospesi durante la pulizia).
const TABELLE_DATI = ['ticket_messaggi', 'ticket', 'solleciti', 'pagamenti_online', 'movimenti_banca', 'abbonamenti', 'registro', 'provvigioni',
  'notifiche_sdi', 'scadenze', 'fatture_ricevute', 'documento_righe', 'documenti', 'trattative', 'followup', 'appuntamento_consulenti',
  'appuntamenti', 'attivita', 'referenti', 'clienti', 'sessioni'];

const esci = (msg, codice = 1) => { console.log(msg); process.exit(codice); };

async function nautilusAcceso() {
  try {
    await fetch(`http://127.0.0.1:${PORTA}/api/stato`, { signal: AbortSignal.timeout(1500) });
    return true;
  } catch { return false; }
}

function chiedi(domanda) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((ok) => rl.question(domanda, (r) => { rl.close(); ok(r.trim()); }));
}

function backup() {
  const dir = path.join(path.dirname(DB_FILE), 'backup');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `nautilus-prima-della-pulizia-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  const raw = new DatabaseSync(DB_FILE);
  try { raw.prepare('VACUUM INTO ?').run(file); } finally { raw.close(); }
  return file;
}

async function main() {
  if (!fs.existsSync(DB_FILE)) esci(`Database non trovato: ${DB_FILE}\nNiente da pulire.`, 0);
  if (await nautilusAcceso()) esci(`Nautilus è acceso (porta ${PORTA}): chiudi la sua finestra e rilancia lo script.`);

  const descrizione = {
    easyfatt: 'Tolgo i resti di Danea Easyfatt, le sessioni scadute e compatto il database. I dati di lavoro restano.',
    dati: 'CANCELLO clienti, documenti, fatture ricevute, scadenze, appuntamenti, ticket e movimenti. Restano utenti e impostazioni.',
    tutto: 'CANCELLO TUTTO IL DATABASE: al prossimo avvio Nautilus riparte da zero (nuovo amministratore, nuove impostazioni).',
  }[modo];
  console.log(`Database: ${DB_FILE}\n${descrizione}\nPrima ne salvo una copia.`);
  if (!senzaConferma && modo !== 'easyfatt') {
    if (await chiedi('Scrivi PULISCI per continuare: ') !== 'PULISCI') esci('Annullato: non ho toccato niente.', 0);
  }

  const copia = backup();
  console.log(`Copia salvata in ${copia}`);

  if (modo === 'tutto') {
    for (const f of [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`]) fs.rmSync(f, { force: true });
    esci('Database cancellato. Avvia Nautilus: ti chiederà di creare l\'amministratore come alla prima installazione.', 0);
  }

  // L'apertura applica le migrazioni: la 5 toglie colonne e impostazioni di Easyfatt e sposta «In Easyfatt» su «Inviata».
  process.env.NAUTILUS_DB = DB_FILE;
  const db = require('../server/db');
  db.open();
  const conteggi = {};

  if (modo === 'dati') {
    const esistenti = new Set(db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name));
    db.run('PRAGMA foreign_keys = OFF');
    db.tx(() => {
      for (const t of TABELLE_DATI.filter((x) => esistenti.has(x))) {
        conteggi[t] = db.get(`SELECT COUNT(*) AS n FROM ${t}`).n;
        db.run(`DELETE FROM ${t}`);
      }
      if (esistenti.has('sqlite_sequence')) db.run(`DELETE FROM sqlite_sequence WHERE name IN (${TABELLE_DATI.map(() => '?').join(',')})`, TABELLE_DATI);
      // Contatori e segnalibri delle sincronizzazioni: ripartono da capo con i dati vuoti.
      const azzera = (chiave, campi) => { const v = db.getSetting(chiave); if (v && typeof v === 'object') { for (const k of campi) delete v[k]; db.setSetting(chiave, v); } };
      azzera('sdi', ['progressivo_invio']);
      azzera('sibill', ['ultima_sincronizzazione']);
      azzera('revolut', ['ultima_sincronizzazione']);
      azzera('nyxa', ['ultimo_sync']);
      azzera('solleciti', ['ultimo_giro']);
      db.run("DELETE FROM impostazioni WHERE chiave IN ('sibill_ricevute_viste', 'file_letti')");
    });
    db.run('PRAGMA foreign_keys = ON');
  } else {
    conteggi.sessioni = db.run("DELETE FROM sessioni WHERE scade_il < datetime('now')").changes;
    conteggi.impostazioni = db.run("DELETE FROM impostazioni WHERE chiave IN ('easyfatt', 'file_letti')").changes;
  }

  const fk = db.all('PRAGMA foreign_key_check');
  db.run('VACUUM');
  db.close();

  const righe = Object.entries(conteggi).filter(([, n]) => n > 0).map(([t, n]) => `  ${t}: ${n} ${n === 1 ? "riga tolta" : "righe tolte"}`);
  console.log(['Fatto.', ...(righe.length ? righe : ['  Niente da togliere oltre ai resti di Easyfatt (già sistemati all\'apertura).'])].join('\n'));
  if (fk.length) console.log(`Attenzione: ${fk.length} riferimenti rimasti senza destinazione (controlla il registro).`);
}

main().catch((e) => { console.error(`Errore: ${e.message}\nIl database non è stato cambiato oltre a quanto già scritto sopra; la copia è in dati/backup/.`); process.exit(1); });
