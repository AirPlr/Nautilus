// Assistenza: ticket con priorità, tempo di prima risposta, assegnazione e conversazione.
// I ticket di Nyxa (modulo contatti, portale, Suite, assistente automatico) arrivano con la sincronizzazione;
// le risposte a quei ticket partono da Nyxa, le altre dalla posta di Nautilus.
import React, { useEffect, useState } from 'react';
import Icona from '../icone.jsx';
import { Area, Avviso, Badge, Btn, Caricamento, Campo, Input, Modale, SceltaCliente, Scelta, Tabs, Testata, Vuoto, useApp, useAzione, useConferma, useDati, vai } from '../ui.jsx';
import { del, post, put } from '../api.js';
import { dataOra, relativo } from '../formato.js';

export const STATI_TICKET = { nuovo: ['Nuovo', 'blu'], aperto: ['Aperto', 'acqua'], in_attesa: ['In attesa del cliente', 'ambra'], risolto: ['Risolto', 'verde'], chiuso: ['Chiuso', 'grigio'] };
export const PRIORITA = { urgente: 'Urgente', alta: 'Alta', normale: 'Normale', bassa: 'Bassa' };
export const Priorita = ({ p }) => <span className={`prio ${p}`}>{PRIORITA[p] || p}</span>;

/** Tempo di prima risposta: quanto manca, o di quanto è scaduto. */
export function Sla({ t }) {
  if (t.prima_risposta_il) return <span className="sla muted">risposto {relativo(t.prima_risposta_il)}</span>;
  if (!['nuovo', 'aperto'].includes(t.stato) || !t.scade_il) return null;
  const ore = (new Date(t.scade_il) - Date.now()) / 3600e3;
  const testo = Math.abs(ore) < 1 ? `${Math.round(Math.abs(ore) * 60)} min` : Math.abs(ore) < 48 ? `${Math.round(Math.abs(ore))} h` : `${Math.round(Math.abs(ore) / 24)} giorni`;
  return <span className={`sla ${ore < 0 ? 'fuori' : ''}`}>{ore < 0 ? `risposta in ritardo di ${testo}` : `rispondere entro ${testo}`}</span>;
}

export default function Assistenza({ id, query = {} }) {
  return id ? <Ticket id={id} key={id} /> : <Elenco query={query} />;
}

function Elenco({ query }) {
  const [vista, setVista] = useState(query.vista || 'aperti');
  const [f, setF] = useState({ priorita: '', categoria: '' });
  const [q, setQ] = useState(''); const [qq, setQq] = useState('');
  const [nuovo, setNuovo] = useState(!!query.nuovo);
  useEffect(() => { const t = setTimeout(() => setQq(q), 250); return () => clearTimeout(t); }, [q]);
  const qs = new URLSearchParams(Object.entries({ vista, ...f, q: qq }).filter(([, v]) => v)).toString();
  const { dati, caricamento, ricarica } = useDati(`/ticket?${qs}`);
  const { dati: imp } = useDati('/impostazioni');
  const [esegui, occupato] = useAzione();
  const { toast } = useApp();
  const c = dati?.contatori || {};
  const st = dati?.statistiche || {};
  const sincronizza = async () => { const r = await esegui(() => post('/ticket/sincronizza')); toast(r.nuovi || r.aggiornati ? `${r.nuovi} ticket nuovi, ${r.aggiornati} aggiornati da Nyxa` : 'Nessun messaggio nuovo su Nyxa'); ricarica(); };
  const categorie = imp?.assistenza?.categorie || [];
  return (
    <>
      <Testata titolo="Assistenza" sotto="Richieste dei clienti, dal sito, dal portale e dal telefono">
        <Btn icona="aggiorna" onClick={sincronizza} disabled={occupato}>Leggi da Nyxa</Btn>
        <Btn v="primario" icona="piu" onClick={() => setNuovo(true)}>Nuovo ticket</Btn>
      </Testata>
      <div className="grid g4 mb">
        <div className="card kpi"><div className="etich">Aperti</div><div className="val">{c.aperti || 0}</div><div className="sotto">{c.nuovi || 0} ancora da prendere in carico</div></div>
        <div className={`card kpi ${c.scaduti ? 'pericolo' : ''}`}><div className="etich">Risposta in ritardo</div><div className="val">{c.scaduti || 0}</div><div className="sotto">oltre il tempo di prima risposta</div></div>
        <div className="card kpi"><div className="etich">Prima risposta (30 gg)</div><div className="val">{st.prima_risposta_ore == null ? '—' : `${st.prima_risposta_ore} h`}</div><div className="sotto">{st.entro_sla_perc == null ? 'nessuna risposta ancora' : `${st.entro_sla_perc}% nei tempi`}</div></div>
        <div className="card kpi"><div className="etich">Risolti (30 gg)</div><div className="val">{c.chiusi_30gg || 0}</div><div className="sotto">{st.risoluzione_ore == null ? '' : `in media in ${st.risoluzione_ore} h`}</div></div>
      </div>
      <div className="row-wrap mb">
        <Tabs valore={vista} onChange={setVista} voci={[['aperti', 'Aperti', c.aperti], ['miei', 'Assegnati a me', c.miei], ['scaduti', 'In ritardo', c.scaduti], ['in_attesa', 'In attesa', c.in_attesa], ['chiusi', 'Chiusi'], ['tutti', 'Tutti']]} />
      </div>
      <div className="filtri">
        <div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Numero, nome, email, testo…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Scelta value={f.priorita} onChange={(e) => setF({ ...f, priorita: e.target.value })} vuota="Ogni priorità" opzioni={PRIORITA} style={{ width: 160 }} />
        <Scelta value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })} vuota="Ogni categoria" opzioni={categorie.map((x) => [x, x])} style={{ width: 200 }} />
      </div>
      <div className="card">
        {caricamento && !dati ? <Caricamento /> : !dati.ticket.length ? <Vuoto icona="cuffie" titolo={vista === 'aperti' ? 'Nessun ticket aperto' : 'Nessun ticket'}>{vista === 'aperti' ? 'Tutto risposto. I messaggi da Nyxa arrivano con la sincronizzazione.' : 'Cambia i filtri.'}</Vuoto> : (
          <table className="tabella">
            <thead><tr><th style={{ width: 70 }}>#</th><th>Richiesta</th><th>Da</th><th>Priorità</th><th>Stato</th><th>Assegnato</th><th>Ultimo messaggio</th></tr></thead>
            <tbody>{dati.ticket.map((t) => (
              <tr key={t.id} className="cliccabile" onClick={() => vai(`/assistenza/${t.id}`)}>
                <td className="mono small">#{t.numero}</td>
                <td style={{ maxWidth: 380 }}><div className="ellipsis"><b>{t.oggetto}</b></div><div className="tiny muted ellipsis">{[t.categoria, t.canale].filter(Boolean).join(' · ')}</div></td>
                <td>{t.cliente_id ? <a href={`#/clienti/${t.cliente_id}`} onClick={(e) => e.stopPropagation()}>{t.cliente_nome}</a> : (t.nome || t.email || '—')}<div className="tiny muted">{t.azienda || (t.cliente_id ? '' : t.email)}</div></td>
                <td><Priorita p={t.priorita} /></td>
                <td><Badge c={STATI_TICKET[t.stato]?.[1]}>{STATI_TICKET[t.stato]?.[0]}</Badge><div><Sla t={t} /></div></td>
                <td className="small">{t.assegnato_nome || <span className="faint">nessuno</span>}</td>
                <td className="small nowrap">{relativo(t.ultimo_messaggio_il || t.creato_il)}{t.ultimo_da === 'cliente' && ['in_attesa', 'aperto'].includes(t.stato) && t.prima_risposta_il ? <div className="tiny" style={{ color: 'var(--accent-ink)' }}>ha risposto il cliente</div> : null}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {nuovo && <NuovoTicket categorie={categorie} onChiudi={() => setNuovo(false)} onFatto={(t) => { setNuovo(false); vai(`/assistenza/${t.id}`); }} cliente={query.cliente ? Number(query.cliente) : null} />}
    </>
  );
}

function NuovoTicket({ categorie, onChiudi, onFatto, cliente }) {
  const [v, setV] = useState({ oggetto: '', messaggio: '', priorita: 'normale', categoria: '', canale: 'telefono', cliente_id: cliente, cliente_nome: '', nome: '', email: '', telefono: '' });
  const { dati: utenti } = useDati('/operatori');
  const [esegui, occupato] = useAzione();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const invia = async () => onFatto(await esegui(() => post('/ticket', v), 'Ticket aperto'));
  return (
    <Modale titolo="Nuovo ticket" larghezza="largo" onChiudi={onChiudi} onInvia={invia}
      piede={<><Btn onClick={onChiudi}>Annulla</Btn><Btn v="primario" type="submit" disabled={occupato}>Apri il ticket</Btn></>}>
      <div className="form-grid">
        <Campo label="Cliente" className="c12" hint="Se non è in anagrafica, lascia vuoto e scrivi nome e contatti qui sotto">
          <SceltaCliente valore={v.cliente_id} nome={v.cliente_nome} onChange={(c) => setV({ ...v, cliente_id: c.id, cliente_nome: c.nome_visualizzato })} />
        </Campo>
        {!v.cliente_id && <>
          <Campo label="Nome" className="c4"><Input value={v.nome} onChange={set('nome')} /></Campo>
          <Campo label="Email" className="c4"><Input type="email" value={v.email} onChange={set('email')} /></Campo>
          <Campo label="Telefono" className="c4"><Input value={v.telefono} onChange={set('telefono')} /></Campo>
        </>}
        <Campo label="Oggetto" obbl className="c12"><Input value={v.oggetto} onChange={set('oggetto')} autoFocus placeholder="In poche parole: cosa serve" /></Campo>
        <Campo label="Richiesta" className="c12"><Area rows={5} value={v.messaggio} onChange={set('messaggio')} placeholder="Cosa ha chiesto il cliente, con i dettagli utili" /></Campo>
        <Campo label="Priorità" className="c3"><Scelta value={v.priorita} onChange={set('priorita')} opzioni={PRIORITA} /></Campo>
        <Campo label="Categoria" className="c3"><Scelta value={v.categoria} onChange={set('categoria')} vuota="—" opzioni={categorie.map((x) => [x, x])} /></Campo>
        <Campo label="Arrivato da" className="c3"><Scelta value={v.canale} onChange={set('canale')} opzioni={[['telefono', 'Telefono'], ['email', 'Email'], ['di_persona', 'Di persona'], ['manuale', 'Altro']]} /></Campo>
        <Campo label="Assegna a" className="c3"><Scelta value={v.assegnato_a || ''} onChange={set('assegnato_a')} vuota="Nessuno" opzioni={(utenti || []).filter((u) => u.attivo).map((u) => [u.id, u.nome || u.username])} /></Campo>
      </div>
    </Modale>
  );
}

function Ticket({ id }) {
  const { dati: t, caricamento, imposta } = useDati(`/ticket/${id}`);
  const { dati: imp } = useDati('/impostazioni');
  const { dati: utenti } = useDati('/operatori');
  const { utente, admin } = useApp();
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const [tipo, setTipo] = useState('risposta');
  const [testo, setTesto] = useState('');
  const [dopo, setDopo] = useState('in_attesa');
  if (!t) return caricamento ? <Caricamento /> : null;
  const cambia = async (patch) => imposta(await esegui(() => put(`/ticket/${t.id}`, patch)));
  const invia = async () => {
    const nuovo = await esegui(() => post(`/ticket/${t.id}/messaggi`, { tipo, testo, stato: tipo === 'risposta' ? dopo : undefined }), tipo === 'risposta' ? (t.nyxa_id ? 'Risposta inviata da Nyxa' : 'Risposta inviata') : tipo === 'nota' ? 'Nota salvata' : 'Messaggio registrato');
    imposta(nuovo); setTesto('');
  };
  const elimina = async () => { if (await conferma(`Eliminare il ticket #${t.numero} con tutta la conversazione?`, { ok: 'Elimina', pericolo: true })) { await esegui(() => del(`/ticket/${t.id}`)); vai('/assistenza'); } };
  const chiuso = ['risolto', 'chiuso'].includes(t.stato);
  const categorie = imp?.assistenza?.categorie || [];
  return (
    <>
      <Testata crumb={<a href="#/assistenza">Assistenza</a>} titolo={<>{t.oggetto} <span className="muted" style={{ fontWeight: 400 }}>#{t.numero}</span></>}
        sotto={<><Badge c={STATI_TICKET[t.stato]?.[1]}>{STATI_TICKET[t.stato]?.[0]}</Badge> <Priorita p={t.priorita} /> <Sla t={t} /></>}>
        {!chiuso ? <Btn icona="ok" onClick={() => cambia({ stato: 'risolto' })} disabled={occupato}>Risolto</Btn> : <Btn icona="aggiorna" onClick={() => cambia({ stato: 'aperto' })} disabled={occupato}>Riapri</Btn>}
        {t.stato !== 'chiuso' && <Btn onClick={() => cambia({ stato: 'chiuso' })} disabled={occupato}>Chiudi</Btn>}
        {!t.assegnato_a && <Btn v="primario" icona="cuffie" onClick={() => cambia({ assegnato_a: utente.id })} disabled={occupato}>Prendi in carico</Btn>}
      </Testata>
      <div className="ticket-layout">
        <div>
          <div className="thread mb">
            {t.messaggi.map((m) => (
              <div key={m.id} className={`msg ${m.tipo}`}>
                {m.tipo === 'sistema' ? <>{m.testo}{m.autore ? ` · ${m.autore}` : ''} · {relativo(m.il)}</> : <>
                  <div className="testa"><b>{m.tipo === 'cliente' ? (m.autore || t.nome || 'Cliente') : m.tipo === 'nota' ? `Nota interna · ${m.autore || ''}` : (m.autore || 'Risposta')}</b><span>{dataOra(m.il)}</span>{m.tipo === 'risposta' && m.inviato ? <span>· inviata</span> : null}</div>
                  <div className="corpo">{m.testo}</div>
                </>}
              </div>
            ))}
          </div>
          <div className={`risposta-box ${tipo === 'nota' ? 'nota' : ''}`}>
            <div className="row" style={{ padding: '8px 10px 0' }}>
              <Tabs valore={tipo} onChange={setTipo} voci={[['risposta', 'Rispondi al cliente'], ['nota', 'Nota interna'], ['cliente', 'Messaggio del cliente']]} />
            </div>
            <textarea className="input" value={testo} onChange={(e) => setTesto(e.target.value)}
              placeholder={tipo === 'risposta' ? `Scrivi la risposta${t.nome ? ` a ${t.nome}` : ''}…` : tipo === 'nota' ? 'Solo per voi: il cliente non la vede' : 'Incolla qui cosa ha risposto il cliente (per email o al telefono)'} />
            <div className="barra-risposta">
              <span className="small muted grow">{tipo === 'risposta' ? (t.nyxa_id ? 'Parte da Nyxa, con il suo mittente' : t.email ? `A ${t.email}, dalla posta di Nautilus` : 'Manca l\'email: registra la risposta come nota') : tipo === 'nota' ? 'Non esce da Nautilus' : 'Riapre il ticket se era in attesa'}</span>
              {tipo === 'risposta' && <><span className="small muted">dopo:</span><Scelta value={dopo} onChange={(e) => setDopo(e.target.value)} opzioni={[['in_attesa', 'In attesa del cliente'], ['risolto', 'Risolto'], ['aperto', 'Resta aperto']]} style={{ width: 190 }} /></>}
              <Btn v="primario" icona={tipo === 'risposta' ? 'invia' : 'nota'} onClick={invia} disabled={occupato || !testo.trim()}>{tipo === 'risposta' ? 'Invia' : 'Salva'}</Btn>
            </div>
          </div>
        </div>
        <div className="col">
          <div className="card card-pad dettagli-ticket">
            <Campo label="Stato"><Scelta value={t.stato} onChange={(e) => cambia({ stato: e.target.value })} opzioni={Object.fromEntries(Object.entries(STATI_TICKET).map(([k, v]) => [k, v[0]]))} /></Campo>
            <Campo label="Priorità" hint={t.prima_risposta_il ? null : 'Cambia anche il tempo di prima risposta'}><Scelta value={t.priorita} onChange={(e) => cambia({ priorita: e.target.value })} opzioni={PRIORITA} /></Campo>
            <Campo label="Categoria"><Scelta value={t.categoria} onChange={(e) => cambia({ categoria: e.target.value })} vuota="—" opzioni={[...new Set([...categorie, t.categoria].filter(Boolean))].map((x) => [x, x])} /></Campo>
            <Campo label="Assegnato a"><Scelta value={t.assegnato_a || ''} onChange={(e) => cambia({ assegnato_a: e.target.value || null })} vuota="Nessuno" opzioni={(utenti || []).filter((u) => u.attivo || u.id === t.assegnato_a).map((u) => [u.id, u.nome || u.username])} /></Campo>
            <Campo label="Cliente">
              {t.cliente_id ? <div className="row"><a className="grow" href={`#/clienti/${t.cliente_id}`}><b>{t.cliente_nome}</b></a><Btn sm v="ghost" icona="chiudi" title="Scollega" onClick={() => cambia({ cliente_id: null })} /></div>
                : <SceltaCliente placeholder="Collega a un cliente…" onChange={(c) => cambia({ cliente_id: c.id })} />}
            </Campo>
          </div>
          <div className="card card-pad small">
            <dl className="dati-lista" style={{ margin: 0 }}>
              <dt>Da</dt><dd>{t.nome || '—'}{t.azienda ? ` · ${t.azienda}` : ''}</dd>
              {t.email && <><dt>Email</dt><dd><a href={`mailto:${t.email}`}>{t.email}</a></dd></>}
              {t.telefono && <><dt>Telefono</dt><dd><a href={`tel:${t.telefono}`}>{t.telefono}</a></dd></>}
              <dt>Arrivato da</dt><dd>{t.canale}</dd>
              <dt>Aperto</dt><dd>{dataOra(t.creato_il)}</dd>
              {t.scade_il && <><dt>Prima risposta entro</dt><dd>{dataOra(t.scade_il)}</dd></>}
              {t.prima_risposta_il && <><dt>Prima risposta</dt><dd>{dataOra(t.prima_risposta_il)}</dd></>}
              {t.risolto_il && <><dt>Risolto</dt><dd>{dataOra(t.risolto_il)}</dd></>}
            </dl>
            {t.nyxa_id && <Avviso>Ticket di Nyxa: le risposte partono da Nyxa e restano anche nel pannello NYXA Admin.</Avviso>}
          </div>
          {t.altri?.length > 0 && (
            <div className="card card-pad small">
              <b>Altri ticket di questo cliente</b>
              <ul className="lista">{t.altri.map((x) => <li key={x.id}><a className="grow ellipsis" href={`#/assistenza/${x.id}`}>#{x.numero} {x.oggetto}</a><Badge c={STATI_TICKET[x.stato]?.[1]}>{STATI_TICKET[x.stato]?.[0]}</Badge></li>)}</ul>
            </div>
          )}
          {admin && <Btn v="ghost" icona="cestino" onClick={elimina}>Elimina il ticket</Btn>}
        </div>
      </div>
    </>
  );
}
