// Cassa: saldo, previsione delle prossime settimane (fatture, rinnovi, fornitori), incassato per mese, ricorrente.
import React, { useState } from 'react';
import { Badge, Btn, Caricamento, Card, Campo, Input, Modale, Scelta, Testata, Vuoto, useAzione, useDati, vai } from '../ui.jsx';
import { put } from '../api.js';
import { data, dataBreve, euro, euroTondo } from '../formato.js';
import { PIANI } from './Abbonamenti.jsx';

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

export default function Cassa() {
  const [settimane, setSettimane] = useState('12');
  const { dati, caricamento, ricarica } = useDati(`/cassa?settimane=${settimane}`);
  const { dati: sol } = useDati('/solleciti');
  const [saldo, setSaldo] = useState(null);
  if (!dati) return caricamento ? <Caricamento /> : null;
  const p = dati.previsione;
  const max = Math.max(1, ...p.map((w) => Math.max(w.entrate_fatture + w.entrate_abbonamenti, w.uscite)));
  const fine = p.at(-1);
  const minimo = dati.saldo_iniziale ? p.reduce((m, w) => (w.saldo < m.saldo ? w : m), p[0]) : null;
  const ab = dati.abbonamenti;
  const maxMese = Math.max(1, ...dati.mesi.map((m) => Math.max(m.incassato, m.pagato)));

  return (
    <>
      <Testata titolo="Cassa" sotto="Cosa entra e cosa esce, oggi e nelle prossime settimane">
        <Scelta value={settimane} onChange={(e) => setSettimane(e.target.value)} opzioni={[['8', '8 settimane'], ['12', '12 settimane'], ['26', '6 mesi']]} style={{ width: 150 }} />
        <Btn icona="euro" onClick={() => setSaldo(dati.saldo_iniziale || { importo: '' })}>Saldo in banca</Btn>
      </Testata>

      <div className="grid g4 mb">
        <div className="card kpi"><div className="etich">Saldo in banca</div>
          {dati.saldo_iniziale ? <><div className="val">{euro(dati.saldo_iniziale.importo)}</div><div className="sotto">inserito il {data(dati.saldo_iniziale.il)}</div></>
            : <><div className="val faint">—</div><div className="sotto"><a href="#" onClick={(e) => { e.preventDefault(); setSaldo({ importo: '' }); }}>inseriscilo</a> per vedere il saldo previsto</div></>}
        </div>
        <div className="card kpi"><div className="etich">Entrate nei prossimi 30 giorni</div><div className="val">{euro(dati.prossimi_30gg.entrate)}</div><div className="sotto">fatture in scadenza e rinnovi</div></div>
        <div className="card kpi"><div className="etich">Uscite nei prossimi 30 giorni</div><div className="val">{euro(dati.prossimi_30gg.uscite)}</div><div className="sotto">fatture dei fornitori</div></div>
        <div className={`card kpi ${dati.scaduto.entrate > 0 ? 'pericolo' : ''}`}><div className="etich">Crediti scaduti</div><div className="val">{euro(dati.scaduto.entrate + (sol?.abbonamenti || []).reduce((t, a) => t + a.residuo, 0))}</div>
          <div className="sotto">{sol ? `${sol.fatture.length} fatture, ${sol.abbonamenti.length} abbonamenti` : ''} · <a href="#/solleciti">sollecita</a></div></div>
      </div>

      <Card titolo="Previsione settimana per settimana" icona="cassa" className="mb"
        azioni={dati.saldo_iniziale && fine ? <span className="small muted">Saldo previsto a fine periodo: <b style={{ color: fine.saldo < 0 ? 'var(--red)' : 'var(--ink)' }}>{euro(fine.saldo)}</b></span> : null}>
        <div className="grafico-cassa" role="img" aria-label="Entrate e uscite previste per settimana">
          {p.map((w) => (
            <div key={w.da} className="b" title={`Settimana dal ${data(w.da)}: entrate ${euro(w.entrate_fatture + w.entrate_abbonamenti)}, uscite ${euro(w.uscite)}`}>
              <div className="coppia">
                <div className="pila">
                  <i className="abb" style={{ height: `${(w.entrate_abbonamenti / max) * 100}%` }} />
                  <i style={{ height: `${(w.entrate_fatture / max) * 100}%` }} />
                </div>
                <i className="usc" style={{ height: `${(w.uscite / max) * 100}%` }} />
              </div>
              <small>{dataBreve(w.da)}</small>
            </div>
          ))}
        </div>
        <div className="row small muted" style={{ gap: 16, marginTop: 10 }}>
          <span className="row"><span className="dot" style={{ background: 'var(--accent)' }} />Fatture</span>
          <span className="row"><span className="dot" style={{ background: 'var(--violet)' }} />Rinnovi abbonamenti</span>
          <span className="row"><span className="dot" style={{ background: 'var(--ink-4)' }} />Fornitori</span>
          {minimo && minimo.saldo < (dati.saldo_iniziale?.importo || 0) && <span className="grow right">Punto più basso: <b style={{ color: minimo.saldo < 0 ? 'var(--red)' : undefined }}>{euro(minimo.saldo)}</b> la settimana del {data(minimo.da)}</span>}
        </div>
        <table className="tabella mt"><thead><tr><th>Settimana</th><th className="num">Fatture</th><th className="num">Rinnovi</th><th className="num">Fornitori</th><th className="num">Netto</th>{dati.saldo_iniziale && <th className="num">Saldo previsto</th>}</tr></thead>
          <tbody>{p.map((w) => (
            <tr key={w.da}><td className="nowrap">{dataBreve(w.da)} – {dataBreve(w.a)}</td><td className="num">{euroTondo(w.entrate_fatture)}</td><td className="num">{euroTondo(w.entrate_abbonamenti)}</td><td className="num">{w.uscite ? `−${euroTondo(w.uscite)}` : euroTondo(0)}</td>
              <td className="num" style={{ color: w.netto < 0 ? 'var(--red)' : undefined }}>{euroTondo(w.netto)}</td>{dati.saldo_iniziale && <td className="num"><b style={{ color: w.saldo < 0 ? 'var(--red)' : undefined }}>{euroTondo(w.saldo)}</b></td>}</tr>
          ))}</tbody>
        </table>
        <p className="small muted" style={{ marginBottom: 0 }}>Lo scaduto non pagato non entra nella previsione: compare nei crediti scaduti finché non arriva. I rinnovi contano solo gli abbonamenti attivi con il rinnovo automatico.</p>
      </Card>

      <div className="grid g2">
        <Card titolo="Incassato e pagato, ultimi 6 mesi" icona="report">
          <div className="grafico-doppio" role="img" aria-label="Incassato e pagato per mese">
            {dati.mesi.map((m) => (
              <div key={m.mese} className="b" title={`${m.mese}: incassato ${euro(m.incassato)}, pagato ${euro(m.pagato)}`}>
                <div className="coppia"><i style={{ height: `${(m.incassato / maxMese) * 100}%` }} /><i className="acq" style={{ height: `${(m.pagato / maxMese) * 100}%` }} /></div>
                <small>{MESI[Number(m.mese.slice(5)) - 1]}</small>
              </div>
            ))}
          </div>
          <table className="tabella mt"><thead><tr><th>Mese</th><th className="num">Da fatture</th><th className="num">Online</th><th className="num">Pagato</th><th className="num">Netto</th></tr></thead>
            <tbody>{dati.mesi.map((m) => <tr key={m.mese}><td style={{ textTransform: 'capitalize' }}>{new Date(`${m.mese}-15`).toLocaleDateString('it-IT', { month: 'long' })}</td><td className="num">{euroTondo(m.incassato_fatture)}</td><td className="num">{euroTondo(m.incassato_online)}</td><td className="num">{euroTondo(m.pagato)}</td><td className="num"><b>{euroTondo(m.netto)}</b></td></tr>)}</tbody>
          </table>
        </Card>
        <Card titolo="Ricorrente" icona="ripeti" azioni={<Btn sm v="ghost" onClick={() => vai('/abbonamenti')}>Abbonati</Btn>}>
          {!ab.attivi && !ab.in_sospeso ? <Vuoto icona="ripeti">Nessun abbonamento: collega Nyxa per vedere qui i privati che pagano.</Vuoto> : (
            <>
              <div className="row-wrap" style={{ gap: 26 }}>
                <div><div className="tiny muted">Al mese</div><div style={{ fontSize: 26, fontWeight: 700 }}>{euro(ab.mrr)}</div></div>
                <div><div className="tiny muted">All'anno</div><div style={{ fontSize: 26, fontWeight: 700 }}>{euroTondo(ab.arr)}</div></div>
                <div><div className="tiny muted">Abbonati</div><div style={{ fontSize: 26, fontWeight: 700 }}>{ab.attivi}</div></div>
              </div>
              <table className="tabella mt"><thead><tr><th>Variante</th><th className="num">Abbonati</th><th className="num">Al mese</th></tr></thead>
                <tbody>{ab.per_piano.map((x) => <tr key={`${x.piano}${x.periodo}`}><td>{PIANI[x.piano] || x.piano} <span className="muted small">{x.periodo === 'annual' ? 'annuale' : 'mensile'}</span></td><td className="num">{x.abbonati}</td><td className="num">{euro(x.mrr)}</td></tr>)}</tbody>
              </table>
              <div className="row-wrap mt small">
                {ab.in_sospeso > 0 && <Badge c="rosso">{ab.in_sospeso} in sospeso · {euro(ab.in_sospeso_importo)}</Badge>}
                {ab.in_disdetta > 0 && <Badge c="ambra">{ab.in_disdetta} non rinnovano</Badge>}
                <Badge c="verde">+{ab.nuovi_30gg} in 30 giorni</Badge>
                {ab.disdetti_30gg > 0 && <Badge c="grigio">−{ab.disdetti_30gg} in 30 giorni</Badge>}
              </div>
            </>
          )}
        </Card>
      </div>
      {saldo && <FinestraSaldo iniziale={saldo} onChiudi={() => setSaldo(null)} onFatto={() => { setSaldo(null); ricarica(); }} />}
    </>
  );
}

function FinestraSaldo({ iniziale, onChiudi, onFatto }) {
  const [importo, setImporto] = useState(iniziale.importo ?? '');
  const [il, setIl] = useState(new Date().toISOString().slice(0, 10));
  const [esegui, occupato] = useAzione();
  const salva = async (v) => { await esegui(() => put('/cassa/saldo', { importo: v, il }), 'Saldo aggiornato'); onFatto(); };
  return (
    <Modale titolo="Saldo in banca" onChiudi={onChiudi} onInvia={() => salva(importo)}
      piede={<>{iniziale.importo !== '' && iniziale.importo != null && <Btn v="ghost" onClick={() => salva(null)} disabled={occupato}>Togli</Btn>}<div className="grow" /><Btn onClick={onChiudi}>Annulla</Btn><Btn v="primario" type="submit" disabled={occupato}>Salva</Btn></>}>
      <p className="muted" style={{ marginTop: 0 }}>Quanto c'è oggi sul conto (o sui conti). Serve a calcolare il saldo previsto settimana per settimana.</p>
      <div className="form-grid">
        <Campo label="Saldo" className="c6"><Input inputMode="decimal" value={importo} onChange={(e) => setImporto(e.target.value)} placeholder="es. 12.500,00" autoFocus required /></Campo>
        <Campo label="Alla data" className="c6"><Input type="date" value={il} onChange={(e) => setIl(e.target.value)} /></Campo>
      </div>
    </Modale>
  );
}
