// Modulo dell'appuntamento: nuovo o modifica, con esito (venduto, richiamo) e consulenti.
import React, { useState } from 'react';
import { Avviso, Btn, Campo, Input, Area, Modale, Scelta, SceltaCliente, Spunta, useApp, useConferma, useDati, useModulo } from '../ui.jsx';
import { del, post, put } from '../api.js';
import { STATI_APP, aggiungiGiorni, oggiIso } from '../formato.js';

export default function AppuntamentoForm({ app, iniziale = {}, onChiudi, onSalvato }) {
  const { toast, utente } = useApp();
  const conferma = useConferma();
  const { dati: imp } = useDati('/impostazioni');
  const { dati: consulenti } = useDati('/consulenti');
  const base = app || {
    cliente_id: null, cliente_nome: '', tipologia: 'Dimostrazione', inizio: `${oggiIso()}T09:00`, fine: '', luogo: '', stato: 'programmato',
    venduto: false, importo_venduto: '', nominativi_raccolti: '', appuntamenti_personali: '', data_richiamo: '', includi_report: true, esito: '', note: '', titolo: '',
    consulenti: utente.consulente_id ? [utente.consulente_id] : [], ...iniziale,
  };
  const f = useModulo({ ...base, inizio: (base.inizio || '').slice(0, 16), fine: (base.fine || '').slice(0, 16) });
  const { v, set, campo } = f;
  const [occupato, setOccupato] = useState(false);
  const tipologie = imp?.appuntamenti?.tipologie || ['Dimostrazione', 'Assistenza', 'Consumabili', 'Consulenza', 'Altro'];

  const salva = async () => {
    setOccupato(true);
    try {
      const corpo = { ...v, cliente_nome: undefined };
      const r = app ? await put(`/appuntamenti/${app.id}`, corpo) : await post('/appuntamenti', corpo);
      if (v.venduto && !app?.venduto) toast('Vendita registrata: richiami post-vendita e provvigioni pianificati');
      else toast(app ? 'Appuntamento aggiornato' : 'Appuntamento creato');
      onSalvato(r);
    } catch (e) { if (e.campi) f.setErrori(e.campi); toast(e.message, 'errore'); } finally { setOccupato(false); }
  };
  const elimina = async () => {
    if (!(await conferma('Eliminare l\'appuntamento? Se era una vendita, spariscono anche i richiami da fare e le provvigioni non liquidate.', { ok: 'Elimina', pericolo: true }))) return;
    await del(`/appuntamenti/${app.id}`); toast('Appuntamento eliminato'); onSalvato(null);
  };
  const toggleCons = (id) => set('consulenti', v.consulenti.includes(id) ? v.consulenti.filter((x) => x !== id) : [...v.consulenti, id]);

  return (
    <Modale titolo={app ? 'Appuntamento' : 'Nuovo appuntamento'} onChiudi={onChiudi} larghezza="largo" onInvia={salva}
      piede={<>
        {app && <Btn v="ghost" icona="cestino" onClick={elimina} style={{ marginRight: 'auto', color: 'var(--red)' }}>Elimina</Btn>}
        <Btn onClick={onChiudi}>Annulla</Btn>
        <button className="btn primario" type="submit" disabled={occupato}>Salva</button>
      </>}>
      <div className="form-grid">
        <Campo label="Cliente" className="c8"><SceltaCliente valore={v.cliente_id} nome={v.cliente_nome} onChange={(c) => { set('cliente_id', c.id); set('cliente_nome', c.nome_visualizzato); if (!v.luogo) set('luogo', [c.indirizzo, c.comune].filter(Boolean).join(', ')); }} autoFocus={!app && !v.cliente_id} /></Campo>
        <Campo label="Tipologia" className="c4"><Scelta opzioni={tipologie.map((t) => [t, t])} value={v.tipologia} onChange={(e) => set('tipologia', e.target.value)} /></Campo>
        {!v.cliente_id && <Campo label="Titolo (se senza cliente)" className="c12"><Input {...campo('titolo')} placeholder="Es. Riunione di zona" /></Campo>}
        <Campo label="Inizio" obbl className="c4" err={f.errori.inizio}><Input type="datetime-local" {...campo('inizio')} required /></Campo>
        <Campo label="Fine" className="c4"><Input type="datetime-local" {...campo('fine')} /></Campo>
        <Campo label="Stato" className="c4"><Scelta opzioni={STATI_APP} value={v.stato} onChange={(e) => { set('stato', e.target.value); if (e.target.value === 'da_richiamare' && !v.data_richiamo) set('data_richiamo', aggiungiGiorni(oggiIso(), 7)); }} /></Campo>
        <Campo label="Luogo" className="c12"><Input {...campo('luogo')} placeholder="Indirizzo dell'appuntamento" /></Campo>

        <div className="c12">
          <span className="small muted">Consulenti</span>
          <div className="row-wrap" style={{ marginTop: 6, gap: 6 }}>
            {(consulenti || []).filter((c) => c.attivo || v.consulenti.includes(c.id)).map((c) => (
              <button type="button" key={c.id} className={`chip ${v.consulenti.includes(c.id) ? 'on' : ''}`} onClick={() => toggleCons(c.id)} disabled={utente.ruolo === 'consulente' && c.id === utente.consulente_id}>
                <span className="dot" style={{ background: c.colore || 'var(--accent)' }} />{c.nome}
              </button>
            ))}
            {consulenti?.length === 0 && <span className="small faint">Nessun consulente: aggiungili in Rete vendita.</span>}
          </div>
        </div>

        {(v.stato === 'concluso' || v.venduto) && (
          <>
            <div className="sezione-form">Esito</div>
            <div className="c4" style={{ alignSelf: 'end', paddingBottom: 8 }}><Spunta label="Venduto" checked={v.venduto} onChange={(x) => set('venduto', x)} /></div>
            <Campo label="Importo venduto €" className="c4"><Input type="number" step="0.01" min="0" {...campo('importo_venduto')} disabled={!v.venduto} /></Campo>
            <Campo label="Nominativi raccolti" className="c2"><Input type="number" min="0" {...campo('nominativi_raccolti')} /></Campo>
            <Campo label="App. personali" className="c2"><Input type="number" min="0" {...campo('appuntamenti_personali')} /></Campo>
            {v.venduto && !app?.venduto && <div className="c12"><Avviso tipo="verde">Salvando partono i richiami post-vendita (14 nei prossimi 3 anni), il cliente passa a «Cliente» e maturano le provvigioni dei consulenti.</Avviso></div>}
          </>
        )}
        {v.stato === 'da_richiamare' && <Campo label="Richiamare il" className="c4" err={f.errori.data_richiamo}><Input type="date" {...campo('data_richiamo')} /></Campo>}
        <Campo label="Esito / resoconto" className="c12"><Area rows={2} {...campo('esito')} /></Campo>
        <Campo label="Note" className="c12"><Area rows={2} {...campo('note')} /></Campo>
        <div className="c12"><Spunta label="Conta nei report" checked={v.includi_report} onChange={(x) => set('includi_report', x)} /></div>
      </div>
    </Modale>
  );
}
