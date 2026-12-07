import React, { useState } from 'react';
import { Marchio } from '../icone.jsx';
import { post } from '../api.js';

export default function Accesso({ primoAvvio, onEntrato }) {
  const [v, setV] = useState({ username: '', password: '', ripeti: '', nome: '', azienda: '' });
  const [err, setErr] = useState('');
  const [occupato, setOccupato] = useState(false);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });

  const invia = async (e) => {
    e.preventDefault();
    setErr('');
    if (primoAvvio && v.password !== v.ripeti) return setErr('Le due password non coincidono');
    setOccupato(true);
    try {
      if (primoAvvio) await post('/setup', { username: v.username, password: v.password, nome: v.nome, azienda: v.azienda });
      else await post('/login', { username: v.username, password: v.password });
      onEntrato();
    } catch (x) { setErr(x.message); } finally { setOccupato(false); }
  };

  return (
    <div className="accesso">
      <div className="accesso-arte">
        <div className="row" style={{ gap: 12 }}><Marchio s={38} /><b style={{ color: '#fff', fontSize: 20, letterSpacing: '.02em' }}>Nautilus</b></div>
        <div>
          <h1>Clienti, agenda e fatture elettroniche in un posto solo.</h1>
          <p>Gira su questo computer e parla con Danea Easyfatt: le fatture partono verso lo SdI, quelle ricevute tornano qui.</p>
        </div>
        <svg className="spirale" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 12a20 20 0 1 0 20 20c0-6-4.5-10.5-10-10.5S32 26 32 31.5a5.5 5.5 0 0 0 11 0" fill="none" stroke="#5fd4cf" strokeWidth="2" /></svg>
        <small style={{ color: '#6f8ca0' }}>I dati restano nella cartella «dati» di questo computer.</small>
      </div>
      <div className="accesso-form">
        <form className="card" onSubmit={invia}>
          <h2>{primoAvvio ? 'Benvenuto in Nautilus' : 'Accedi'}</h2>
          <p className="muted" style={{ marginTop: 4 }}>{primoAvvio ? 'Crea l\'amministratore: potrai aggiungere colleghi e consulenti dopo.' : 'Entra con il tuo nome utente.'}</p>
          <div className="col" style={{ gap: 12, marginTop: 16 }}>
            {primoAvvio && (
              <>
                <label className="field"><span>Nome dell'azienda</span><input className="input" value={v.azienda} onChange={set('azienda')} placeholder="Es. Acqua Viva S.r.l." /></label>
                <label className="field"><span>Il tuo nome</span><input className="input" value={v.nome} onChange={set('nome')} placeholder="Es. Lorenzo" /></label>
              </>
            )}
            <label className="field"><span>Nome utente</span><input className="input" value={v.username} onChange={set('username')} autoComplete="username" autoFocus required /></label>
            <label className="field"><span>Password</span><input className="input" type="password" value={v.password} onChange={set('password')} autoComplete={primoAvvio ? 'new-password' : 'current-password'} required />{primoAvvio && <small className="hint">Almeno 8 caratteri</small>}</label>
            {primoAvvio && <label className="field"><span>Ripeti la password</span><input className="input" type="password" value={v.ripeti} onChange={set('ripeti')} autoComplete="new-password" required /></label>}
            {err && <div className="avviso-box rosso">{err}</div>}
            <button className="btn primario" type="submit" disabled={occupato} style={{ height: 40 }}>{occupato ? <span className="spinner" /> : primoAvvio ? 'Crea e inizia' : 'Accedi'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
