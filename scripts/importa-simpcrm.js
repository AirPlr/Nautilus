#!/usr/bin/env node
// Importa i dati del vecchio SimpCRM (file instance/appointments.db) nell'archivio di Nautilus.
// Uso: npm run importa-simpcrm -- percorso/appointments.db
// L'import si può ripetere: posizioni, consulenti e clienti già presenti (stesso nome) non si duplicano.
const fs = require('fs');
const path = require('path');

const file = process.argv[2];
if (!file) {
  console.error('Uso: npm run importa-simpcrm -- percorso/del/file/appointments.db');
  process.exit(1);
}
const percorso = path.resolve(file);
if (!fs.existsSync(percorso)) {
  console.error(`File non trovato: ${percorso}`);
  process.exit(1);
}

try {
  const { importa } = require('../server/lib/importaSimpcrm');
  const esito = importa(percorso);
  console.log('Import completato:');
  for (const [k, v] of Object.entries(esito)) console.log(`  ${k.padEnd(12)} ${v}`);
} catch (e) {
  console.error(`Import non riuscito: ${e.message}`);
  process.exit(1);
}
