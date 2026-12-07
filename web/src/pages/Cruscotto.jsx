import React from 'react';
import Icona from '../icone.jsx';
import { Badge, BadgeDa, Btn, Caricamento, Card, Testata, Vuoto, useApp, useDati, vai } from '../ui.jsx';
import { put } from '../api.js';
import { STATI_APP, STATI_SDI, FASI, dataLunga, euro, euroTondo, ora, relativo, oggiIso } from '../formato.js';

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

export default function Cruscotto() {
  const { utente, staff, toast } = useApp();
  const { dati: c, caricamento, ricarica } = useDati('/cruscotto');
  if (caricamento && !c) return <Caricamento />;
  if (!c) return null;
  const oggi = oggiIso();
  const ore = new Date().getHours();
  const saluto = ore < 13 ? 'Buongiorno' : ore < 18 ? 'Buon pomeriggio' : 'Buonasera';
  const giorni = {};
  for (const a of c.appuntamenti_settimana) (giorni[a.inizio.slice(0, 10)] ||= []).push(a);
  const fattoFollowup = async (f) => { await put(`/followup/${f.id}`, { stato: 'fatto' }); toast('Richiamo segnato come fatto'); ricarica(); };
  const fattoPromemoria = async (p) => { await put(`/attivita/${p.id}`, { fatto: true }); ricarica(); };
  const maxMese = Math.max(1, ...(c.andamento || []).map((m) => m.fatturato));

  return (
    <>
      <Testata titolo={`${saluto}, ${utente.nome.split(' ')[0]}`} sotto={dataLunga(oggi).replace(/^\w/, (x) => x.toUpperCase())}>
        <Btn icona="clienti" onClick={() => vai('/clienti?nuovo=1')}>Nuovo cliente</Btn>
      </Testata>

      <div className="grid g4 mb">
        <div className="card kpi"><div className="etich"><Icona n="agenda" s={15} />Appuntamenti del mese</div><div className="val">{c.mese.appuntamenti}</div><div className="sotto">{c.mese.vendite} vendite · conversione {c.mese.conversione}%</div></div>
        <div className="card kpi"><div className="etich"><Icona n="euro" s={15} />Venduto nel mese</div><div className="val">{euroTondo(c.mese.venduto)}</div><div className="sotto">dagli appuntamenti chiusi</div></div>
        {staff ? (
          <>
            <div className="card kpi"><div className="etich"><Icona n="documenti" s={15} />Fatturato {new Date().getFullYear()}</div><div className="val">{euroTondo(c.fatturato.anno)}</div><div className="sotto">questo mese {euroTondo(c.fatturato.mese)} (imponibile)</div></div>
            <div className={`card kpi ${c.incassi.scaduto > 0 ? 'pericolo' : ''}`}><div className="etich"><Icona n="scadenze" s={15} />Da incassare</div><div className="val">{euroTondo(c.incassi.da_incassare)}</div><div className="sotto">{c.incassi.scaduto > 0 ? `${euro(c.incassi.scaduto)} già scaduti` : 'nessun incasso scaduto'}</div></div>
          </>
        ) : (
          <>
            <div className={`card kpi ${c.richiami_da_fare ? 'avviso' : ''}`}><div className="etich"><Icona n="telefono" s={15} />Clienti da richiamare</div><div className="val">{c.richiami_da_fare}</div><div className="sotto">appuntamenti in sospeso</div></div>
            <div className="card kpi"><div className="etich"><Icona n="promemoria" s={15} />Follow-up in settimana</div><div className="val">{c.followup.length}</div><div className="sotto">post-vendita</div></div>
          </>
        )}
      </div>

      {staff && (c.sdi.length > 0 || c.ricevute_da_registrare > 0 || c.notifiche_da_abbinare > 0) && (
        <div className="card card-pad mb row-wrap" style={{ gap: 18 }}>
          <b className="row"><Icona n="ricevute" s={17} />Fatturazione elettronica</b>
          {c.sdi.map((s) => (
            <a key={s.stato_sdi} href={`#/documenti?stato_sdi=${s.stato_sdi}`} className="row"><BadgeDa mappa={STATI_SDI} v={s.stato_sdi} /><span className="muted">{s.n} {s.n === 1 ? 'documento' : 'documenti'}</span></a>
          ))}
          {c.ricevute_da_registrare > 0 && <a href="#/ricezione" className="row"><Badge c="viola">Ricevute</Badge><span className="muted">{c.ricevute_da_registrare} da registrare</span></a>}
          {c.notifiche_da_abbinare > 0 && <a href="#/ricezione?tab=notifiche" className="row"><Badge c="ambra">Ricevute SdI</Badge><span className="muted">{c.notifiche_da_abbinare} da abbinare</span></a>}
        </div>
      )}

      <div className="grid g-side">
        <div className="col gap-l">
          <Card titolo="Prossimi 7 giorni" icona="agenda" pad={false} azioni={<a className="btn sm" href="#/agenda">Agenda</a>}>
            {c.appuntamenti_settimana.length === 0 ? <Vuoto icona="agenda" titolo="Agenda libera">Nessun appuntamento nei prossimi giorni.</Vuoto> : (
              <ul className="lista">
                {Object.entries(giorni).map(([g, lista]) => lista.map((a, i) => (
                  <li key={a.id} className="cliccabile" onClick={() => vai(`/agenda?data=${g}&apri=${a.id}`)}>
                    {i === 0 ? <div className={`data-box ${g === oggi ? 'oggi' : ''}`}><b>{Number(g.slice(8))}</b><small>{MESI[Number(g.slice(5, 7)) - 1]}</small></div> : <div style={{ width: 44 }} />}
                    <div className="mono muted" style={{ width: 44 }}>{ora(a.inizio)}</div>
                    <div className="grow"><b>{a.cliente_nome || a.titolo || 'Senza cliente'}</b><div className="small muted">{a.tipologia}{a.cliente_comune ? ` · ${a.cliente_comune}` : ''}</div></div>
                    <BadgeDa mappa={STATI_APP} v={a.stato} />
                  </li>
                )))}
              </ul>
            )}
          </Card>

          {staff && c.andamento?.length > 0 && (
            <Card titolo="Fatturato degli ultimi 12 mesi" icona="report">
              <div className="grafico-barre" role="img" aria-label="Fatturato per mese">
                {c.andamento.map((m) => (
                  <div className="b" key={m.mese} title={`${m.mese}: ${euro(m.fatturato)}`}>
                    <i style={{ height: `${Math.max(2, (m.fatturato / maxMese) * 100)}%` }} />
                    <small>{MESI[Number(m.mese.slice(5)) - 1]}</small>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {staff && c.pipeline?.length > 0 && (
            <Card titolo="Trattative aperte" icona="trattative" azioni={<a className="btn sm" href="#/trattative">Apri</a>}>
              <div className="col">
                {FASI.filter(([f]) => c.pipeline.some((p) => p.fase === f)).map(([f, t]) => {
                  const p = c.pipeline.find((x) => x.fase === f);
                  const max = Math.max(...c.pipeline.map((x) => x.valore), 1);
                  return (
                    <div key={f} className="row">
                      <span style={{ width: 110 }} className="small">{t} <span className="faint">({p.n})</span></span>
                      <div className="barra grow"><i style={{ width: `${(p.valore / max) * 100}%` }} /></div>
                      <span className="num small" style={{ width: 90, textAlign: 'right' }}>{euroTondo(p.valore)}</span>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </div>

        <div className="col gap-l">
          <Card titolo="Richiami post-vendita" icona="telefono" pad={false} azioni={<a className="btn sm" href="#/followup">Tutti</a>}>
            {c.followup.length === 0 ? <Vuoto icona="ok" titolo="Tutto in pari">Nessun richiamo questa settimana.</Vuoto> : (
              <ul className="lista">
                {c.followup.map((f) => (
                  <li key={f.id}>
                    <div className="grow">
                      <a href={`#/clienti/${f.cliente_id}`}><b>{f.cliente_nome}</b></a>
                      <div className="small muted">{f.descrizione}</div>
                      <div className="tiny" style={{ color: f.data_prevista < oggi ? 'var(--red)' : 'var(--ink-3)' }}>{relativo(f.data_prevista)}{(f.cellulare || f.telefono) && <> · <a href={`tel:${f.cellulare || f.telefono}`}>{f.cellulare || f.telefono}</a></>}</div>
                    </div>
                    <Btn sm icona="ok" onClick={() => fattoFollowup(f)} title="Fatto" />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card titolo="Promemoria" icona="promemoria" pad={false} azioni={<a className="btn sm" href="#/agenda?tab=promemoria">Gestisci</a>}>
            {c.promemoria.length === 0 ? <Vuoto icona="nota">Nessun promemoria aperto.</Vuoto> : (
              <ul className="lista">
                {c.promemoria.map((p) => (
                  <li key={p.id}>
                    <span className="dot" style={{ background: p.colore || 'var(--accent)' }} />
                    <div className="grow"><div>{p.testo}</div><div className="tiny muted">{p.scadenza ? relativo(p.scadenza) : 'senza data'}{p.cliente_nome && <> · <a href={`#/clienti/${p.cliente_id}`}>{p.cliente_nome}</a></>}</div></div>
                    <Btn sm icona="ok" onClick={() => fattoPromemoria(p)} title="Fatto" />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {c.richiami_da_fare > 0 && staff && <a href="#/agenda?tab=richiami" className="card card-pad row"><Icona n="telefono" /><div className="grow"><b>{c.richiami_da_fare} clienti da richiamare</b><div className="small muted">appuntamenti lasciati in sospeso</div></div><Icona n="destra" /></a>}
        </div>
      </div>
    </>
  );
}
