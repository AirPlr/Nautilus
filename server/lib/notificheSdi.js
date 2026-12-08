// Ricevute e notifiche dello SdI (RC, NS, MC, NE, DT, AT): si riconoscono dal nome del file
// (IT01234567890_00001_RC_001.xml) o dalla radice dell'XML, e aggiornano lo stato SdI della fattura.
const { parse, asArray } = require('./xml');

const TIPI = {
  RC: { stato: 'consegnato', etichetta: 'Ricevuta di consegna' },
  NS: { stato: 'scartato', etichetta: 'Notifica di scarto' },
  MC: { stato: 'mancata_consegna', etichetta: 'Mancata consegna (disponibile nel cassetto fiscale)' },
  NE: { stato: null, etichetta: 'Notifica di esito (PA)' },
  DT: { stato: 'decorrenza_termini', etichetta: 'Decorrenza termini (PA)' },
  AT: { stato: 'mancata_consegna', etichetta: 'Attestazione di trasmissione con impossibilità di recapito' },
};
const RADICI = { RicevutaConsegna: 'RC', NotificaScarto: 'NS', NotificaMancataConsegna: 'MC', NotificaEsito: 'NE', NotificaDecorrenzaTermini: 'DT', AttestazioneTrasmissioneFattura: 'AT' };

const tipoDaNome = (nome) => { const m = /_(RC|NS|MC|NE|DT|AT)_\d+\.xml$/i.exec(nome || ''); return m ? m[1].toUpperCase() : null; };
const eNotifica = (nome, xml) => !!tipoDaNome(nome) || Object.keys(RADICI).some((r) => new RegExp(`<([\\w-]+:)?${r}[\\s>]`).test(xml || ''));

/** → { tipo, stato, etichetta, nomeFileFattura, identificativo, data, messaggio } */
function interpreta(nome, xml) {
  const doc = parse(xml);
  const radice = Object.keys(doc).find((k) => RADICI[k]);
  const tipo = tipoDaNome(nome) || (radice && RADICI[radice]);
  if (!tipo) throw new Error('Non è una notifica dello SdI');
  const n = doc[radice] || {};
  let stato = TIPI[tipo].stato;
  let messaggio = TIPI[tipo].etichetta;
  if (tipo === 'NS') {
    const errori = asArray(n.ListaErrori).flatMap((l) => asArray(l.Errore));
    if (errori.length) messaggio += ': ' + errori.map((e) => `${e.Codice} ${e.Descrizione}`).join('; ');
  }
  if (tipo === 'NE') {
    const esito = n.EsitoCommittente?.Esito;
    stato = esito === 'EC01' ? 'accettato' : esito === 'EC02' ? 'rifiutato' : null;
    messaggio += esito === 'EC01' ? ': accettata' : esito === 'EC02' ? `: rifiutata${n.EsitoCommittente?.Descrizione ? ' — ' + n.EsitoCommittente.Descrizione : ''}` : '';
  }
  return {
    tipo, stato, etichetta: TIPI[tipo].etichetta, messaggio,
    nomeFileFattura: n.NomeFile || '', identificativo: String(n.IdentificativoSdI || ''),
    data: n.DataOraConsegna || n.DataOraRicezione || '',
  };
}

module.exports = { interpreta, eNotifica, tipoDaNome, TIPI };
