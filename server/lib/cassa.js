// Cassa: quanto entra e quanto esce, ora e nelle prossime settimane.
// Entrate previste = scadenze aperte delle fatture + rinnovi degli abbonamenti dei privati (con il rinnovo automatico acceso)
// e dei contratti delle aziende alla scadenza, se non disdetti (rinnovo tacito, Termini C.5);
// uscite previste = scadenze aperte delle fatture dei fornitori. Il saldo di partenza è quello inserito a mano
// (Cassa → «Saldo in banca»), finché il conto non è collegato.
// Incassato = scadenze delle fatture segnate pagate + pagamenti online di Nyxa che non corrispondono a una fattura di Nautilus
// (abbonamenti dei privati): così una fattura pagata online non si conta due volte.
const db = require('../db');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const iso = (d) => d.toISOString().slice(0, 10);
const giorno = (s) => new Date(`${String(s).slice(0, 10)}T12:00:00`);
const piuGiorni = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const piuMesi = (d, n) => { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; };
const lunedi = (d) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
// Quota mensile: i contratti delle aziende si pagano in anticipo per 1, 2 o 3 anni (C.4), si spalmano sui mesi.
const mensile = (a) => (a.tipo === 'azienda' ? a.prezzo / (12 * (a.anni || 1)) : a.periodo === 'annual' ? a.prezzo / 12 : a.prezzo);
const MENSILE_SQL = "CASE WHEN tipo = 'azienda' THEN prezzo / (12.0 * COALESCE(anni, 1)) WHEN periodo = 'annual' THEN prezzo / 12.0 ELSE prezzo END";

function kpiAbbonamenti() {
  const attivi = db.all("SELECT * FROM abbonamenti WHERE stato = 'active' AND pagante = 1");
  const mrr = r2(attivi.filter((a) => a.rinnovo_auto).reduce((t, a) => t + mensile(a), 0));
  const sospesi = db.all("SELECT * FROM abbonamenti WHERE stato IN ('past_due','pending_payment')");
  const n = (sql) => db.get(sql).n;
  const perPiano = db.all(`SELECT tipo, piano, periodo, COUNT(*) AS abbonati, ROUND(SUM(${MENSILE_SQL}), 2) AS mrr
    FROM abbonamenti WHERE stato = 'active' AND pagante = 1 GROUP BY tipo, piano, periodo ORDER BY mrr DESC`);
  const tra90 = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  const termini = db.all("SELECT * FROM abbonamenti WHERE tipo = 'azienda' AND stato = 'active' AND rinnovo_auto = 1 AND termine_disdetta IS NOT NULL AND substr(termine_disdetta, 1, 10) BETWEEN date('now') AND ?", tra90);
  return {
    mrr, arr: r2(mrr * 12), attivi: attivi.length, in_disdetta: attivi.filter((a) => !a.rinnovo_auto).length,
    in_sospeso: sospesi.length, in_sospeso_importo: r2(sospesi.reduce((t, a) => t + a.prezzo, 0)),
    nuovi_30gg: n("SELECT COUNT(*) AS n FROM abbonamenti WHERE iniziato_il >= date('now','-30 days') AND pagante = 1"),
    disdetti_30gg: n("SELECT COUNT(*) AS n FROM abbonamenti WHERE disdetto_il >= date('now','-30 days')"),
    arpu: attivi.length ? r2(mrr / attivi.length) : 0, per_piano: perPiano,
    mrr_privati: r2(attivi.filter((a) => a.rinnovo_auto && a.tipo !== 'azienda').reduce((t, a) => t + mensile(a), 0)),
    mrr_aziende: r2(attivi.filter((a) => a.rinnovo_auto && a.tipo === 'azienda').reduce((t, a) => t + mensile(a), 0)),
    contratti_aziende: attivi.filter((a) => a.tipo === 'azienda').length,
    // Termine di disdetta (6 mesi prima della scadenza, C.5) nei prossimi 90 giorni: NYXA non avvisa il cliente, lo sappiamo noi.
    termini_disdetta_vicini: termini.length,
  };
}

/** Rinnovi previsti fino a `fino` (Date): i mensili si ripetono ogni mese, gli annuali una volta. */
function rinnoviPrevisti(fino) {
  const out = [];
  for (const a of db.all("SELECT * FROM abbonamenti WHERE stato = 'active' AND pagante = 1 AND rinnovo_auto = 1 AND prossimo_rinnovo IS NOT NULL")) {
    let d = giorno(a.prossimo_rinnovo);
    const importo = a.prossimo_importo || a.prezzo;
    for (let i = 0; d <= fino && i < 60; i++) {
      out.push({ data: iso(d), importo: i === 0 ? importo : a.prezzo, abbonamento_id: a.id });
      if (a.periodo === 'annual' || a.tipo === 'azienda') break;
      d = piuMesi(d, 1);
    }
  }
  return out;
}

function riepilogo({ settimane = 12 } = {}) {
  settimane = Math.min(Math.max(Number(settimane) || 12, 4), 52);
  const oggi = giorno(new Date().toISOString());
  const inizio = lunedi(oggi);
  const fine = piuGiorni(inizio, settimane * 7 - 1);
  const conf = db.getSetting('cassa', {});

  const aperteEntrata = db.all("SELECT s.data, s.importo FROM scadenze s JOIN documenti d ON d.id = s.documento_id WHERE s.direzione = 'entrata' AND s.pagato_il IS NULL AND d.stato = 'emesso'");
  const aperteUscita = db.all("SELECT data, importo FROM scadenze WHERE direzione = 'uscita' AND pagato_il IS NULL");
  const rinnovi = rinnoviPrevisti(fine);
  const scadutoEntrata = r2(aperteEntrata.filter((s) => giorno(s.data) < oggi).reduce((t, s) => t + s.importo, 0));
  const scadutoUscita = r2(aperteUscita.filter((s) => giorno(s.data) < oggi).reduce((t, s) => t + s.importo, 0));

  let saldo = conf.saldo != null ? Number(conf.saldo) : null;
  const previsione = [];
  for (let w = 0; w < settimane; w++) {
    const da = piuGiorni(inizio, w * 7); const a = piuGiorni(da, 6);
    // Da oggi in poi: lo scaduto non pagato resta a parte (riquadro «Scaduto»), non si dà per incassato.
    const inSett = (s) => { const g = giorno(s.data); return g >= da && g <= a && g >= oggi; };
    const fatture = r2(aperteEntrata.filter(inSett).reduce((t, s) => t + s.importo, 0));
    const abbonamenti = r2(rinnovi.filter(inSett).reduce((t, s) => t + s.importo, 0));
    const uscite = r2(aperteUscita.filter(inSett).reduce((t, s) => t + s.importo, 0));
    if (saldo != null) saldo = r2(saldo + fatture + abbonamenti - uscite);
    previsione.push({ da: iso(da), a: iso(a), entrate_fatture: fatture, entrate_abbonamenti: abbonamenti, uscite, netto: r2(fatture + abbonamenti - uscite), saldo });
  }

  // Ultimi 6 mesi: incassato e pagato.
  const mesi = [];
  for (let i = 5; i >= 0; i--) {
    const m = piuMesi(new Date(oggi.getFullYear(), oggi.getMonth(), 1, 12), -i);
    const chiave = iso(m).slice(0, 7);
    const fatt = db.get("SELECT COALESCE(SUM(importo),0) AS t FROM scadenze WHERE direzione = 'entrata' AND substr(pagato_il,1,7) = ?", chiave).t;
    const online = db.get("SELECT COALESCE(SUM(importo),0) AS t FROM pagamenti_online WHERE stato = 'paid' AND documento_id IS NULL AND substr(pagato_il,1,7) = ?", chiave).t;
    const pagato = db.get("SELECT COALESCE(SUM(importo),0) AS t FROM scadenze WHERE direzione = 'uscita' AND substr(pagato_il,1,7) = ?", chiave).t;
    mesi.push({ mese: chiave, incassato_fatture: r2(fatt), incassato_online: r2(online), incassato: r2(fatt + online), pagato: r2(pagato), netto: r2(fatt + online - pagato) });
  }

  const tot = (l) => r2(l.reduce((t, x) => t + x, 0));
  return {
    saldo_iniziale: conf.saldo != null ? { importo: Number(conf.saldo), il: conf.saldo_il || null } : null,
    abbonamenti: kpiAbbonamenti(),
    scaduto: { entrate: scadutoEntrata, uscite: scadutoUscita },
    prossimi_30gg: {
      entrate: tot([...aperteEntrata, ...rinnovi].filter((s) => giorno(s.data) >= oggi && giorno(s.data) <= piuGiorni(oggi, 30)).map((s) => s.importo)),
      uscite: tot(aperteUscita.filter((s) => giorno(s.data) >= oggi && giorno(s.data) <= piuGiorni(oggi, 30)).map((s) => s.importo)),
    },
    previsione, mesi,
  };
}

function salvaSaldo(importo, il) {
  const v = importo === null || importo === '' ? null : Number(String(importo).replace(',', '.'));
  if (v !== null && !Number.isFinite(v)) throw Object.assign(new Error('Importo non valido'), { status: 400 });
  db.setSetting('cassa', { ...db.getSetting('cassa', {}), saldo: v, saldo_il: v === null ? null : (il || new Date().toISOString().slice(0, 10)) });
  return db.getSetting('cassa', {});
}

module.exports = { riepilogo, kpiAbbonamenti, rinnoviPrevisti, salvaSaldo };
