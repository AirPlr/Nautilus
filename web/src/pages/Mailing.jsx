// Mailing list: le mail agli iscritti di Nyxa (newsletter, novità, promozioni).
// Gli iscritti e l'invio restano su Nyxa, che gestisce consenso e disiscrizione: Nautilus scrive, prova e lancia.
import React, { useEffect, useState } from 'react';
import Icona from '../icone.jsx';
import { Area, Avviso, Badge, Btn, Caricamento, Campo, Input, Modale, Tabs, Testata, Vuoto, useApp, useAzione, useConferma, useDati } from '../ui.jsx';
import { del, get, post, put } from '../api.js';
import { data, dataOra, relativo } from '../formato.js';

const STATI = { draft: ['Bozza', 'grigio'], sending: ['In invio', 'ambra'], sent: ['Inviata', 'verde'] };
const FONTI = { contatti: 'Modulo contatti', suite: 'Suite', registrazione: 'Registrazione', checkout: 'Acquisto', import: 'Importati' };

export default function Mailing() {
  const [tab, setTab] = useState('campagne');
  const { dati, errore, caricamento, ricarica } = useDati('/mailing');
  const { ha } = useApp();
  if (!ha('online') && !dati) return <><Testata titolo="Mailing list" /><Avviso tipo="attenzione">La mailing list è quella di Nyxa: collega Nyxa in Impostazioni.</Avviso></>;
  if (errore) return <><Testata titolo="Mailing list" /><Avviso tipo="attenzione">Nyxa non risponde: {errore.message}. Controlla il collegamento in Impostazioni → Nyxa (al token serve il permesso campaigns.manage).</Avviso></>;
  if (!dati) return caricamento ? <Caricamento /> : null;
  const s = dati.statistiche || {};
  return (
    <>
      <Testata titolo="Mailing list" sotto="Mail agli iscritti, con il consenso e la disiscrizione gestiti da Nyxa" />
      <div className="grid g4 mb">
        <div className="card kpi"><div className="etich">Iscritti attivi</div><div className="val">{dati.attivi}</div><div className="sotto">ricevono le mail</div></div>
        <div className="card kpi"><div className="etich">Disiscritti</div><div className="val">{s.unsubscribed || 0}</div><div className="sotto">{s.total ? `${Math.round(((s.unsubscribed || 0) / s.total) * 100)}% del totale` : ''}</div></div>
        <div className="card kpi"><div className="etich">Mail inviate</div><div className="val">{dati.campagne.filter((c) => c.status === 'sent').length}</div><div className="sotto">{dati.campagne.filter((c) => c.status === 'draft').length} bozze</div></div>
        <div className="card kpi"><div className="etich">Ultimo invio</div><div className="val" style={{ fontSize: 20 }}>{(() => { const u = dati.campagne.filter((c) => c.sentAt).sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0]; return u ? data(u.sentAt) : '—'; })()}</div><div className="sotto">&nbsp;</div></div>
      </div>
      <div className="mb"><Tabs valore={tab} onChange={setTab} voci={[['campagne', 'Mail', dati.campagne.length], ['iscritti', 'Iscritti', s.total]]} /></div>
      {tab === 'campagne' ? <Campagne campagne={dati.campagne} attivi={dati.attivi} ricarica={ricarica} /> : <Iscritti />}
    </>
  );
}

function Campagne({ campagne, attivi, ricarica }) {
  const [aperta, setAperta] = useState(null);
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const nuova = async () => setAperta(await esegui(() => post('/mailing/campagne', { title: 'Nuova mail' })));
  const duplica = async (c) => { const n = await esegui(() => post(`/mailing/campagne/${c.id}/duplica`), 'Mail duplicata'); ricarica(); setAperta(n); };
  const elimina = async (c) => { if (await conferma(`Eliminare «${c.title}»?`, { ok: 'Elimina', pericolo: true })) { await esegui(() => del(`/mailing/campagne/${c.id}`)); ricarica(); } };
  useEffect(() => { if (campagne.some((c) => c.status === 'sending')) { const t = setTimeout(ricarica, 4000); return () => clearTimeout(t); } return undefined; }, [campagne, ricarica]);
  return (
    <div className="card">
      <div className="card-head"><h3><Icona n="megafono" s={16} /> Mail</h3><Btn v="primario" sm icona="piu" onClick={nuova} disabled={occupato}>Nuova mail</Btn></div>
      {!campagne.length ? <Vuoto icona="megafono" titolo="Nessuna mail ancora">Scrivi la prima: novità, promozioni, un consiglio utile agli iscritti.</Vuoto> : (
        <table className="tabella">
          <thead><tr><th>Mail</th><th>Stato</th><th className="num">Destinatari</th><th>Quando</th><th /></tr></thead>
          <tbody>{campagne.map((c) => (
            <tr key={c.id} className="cliccabile" onClick={() => setAperta(c)}>
              <td><b>{c.title}</b><div className="tiny muted ellipsis" style={{ maxWidth: 420 }}>{c.subject || 'senza oggetto'}</div></td>
              <td><Badge c={STATI[c.status]?.[1]}>{STATI[c.status]?.[0] || c.status}</Badge>{c.status === 'sending' && c.stats ? <div className="tiny muted">{c.stats.sent}/{c.stats.total}</div> : null}</td>
              <td className="num">{c.stats ? <>{c.stats.sent}{c.stats.failed ? <span className="tiny" style={{ color: 'var(--red)' }}> · {c.stats.failed} non consegnate</span> : null}</> : <span className="faint">{attivi}</span>}</td>
              <td className="small nowrap">{c.sentAt ? dataOra(c.sentAt) : `modificata ${relativo(c.updatedAt)}`}</td>
              <td className="nowrap" onClick={(e) => e.stopPropagation()}>
                <Btn sm v="ghost" icona="copia" title="Duplica" onClick={() => duplica(c)} />
                {c.status === 'draft' && <Btn sm v="ghost" icona="cestino" title="Elimina" onClick={() => elimina(c)} />}
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {aperta && <EditorMail id={aperta.id} iniziale={aperta} attivi={attivi} onChiudi={() => { setAperta(null); ricarica(); }} />}
    </div>
  );
}

function EditorMail({ id, iniziale, attivi, onChiudi }) {
  const [v, setV] = useState({ title: '', subject: '', preheader: '', body: '', buttonLabel: '', buttonUrl: '', ...iniziale });
  const [html, setHtml] = useState('');
  const [sporco, setSporco] = useState(false);
  const [prova, setProva] = useState('');
  const { admin, utente } = useApp();
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const bozza = v.status === 'draft';
  const set = (k) => (e) => { setV({ ...v, [k]: e.target.value }); setSporco(true); };
  const anteprima = async () => { try { setHtml((await get(`/mailing/campagne/${id}/anteprima`)).html || ''); } catch { setHtml(''); } };
  useEffect(() => { anteprima(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (utente?.email) setProva(utente.email); }, [utente]);
  const salva = async (msg = 'Bozza salvata') => {
    const campi = { title: v.title, subject: v.subject, preheader: v.preheader, body: v.body, buttonLabel: v.buttonLabel, buttonUrl: v.buttonUrl };
    const n = await esegui(() => put(`/mailing/campagne/${id}`, campi), msg);
    setV(n); setSporco(false); await anteprima(); return n;
  };
  const mandaProva = async () => { if (sporco) await salva(null); await esegui(() => post(`/mailing/campagne/${id}/prova`, { a: prova }), `Mail di prova inviata a ${prova}`); };
  const invia = async () => {
    if (sporco) await salva(null);
    if (!(await conferma(`Inviare «${v.subject}» a ${attivi} iscritti? L'invio non si può fermare né annullare.`, { ok: `Invia a ${attivi}`, titolo: 'Invio della mail' }))) return;
    const r = await esegui(() => post(`/mailing/campagne/${id}/invia`), 'Invio partito');
    if (r) onChiudi();
  };
  return (
    <Modale titolo={bozza ? 'Scrivi la mail' : v.title} larghezza="xl" onChiudi={onChiudi}
      piede={bozza ? <>
        <div className="row grow"><Input type="email" value={prova} onChange={(e) => setProva(e.target.value)} placeholder="indirizzo per la prova" style={{ maxWidth: 240 }} /><Btn icona="posta" onClick={mandaProva} disabled={occupato || !prova}>Mandami una prova</Btn></div>
        <Btn onClick={() => salva()} disabled={occupato || !sporco}>Salva</Btn>
        {admin ? <Btn v="primario" icona="invia" onClick={invia} disabled={occupato || !v.subject || !v.body || !attivi}>Invia a {attivi}</Btn> : <span className="small muted">L'invio lo fa un amministratore</span>}
      </> : <Btn onClick={onChiudi}>Chiudi</Btn>}>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="form-grid">
          {!bozza && <div className="c12"><Avviso>{v.status === 'sending' ? 'In invio' : `Inviata il ${dataOra(v.sentAt)}`}: non si modifica più. Duplicala per riusarla.</Avviso></div>}
          <Campo label="Nome interno" className="c12" hint="Lo vedete solo voi"><Input value={v.title} onChange={set('title')} disabled={!bozza} /></Campo>
          <Campo label="Oggetto" obbl className="c12"><Input value={v.subject} onChange={set('subject')} disabled={!bozza} placeholder="Quello che si legge nella casella di posta" /></Campo>
          <Campo label="Anteprima nella casella" className="c12" hint="La riga grigia dopo l'oggetto"><Input value={v.preheader} onChange={set('preheader')} disabled={!bozza} /></Campo>
          <Campo label="Testo" obbl className="c12" hint="Una riga vuota separa i paragrafi. Saluto e disiscrizione li aggiunge Nyxa."><Area rows={10} value={v.body} onChange={set('body')} disabled={!bozza} /></Campo>
          <Campo label="Pulsante" className="c5"><Input value={v.buttonLabel} onChange={set('buttonLabel')} disabled={!bozza} placeholder="Scopri di più" /></Campo>
          <Campo label="Collegamento del pulsante" className="c7"><Input value={v.buttonUrl} onChange={set('buttonUrl')} disabled={!bozza} placeholder="https://" /></Campo>
        </div>
        <div>
          <div className="row mb small muted"><span className="grow">Anteprima{sporco ? ' (salva per aggiornarla)' : ''}</span>{bozza && sporco && <Btn sm v="ghost" icona="aggiorna" onClick={() => salva('Anteprima aggiornata')}>Aggiorna</Btn>}</div>
          {html ? <iframe className="anteprima-mail" title="Anteprima della mail" sandbox="" srcDoc={html} /> : <div className="anteprima-mail vuota"><span className="muted small">Anteprima non disponibile</span></div>}
          {v.stats && <div className="small muted mt">{v.stats.sent} consegnate su {v.stats.total}{v.stats.failed ? `, ${v.stats.failed} non consegnate` : ''}</div>}
        </div>
      </div>
    </Modale>
  );
}

function Iscritti() {
  const { dati, caricamento, ricarica } = useDati('/mailing/iscritti');
  const [q, setQ] = useState('');
  const [vista, setVista] = useState('attivi');
  const { admin } = useApp();
  const [esegui] = useAzione();
  const conferma = useConferma();
  if (!dati) return caricamento ? <Caricamento /> : null;
  const qq = q.trim().toLowerCase();
  const lista = (dati.subscribers || []).filter((s) => (vista === 'attivi' ? !s.unsubscribedAt : vista === 'disiscritti' ? s.unsubscribedAt : true))
    .filter((s) => !qq || `${s.email} ${s.name}`.toLowerCase().includes(qq));
  const togli = async (s) => { if (await conferma(`Togliere ${s.email} dalla lista? Si cancella anche la traccia del consenso: se vuole tornare, dovrà iscriversi di nuovo.`, { ok: 'Togli', pericolo: true })) { await esegui(() => del(`/mailing/iscritti/${s.id}`), 'Iscritto tolto'); ricarica(); } };
  return (
    <div className="card">
      <div className="filtri" style={{ padding: '12px 14px 0' }}>
        <div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Email o nome" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Tabs valore={vista} onChange={setVista} voci={[['attivi', 'Attivi'], ['disiscritti', 'Disiscritti'], ['tutti', 'Tutti']]} />
      </div>
      {!lista.length ? <Vuoto icona="posta" titolo="Nessun iscritto">Si iscrivono dal modulo contatti, dalla registrazione e dalla Suite, sempre con il consenso.</Vuoto> : (
        <table className="tabella">
          <thead><tr><th>Email</th><th>Nome</th><th>Da dove</th><th>Consenso</th><th>Stato</th>{admin && <th />}</tr></thead>
          <tbody>{lista.slice(0, 500).map((s) => (
            <tr key={s.id}>
              <td>{s.email}</td><td>{s.name || <span className="faint">—</span>}</td>
              <td className="small">{FONTI[s.source] || s.source}</td>
              <td className="small nowrap">{s.consentAt ? data(s.consentAt) : '—'}</td>
              <td>{s.unsubscribedAt ? <Badge c="grigio">Disiscritto il {data(s.unsubscribedAt)}</Badge> : <Badge c="verde">Attivo</Badge>}</td>
              {admin && <td><Btn sm v="ghost" icona="cestino" title="Togli dalla lista" onClick={() => togli(s)} /></td>}
            </tr>
          ))}</tbody>
        </table>
      )}
      {lista.length > 500 && <p className="small muted" style={{ padding: 12 }}>Mostrati i primi 500 su {lista.length}: usa la ricerca.</p>}
    </div>
  );
}
