// Un privato abbonato a Nyxa, gestito da Nautilus: Variante, stato, contatti, sospensione, dark web.
// L'id su Nyxa è quello dopo «u:» nel nyxa_id del cliente. Eliminazione e reset della 2FA restano sul pannello di Nyxa.
import React, { useState } from 'react';
import Icona from '../icone.jsx';
import { Avviso, Badge, Btn, Campo, Caricamento, Card, Input, Modale, Scelta, Spunta, Vuoto, useApp, useAzione, useConferma, useDati } from '../ui.jsx';
import { get, post, put } from '../api.js';
import { data, euro } from '../formato.js';
import { NX, RISCHIO, Sospensione } from './AziendaNyxa.jsx';
import { PIANI, STATI_ABB } from './Abbonamenti.jsx';

const enc = encodeURIComponent;
export const PIANI_VENDITA = [['base', 'Base'], ['completo', 'Completo'], ['totale', 'Totale']];
// Stati che si impostano a mano (sospensione e riattivazione hanno il loro pulsante, con l'email).
const STATI_MANUALI = [['active', 'Attivo'], ['paused', 'In pausa'], ['cancelled', 'Disdetto']];

/** Carica il privato da Nyxa cercandolo per email (Nyxa non ha la lettura del singolo). */
function usePrivato(uid, email) {
  return useDati(uid ? NX(`/private-users?search=${enc(email || '')}`) : null, [uid]);
}

export default function PrivatoNyxa({ uid, email }) {
  const { dati, errore, caricamento, ricarica } = usePrivato(uid, email);
  const [tutti, setTutti] = useState(null);
  const u = (dati || []).find((x) => String(x.id) === String(uid)) || (tutti || []).find((x) => String(x.id) === String(uid));
  if (errore) return <Avviso tipo="ambra">Nyxa non risponde: {errore.message}</Avviso>;
  if (!dati) return caricamento ? <Caricamento /> : null;
  if (!u) {
    if (!tutti) { get(NX('/private-users')).then(setTutti).catch(() => setTutti([])); return <Caricamento />; }
    return <Vuoto icona="clienti" titolo="Non trovato su Nyxa">L'account potrebbe essere stato eliminato dal pannello di Nyxa.</Vuoto>;
  }
  return <SchedaPrivato u={u} ricarica={() => { setTutti(null); ricarica(); }} />;
}

function SchedaPrivato({ u, ricarica }) {
  const { admin, toast } = useApp();
  const [modifica, setModifica] = useState(false);
  const [sospendi, setSospendi] = useState(false);
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const sosp = u.status === 'suspended';
  const riattiva = async () => { if (await conferma(`Riattivare l'account di ${u.name || u.email}?`, { ok: 'Riattiva' })) { await esegui(() => post(NX(`/private-users/${enc(u.id)}/unsuspend`)), 'Account riattivato'); ricarica(); } };
  const controlla = async () => { const r = await esegui(() => post(NX(`/private-users/${enc(u.id)}/scan`))); if (r) { toast(r.found ? `Trovate ${r.found} nuove violazioni` : 'Controllo fatto: niente di nuovo'); ricarica(); } };
  const avvisa = async (b) => { await esegui(() => post(NX(`/private-users/${enc(u.id)}/breaches/${enc(b.id)}/notify`)), 'Avviso inviato'); ricarica(); };
  const violazioni = u.breaches || [];
  const servizi = u.suite?.subscriptions || [];
  return (
    <>
      {sosp && (
        <Avviso tipo="rosso"><b>Account sospeso</b>{u.suspension?.at ? ` il ${data(u.suspension.at)}` : ''}: {u.suspension?.reason || 'motivo non indicato'}
          {admin && <div className="mt"><Btn sm v="primario" onClick={riattiva} disabled={occupato}>Riattiva</Btn></div>}
        </Avviso>
      )}
      <div className="grid g2 mt">
        <Card titolo="Abbonamento su Nyxa" icona="ripeti" azioni={<Btn sm v="ghost" icona="modifica" onClick={() => setModifica(true)}>Modifica</Btn>}>
          <dl className="dati-lista">
            <dt>Variante</dt><dd><b>{PIANI[u.plan] || u.plan}</b>{u.planPrice != null ? <span className="muted"> · {euro(u.planPrice)} a rinnovo</span> : null}</dd>
            <dt>Stato</dt><dd><Badge c={STATI_ABB[u.status]?.[1]}>{STATI_ABB[u.status]?.[0] || u.status}</Badge></dd>
            <dt>Email</dt><dd>{u.email}</dd>
            <dt>Telefono</dt><dd>{u.phone || '—'}</dd>
            <dt>Iscritto il</dt><dd>{data(u.createdAt)}</dd>
            {u.family && <><dt>Famiglia</dt><dd>{u.family.role === 'owner' ? `Titolare, ${u.family.members?.length || 0} familiari` : 'Familiare'}</dd></>}
            {u.orgName && <><dt>Invitato da</dt><dd>{u.orgName}</dd></>}
            <dt>Comunicazioni</dt><dd>{u.unsubscribed ? 'Disiscritto' : 'Le riceve'}</dd>
          </dl>
          {admin && !sosp && <div className="mt"><Btn sm v="ghost" icona="attenzione" onClick={() => setSospendi(true)}>Sospendi l'account…</Btn></div>}
        </Card>
        <Card titolo="Servizi della Suite" icona="stella">
          {!servizi.length ? <p className="small muted" style={{ margin: 0 }}>Nessun servizio in più oltre alla Variante.</p> : (
            <table className="tabella">
              <tbody>{servizi.map((s) => (
                <tr key={s.id}><td>{s.label}{s.qty ? ` × ${s.qty}` : ''}</td><td className="num">{s.free ? <Badge c="verde" nodot>gratis{s.freeUntil ? ` fino al ${data(s.freeUntil)}` : ''}</Badge> : euro(s.monthly)}</td></tr>
              ))}</tbody>
            </table>
          )}
          {servizi.length > 0 && <p className="small muted mt">Totale Suite: {euro(u.suite?.cost)} al mese</p>}
          {u.suite?.redeemedCodes?.length > 0 && <p className="small muted mt">Codici usati: {u.suite.redeemedCodes.map((c) => (typeof c === 'string' ? c : c.code)).join(', ')}</p>}
        </Card>
      </div>
      <div className="card mt">
        <div className="card-head"><h3><Icona n="occhio" s={16} /> Dark web</h3><Btn sm icona="aggiorna" onClick={controlla} disabled={occupato}>Controlla adesso</Btn></div>
        {!violazioni.length ? <Vuoto icona="scudo">Nessuna violazione trovata.</Vuoto> : (
          <table className="tabella">
            <thead><tr><th>Fonte</th><th>Rischio</th><th>Dati esposti</th><th>Trovata</th><th>Avviso</th></tr></thead>
            <tbody>{violazioni.map((b) => (
              <tr key={b.id}>
                <td className="small">{typeof b.source === 'string' ? b.source : b.email || '—'}</td>
                <td><Badge c={RISCHIO[b.riskLevel]?.[1]}>{RISCHIO[b.riskLevel]?.[0] || b.riskLevel || '—'}</Badge></td>
                <td className="small">{(b.dataClasses || []).slice(0, 4).join(', ') || '—'}</td>
                <td className="small nowrap">{data(b.discoveredAt)}</td>
                <td>{b.notifiedAt ? <span className="small muted">Avvisato il {data(b.notifiedAt)}</span> : <Btn sm icona="posta" onClick={() => avvisa(b)} disabled={occupato}>Avvisa</Btn>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {modifica && <ModificaPrivato u={u} onChiudi={(ok) => { setModifica(false); if (ok) ricarica(); }} />}
      {sospendi && <Sospensione titolo={`Sospendi ${u.name || u.email}`} percorso={`/private-users/${enc(u.id)}/suspend`} chi="La persona" onChiudi={(ok) => { setSospendi(false); if (ok) ricarica(); }} />}
    </>
  );
}

function ModificaPrivato({ u, onChiudi }) {
  const [v, setV] = useState({ name: u.name || '', phone: u.phone || '', plan: u.plan, status: u.status, unsubscribed: !!u.unsubscribed });
  const [esegui, occupato] = useAzione();
  const stati = STATI_MANUALI.some(([k]) => k === u.status) ? STATI_MANUALI : [[u.status, STATI_ABB[u.status]?.[0] || u.status], ...STATI_MANUALI];
  const piani = PIANI_VENDITA.some(([k]) => k === u.plan) ? PIANI_VENDITA : [[u.plan, `${PIANI[u.plan] || u.plan} (non più in vendita)`], ...PIANI_VENDITA];
  const salva = async () => {
    const campi = { name: v.name, phone: v.phone, unsubscribed: v.unsubscribed };
    if (v.plan !== u.plan) campi.plan = v.plan;
    if (v.status !== u.status) campi.status = v.status;
    await esegui(() => put(NX(`/private-users/${enc(u.id)}`), campi), 'Abbonato aggiornato su Nyxa');
    onChiudi(true);
  };
  return (
    <Modale titolo={u.name || u.email} onChiudi={() => onChiudi(false)} onInvia={salva}
      piede={<><Btn onClick={() => onChiudi(false)}>Annulla</Btn><Btn v="primario" type="submit" disabled={occupato}>Salva su Nyxa</Btn></>}>
      <div className="form-grid">
        <Campo label="Nome e cognome" className="c7"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Campo>
        <Campo label="Telefono" className="c5"><Input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Campo>
        <Campo label="Variante" className="c6" hint={v.plan !== u.plan ? 'Il nuovo prezzo vale dal prossimo rinnovo' : undefined}><Scelta opzioni={piani} value={v.plan} onChange={(e) => setV({ ...v, plan: e.target.value })} disabled={u.status === 'suspended'} /></Campo>
        <Campo label="Stato" className="c6" hint={u.status === 'suspended' ? 'Per riattivarlo usa «Riattiva»' : 'Per sospendere usa «Sospendi l\'account», che avvisa la persona'}><Scelta opzioni={stati} value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })} disabled={u.status === 'suspended'} /></Campo>
        <div className="c12"><Spunta label="Disiscritto dalle comunicazioni (newsletter e novità)" checked={v.unsubscribed} onChange={(x) => setV({ ...v, unsubscribed: x })} /></div>
      </div>
    </Modale>
  );
}

/** Nuovo abbonato privato creato su Nyxa: riceve l'email di benvenuto con la password. */
export function NuovoPrivato({ iniziale = {}, onChiudi }) {
  const [v, setV] = useState({ email: iniziale.email || '', name: iniziale.name || '', phone: iniziale.phone || '', plan: 'completo' });
  const [esegui, occupato] = useAzione();
  const salva = async () => {
    const u = await esegui(() => post(NX('/private-users'), v), 'Abbonato creato su Nyxa: ha ricevuto l\'email di benvenuto');
    try { await post('/nyxa/sincronizza'); } catch { /* lo porterà la prossima sincronizzazione */ }
    onChiudi(u);
  };
  return (
    <Modale titolo="Nuovo abbonato privato" onChiudi={() => onChiudi(null)} onInvia={salva}
      piede={<><Btn onClick={() => onChiudi(null)}>Annulla</Btn><Btn v="primario" type="submit" disabled={occupato || !v.email}>Crea su Nyxa</Btn></>}>
      <Avviso>Nyxa crea l'account e manda alla persona l'email di benvenuto con la password provvisoria. Il pagamento lo imposta lei dall'app.</Avviso>
      <div className="form-grid mt">
        <Campo label="Email" obbl className="c12"><Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} autoFocus /></Campo>
        <Campo label="Nome e cognome" className="c7"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Campo>
        <Campo label="Telefono" className="c5"><Input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Campo>
        <Campo label="Variante" className="c12"><Scelta opzioni={PIANI_VENDITA} value={v.plan} onChange={(e) => setV({ ...v, plan: e.target.value })} /></Campo>
      </div>
    </Modale>
  );
}
