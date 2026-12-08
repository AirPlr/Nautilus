// Controlli sui dati fiscali italiani: partita IVA, codice fiscale, codice destinatario SdI, PEC.
// Restituiscono messaggi in italiano pronti per l'interfaccia.

const pulisci = (s) => String(s || '').replace(/\s+/g, '').toUpperCase();

/** Partita IVA italiana: 11 cifre con cifra di controllo (algoritmo di Luhn modificato). Accetta il prefisso IT. */
function partitaIvaValida(piva) {
  const p = pulisci(piva).replace(/^IT/, '');
  if (!/^\d{11}$/.test(p)) return false;
  let s = 0;
  for (let i = 0; i < 10; i++) {
    let n = Number(p[i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    s += n;
  }
  return (10 - (s % 10)) % 10 === Number(p[10]);
}

const CF_DISPARI = {
  0: 1, 1: 0, 2: 5, 3: 7, 4: 9, 5: 13, 6: 15, 7: 17, 8: 19, 9: 21,
  A: 1, B: 0, C: 5, D: 7, E: 9, F: 13, G: 15, H: 17, I: 19, J: 21, K: 2, L: 4, M: 18, N: 20, O: 11, P: 3, Q: 6, R: 8, S: 12, T: 14, U: 16, V: 10, W: 22, X: 25, Y: 24, Z: 23,
};
const cfPari = (c) => (/\d/.test(c) ? Number(c) : c.charCodeAt(0) - 65);

/** Codice fiscale: 16 caratteri (persone, anche con omocodia) oppure 11 cifre (enti e società, come la partita IVA). */
function codiceFiscaleValido(cf) {
  const c = pulisci(cf);
  if (/^\d{11}$/.test(c)) return partitaIvaValida(c);
  if (!/^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-EHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/.test(c)) return false;
  let s = 0;
  for (let i = 0; i < 15; i++) s += i % 2 === 0 ? CF_DISPARI[c[i]] : cfPari(c[i]);
  return String.fromCharCode(65 + (s % 26)) === c[15];
}

/** Codice destinatario SdI: 7 caratteri per i privati (0000000 = nessuno), 6 per la Pubblica Amministrazione. */
const codiceDestinatarioValido = (cod, tipo = 'azienda') => {
  const c = pulisci(cod);
  return tipo === 'pa' ? /^[A-Z0-9]{6}$/.test(c) : /^[A-Z0-9]{7}$/.test(c);
};

const emailValida = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());

/**
 * Controlla un cliente e restituisce { errori, avvisi }: gli errori bloccano il salvataggio, gli avvisi no
 * (un lead può essere incompleto; per fatturare servono i dati fiscali, e lo dice `datiFatturazione`).
 */
function controllaCliente(c) {
  const errori = {};
  const avvisi = {};
  if (c.tipo === 'privato') {
    if (!String(c.nome || '').trim() && !String(c.cognome || '').trim() && !String(c.ragione_sociale || '').trim()) errori.nome = 'Indica almeno nome o cognome';
  } else if (!String(c.ragione_sociale || '').trim()) errori.ragione_sociale = 'La ragione sociale è obbligatoria';
  if (c.partita_iva && (c.nazione || 'IT') === 'IT' && !partitaIvaValida(c.partita_iva)) errori.partita_iva = 'Partita IVA non valida (controlla le cifre)';
  if (c.codice_fiscale && (c.nazione || 'IT') === 'IT' && !codiceFiscaleValido(c.codice_fiscale)) errori.codice_fiscale = 'Codice fiscale non valido';
  if (c.codice_destinatario && !codiceDestinatarioValido(c.codice_destinatario, c.tipo)) errori.codice_destinatario = c.tipo === 'pa' ? 'Il codice univoco ufficio della PA ha 6 caratteri' : 'Il codice destinatario ha 7 caratteri';
  if (c.pec && !emailValida(c.pec)) errori.pec = 'PEC non valida';
  if (c.email && !emailValida(c.email)) errori.email = 'Email non valida';
  if (c.cap && (c.nazione || 'IT') === 'IT' && !/^\d{5}$/.test(String(c.cap).trim())) errori.cap = 'Il CAP ha 5 cifre';
  if (c.provincia && (c.nazione || 'IT') === 'IT' && !/^[A-Za-z]{2}$/.test(String(c.provincia).trim())) errori.provincia = 'Sigla di 2 lettere (es. MI)';
  if (c.tipo === 'azienda' && !c.partita_iva) avvisi.partita_iva = 'Senza partita IVA non si può fatturare a un\'azienda';
  return { errori, avvisi };
}

/** Cosa manca per emettere una fattura elettronica a questo cliente (vuoto = tutto a posto). */
/**
 * Scompone un indirizzo italiano scritto su una riga, come lo salvano molte piattaforme:
 * «Via Po 4, 20121 Milano (MI)», «Corso Francia 120 - 10143 Torino TO», «Via Toledo 210 80134 Napoli».
 * → { indirizzo, cap, comune, provincia } (campi vuoti se non riconosciuti; indirizzo = testo intero se non c'è un CAP).
 */
function scomponiIndirizzo(testo) {
  const t = String(testo || '').replace(/\s+/g, ' ').trim().replace(/,?\s*(Italia|Italy|IT)$/i, '');
  const m = t.match(/^(.*?)[\s,;-]*\b(\d{5})\b[\s,-]*([^,(\d]+?)\s*(?:\(\s*([A-Za-z]{2})\s*\)|[\s,-]+([A-Za-z]{2}))?\s*$/);
  if (!m || !m[1].trim()) return { indirizzo: t, cap: '', comune: '', provincia: '' };
  return { indirizzo: m[1].replace(/[\s,;-]+$/, '').trim(), cap: m[2], comune: m[3].trim(), provincia: (m[4] || m[5] || '').toUpperCase() };
}

function datiFatturazioneMancanti(c) {
  const mancanti = [];
  if (!c) return ['cliente'];
  if (c.tipo === 'privato') {
    if (!c.codice_fiscale && !c.partita_iva) mancanti.push('codice fiscale');
    if (!(c.nome || c.cognome || c.ragione_sociale)) mancanti.push('nome');
  } else {
    if (!c.ragione_sociale) mancanti.push('ragione sociale');
    if (!c.partita_iva && !c.codice_fiscale) mancanti.push('partita IVA');
  }
  if (!c.indirizzo) mancanti.push('indirizzo');
  if ((c.nazione || 'IT') === 'IT') {
    if (!c.cap) mancanti.push('CAP');
    if (!c.comune) mancanti.push('comune');
  }
  if (c.tipo === 'pa' && !c.codice_destinatario) mancanti.push('codice univoco ufficio');
  return mancanti;
}

/** Normalizza i campi del cliente prima di salvarli. */
function normalizzaCliente(c) {
  const out = { ...c };
  for (const k of ['partita_iva', 'codice_fiscale', 'codice_destinatario', 'provincia', 'nazione']) if (out[k] != null) out[k] = pulisci(out[k]);
  if (out.partita_iva) out.partita_iva = out.partita_iva.replace(/^IT(?=\d{11}$)/, '');
  for (const k of ['email', 'pec']) if (out[k] != null) out[k] = String(out[k]).trim().toLowerCase();
  for (const k of ['ragione_sociale', 'nome', 'cognome', 'indirizzo', 'comune', 'telefono', 'cellulare', 'cap']) if (out[k] != null) out[k] = String(out[k]).trim();
  return out;
}

const nomeCliente = (c) => (c ? (c.tipo === 'privato' && (c.nome || c.cognome) ? `${c.cognome || ''} ${c.nome || ''}`.trim() : c.ragione_sociale || `${c.cognome || ''} ${c.nome || ''}`.trim()) : '');

module.exports = { scomponiIndirizzo, partitaIvaValida, codiceFiscaleValido, codiceDestinatarioValido, emailValida, controllaCliente, datiFatturazioneMancanti, normalizzaCliente, nomeCliente, pulisci };
