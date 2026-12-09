// Banca: bonifici in arrivo sul conto Revolut Business e loro abbinamento alle fatture aperte (server/lib/banca.js).
import React, { useState } from 'react';
import { Avviso, Badge, Btn, Caricamento, Tabs, Testata, Vuoto, useApp, useAzione, useDati, vai } from '../ui.jsx';
import { post } from '../api.js';
import { data, dataOra, euro } from '../formato.js';

const STATI = { abbinato: ['Abbinato', 'verde'], da_confermare: ['Da confermare', 'ambra'], da_abbinare: ['Da abbinare', 'grigio'], ignorato: ['Ignorato', 'grigio'] };

export default function Banca() {
  const [vista, setVista] = useState('da_confermare');
  const { dati, caricamento, ricarica } = useDati(`/banca/movimenti?stato=${vista}`);
  const { toast } = useApp();
  const [esegui, occupato] = useAzione();
  if (!dati) return caricamento ? <Caricamento /> : null;
  const c = dati.conta || {};
  const conf = dati.configurato || {};
  const leggi = async () => {
    const e = await esegui(() => post('/banca/sincronizza'));
    toast(e.nuovi ? `${e.nuovi} bonifici nuovi: ${e.abbinati} abbinati da soli, ${e.da_confermare} da confermare` : 'Nessun bonifico nuovo');
    ricarica();
  };
  const azione = async (fn, msg) => { await esegui(fn, msg); ricarica(); };
  return (
    <>
      <Testata titolo="Banca" sotto="Bonifici in arrivo sul conto e fatture che chiudono">
        <Btn icona="impostazioni" onClick={() => vai('/impostazioni/banca')}>Collegamento</Btn>
        <Btn icona="aggiorna" onClick={() => azione(() => post('/banca/riabbina'), 'Abbinamenti ricontrollati')} disabled={occupato}>Ricontrolla</Btn>
        <Btn v="primario" icona="scarica" onClick={leggi} disabled={occupato || !conf.attivo || !conf.chiave_impostata}>Leggi i bonifici</Btn>
      </Testata>
      {!conf.chiave_impostata ? (
        <Avviso>Collega il conto Revolut Business in <a href="#/impostazioni/banca">Impostazioni → Banca</a> con una chiave API in sola lettura.</Avviso>
      ) : !conf.attivo && <Avviso tipo="ambra">Il collegamento con la banca è spento: accendilo in <a href="#/impostazioni/banca">Impostazioni → Banca</a>.</Avviso>}
      <div className="grid g3 mb">
        <div className={`card kpi ${c.da_confermare ? 'attenzione' : ''}`}><div className="etich">Da confermare</div><div className="val">{c.da_confermare || 0}</div><div className="sotto">bonifici con una fattura probabile</div></div>
        <div className="card kpi"><div className="etich">Da abbinare</div><div className="val">{c.da_abbinare || 0}</div><div className="sotto">nessuna fattura aperta torna</div></div>
        <div className="card kpi"><div className="etich">Abbinati</div><div className="val">{c.abbinato || 0}</div><div className="sotto">{conf.ultima_sincronizzazione ? `ultima lettura ${dataOra(conf.ultima_sincronizzazione)}` : 'nessuna lettura ancora'}</div></div>
      </div>
      <div className="row-wrap mb"><Tabs valore={vista} onChange={setVista} voci={[['da_confermare', `Da confermare${c.da_confermare ? ` (${c.da_confermare})` : ''}`], ['da_abbinare', 'Da abbinare'], ['abbinato', 'Abbinati'], ['ignorato', 'Ignorati']]} /></div>
      <div className="card">
        {!dati.movimenti.length ? <Vuoto icona="ok" titolo={vista === 'da_confermare' ? 'Niente da confermare' : 'Nessun movimento'}>{vista === 'da_confermare' ? 'I bonifici letti sono abbinati o non riguardano fatture.' : null}</Vuoto> : (
          <table className="tabella"><thead><tr><th>Data</th><th>Da chi</th><th>Causale</th><th className="num">Importo</th><th>{vista === 'abbinato' ? 'Fattura' : 'Fatture possibili'}</th><th /></tr></thead>
            <tbody>{dati.movimenti.map((m) => (
              <tr key={m.id}>
                <td className="nowrap">{data(m.data)}<div className="tiny"><Badge c={STATI[m.stato][1]}>{STATI[m.stato][0]}</Badge></div></td>
                <td><b>{m.ordinante || '—'}</b></td>
                <td className="small" style={{ maxWidth: 260 }}>{m.causale || <span className="faint">nessuna</span>}<div className="tiny muted">{m.motivo}</div></td>
                <td className="num"><b>{euro(m.importo)}</b>{m.valuta !== 'EUR' && <div className="tiny muted">{m.valuta}</div>}</td>
                <td className="small">
                  {m.stato === 'abbinato' ? (
                    <><a href={`#/documenti/${m.documento_id}`}>Fattura n. {m.numero}{m.sezionale ? '/' + m.sezionale : ''}</a>{m.cliente && <> · {m.cliente}</>}<div className="tiny muted">{m.abbinato_da === 'automatico' ? 'abbinata da sola' : `confermata da ${m.abbinato_da}`}</div></>
                  ) : m.candidati.length ? m.candidati.map((k, i) => (
                    <div key={i} className="row" style={{ gap: 6, marginBottom: 4 }}>
                      <Btn sm icona="ok" onClick={() => azione(() => post(`/banca/movimenti/${m.id}/conferma`, { candidato: i }), 'Fattura incassata')} disabled={occupato}>
                        n. {k.numero} · {euro(k.importo)}{k.tutte ? ' (tutte le rate)' : ''}
                      </Btn>
                      <span className="tiny muted">{k.cliente}{[k.importo_ok && 'importo', k.numero_ok && 'numero', k.nome_ok && 'ordinante'].filter(Boolean).length ? ` — tornano: ${[k.importo_ok && 'importo', k.numero_ok && 'numero', k.nome_ok && 'ordinante'].filter(Boolean).join(', ')}` : ''}</span>
                    </div>
                  )) : <span className="faint">nessuna</span>}
                </td>
                <td className="right nowrap">
                  {m.stato === 'abbinato' && <Btn sm onClick={() => azione(() => post(`/banca/movimenti/${m.id}/annulla`), 'Abbinamento annullato: la fattura torna da incassare')} disabled={occupato}>Annulla</Btn>}
                  {['da_confermare', 'da_abbinare'].includes(m.stato) && <Btn sm onClick={() => azione(() => post(`/banca/movimenti/${m.id}/ignora`), 'Movimento ignorato')} disabled={occupato} title="Non è il pagamento di una fattura (giroconto, rimborso…)">Ignora</Btn>}
                  {m.stato === 'ignorato' && <Btn sm onClick={() => azione(() => post(`/banca/movimenti/${m.id}/ignora`, { ignorato: false }), 'Movimento ripristinato')} disabled={occupato}>Ripristina</Btn>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <p className="small muted mt">Un bonifico si abbina da solo solo se c'è una sola fattura aperta con lo stesso importo e la causale ne cita il numero o chi paga è il cliente. Con il QR di pagamento sulle fatture la causale arriva già giusta. Le fatture incassate qui risultano pagate anche su Nyxa alla sincronizzazione (se «segna pagate» è acceso).</p>
    </>
  );
}
