// Componenti di base dell'interfaccia.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icona from './icone.jsx';
import { get } from './api.js';

// ── Contesto dell'app: utente, notifiche, navigazione ──────────────────────────
export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

export function vai(percorso) { window.location.hash = percorso.startsWith('#') ? percorso : `#${percorso}`; }

/** Carica dati dall'API, con ricarica e stato. `deps` rifà la chiamata quando cambiano. */
export function useDati(percorso, deps = []) {
  const { toast } = useApp();
  const [stato, setStato] = useState({ dati: null, caricamento: true, errore: null });
  const [giro, setGiro] = useState(0);
  useEffect(() => {
    if (!percorso) { setStato({ dati: null, caricamento: false, errore: null }); return undefined; }
    const ctrl = new AbortController();
    setStato((s) => ({ ...s, caricamento: true }));
    get(percorso, { segnale: ctrl.signal }).then(
      (dati) => setStato({ dati, caricamento: false, errore: null }),
      (e) => { if (e.name !== 'AbortError') { setStato({ dati: null, caricamento: false, errore: e }); if (e.status !== 401) toast(e.message, 'errore'); } },
    );
    return () => ctrl.abort();
  }, [percorso, giro, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  const ricarica = useCallback(() => setGiro((g) => g + 1), []);
  return { ...stato, ricarica, imposta: (dati) => setStato((s) => ({ ...s, dati: typeof dati === 'function' ? dati(s.dati) : dati })) };
}

/** Esegue un'azione asincrona mostrando l'errore in una notifica. */
export function useAzione() {
  const { toast } = useApp();
  const [occupato, setOccupato] = useState(false);
  const esegui = useCallback(async (fn, messaggioOk) => {
    setOccupato(true);
    try { const r = await fn(); if (messaggioOk) toast(messaggioOk); return r; } catch (e) { toast(e.message, 'errore'); throw e; } finally { setOccupato(false); }
  }, [toast]);
  return [esegui, occupato];
}

// ── Elementi ──────────────────────────────────────────────────────────────────
export const Btn = ({ v, sm, icona, children, className = '', ...p }) => (
  <button type="button" className={`btn ${v || ''} ${sm ? 'sm' : ''} ${!children ? 'icona' : ''} ${className}`} {...p}>
    {icona && <Icona n={icona} s={sm ? 15 : 17} />}{children}
  </button>
);

export const Badge = ({ c = 'grigio', children, nodot, title }) => <span className={`badge ${c} ${nodot ? 'nodot' : ''}`} title={title}>{children}</span>;
export const BadgeDa = ({ mappa, v }) => { const [t, c] = mappa[v] || [v, 'grigio']; return <Badge c={c}>{t}</Badge>; };

export function Campo({ label, obbl, err, hint, warn, className = '', children }) {
  return (
    <label className={`field ${className}`}>
      {label && <span>{label}{obbl && <em> *</em>}</span>}
      {children}
      {err ? <small className="err">{err}</small> : warn ? <small className="warn">{warn}</small> : hint ? <small className="hint">{hint}</small> : null}
    </label>
  );
}

export const Input = ({ err, className = '', ...p }) => <input className={`input ${err ? 'errore' : ''} ${className}`} {...p} />;
export const Area = ({ className = '', ...p }) => <textarea className={`input ${className}`} {...p} />;
export function Scelta({ opzioni, vuota, className = '', ...p }) {
  const voci = Array.isArray(opzioni) ? opzioni : Object.entries(opzioni).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]);
  return (
    <select className={`input ${className}`} {...p}>
      {vuota !== undefined && <option value="">{vuota}</option>}
      {voci.map((o) => (Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
    </select>
  );
}
export const Spunta = ({ label, checked, onChange, ...p }) => (
  <label className="check"><input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} {...p} />{label}</label>
);

export const Caricamento = () => <div className="caricamento"><span className="spinner" /></div>;
export const Vuoto = ({ icona = 'onda', titolo, children }) => (
  <div className="vuoto"><Icona n={icona} s={34} />{titolo && <b>{titolo}</b>}{children && <div>{children}</div>}</div>
);
export const Avviso = ({ tipo = 'info', children, icona }) => (
  <div className={`avviso-box ${tipo}`}><Icona n={icona || (tipo === 'rosso' || tipo === 'ambra' ? 'attenzione' : tipo === 'verde' ? 'ok' : 'info')} s={17} /><div>{children}</div></div>
);

export function Card({ titolo, icona, azioni, children, pad = true, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(titolo || azioni) && <div className="card-head"><h3>{icona && <Icona n={icona} s={16} />}{titolo}</h3><div className="row">{azioni}</div></div>}
      {pad ? <div className="card-body">{children}</div> : children}
    </section>
  );
}

export function Testata({ titolo, sotto, crumb, children }) {
  return (
    <div className="page-head">
      <div>
        {crumb && <div className="crumb">{crumb}</div>}
        <h1>{titolo}</h1>
        {sotto && <p>{sotto}</p>}
      </div>
      <div className="row-wrap">{children}</div>
    </div>
  );
}

export function Tabs({ voci, valore, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {voci.map(([k, t, n]) => (
        <button type="button" key={k} role="tab" aria-selected={valore === k} className={valore === k ? 'on' : ''} onClick={() => onChange(k)}>
          {t}{n != null && <span className="conta">{n}</span>}
        </button>
      ))}
    </div>
  );
}

// ── Finestre ──────────────────────────────────────────────────────────────────
function useEsc(onChiudi) {
  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onChiudi?.(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onChiudi]);
}

export function Modale({ titolo, onChiudi, children, piede, larghezza = '', onInvia }) {
  useEsc(onChiudi);
  const contenuto = (
    <>
      <div className="modale-head"><h2>{titolo}</h2><Btn v="ghost" icona="chiudi" onClick={onChiudi} aria-label="Chiudi" /></div>
      <div className="modale-body">{children}</div>
      {piede && <div className="modale-foot">{piede}</div>}
    </>
  );
  return createPortal(
    <div className="velo" onMouseDown={(e) => { if (e.target === e.currentTarget) onChiudi?.(); }}>
      <div className={`modale ${larghezza}`} role="dialog" aria-modal="true" aria-label={titolo}>
        {onInvia ? <form onSubmit={(e) => { e.preventDefault(); onInvia(); }}>{contenuto}</form> : contenuto}
      </div>
    </div>, document.body,
  );
}

export function Pannello({ titolo, onChiudi, children, piede, onInvia }) {
  useEsc(onChiudi);
  const contenuto = (
    <>
      <div className="modale-head"><h2>{titolo}</h2><Btn v="ghost" icona="chiudi" onClick={onChiudi} aria-label="Chiudi" /></div>
      <div className="modale-body">{children}</div>
      {piede && <div className="modale-foot">{piede}</div>}
    </>
  );
  return createPortal(
    <>
      <div className="velo" style={{ background: 'rgba(5,16,25,.25)' }} onMouseDown={onChiudi} />
      <aside className="pannello" role="dialog" aria-modal="true" aria-label={titolo}>
        {onInvia ? <form style={{ display: 'contents' }} onSubmit={(e) => { e.preventDefault(); onInvia(); }}>{contenuto}</form> : contenuto}
      </aside>
    </>, document.body,
  );
}

/** Conferma: const conferma = useConferma(); if (await conferma('Eliminare?')) … */
export function useConferma() {
  const { apriConferma } = useApp();
  return apriConferma;
}

export function Conferme({ richiesta, onRisposta }) {
  if (!richiesta) return null;
  return (
    <Modale titolo={richiesta.titolo || 'Conferma'} onChiudi={() => onRisposta(false)}
      piede={<><Btn onClick={() => onRisposta(false)}>Annulla</Btn><Btn v={richiesta.pericolo ? 'pericolo' : 'primario'} onClick={() => onRisposta(true)} autoFocus>{richiesta.ok || 'Conferma'}</Btn></>}>
      <p style={{ margin: 0 }}>{richiesta.testo}</p>
    </Modale>
  );
}

// ── Scelta del cliente con ricerca ─────────────────────────────────────────────
export function SceltaCliente({ valore, nome, onChange, err, autoFocus, placeholder = 'Cerca per nome, P.IVA, telefono…' }) {
  const [q, setQ] = useState('');
  const [aperto, setAperto] = useState(false);
  const [voci, setVoci] = useState([]);
  const [sel, setSel] = useState(0);
  const rif = useRef(null);
  useEffect(() => {
    if (!aperto) return undefined;
    const t = setTimeout(() => get(`/clienti?limite=12&q=${encodeURIComponent(q)}`).then((r) => { setVoci(r.clienti); setSel(0); }).catch(() => {}), 160);
    return () => clearTimeout(t);
  }, [q, aperto]);
  useEffect(() => {
    const h = (e) => { if (rif.current && !rif.current.contains(e.target)) setAperto(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const scegli = (c) => { onChange(c); setAperto(false); setQ(''); };
  return (
    <div className="combo" ref={rif}>
      <Input err={err} autoFocus={autoFocus} placeholder={valore ? nome : placeholder} value={aperto ? q : (valore ? nome || `#${valore}` : '')}
        onFocus={() => setAperto(true)} onChange={(e) => { setQ(e.target.value); setAperto(true); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, voci.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
          if (e.key === 'Enter' && aperto && voci[sel]) { e.preventDefault(); scegli(voci[sel]); }
        }} />
      {aperto && (
        <div className="menu">
          {voci.length === 0 && <div className="muted small" style={{ padding: 10 }}>Nessun cliente trovato</div>}
          {voci.map((c, i) => (
            <button type="button" key={c.id} className={i === sel ? 'sel' : ''} onMouseDown={(e) => { e.preventDefault(); scegli(c); }}>
              <div className="row"><b className="grow ellipsis">{c.nome_visualizzato}</b><span className="tiny faint">{c.codice}</span></div>
              <div className="tiny muted">{[c.comune, c.partita_iva || c.codice_fiscale, c.cellulare || c.telefono].filter(Boolean).join(' · ')}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Area di rilascio file (anche clic per scegliere). */
export function Rilascio({ onFile, accetta, children, multiplo = true }) {
  const [sopra, setSopra] = useState(false);
  const inp = useRef(null);
  return (
    <div className={`drop ${sopra ? 'sopra' : ''}`} onClick={() => inp.current?.click()} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') inp.current?.click(); }}
      onDragOver={(e) => { e.preventDefault(); setSopra(true); }} onDragLeave={() => setSopra(false)}
      onDrop={(e) => { e.preventDefault(); setSopra(false); if (e.dataTransfer.files.length) onFile(e.dataTransfer.files); }}>
      <input ref={inp} type="file" hidden multiple={multiplo} accept={accetta} onChange={(e) => { if (e.target.files.length) onFile(e.target.files); e.target.value = ''; }} />
      {children}
    </div>
  );
}

/** Stato del modulo con errori per campo. */
export function useModulo(iniziale) {
  const [v, setV] = useState(iniziale);
  const [errori, setErrori] = useState({});
  const set = useCallback((k, val) => { setV((x) => ({ ...x, [k]: val })); setErrori((e) => (e[k] ? { ...e, [k]: undefined } : e)); }, []);
  const campo = (k) => ({ value: v[k] ?? '', onChange: (e) => set(k, e.target.value), err: errori[k] });
  return useMemo(() => ({ v, setV, set, campo, errori, setErrori }), [v, errori, set]); // eslint-disable-line react-hooks/exhaustive-deps
}
