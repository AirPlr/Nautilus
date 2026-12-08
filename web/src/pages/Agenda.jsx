// Agenda: settimana a calendario, elenco filtrabile, clienti da richiamare, promemoria.
import React, { useEffect, useState } from 'react';
import Icona from '../icone.jsx';
import { Badge, BadgeDa, Btn, Campo, Caricamento, Input, Modale, Scelta, SceltaCliente, Tabs, Testata, Vuoto, useApp, useAzione, useDati, vai } from '../ui.jsx';
import { del, get, post, put } from '../api.js';
import { STATI_APP, aggiungiGiorni, data, dataOra, euro, isoLocale, oggiIso, ora, relativo } from '../formato.js';
import AppuntamentoForm from './AppuntamentoForm.jsx';

const ORA_DA = 7;
const ORA_A = 21;
const ALTEZZA = 52;
const GIORNI = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];

const lunedi = (iso) => { const d = new Date(`${iso}T12:00:00`); const g = (d.getDay() + 6) % 7; d.setDate(d.getDate() - g); return isoLocale(d); };

export default function Agenda({ query = {} }) {
  const [tab, setTab] = useState(query.tab || 'settimana');
  const [inizio, setInizio] = useState(lunedi(query.data || oggiIso()));
  const [form, setForm] = useState(query.nuovo === '1' ? { nuovo: {} } : null);
  const { dati: cons } = useDati('/consulenti');
  const [consulente, setConsulente] = useState('');

  const apri = async (idApp) => { try { setForm({ app: await get(`/appuntamenti/${idApp}`) }); } catch { /* niente */ } };
  useEffect(() => { if (query.apri) apri(Number(query.apri)); }, [query.apri]);
  const [giro, setGiro] = useState(0);
  const chiudi = () => { setForm(null); if (query.nuovo || query.apri) vai('/agenda'); };
  const salvato = () => { setForm(null); setGiro((g) => g + 1); if (query.nuovo || query.apri) vai('/agenda'); };

  return (
    <>
      <Testata titolo="Agenda" sotto="Appuntamenti, richiami e promemoria">
        <Btn v="primario" icona="piu" onClick={() => setForm({ nuovo: {} })}>Appuntamento</Btn>
      </Testata>
      <div className="row-wrap mb">
        <Tabs valore={tab} onChange={setTab} voci={[['settimana', 'Settimana'], ['elenco', 'Elenco'], ['richiami', 'Da richiamare'], ['promemoria', 'Promemoria']]} />
        <div className="grow" />
        {(tab === 'settimana' || tab === 'elenco') && cons?.length > 1 && (
          <Scelta vuota="Tutti i consulenti" opzioni={cons.map((c) => [c.id, c.nome])} value={consulente} onChange={(e) => setConsulente(e.target.value)} style={{ width: 200 }} />
        )}
      </div>
      {tab === 'settimana' && <Settimana inizio={inizio} setInizio={setInizio} consulente={consulente} giro={giro} onApri={apri} onNuovo={(x) => setForm({ nuovo: x })} />}
      {tab === 'elenco' && <Elenco consulente={consulente} giro={giro} onApri={apri} />}
      {tab === 'richiami' && <Richiami giro={giro} onApri={apri} />}
      {tab === 'promemoria' && <Promemoria />}
      {form && <AppuntamentoForm app={form.app} iniziale={form.nuovo} onChiudi={chiudi} onSalvato={salvato} />}
    </>
  );
}

function Settimana({ inizio, setInizio, consulente, giro, onApri, onNuovo }) {
  const fine = aggiungiGiorni(inizio, 7);
  const { dati, caricamento } = useDati(`/appuntamenti?dal=${inizio}&al=${fine}${consulente ? `&consulente_id=${consulente}` : ''}`, [giro]);
  const { dati: cons } = useDati('/consulenti');
  const colori = Object.fromEntries((cons || []).map((c) => [c.id, c.colore]));
  const oggi = oggiIso();
  const giorni = Array.from({ length: 7 }, (_, i) => aggiungiGiorni(inizio, i));
  const ore = Array.from({ length: ORA_A - ORA_DA }, (_, i) => ORA_DA + i);
  const mese = new Date(`${inizio}T12:00:00`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  const posizione = (a) => {
    const d = new Date(a.inizio);
    const f = a.fine ? new Date(a.fine) : new Date(d.getTime() + 60 * 60e3);
    const min = Math.max(0, (d.getHours() - ORA_DA) * 60 + d.getMinutes());
    const durata = Math.max(30, (f - d) / 60e3);
    return { top: (min / 60) * ALTEZZA + 1, height: Math.max(ALTEZZA / 2, (durata / 60) * ALTEZZA - 3) };
  };
  const adesso = new Date();
  const lineaOra = ((adesso.getHours() - ORA_DA) * 60 + adesso.getMinutes()) / 60 * ALTEZZA;

  return (
    <>
      <div className="row mb">
        <Btn icona="sinistra" onClick={() => setInizio(aggiungiGiorni(inizio, -7))} aria-label="Settimana precedente" />
        <Btn onClick={() => setInizio(lunedi(oggiIso()))}>Oggi</Btn>
        <Btn icona="destra" onClick={() => setInizio(aggiungiGiorni(inizio, 7))} aria-label="Settimana successiva" />
        <h3 style={{ margin: '0 0 0 8px', textTransform: 'capitalize' }}>{mese}</h3>
        {caricamento && <span className="spinner" />}
        <div className="grow" />
        <span className="small muted">{dati ? `${dati.length} appuntamenti · ${dati.filter((a) => a.venduto).length} vendite` : ''}</span>
      </div>
      <div className="agenda">
        <div>
          <div className="agenda-head" />
          {ore.map((h) => <div key={h} className="agenda-ora">{String(h).padStart(2, '0')}:00</div>)}
        </div>
        {giorni.map((g, i) => {
          const evs = (dati || []).filter((a) => a.inizio.slice(0, 10) === g);
          return (
            <div key={g} className="agenda-giorno">
              <div className={`agenda-head ${g === oggi ? 'oggi' : ''}`}>{GIORNI[i]}<b>{Number(g.slice(8))}</b></div>
              <div className="agenda-ore">
                {ore.map((h) => <div key={h} className="agenda-slot" onClick={() => onNuovo({ inizio: `${g}T${String(h).padStart(2, '0')}:00` })} title="Nuovo appuntamento" />)}
                {g === oggi && lineaOra > 0 && lineaOra < ore.length * ALTEZZA && <div className="ora-adesso" style={{ top: lineaOra }} />}
                {evs.map((a) => (
                  <div key={a.id} className={`evento ${a.venduto ? 'venduto' : a.stato}`} style={{ ...posizione(a), borderLeftColor: !a.venduto && a.stato === 'programmato' && colori[a.consulenti[0]] ? colori[a.consulenti[0]] : undefined }}
                    onClick={(e) => { e.stopPropagation(); onApri(a.id); }} title={`${ora(a.inizio)} ${a.cliente_nome || a.titolo} — ${a.tipologia}`}>
                    <b className="ellipsis">{a.cliente_nome || a.titolo || 'Appuntamento'}</b>
                    <span className="tiny muted">{ora(a.inizio)} · {a.tipologia}</span>
                    {a.venduto && <span className="tiny" style={{ display: 'block', color: 'var(--green)' }}>{euro(a.importo_venduto)}</span>}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Elenco({ consulente, giro, onApri }) {
  const [f, setF] = useState({ q: '', stato: '', dal: aggiungiGiorni(oggiIso(), -30), al: aggiungiGiorni(oggiIso(), 60) });
  const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), ...(consulente ? { consulente_id: consulente } : {}) });
  if (f.al) qs.set('al', aggiungiGiorni(f.al, 1));
  const { dati, caricamento } = useDati(`/appuntamenti?${qs}`, [giro]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <div className="filtri">
        <div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Cliente, note…" value={f.q} onChange={set('q')} /></div>
        <Scelta vuota="Tutti gli stati" opzioni={STATI_APP} value={f.stato} onChange={set('stato')} />
        <input className="input" type="date" value={f.dal} onChange={set('dal')} style={{ width: 160 }} />
        <span className="muted">→</span>
        <input className="input" type="date" value={f.al} onChange={set('al')} style={{ width: 160 }} />
      </div>
      <div className="card">
        {caricamento && !dati ? <Caricamento /> : !dati?.length ? <Vuoto icona="agenda">Nessun appuntamento nel periodo.</Vuoto> : (
          <table className="tabella"><thead><tr><th>Quando</th><th>Cliente</th><th>Tipologia</th><th>Consulenti</th><th>Stato</th><th className="num">Venduto</th></tr></thead><tbody>
            {dati.map((a) => (
              <tr key={a.id} className="cliccabile" onClick={() => onApri(a.id)}>
                <td className="nowrap">{dataOra(a.inizio)}</td>
                <td><b>{a.cliente_nome || a.titolo || '—'}</b><div className="tiny muted">{a.cliente_comune}</div></td>
                <td>{a.tipologia}</td><td className="small">{a.consulenti_nomi || '—'}</td>
                <td><BadgeDa mappa={STATI_APP} v={a.stato} /></td>
                <td className="num">{a.venduto ? euro(a.importo_venduto) : '—'}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
    </>
  );
}

function Richiami({ giro, onApri }) {
  const { dati, caricamento } = useDati('/appuntamenti?richiami=1', [giro]);
  const oggi = oggiIso();
  return (
    <div className="card">
      {caricamento && !dati ? <Caricamento /> : !dati?.length ? <Vuoto icona="ok" titolo="Nessuno da richiamare">Gli appuntamenti segnati «Da richiamare» compaiono qui.</Vuoto> : (
        <ul className="lista">
          {dati.map((a) => (
            <li key={a.id} className="cliccabile" onClick={() => onApri(a.id)}>
              <Icona n="telefono" />
              <div className="grow">
                <b>{a.cliente_nome || a.titolo}</b> <span className="small muted">· {a.tipologia} del {data(a.inizio)}</span>
                <div className="small">{(a.cliente_cellulare || a.cliente_telefono) && <a href={`tel:${a.cliente_cellulare || a.cliente_telefono}`} onClick={(e) => e.stopPropagation()}>{a.cliente_cellulare || a.cliente_telefono}</a>}{a.esito && <span className="muted"> · {a.esito}</span>}</div>
              </div>
              {a.data_richiamo ? <Badge c={a.data_richiamo <= oggi ? 'rosso' : 'blu'}>{relativo(a.data_richiamo)}</Badge> : <Badge>senza data</Badge>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const COLORI = ['#0e7c86', '#d97706', '#dc2626', '#7c3aed', '#2563eb', '#16a34a'];

function Promemoria() {
  const [tutti, setTutti] = useState(false);
  const { dati, caricamento, ricarica } = useDati(`/promemoria${tutti ? '?tutti=1' : ''}`);
  const [nuovo, setNuovo] = useState(false);
  const [esegui] = useAzione();
  const fatto = async (p) => { await esegui(() => put(`/attivita/${p.id}`, { fatto: !p.fatto })); ricarica(); };
  const elimina = async (p) => { await esegui(() => del(`/attivita/${p.id}`)); ricarica(); };
  const oggi = oggiIso();
  return (
    <>
      <div className="row mb"><label className="check"><input type="checkbox" checked={tutti} onChange={(e) => setTutti(e.target.checked)} />Mostra anche quelli fatti</label><div className="grow" /><Btn icona="piu" onClick={() => setNuovo(true)}>Promemoria</Btn></div>
      <div className="card">
        {caricamento && !dati ? <Caricamento /> : !dati?.length ? <Vuoto icona="promemoria">Nessun promemoria.</Vuoto> : (
          <ul className="lista">
            {dati.map((p) => (
              <li key={p.id} style={{ opacity: p.fatto ? 0.55 : 1 }}>
                <button className="spunta-tonda" onClick={() => fatto(p)} aria-label="Fatto" style={{ borderColor: p.colore || 'var(--accent)', background: p.fatto ? p.colore || 'var(--accent)' : 'transparent' }}>{p.fatto ? <Icona n="ok" s={12} /> : null}</button>
                <div className="grow">
                  <div style={{ textDecoration: p.fatto ? 'line-through' : 'none' }}>{p.testo}</div>
                  <div className="tiny muted">{p.scadenza ? <span style={{ color: !p.fatto && p.scadenza < oggi ? 'var(--red)' : undefined }}>{data(p.scadenza)} · {relativo(p.scadenza)}</span> : 'senza data'}{p.cliente_nome && <> · <a href={`#/clienti/${p.cliente_id}`}>{p.cliente_nome}</a></>}</div>
                </div>
                <Btn sm v="ghost" icona="cestino" onClick={() => elimina(p)} aria-label="Elimina" />
              </li>
            ))}
          </ul>
        )}
      </div>
      {nuovo && <NuovoPromemoria onChiudi={() => setNuovo(false)} onFatto={() => { setNuovo(false); ricarica(); }} />}
    </>
  );
}

function NuovoPromemoria({ onChiudi, onFatto }) {
  const [v, setV] = useState({ testo: '', scadenza: aggiungiGiorni(oggiIso(), 1), colore: COLORI[0], cliente: null });
  const [esegui, occupato] = useAzione();
  const salva = async () => { await esegui(() => post('/promemoria', { testo: v.testo, scadenza: v.scadenza || null, colore: v.colore, cliente_id: v.cliente?.id }), 'Promemoria aggiunto'); onFatto(); };
  return (
    <Modale titolo="Nuovo promemoria" onChiudi={onChiudi} onInvia={salva} piede={<><Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato || !v.testo.trim()}>Aggiungi</button></>}>
      <div className="form-grid">
        <Campo label="Cosa" obbl className="c12"><Input value={v.testo} onChange={(e) => setV({ ...v, testo: e.target.value })} autoFocus required /></Campo>
        <Campo label="Entro il" className="c6"><Input type="date" value={v.scadenza} onChange={(e) => setV({ ...v, scadenza: e.target.value })} /></Campo>
        <div className="c6 field"><span>Colore</span><div className="row" style={{ height: 38 }}>{COLORI.map((c) => <button type="button" key={c} onClick={() => setV({ ...v, colore: c })} className="pallino-colore" style={{ background: c, outline: v.colore === c ? `2px solid ${c}` : 'none' }} aria-label={c} />)}</div></div>
        <Campo label="Cliente (facoltativo)" className="c12"><SceltaCliente valore={v.cliente?.id} nome={v.cliente?.nome_visualizzato} onChange={(c) => setV({ ...v, cliente: c })} /></Campo>
      </div>
    </Modale>
  );
}
