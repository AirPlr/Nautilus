// Rete vendita: consulenti, posizioni (percentuali) e provvigioni.
import React, { useState } from 'react';
import { Badge, Btn, Campo, Caricamento, Input, Area, Modale, Scelta, Tabs, Testata, Vuoto, useApp, useAzione, useConferma, useDati } from '../ui.jsx';
import { del, post, put } from '../api.js';
import { data, euro, iniziali } from '../formato.js';

const COLORI = ['#0e7c86', '#2563eb', '#7c3aed', '#db2777', '#d97706', '#16a34a', '#475569'];

export default function Rete() {
  const { staff } = useApp();
  const [tab, setTab] = useState(staff ? 'consulenti' : 'provvigioni');
  return (
    <>
      <Testata titolo="Rete vendita" sotto="Consulenti, struttura e provvigioni sulle vendite degli appuntamenti" />
      <div className="mb"><Tabs valore={tab} onChange={setTab} voci={[...(staff ? [['consulenti', 'Consulenti'], ['posizioni', 'Posizioni e percentuali']] : []), ['provvigioni', 'Provvigioni']]} /></div>
      {tab === 'consulenti' && <Consulenti />}
      {tab === 'posizioni' && <Posizioni />}
      {tab === 'provvigioni' && <Provvigioni />}
    </>
  );
}

function Consulenti() {
  const { dati, caricamento, ricarica } = useDati('/consulenti');
  const [form, setForm] = useState(null);
  if (caricamento && !dati) return <Caricamento />;
  return (
    <>
      <div className="row mb"><span className="grow small muted">Ogni consulente ha una posizione (che dà la percentuale) e un responsabile, che prende l'override sulle sue vendite.</span><Btn v="primario" icona="piu" onClick={() => setForm({})}>Consulente</Btn></div>
      <div className="card">
        {!dati?.length ? <Vuoto icona="rete" titolo="Nessun consulente">Aggiungi i consulenti per assegnarli ad appuntamenti e clienti.</Vuoto> : (
          <table className="tabella"><thead><tr><th>Consulente</th><th>Posizione</th><th>Responsabile</th><th className="num">Appuntamenti</th><th className="num">Vendite</th><th className="num">Provvigioni da liquidare</th></tr></thead><tbody>
            {dati.map((c) => (
              <tr key={c.id} className="cliccabile" onClick={() => setForm(c)} style={{ opacity: c.attivo ? 1 : 0.5 }}>
                <td><div className="row"><span className="avatar" style={{ background: c.colore || 'var(--accent)' }}>{iniziali(c.nome)}</span><div><b>{c.nome}</b>{!c.attivo && <> <Badge>Non attivo</Badge></>}<div className="tiny muted">{[c.telefono, c.email].filter(Boolean).join(' · ')}</div></div></div></td>
                <td>{c.posizione_nome || '—'}{c.provvigione_perc != null && <div className="tiny muted">personale {c.provvigione_perc}%</div>}</td>
                <td>{c.responsabile_nome || <span className="faint">—</span>}</td>
                <td className="num">{c.appuntamenti}</td><td className="num">{c.vendite}</td>
                <td className="num">{c.provvigioni_da_liquidare > 0 ? <b>{euro(c.provvigioni_da_liquidare)}</b> : '—'}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
      {form && <ConsulenteForm c={form} tutti={dati} onChiudi={() => setForm(null)} onFatto={() => { setForm(null); ricarica(); }} />}
    </>
  );
}

function ConsulenteForm({ c, tutti, onChiudi, onFatto }) {
  const { dati: pos } = useDati('/posizioni');
  const conferma = useConferma();
  const [v, setV] = useState({ nome: '', posizione_id: '', responsabile_id: '', telefono: '', email: '', codice_fiscale: '', residenza: '', provvigione_perc: '', colore: COLORI[tutti.length % COLORI.length], attivo: true, note: '', ...c, posizione_id: c.posizione_id ?? '', responsabile_id: c.responsabile_id ?? '', provvigione_perc: c.provvigione_perc ?? '', attivo: c.id ? !!c.attivo : true });
  const [esegui, occupato] = useAzione();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const salva = async () => {
    const corpo = { nome: v.nome, posizione_id: v.posizione_id || null, responsabile_id: v.responsabile_id || null, telefono: v.telefono, email: v.email, codice_fiscale: v.codice_fiscale, residenza: v.residenza, provvigione_perc: v.provvigione_perc === '' ? null : v.provvigione_perc, colore: v.colore, attivo: v.attivo, note: v.note };
    await esegui(() => (c.id ? put(`/consulenti/${c.id}`, corpo) : post('/consulenti', corpo)), 'Consulente salvato'); onFatto();
  };
  const elimina = async () => { if (await conferma(`Eliminare ${c.nome}? Se ha appuntamenti è meglio disattivarlo.`, { ok: 'Elimina', pericolo: true })) { await esegui(() => del(`/consulenti/${c.id}`)); onFatto(); } };
  return (
    <Modale titolo={c.id ? c.nome : 'Nuovo consulente'} onChiudi={onChiudi} onInvia={salva} larghezza="largo"
      piede={<>{c.id && <Btn v="ghost" icona="cestino" onClick={elimina} style={{ marginRight: 'auto' }}>Elimina</Btn>}<Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato}>Salva</button></>}>
      <div className="form-grid">
        <Campo label="Nome e cognome" obbl className="c8"><Input value={v.nome} onChange={set('nome')} required autoFocus /></Campo>
        <div className="c4 field"><span>Colore in agenda</span><div className="row" style={{ height: 38 }}>{COLORI.map((x) => <button type="button" key={x} className="pallino-colore" style={{ background: x, outline: v.colore === x ? `2px solid ${x}` : 'none' }} onClick={() => setV({ ...v, colore: x })} aria-label={x} />)}</div></div>
        <Campo label="Posizione" className="c4"><Scelta vuota="—" opzioni={(pos || []).map((p) => [p.id, `${p.nome} (${p.provvigione_perc}%)`])} value={v.posizione_id} onChange={set('posizione_id')} /></Campo>
        <Campo label="Responsabile" className="c4"><Scelta vuota="— nessuno —" opzioni={tutti.filter((x) => x.id !== c.id).map((x) => [x.id, x.nome])} value={v.responsabile_id} onChange={set('responsabile_id')} /></Campo>
        <Campo label="% personale" className="c4" hint="Vuoto = quella della posizione"><Input type="number" step="0.1" min="0" max="100" value={v.provvigione_perc} onChange={set('provvigione_perc')} /></Campo>
        <Campo label="Telefono" className="c4"><Input value={v.telefono} onChange={set('telefono')} /></Campo>
        <Campo label="Email" className="c4"><Input type="email" value={v.email} onChange={set('email')} /></Campo>
        <Campo label="Codice fiscale" className="c4"><Input value={v.codice_fiscale} onChange={set('codice_fiscale')} style={{ textTransform: 'uppercase' }} /></Campo>
        <Campo label="Residenza" className="c12"><Input value={v.residenza} onChange={set('residenza')} /></Campo>
        <Campo label="Note" className="c12"><Area rows={2} value={v.note} onChange={set('note')} /></Campo>
        <div className="c12"><label className="check"><input type="checkbox" checked={v.attivo} onChange={(e) => setV({ ...v, attivo: e.target.checked })} />Attivo</label></div>
      </div>
    </Modale>
  );
}

function Posizioni() {
  const { dati, ricarica } = useDati('/posizioni');
  const [esegui] = useAzione();
  const conferma = useConferma();
  const [nuova, setNuova] = useState({ nome: '', provvigione_perc: '', provvigione_resp_perc: '' });
  const salva = async (p, patch) => { await esegui(() => put(`/posizioni/${p.id}`, patch), 'Salvato'); ricarica(); };
  const aggiungi = async (e) => { e.preventDefault(); await esegui(() => post('/posizioni', nuova), 'Posizione aggiunta'); setNuova({ nome: '', provvigione_perc: '', provvigione_resp_perc: '' }); ricarica(); };
  const elimina = async (p) => { if (await conferma(`Eliminare la posizione ${p.nome}?`, { ok: 'Elimina', pericolo: true })) { await esegui(() => del(`/posizioni/${p.id}`)); ricarica(); } };
  return (
    <div className="card">
      <table className="tabella"><thead><tr><th>Posizione</th><th style={{ width: 200 }}>% sul venduto personale</th><th style={{ width: 230 }}>% override sui collaboratori</th><th /></tr></thead><tbody>
        {(dati || []).map((p) => (
          <tr key={p.id}>
            <td><b>{p.nome}</b></td>
            <td><Input type="number" step="0.1" defaultValue={p.provvigione_perc} onBlur={(e) => Number(e.target.value) !== p.provvigione_perc && salva(p, { provvigione_perc: e.target.value })} /></td>
            <td><Input type="number" step="0.1" defaultValue={p.provvigione_resp_perc} onBlur={(e) => Number(e.target.value) !== p.provvigione_resp_perc && salva(p, { provvigione_resp_perc: e.target.value })} /></td>
            <td className="right"><Btn sm v="ghost" icona="cestino" onClick={() => elimina(p)} /></td>
          </tr>
        ))}
      </tbody></table>
      <form onSubmit={aggiungi} className="row" style={{ padding: 12, borderTop: '1px solid var(--line)' }}>
        <Input placeholder="Nuova posizione" value={nuova.nome} onChange={(e) => setNuova({ ...nuova, nome: e.target.value })} required />
        <Input type="number" step="0.1" placeholder="% personale" value={nuova.provvigione_perc} onChange={(e) => setNuova({ ...nuova, provvigione_perc: e.target.value })} style={{ width: 150 }} />
        <Input type="number" step="0.1" placeholder="% override" value={nuova.provvigione_resp_perc} onChange={(e) => setNuova({ ...nuova, provvigione_resp_perc: e.target.value })} style={{ width: 150 }} />
        <button className="btn">Aggiungi</button>
      </form>
      <div className="small muted" style={{ padding: '0 16px 14px' }}>Le percentuali valgono per le vendite nuove; le provvigioni già maturate non cambiano. Se un appuntamento ha più consulenti, il venduto si divide in parti uguali.</div>
    </div>
  );
}

function Provvigioni() {
  const { staff } = useApp();
  const [f, setF] = useState({ stato: 'da_liquidare', consulente_id: '', dal: '', al: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { dati, caricamento, ricarica } = useDati(`/provvigioni?${qs}`);
  const { dati: cons } = useDati('/consulenti');
  const [scelte, setScelte] = useState(new Set());
  const [esegui] = useAzione();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const liquida = async () => { await esegui(() => post('/provvigioni/liquida', { ids: [...scelte] }), `${scelte.size} provvigioni liquidate`); setScelte(new Set()); ricarica(); };
  const annulla = async (p) => { await esegui(() => post(`/provvigioni/${p.id}/annulla-liquidazione`)); ricarica(); };
  const righe = dati || [];
  const perCons = {};
  for (const p of righe) perCons[p.consulente_nome] = (perCons[p.consulente_nome] || 0) + p.importo;
  const toggle = (id) => { const s = new Set(scelte); s.has(id) ? s.delete(id) : s.add(id); setScelte(s); };
  return (
    <>
      <div className="filtri">
        <Scelta opzioni={[['da_liquidare', 'Da liquidare'], ['liquidate', 'Liquidate'], ['tutte', 'Tutte']]} value={f.stato} onChange={set('stato')} />
        {staff && <Scelta vuota="Tutti i consulenti" opzioni={(cons || []).map((c) => [c.id, c.nome])} value={f.consulente_id} onChange={set('consulente_id')} />}
        <input className="input" type="date" value={f.dal} onChange={set('dal')} style={{ width: 160 }} />
        <span className="muted">→</span>
        <input className="input" type="date" value={f.al} onChange={set('al')} style={{ width: 160 }} />
        <div className="grow" />
        {staff && scelte.size > 0 && <Btn v="primario" icona="ok" onClick={liquida}>Liquida {scelte.size} ({euro(righe.filter((p) => scelte.has(p.id)).reduce((t, p) => t + p.importo, 0))})</Btn>}
      </div>
      {Object.keys(perCons).length > 1 && <div className="row-wrap mb">{Object.entries(perCons).map(([n, t]) => <span key={n} className="chip">{n} <b>{euro(t)}</b></span>)}</div>}
      <div className="card">
        {caricamento && !dati ? <Caricamento /> : !righe.length ? <Vuoto icona="euro">Nessuna provvigione.</Vuoto> : (
          <table className="tabella"><thead><tr>
            {staff && <th style={{ width: 30 }}><input type="checkbox" aria-label="Tutte" onChange={(e) => setScelte(new Set(e.target.checked ? righe.filter((p) => !p.liquidata_il).map((p) => p.id) : []))} /></th>}
            <th>Maturata</th><th>Consulente</th><th>Vendita</th><th>Tipo</th><th className="num">Base</th><th className="num">%</th><th className="num">Provvigione</th><th>Stato</th>
          </tr></thead><tbody>
            {righe.map((p) => (
              <tr key={p.id}>
                {staff && <td>{!p.liquidata_il && <input type="checkbox" checked={scelte.has(p.id)} onChange={() => toggle(p.id)} aria-label="Seleziona" />}</td>}
                <td className="nowrap">{data(p.maturata_il)}</td><td>{p.consulente_nome}</td>
                <td className="small">{p.cliente_nome || '—'} <span className="muted">· {p.tipologia} {euro(p.importo_venduto)}</span></td>
                <td>{p.ruolo === 'diretta' ? <Badge c="acqua" nodot>Diretta</Badge> : <Badge c="viola" nodot>Responsabile</Badge>}</td>
                <td className="num">{euro(p.base)}</td><td className="num">{p.perc}%</td><td className="num"><b>{euro(p.importo)}</b></td>
                <td>{p.liquidata_il ? <span className="row"><Badge c="verde">Liquidata {data(p.liquidata_il)}</Badge>{staff && <Btn sm v="ghost" icona="chiudi" onClick={() => annulla(p)} title="Annulla liquidazione" />}</span> : <Badge c="ambra">Da liquidare</Badge>}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
    </>
  );
}
