// Scadenzario: incassi dai clienti e pagamenti ai fornitori.
import React, { useState } from 'react';
import { Badge, Btn, Caricamento, Scelta, Tabs, Testata, Vuoto, useAzione, useDati } from '../ui.jsx';
import { put } from '../api.js';
import { MODALITA, TIPI_DOC, data, euro, numeroDoc, oggiIso, relativo } from '../formato.js';

export default function Scadenzario() {
  const [dir, setDir] = useState('entrata');
  const [stato, setStato] = useState('aperte');
  const { dati, caricamento, ricarica } = useDati(`/scadenze?direzione=${dir}&stato=${stato}`);
  const [esegui] = useAzione();
  const oggi = oggiIso();
  const paga = async (s, si) => { await esegui(() => put(`/scadenze/${s.id}`, { pagato_il: si ? oggi : '' }), si ? (dir === 'entrata' ? 'Incasso registrato' : 'Pagamento registrato') : undefined); ricarica(); };
  const righe = dati || [];
  const somma = (f) => righe.filter(f).reduce((t, s) => t + s.importo, 0);
  const scaduto = somma((s) => !s.pagato_il && s.data < oggi);
  const settimana = somma((s) => !s.pagato_il && s.data >= oggi && s.data <= new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));

  // raggruppa per mese
  const gruppi = [];
  for (const s of righe) { const m = s.data.slice(0, 7); if (!gruppi.length || gruppi[gruppi.length - 1][0] !== m) gruppi.push([m, []]); gruppi[gruppi.length - 1][1].push(s); }

  return (
    <>
      <Testata titolo="Scadenzario" sotto="Le scadenze nascono dalle condizioni di pagamento delle fatture, emesse e ricevute" />
      <div className="row-wrap mb">
        <Tabs valore={dir} onChange={setDir} voci={[['entrata', 'Da incassare'], ['uscita', 'Da pagare']]} />
        <div className="grow" />
        <Scelta opzioni={[['aperte', 'Aperte'], ['scadute', 'Scadute'], ['pagate', dir === 'entrata' ? 'Incassate' : 'Pagate'], ['tutte', 'Tutte']]} value={stato} onChange={(e) => setStato(e.target.value)} style={{ width: 160 }} />
      </div>
      {stato !== 'pagate' && (
        <div className="grid g3 mb">
          <div className="card kpi"><div className="etich">Totale {stato === 'scadute' ? 'scaduto' : 'aperto'}</div><div className="val">{euro(somma((s) => !s.pagato_il))}</div><div className="sotto">{righe.filter((s) => !s.pagato_il).length} scadenze</div></div>
          <div className={`card kpi ${scaduto > 0 ? 'pericolo' : ''}`}><div className="etich">Già scaduto</div><div className="val">{euro(scaduto)}</div><div className="sotto">{dir === 'entrata' ? 'da sollecitare' : 'da saldare'}</div></div>
          <div className="card kpi"><div className="etich">Prossimi 7 giorni</div><div className="val">{euro(settimana)}</div><div className="sotto">in scadenza</div></div>
        </div>
      )}
      <div className="card">
        {caricamento && !dati ? <Caricamento /> : !righe.length ? <Vuoto icona="scadenze" titolo="Niente qui">{dir === 'entrata' ? 'Nessun incasso in questo stato.' : 'Nessun pagamento in questo stato.'}</Vuoto> : (
          <table className="tabella"><thead><tr><th>Scadenza</th><th>{dir === 'entrata' ? 'Cliente' : 'Fornitore'}</th><th>Documento</th><th>Modalità</th><th className="num">Importo</th><th>Stato</th><th /></tr></thead>
            {gruppi.map(([m, lista]) => (
              <tbody key={m}>
                <tr className="riga-gruppo"><td colSpan={4}>{new Date(`${m}-15`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}</td><td className="num">{euro(lista.reduce((t, s) => t + s.importo, 0))}</td><td colSpan={2} /></tr>
                {lista.map((s) => (
                  <tr key={s.id}>
                    <td className="nowrap">{data(s.data)}{!s.pagato_il && <div className="tiny" style={{ color: s.data < oggi ? 'var(--red)' : 'var(--ink-3)' }}>{relativo(s.data)}</div>}</td>
                    <td>{s.cliente_id ? <a href={`#/clienti/${s.cliente_id}`}>{s.controparte}</a> : s.controparte}</td>
                    <td className="small">{s.documento_id ? <a href={`#/documenti/${s.documento_id}`}>{TIPI_DOC[s.tipo]} {numeroDoc(s)}</a> : `Fattura ${s.numero_ricevuta}`}</td>
                    <td className="small">{MODALITA[s.modalita] || s.modalita}</td>
                    <td className="num"><b>{euro(s.importo)}</b></td>
                    <td>{s.pagato_il ? <Badge c="verde">{dir === 'entrata' ? 'Incassata' : 'Pagata'} {data(s.pagato_il)}</Badge> : s.data < oggi ? <Badge c="rosso">Scaduta</Badge> : <Badge c="blu">Aperta</Badge>}</td>
                    <td className="right">{s.pagato_il ? <Btn sm v="ghost" onClick={() => paga(s, false)}>Annulla</Btn> : <Btn sm icona="ok" onClick={() => paga(s, true)}>{dir === 'entrata' ? 'Incassata' : 'Pagata'}</Btn>}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        )}
      </div>
    </>
  );
}
