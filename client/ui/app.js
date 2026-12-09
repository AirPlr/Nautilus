// Pagina locale del programma Nautilus: ritrova l'ultimo server, cerca quelli in rete o usa l'indirizzo scritto a mano.
const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);
const scegli = new URLSearchParams(location.search).has('scegli');

function mostra(sezione) {
  $('avvio').hidden = sezione !== 'avvio';
  $('scelta').hidden = sezione !== 'scelta';
}
function avviso(testo) { $('avviso').textContent = testo || ''; $('avviso').hidden = !testo; }

async function apri(server) {
  mostra('avvio');
  $('avvio-testo').textContent = `Apro Nautilus${server.azienda ? ` di ${server.azienda}` : ''}…`;
  try { await invoke('apri_server', { server }); } catch (e) { mostra('scelta'); avviso(String(e)); }
}

async function collega(indirizzo) {
  avviso('');
  const bottone = document.querySelector('#manuale button');
  bottone.disabled = true; bottone.textContent = 'Controllo…';
  try { await apri(await invoke('verifica_server', { indirizzo })); }
  catch (e) { avviso(String(e)); }
  finally { bottone.disabled = false; bottone.textContent = 'Collega'; }
}

async function cerca() {
  const b = $('cerca');
  b.disabled = true; b.textContent = 'Cerco…';
  $('vuota').hidden = true;
  $('lista').innerHTML = '<li class="stato"><span class="giro"></span>Cerco Nautilus nella rete…</li>';
  let trovati = [];
  try { trovati = await invoke('cerca_server'); } catch { trovati = []; }
  $('lista').innerHTML = '';
  for (const s of trovati) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    const testo = document.createElement('span');
    const nome = document.createElement('b');
    nome.textContent = s.azienda || 'Nautilus';
    const dove = document.createElement('small');
    dove.textContent = `${s.url.replace(/^https?:\/\//, '')} · versione ${s.versione}`;
    testo.append(nome, dove);
    const freccia = document.createElement('span');
    freccia.className = 'freccia'; freccia.textContent = 'Apri →';
    btn.append(testo, freccia);
    btn.addEventListener('click', () => apri(s));
    li.append(btn);
    $('lista').append(li);
  }
  $('vuota').hidden = trovati.length > 0;
  b.disabled = false; b.textContent = 'Cerca di nuovo';
  return trovati;
}

$('cerca').addEventListener('click', cerca);
$('manuale').addEventListener('submit', (e) => { e.preventDefault(); collega($('indirizzo').value); });

(async () => {
  const conf = await invoke('leggi_config').catch(() => ({}));
  if (conf.ultimo) $('indirizzo').value = conf.ultimo.url.replace(/^http:\/\//, '');
  // All'avvio si riapre l'ultimo server, se risponde; dal menu «Cambia server…» si sceglie sempre.
  if (conf.ultimo && !scegli) {
    mostra('avvio');
    $('avvio-testo').textContent = `Collegamento a ${conf.ultimo.azienda || conf.ultimo.url}…`;
    try { return await apri(await invoke('verifica_server', { indirizzo: conf.ultimo.url })); }
    catch (e) { avviso(`${String(e)} Scegli un altro server o riprova.`); }
  }
  mostra('scelta');
  const trovati = await cerca();
  // Un solo Nautilus in rete e nessuna scelta precedente: si apre da solo.
  if (!conf.ultimo && !scegli && trovati.length === 1) apri(trovati[0]);
})();
