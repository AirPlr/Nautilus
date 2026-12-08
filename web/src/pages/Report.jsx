// Report: fatturato e acquisti per mese, migliori clienti, vendite degli appuntamenti.
import React, { useState } from 'react';
import { Btn, Caricamento, Card, Scelta, Tabs, Testata, Vuoto, useApp, useDati } from '../ui.jsx';
import { scarica } from '../api.js';
import { euro, euroTondo, numero } from '../formato.js';

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const anno = new Date().getFullYear();
const PERIODI = {
  anno: ['Quest\'anno', `${anno}-01-01`, `${anno}-12-31`],
  anno_prec: ['Anno scorso', `${anno - 1}-01-01`, `${anno - 1}-12-31`],
  dodici: ['Ultimi 12 mesi', new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10), new Date().toISOString().slice(0, 10)],
  mese: ['Questo mese', new Date().toISOString().slice(0, 8) + '01', new Date().toISOString().slice(0, 10)],
};

export default function Report() {
  const { staff, ha } = useApp();
  const [tab, setTab] = useState(staff ? 'fatturato' : 'vendite');
  const [periodo, setPeriodo] = useState('anno');
  const [, dal, al] = PERIODI[periodo];
  const voci = [...(staff ? [['fatturato', 'Fatturato e acquisti']] : []), ...(ha('diretta') ? [['vendite', 'Vendite degli appuntamenti']] : [])];
  return (
    <>
      <Testata titolo="Report">
        <Scelta opzioni={Object.entries(PERIODI).map(([k, [t]]) => [k, t])} value={periodo} onChange={(e) => setPeriodo(e.target.value)} style={{ width: 180 }} />
      </Testata>
      {voci.length > 1 && <div className="mb"><Tabs valore={tab} onChange={setTab} voci={voci} /></div>}
      {tab === 'fatturato' ? <Fatturato dal={dal} al={al} /> : <Vendite dal={dal} al={al} />}
    </>
  );
}

function Fatturato({ dal, al }) {
  const { dati, caricamento } = useDati(`/report/fatturato?dal=${dal}&al=${al}`);
  if (caricamento && !dati) return <Caricamento />;
  if (!dati) return null;
  const mesi = [...new Set([...dati.vendite.map((m) => m.mese), ...dati.acquisti.map((m) => m.mese)])].sort();
  const v = Object.fromEntries(dati.vendite.map((m) => [m.mese, m]));
  const a = Object.fromEntries(dati.acquisti.map((m) => [m.mese, m]));
  const max = Math.max(1, ...mesi.map((m) => Math.max(v[m]?.imponibile || 0, a[m]?.imponibile || 0)));
  const tv = dati.vendite.reduce((t, m) => ({ imp: t.imp + m.imponibile, iva: t.iva + m.iva, n: t.n + m.documenti }), { imp: 0, iva: 0, n: 0 });
  const ta = dati.acquisti.reduce((t, m) => ({ imp: t.imp + m.imponibile, iva: t.iva + m.iva }), { imp: 0, iva: 0 });
  return (
    <>
      <div className="grid g4 mb">
        <div className="card kpi"><div className="etich">Fatturato (imponibile)</div><div className="val">{euroTondo(tv.imp)}</div><div className="sotto">{tv.n} documenti</div></div>
        <div className="card kpi"><div className="etich">Acquisti (imponibile)</div><div className="val">{euroTondo(ta.imp)}</div><div className="sotto">dalle fatture ricevute</div></div>
        <div className="card kpi"><div className="etich">Margine lordo</div><div className="val">{euroTondo(tv.imp - ta.imp)}</div><div className="sotto">fatturato − acquisti</div></div>
        <div className="card kpi"><div className="etich">IVA a debito − credito</div><div className="val">{euroTondo(tv.iva - ta.iva)}</div><div className="sotto">stima, non una liquidazione</div></div>
      </div>
      <div className="grid g-side">
        <Card titolo="Per mese" icona="report" azioni={<><Btn sm icona="scarica" onClick={() => scarica(`/report/documenti.csv?dal=${dal}&al=${al}`)}>Vendite CSV</Btn><Btn sm icona="scarica" onClick={() => scarica(`/report/acquisti.csv?dal=${dal}&al=${al}`)}>Acquisti CSV</Btn></>}>
          {!mesi.length ? <Vuoto icona="report">Nessun dato nel periodo.</Vuoto> : (
            <>
              <div className="grafico-doppio" role="img" aria-label="Fatturato e acquisti per mese">
                {mesi.map((m) => (
                  <div key={m} className="b" title={`${m}: vendite ${euro(v[m]?.imponibile || 0)}, acquisti ${euro(a[m]?.imponibile || 0)}`}>
                    <div className="coppia"><i style={{ height: `${((v[m]?.imponibile || 0) / max) * 100}%` }} /><i className="acq" style={{ height: `${((a[m]?.imponibile || 0) / max) * 100}%` }} /></div>
                    <small>{MESI[Number(m.slice(5)) - 1]}</small>
                  </div>
                ))}
              </div>
              <div className="row small muted" style={{ gap: 16, marginTop: 10 }}><span className="row"><span className="dot" style={{ background: 'var(--accent)' }} />Fatturato</span><span className="row"><span className="dot" style={{ background: 'var(--ink-4)' }} />Acquisti</span></div>
              <table className="tabella mt"><thead><tr><th>Mese</th><th className="num">Fatturato</th><th className="num">IVA vendite</th><th className="num">Acquisti</th><th className="num">IVA acquisti</th></tr></thead><tbody>
                {mesi.map((m) => <tr key={m}><td style={{ textTransform: 'capitalize' }}>{new Date(`${m}-15`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}</td><td className="num">{euro(v[m]?.imponibile || 0)}</td><td className="num">{euro(v[m]?.iva || 0)}</td><td className="num">{euro(a[m]?.imponibile || 0)}</td><td className="num">{euro(a[m]?.iva || 0)}</td></tr>)}
              </tbody></table>
            </>
          )}
        </Card>
        <Card titolo="Migliori clienti" icona="stella" pad={false}>
          {!dati.migliori_clienti.length ? <Vuoto>Nessuna fattura nel periodo.</Vuoto> : (
            <ul className="lista">{dati.migliori_clienti.map((c, i) => (
              <li key={c.cliente_id || i}><span className="faint num" style={{ width: 18 }}>{i + 1}</span><a className="grow ellipsis" href={c.cliente_id ? `#/clienti/${c.cliente_id}` : undefined}>{c.cliente || '—'}</a><b className="num">{euroTondo(c.imponibile)}</b></li>
            ))}</ul>
          )}
        </Card>
      </div>
    </>
  );
}

function Vendite({ dal, al }) {
  const { staff } = useApp();
  const [raggruppa, setRaggruppa] = useState(staff ? 'consulente' : 'tipologia');
  const { dati, caricamento } = useDati(`/report/vendite?dal=${dal}&al=${al}&raggruppa=${raggruppa}`);
  const etichette = { consulente: 'Consulente', tipologia: 'Tipologia', mese: 'Mese', cliente: 'Cliente' };
  return (
    <>
      <div className="row mb">
        <div className="btn-group">{Object.entries(etichette).filter(([k]) => staff || k !== 'consulente').map(([k, t]) => <button key={k} className={`btn sm ${raggruppa === k ? 'on' : ''}`} onClick={() => setRaggruppa(k)}>Per {t.toLowerCase()}</button>)}</div>
        <div className="grow" />
        <Btn sm icona="scarica" onClick={() => scarica(`/report/vendite.csv?dal=${dal}&al=${al}&raggruppa=${raggruppa}`)}>CSV</Btn>
      </div>
      {caricamento && !dati ? <Caricamento /> : !dati ? null : (
        <>
          <div className="grid g4 mb">
            <div className="card kpi"><div className="etich">Appuntamenti</div><div className="val">{dati.totale.appuntamenti}</div></div>
            <div className="card kpi"><div className="etich">Vendite</div><div className="val">{dati.totale.vendite}</div><div className="sotto">conversione {dati.totale.appuntamenti ? numero((dati.totale.vendite / dati.totale.appuntamenti) * 100, 1) : 0}%</div></div>
            <div className="card kpi"><div className="etich">Venduto</div><div className="val">{euroTondo(dati.totale.venduto)}</div><div className="sotto">medio {euroTondo(dati.totale.vendite ? dati.totale.venduto / dati.totale.vendite : 0)}</div></div>
            <div className="card kpi"><div className="etich">Nominativi raccolti</div><div className="val">{dati.totale.nominativi}</div></div>
          </div>
          <div className="card">
            {!dati.righe.length ? <Vuoto icona="report">Nessun appuntamento nel periodo.</Vuoto> : (
              <table className="tabella"><thead><tr><th>{etichette[raggruppa]}</th><th className="num">Appuntamenti</th><th className="num">Vendite</th><th className="num">Conversione</th><th className="num">Venduto</th><th className="num">Nominativi</th><th className="num">Dimostr.</th><th className="num">Assist.</th><th className="num">Consum.</th></tr></thead><tbody>
                {dati.righe.map((r) => (
                  <tr key={r.gruppo}><td><b>{r.gruppo}</b></td><td className="num">{r.appuntamenti}</td><td className="num">{r.vendite}</td>
                    <td className="num"><div className="row" style={{ justifyContent: 'flex-end' }}><div className="barra" style={{ width: 60 }}><i style={{ width: `${Math.min(100, r.conversione)}%` }} /></div>{numero(r.conversione, 1)}%</div></td>
                    <td className="num"><b>{euro(r.venduto)}</b></td><td className="num">{r.nominativi || 0}</td><td className="num">{r.dimostrazioni}</td><td className="num">{r.assistenze}</td><td className="num">{r.consumabili}</td></tr>
                ))}
              </tbody></table>
            )}
          </div>
        </>
      )}
    </>
  );
}
