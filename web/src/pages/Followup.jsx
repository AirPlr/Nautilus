// Richiami post-vendita: cosa chiamare oggi, in ritardo e nei prossimi giorni.
import React, { useState } from 'react';
import Icona from '../icone.jsx';
import { Badge, Btn, Campo, Caricamento, Area, Modale, Tabs, Testata, Vuoto, useAzione, useDati } from '../ui.jsx';
import { put } from '../api.js';
import { aggiungiGiorni, data, oggiIso, relativo } from '../formato.js';

export default function Followup() {
  const [tab, setTab] = useState('scaduti');
  const oggi = oggiIso();
  const fino = { scaduti: oggi, settimana: aggiungiGiorni(oggi, 7), mese: aggiungiGiorni(oggi, 31), tutti: '' }[tab];
  const { dati, caricamento, ricarica } = useDati(tab === 'fatti' ? '/followup?stato=fatto' : `/followup${fino ? `?fino=${fino}` : ''}`);
  const [esito, setEsito] = useState(null);
  const [esegui] = useAzione();
  const salta = async (f) => { await esegui(() => put(`/followup/${f.id}`, { stato: 'saltato' })); ricarica(); };
  const rimanda = async (f, giorni) => { await esegui(() => put(`/followup/${f.id}`, { data_prevista: aggiungiGiorni(oggi, giorni) }), `Rimandato a ${data(aggiungiGiorni(oggi, giorni))}`); ricarica(); };

  return (
    <>
      <Testata titolo="Richiami post-vendita" sotto="Dopo ogni vendita Nautilus pianifica i richiami: benvenuto, soddisfazione, controlli trimestrali e fine garanzia." />
      <div className="mb"><Tabs valore={tab} onChange={setTab} voci={[['scaduti', 'Da fare oggi'], ['settimana', 'Prossimi 7 giorni'], ['mese', 'Prossimi 30 giorni'], ['tutti', 'Tutti in programma'], ['fatti', 'Fatti']]} /></div>
      <div className="card">
        {caricamento && !dati ? <Caricamento /> : !dati?.length ? <Vuoto icona="ok" titolo={tab === 'scaduti' ? 'Tutto in pari' : 'Niente qui'}>{tab === 'scaduti' ? 'Nessun richiamo da fare oggi.' : 'Nessun richiamo nel periodo.'}</Vuoto> : (
          <table className="tabella"><thead><tr><th>Quando</th><th>Cliente</th><th>Richiamo</th><th>Vendita</th><th /></tr></thead><tbody>
            {dati.map((f) => (
              <tr key={f.id}>
                <td className="nowrap">{data(f.data_prevista)}<div className="tiny" style={{ color: f.stato === 'da_fare' && f.data_prevista < oggi ? 'var(--red)' : 'var(--ink-3)' }}>{f.stato === 'da_fare' ? relativo(f.data_prevista) : `fatto ${relativo(f.chiuso_il)}`}</div></td>
                <td><a href={`#/clienti/${f.cliente_id}`}><b>{f.cliente_nome}</b></a><div className="small">{(f.cellulare || f.telefono) ? <a href={`tel:${f.cellulare || f.telefono}`}><Icona n="telefono" s={13} /> {f.cellulare || f.telefono}</a> : <span className="faint">nessun telefono</span>}</div></td>
                <td><Badge c="grigio" nodot>{f.numero}/14</Badge> {f.descrizione}{f.note && <div className="tiny muted">{f.note}</div>}</td>
                <td className="small muted">{f.tipologia} del {data(f.data_vendita)}</td>
                <td className="right nowrap">{f.stato === 'da_fare' && <>
                  <Btn sm v="primario" icona="ok" onClick={() => setEsito(f)}>Fatto</Btn>{' '}
                  <Btn sm onClick={() => rimanda(f, 7)} title="Rimanda di una settimana">+7 gg</Btn>{' '}
                  <Btn sm v="ghost" onClick={() => salta(f)}>Salta</Btn>
                </>}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
      {esito && <Esito f={esito} onChiudi={() => setEsito(null)} onFatto={() => { setEsito(null); ricarica(); }} />}
    </>
  );
}

function Esito({ f, onChiudi, onFatto }) {
  const [note, setNote] = useState('');
  const [esegui, occupato] = useAzione();
  const salva = async () => { await esegui(() => put(`/followup/${f.id}`, { stato: 'fatto', note }), 'Richiamo registrato nel diario del cliente'); onFatto(); };
  return (
    <Modale titolo={`Richiamo a ${f.cliente_nome}`} onChiudi={onChiudi} onInvia={salva} piede={<><Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato}>Segna come fatto</button></>}>
      <p className="muted" style={{ marginTop: 0 }}>{f.descrizione}</p>
      <Campo label="Com'è andata? (facoltativo)"><Area rows={3} value={note} onChange={(e) => setNote(e.target.value)} autoFocus placeholder="Soddisfatto, chiede i filtri di ricambio…" /></Campo>
    </Modale>
  );
}
