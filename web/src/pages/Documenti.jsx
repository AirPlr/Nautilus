// Elenco documenti di vendita, con passaggio a Easyfatt delle fatture emesse.
import React, { useEffect, useState } from 'react';
import Icona from '../icone.jsx';
import { Avviso, Badge, BadgeDa, Btn, Caricamento, Scelta, Tabs, Testata, Vuoto, useApp, useAzione, useDati, vai } from '../ui.jsx';
import { post, salvaTesto, scarica } from '../api.js';
import { STATI_DOC, STATI_SDI, TIPI_DOC, data, euro, numeroDoc } from '../formato.js';

export default function Documenti({ query = {} }) {
  const anno = new Date().getFullYear();
  const [tipo, setTipo] = useState(query.tipo || '');
  const [f, setF] = useState({ q: '', stato: query.stato || '', stato_sdi: query.stato_sdi || '', dal: query.stato_sdi || query.stato ? '' : `${anno}-01-01`, al: '' });
  const [q, setQ] = useState('');
  const [scelti, setScelti] = useState(new Set());
  useEffect(() => { const t = setTimeout(() => setF((x) => ({ ...x, q })), 250); return () => clearTimeout(t); }, [q]);
  const qs = new URLSearchParams(Object.entries({ ...f, tipo }).filter(([, v]) => v)).toString();
  const { dati, caricamento, ricarica } = useDati(`/documenti?${qs}`);
  const { dati: daPassare, ricarica: ricaricaDaPassare } = useDati('/documenti?da_easyfatt=1');
  const [esegui, occupato] = useAzione();
  const { toast } = useApp();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const esporta = async (ids) => {
    const r = await esegui(() => post('/documenti/easyfatt', { ids }));
    if (r.percorso) toast(`${r.documenti} documenti scritti in ${r.percorso}: importali in Easyfatt`);
    else { salvaTesto(r.nomeFile, r.xml); toast(`File ${r.nomeFile} scaricato: importalo in Easyfatt (la cartella di scambio non è impostata)`); }
    setScelti(new Set()); ricarica(); ricaricaDaPassare();
  };
  const tutti = (dati || []).filter((d) => d.stato === 'emesso' && ['fattura', 'nota_credito'].includes(d.tipo));
  const toggle = (id) => { const s = new Set(scelti); s.has(id) ? s.delete(id) : s.add(id); setScelti(s); };
  const tot = (dati || []).filter((d) => d.stato !== 'bozza' && d.stato !== 'annullato').reduce((t, d) => ({ imp: t.imp + (d.tipo === 'nota_credito' ? -d.imponibile : d.imponibile), tot: t.tot + (d.tipo === 'nota_credito' ? -d.totale : d.totale) }), { imp: 0, tot: 0 });

  return (
    <>
      <Testata titolo="Documenti" sotto="Fatture, note di credito, preventivi e proforma">
        <Btn icona="scarica" onClick={() => scarica(`/report/documenti.csv?dal=${f.dal || ''}&al=${f.al || ''}`)}>Registro CSV</Btn>
        <Btn icona="documenti" onClick={() => vai('/documenti/nuovo?tipo=preventivo')}>Preventivo</Btn>
        <Btn v="primario" icona="piu" onClick={() => vai('/documenti/nuovo?tipo=fattura')}>Fattura</Btn>
      </Testata>

      {daPassare?.length > 0 && (
        <div className="mb"><Avviso tipo="info" icona="invia">
          <div className="row-wrap"><span className="grow"><b>{daPassare.length} {daPassare.length === 1 ? 'fattura emessa da passare' : 'fatture emesse da passare'} a Easyfatt</b> per l'invio allo SdI.</span>
            <Btn sm v="primario" icona="invia" disabled={occupato} onClick={() => esporta(daPassare.map((d) => d.id))}>Passa tutte a Easyfatt</Btn></div>
        </Avviso></div>
      )}

      <div className="row-wrap mb">
        <Tabs valore={tipo} onChange={(t) => { setTipo(t); setScelti(new Set()); }} voci={[['', 'Tutti'], ['fattura', 'Fatture'], ['nota_credito', 'Note di credito'], ['preventivo', 'Preventivi'], ['proforma', 'Proforma']]} />
      </div>
      <div className="filtri">
        <div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Cliente, numero, causale…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Scelta vuota="Ogni stato" opzioni={STATI_DOC} value={f.stato} onChange={set('stato')} />
        <Scelta vuota="Ogni stato SdI" opzioni={Object.fromEntries(Object.entries(STATI_SDI).filter(([k]) => k !== 'non_applicabile'))} value={f.stato_sdi} onChange={set('stato_sdi')} />
        <input className="input" type="date" value={f.dal} onChange={set('dal')} style={{ width: 160 }} title="Dal" />
        <span className="muted">→</span>
        <input className="input" type="date" value={f.al} onChange={set('al')} style={{ width: 160 }} title="Al" />
        {scelti.size > 0 && <Btn v="primario" icona="invia" disabled={occupato} onClick={() => esporta([...scelti])}>Passa {scelti.size} a Easyfatt</Btn>}
      </div>

      <div className="card">
        {caricamento && !dati ? <Caricamento /> : !dati?.length ? <Vuoto icona="documenti" titolo="Nessun documento">Crea una fattura o un preventivo, oppure cambia i filtri.</Vuoto> : (
          <>
            <table className="tabella">
              <thead><tr>
                <th style={{ width: 30 }}><input type="checkbox" aria-label="Seleziona tutte" checked={tutti.length > 0 && tutti.every((d) => scelti.has(d.id))} onChange={(e) => setScelti(new Set(e.target.checked ? tutti.map((d) => d.id) : []))} /></th>
                <th>Documento</th><th>Data</th><th>Cliente</th><th>Stato</th><th>SdI / Easyfatt</th><th className="num">Imponibile</th><th className="num">Totale</th><th className="num">Da incassare</th>
              </tr></thead>
              <tbody>
                {dati.map((d) => (
                  <tr key={d.id} className="cliccabile" onClick={() => vai(`/documenti/${d.id}`)}>
                    <td onClick={(e) => e.stopPropagation()}>{d.stato === 'emesso' && ['fattura', 'nota_credito'].includes(d.tipo) && <input type="checkbox" checked={scelti.has(d.id)} onChange={() => toggle(d.id)} aria-label="Seleziona" />}</td>
                    <td className="nowrap"><b>{TIPI_DOC[d.tipo]}</b> <span className={d.numero == null ? 'faint' : ''}>{numeroDoc(d)}</span>{d.da_nyxa ? <> <Badge c="acqua" nodot>Online</Badge></> : null}</td>
                    <td className="nowrap">{data(d.data)}</td>
                    <td className="ellipsis" style={{ maxWidth: 260 }}>{d.cliente_nome || <span className="faint">—</span>}</td>
                    <td><BadgeDa mappa={STATI_DOC} v={d.stato} /></td>
                    <td>{d.stato_sdi !== 'non_applicabile' && d.stato !== 'bozza' ? <BadgeDa mappa={STATI_SDI} v={d.stato_sdi} /> : <span className="faint">—</span>}</td>
                    <td className="num">{euro(d.imponibile)}</td>
                    <td className="num"><b>{euro(d.totale)}</b></td>
                    <td className="num">{d.residuo > 0 ? euro(d.residuo) : <span className="faint">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row" style={{ padding: '10px 16px', borderTop: '1px solid var(--line)' }}>
              <span className="small muted grow">{dati.length} documenti</span>
              <span className="small">Emessi nel filtro: imponibile <b>{euro(tot.imp)}</b> · totale <b>{euro(tot.tot)}</b></span>
            </div>
          </>
        )}
      </div>
    </>
  );
}
