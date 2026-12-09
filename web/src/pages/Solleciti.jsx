// Solleciti: chi deve pagare (fatture scadute e abbonamenti in sospeso), sollecito a mano, storico, giro automatico.
import React, { useState } from 'react';
import { Area, Avviso, Badge, Btn, Caricamento, Campo, Input, Modale, Tabs, Testata, Vuoto, useApp, useAzione, useDati, vai } from '../ui.jsx';
import { post } from '../api.js';
import { data, dataOra, euro, relativo } from '../formato.js';

export const CANALI = { nyxa: ['Nyxa', 'acqua'], email: ['Email', 'blu'], telefono: ['Telefono', 'grigio'] };

/** Finestra del sollecito: canale (Nyxa, email con la fattura in PDF, telefonata registrata) e nota per il cliente. */
export function FinestraSollecito({ voce, onChiudi, onFatto }) {
  const fattura = voce.tipo === 'fattura';
  const [canale, setCanale] = useState(voce.via_nyxa ? 'nyxa' : fattura ? 'email' : 'telefono');
  const [nota, setNota] = useState('');
  const [a, setA] = useState(voce.email || '');
  const [esegui, occupato] = useAzione();
  const canali = [
    voce.via_nyxa && ['nyxa', 'Tramite Nyxa', fattura ? 'Email di Nyxa al referente con il link per pagare online' : 'Email di Nyxa con il link alla pagina dell\'abbonamento'],
    fattura && ['email', 'Email da Nautilus', 'Messaggio con la fattura in PDF dalla vostra casella'],
    ['telefono', 'Telefonata', 'Registra soltanto che avete chiamato e cosa vi hanno detto'],
  ].filter(Boolean);
  const invia = async () => {
    await esegui(() => post('/solleciti', { [fattura ? 'documento_id' : 'abbonamento_id']: voce.documento_id || voce.abbonamento_id, canale, nota, a: canale === 'email' ? a : undefined }),
      canale === 'telefono' ? 'Telefonata registrata' : 'Sollecito inviato');
    onFatto();
  };
  return (
    <Modale titolo={`Sollecita ${voce.cliente_nome || ''}`} onChiudi={onChiudi} onInvia={invia}
      piede={<><Btn onClick={onChiudi}>Annulla</Btn><Btn v="primario" icona={canale === 'telefono' ? 'telefono' : 'invia'} type="submit" disabled={occupato}>{canale === 'telefono' ? 'Registra' : 'Invia sollecito'}</Btn></>}>
      <p className="muted" style={{ marginTop: 0 }}>{fattura ? `Fattura n. ${voce.numero}${voce.sezionale ? '/' + voce.sezionale : ''}` : 'Abbonamento'} · da incassare <b>{euro(voce.residuo)}</b>{voce.giorni_ritardo > 0 ? ` · ${voce.giorni_ritardo} giorni di ritardo` : ''}</p>
      <div className="opzioni">
        {canali.map(([k, t, d]) => (
          <label key={k} className={`opzione ${canale === k ? 'on' : ''}`}>
            <input type="radio" name="canale" checked={canale === k} onChange={() => setCanale(k)} />
            <div><b>{t}</b><div className="small muted">{d}</div></div>
          </label>
        ))}
      </div>
      {canale === 'email' && <Campo label="Destinatario" className="mt"><Input type="email" value={a} onChange={(e) => setA(e.target.value)} required /></Campo>}
      <Campo label={canale === 'telefono' ? 'Com\'è andata' : 'Nota per il cliente (facoltativa)'} className="mt">
        <Area rows={3} value={nota} onChange={(e) => setNota(e.target.value)} placeholder={canale === 'telefono' ? 'Es. promette di pagare entro venerdì' : 'Es. Se avete bisogno di rateizzare, rispondete a questa email.'} />
      </Campo>
      {voce.ultimo_sollecito_il && <p className="small muted">Ultimo sollecito {relativo(voce.ultimo_sollecito_il)}. Nyxa non manda più di un sollecito ogni 3 giorni.</p>}
    </Modale>
  );
}

export default function Solleciti() {
  const [vista, setVista] = useState('aperti');
  return (
    <>
      <Testata titolo="Solleciti" sotto="Chi deve pagare e cosa gli avete già mandato">
        <Btn icona="impostazioni" onClick={() => vai('/impostazioni/solleciti')}>Solleciti automatici</Btn>
      </Testata>
      <div className="row-wrap mb"><Tabs valore={vista} onChange={setVista} voci={[['aperti', 'Da sollecitare'], ['storico', 'Storico']]} /></div>
      {vista === 'aperti' ? <DaSollecitare /> : <Storico />}
    </>
  );
}

function DaSollecitare() {
  const { dati, caricamento, ricarica } = useDati('/solleciti');
  const { dati: imp } = useDati('/impostazioni');
  const [voce, setVoce] = useState(null);
  const [esegui, occupato] = useAzione();
  const { toast } = useApp();
  if (!dati) return caricamento ? <Caricamento /> : null;
  const auto = imp?.solleciti;
  const giro = async () => { const r = await esegui(() => post('/solleciti/giro')); toast(r.inviati ? `${r.inviati} solleciti inviati` : 'Nessuna fattura ha raggiunto una nuova soglia'); ricarica(); };
  return (
    <>
      <div className="grid g3 mb">
        <div className={`card kpi ${dati.totale > 0 ? 'pericolo' : ''}`}><div className="etich">Da incassare in ritardo</div><div className="val">{euro(dati.totale)}</div><div className="sotto">{dati.fatture.length} fatture · {dati.abbonamenti.length} abbonamenti</div></div>
        <div className="card kpi"><div className="etich">Ritardo più lungo</div><div className="val">{Math.max(0, ...dati.fatture.map((f) => f.giorni_ritardo), ...dati.abbonamenti.map((a) => a.giorni_ritardo))} giorni</div><div className="sotto">dalla scadenza</div></div>
        <div className="card kpi"><div className="etich">Solleciti automatici</div><div className="val" style={{ fontSize: 20 }}>{auto?.automatici ? 'Accesi' : 'Spenti'}</div>
          <div className="sotto">{auto?.automatici ? `a ${(auto.giorni || []).join(', ')} giorni dalla scadenza` : 'si manda tutto a mano'}{auto?.automatici && <> · <a href="#" onClick={(e) => { e.preventDefault(); if (!occupato) giro(); }}>esegui ora</a></>}</div></div>
      </div>

      <div className="card mb">
        <div className="card-head"><h3>Fatture scadute</h3></div>
        {!dati.fatture.length ? <Vuoto icona="ok" titolo="Nessuna fattura scaduta">Tutte le fatture emesse sono pagate o ancora nei termini.</Vuoto> : (
          <table className="tabella"><thead><tr><th>Cliente</th><th>Fattura</th><th>Scaduta</th><th className="num">Da incassare</th><th>Come</th><th>Solleciti</th><th /></tr></thead>
            <tbody>{dati.fatture.map((f) => (
              <tr key={f.documento_id}>
                <td>{f.cliente_id ? <a href={`#/clienti/${f.cliente_id}`}><b>{f.cliente_nome}</b></a> : f.cliente_nome}<div className="tiny muted">{[f.email, f.cellulare || f.telefono].filter(Boolean).join(' · ') || 'nessun contatto'}</div></td>
                <td><a href={`#/documenti/${f.documento_id}`}>n. {f.numero}{f.sezionale ? '/' + f.sezionale : ''}</a><div className="tiny muted">del {data(f.data)}</div></td>
                <td className="nowrap">{data(f.scaduta_il)}<div className="tiny" style={{ color: f.giorni_ritardo > 30 ? 'var(--red)' : 'var(--amber)' }}>{f.giorni_ritardo} giorni</div></td>
                <td className="num"><b>{euro(f.residuo)}</b></td>
                <td>{f.via_nyxa ? <Badge c="acqua" title={f.sollecitato_da_nyxa ? 'Nyxa manda da sola i solleciti al 5°, 10° e 15° giorno: quelli automatici di Nautilus la saltano. Da qui puoi mandarne uno in più a mano.' : undefined}>{f.sollecitato_da_nyxa ? 'Nyxa, in automatico' : 'Nyxa'}</Badge> : f.email ? <Badge c="blu">Email</Badge> : <Badge c="grigio">Telefono</Badge>}</td>
                <td className="small">{f.solleciti ? <>{f.solleciti} · {relativo(f.ultimo_sollecito_il)}</> : <span className="faint">nessuno</span>}</td>
                <td className="right"><Btn sm icona="campana" onClick={() => setVoce(f)}>Sollecita</Btn></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>

      <div className="card">
        <div className="card-head"><h3>Abbonamenti con il pagamento in sospeso</h3></div>
        {!dati.abbonamenti.length ? <Vuoto icona="ok" titolo="Nessun abbonamento in sospeso" /> : (
          <>
            <table className="tabella"><thead><tr><th>Cliente</th><th>Situazione</th><th className="num">Importo</th><th>Prossimi passi di Nyxa</th><th>Solleciti</th><th /></tr></thead>
              <tbody>{dati.abbonamenti.map((a) => (
                <tr key={a.abbonamento_id}>
                  <td><a href={`#/clienti/${a.cliente_id}`}><b>{a.cliente_nome}</b></a><div className="tiny muted">{a.email}</div></td>
                  <td>{a.stato === 'pending_payment' ? <Badge c="ambra">Primo pagamento mai arrivato</Badge> : <Badge c="rosso">Addebito non riuscito{a.tentativi_falliti > 1 ? ` (${a.tentativi_falliti} volte)` : ''}</Badge>}
                    {a.in_ritardo_dal && <div className="tiny muted">dal {data(a.in_ritardo_dal)}</div>}</td>
                  <td className="num"><b>{euro(a.residuo)}</b></td>
                  <td className="small">{a.prossimo_tentativo && <>Nuovo addebito il {data(a.prossimo_tentativo)}<br /></>}{a.chiusura_il && <span style={{ color: 'var(--red)' }}>Chiusura dell'account il {data(a.chiusura_il)}</span>}</td>
                  <td className="small">{a.solleciti ? <>{a.solleciti} · </> : null}{a.ultimo_sollecito_il ? relativo(a.ultimo_sollecito_il) : <span className="faint">nessuno</span>}</td>
                  <td className="right"><Btn sm icona="campana" onClick={() => setVoce(a)}>Sollecita</Btn></td>
                </tr>
              ))}</tbody>
            </table>
            <div className="card-body"><Avviso>Per i privati Nyxa ritenta l'addebito da sola e manda un'email a ogni tentativo non riuscito: il sollecito da qui è un promemoria in più.</Avviso></div>
          </>
        )}
      </div>
      {voce && <FinestraSollecito voce={voce} onChiudi={() => setVoce(null)} onFatto={() => { setVoce(null); ricarica(); }} />}
    </>
  );
}

function Storico() {
  const { dati, caricamento } = useDati('/solleciti/storico');
  if (!dati) return caricamento ? <Caricamento /> : null;
  return (
    <div className="card">
      {!dati.length ? <Vuoto icona="campana" titolo="Nessun sollecito ancora" /> : (
        <table className="tabella"><thead><tr><th>Quando</th><th>Cliente</th><th>Per</th><th>Canale</th><th className="num">Importo</th><th>Nota</th><th>Da</th></tr></thead>
          <tbody>{dati.map((x) => (
            <tr key={x.id}>
              <td className="nowrap small">{dataOra(x.il)}</td>
              <td>{x.cliente_id ? <a href={`#/clienti/${x.cliente_id}`}>{x.cliente_nome}</a> : '—'}</td>
              <td className="small">{x.documento_id ? <a href={`#/documenti/${x.documento_id}`}>Fattura n. {x.numero}{x.sezionale ? '/' + x.sezionale : ''}</a> : 'Abbonamento'}</td>
              <td><Badge c={CANALI[x.canale]?.[1]}>{CANALI[x.canale]?.[0] || x.canale}</Badge></td>
              <td className="num">{euro(x.importo)}</td>
              <td className="small" style={{ maxWidth: 320 }}>{x.nota || <span className="faint">—</span>}</td>
              <td className="small">{x.automatico ? <span className="muted">automatico</span> : x.utente_nome || '—'}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}
