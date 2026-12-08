# Nautilus

CRM locale con fatturazione elettronica e collegamento a **Danea Easyfatt**, con connettore per **Nyxa**.
Gira sul computer dell'ufficio (nessun cloud): i dati restano in un file SQLite nella cartella `dati/`.

Cosa fa:

- **Clienti**: anagrafica completa con validazione di partita IVA, codice fiscale, codice destinatario e PEC, referenti, diario dei contatti, unione dei doppioni.
- **Documenti**: fatture, note di credito, preventivi e proforma, con PDF, invio per email, incassi e scadenze.
- **Fatturazione elettronica**:
  - *invio*: genera l'XML FatturaPA 1.2.2 (validato) e passa i documenti a Easyfatt, che li firma e li manda allo SdI;
  - *ricezione*: importa fatture passive (XML e P7M) e ricevute SdI, abbinandole ai documenti emessi.
- **Scadenzario** di entrate e uscite, **report** di fatturato e vendite con esportazioni CSV.
- **Cassa**: saldo in banca e previsione settimana per settimana di entrate (fatture e rinnovi degli abbonamenti) e uscite.
- **Solleciti** di pagamento per aziende e privati: via Nyxa, per email con la fattura in PDF o registrando la telefonata; automatici ai giorni di ritardo scelti.
- **Assistenza**: ticket con priorità, categorie, assegnazione, tempi di prima risposta (SLA), conversazione e note interne.
- In base a come vende l'azienda: **agenda** e appuntamenti, **richiami** post-vendita, **rete vendita** con provvigioni, **trattative** in kanban;
  per la vendita online, **abbonamenti** dei privati, **pagamenti online** e **mailing list** (tramite Nyxa).
- **Piattaforma**: il lavoro quotidiano del pannello di Nyxa senza entrarci. Aziende (persone protette, import, phishing simulato,
  dark web, Academy, conteggi mensili da fatturare, sospensione), privati, codici promo, rivenditori e consegna delle email.

## Requisiti

- [Node.js](https://nodejs.org) **22.13 o successivo**.
- Windows, macOS o Linux. Per il collegamento con Easyfatt serve lo stesso PC (o una cartella condivisa) su cui gira Easyfatt.

## Installazione e avvio

**Windows**: doppio clic su `Avvia Nautilus.bat`. La prima volta installa i componenti e prepara l'interfaccia, poi apre il browser.

**Da terminale**:

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Nautilus si apre su <http://127.0.0.1:4780>. Al primo avvio si crea l'azienda, si sceglie **come vende** e si crea l'utente amministratore.

**Su un NAS o un server** (Docker): `docker compose up -d --build`, poi `http://IP-DEL-NAS:4780` dai PC dell'ufficio.
Guida completa, con Nyxa in cloud e le cartelle di Easyfatt: [docs/nas.md](docs/nas.md).

Variabili d'ambiente utili:

| Variabile | Default | A cosa serve |
|---|---|---|
| `NAUTILUS_PORT` | `4780` | Porta del server |
| `NAUTILUS_HOST` | `127.0.0.1` | `0.0.0.0` per usarlo da altri PC della rete |
| `NAUTILUS_DATA` | `./dati` | Cartella dei dati |
| `NAUTILUS_APRI_BROWSER` | `1` | `0` per non aprire il browser all'avvio |

## Come vende l'azienda

Alla registrazione (e poi in *Impostazioni → Vendite*) si scelgono uno o più modi di vendere. Decidono quali sezioni si vedono:

| Modo | Per chi | Sezioni |
|---|---|---|
| **Online** | e-commerce, abbonamenti, piattaforme come Nyxa | clienti arrivati dal sito, connettore Nyxa, incassi |
| **Vendita diretta** | appuntamenti e dimostrazioni con consulenti (come il vecchio SimpCRM) | agenda, richiami, rete vendita e provvigioni |
| **Trattative** | preventivi e trattative con aziende | pipeline delle trattative |

Documenti, fatturazione elettronica, scadenzario e report ci sono sempre.

## Dati e backup

- Tutto sta in `dati/nautilus.db`; la chiave che cifra password e token è in `dati/chiave.bin`. **Copiate sempre i due file insieme.**
- *Impostazioni → Manutenzione → Scarica il backup* scarica una copia coerente dell'archivio anche con Nautilus acceso. Il backup non contiene `chiave.bin`: tenetene una copia a parte, altrimenti dopo un ripristino su un altro PC vanno reinseriti token Nyxa e password email.
- Per ripristinare: chiudete Nautilus, sostituite `dati/nautilus.db` con il backup e riavviate.
- Per spostarlo su un altro PC: copiate la cartella del programma con `dati/`, oppure solo `dati/` in una nuova installazione.

## Utenti

- **Amministratore**: tutto, impostazioni comprese.
- **Ufficio**: tutto tranne utenti, posta e backup.
- **Consulente**: solo i propri clienti e appuntamenti, niente fatturazione.

## Danea Easyfatt

Lo scambio con Easyfatt passa per file nel formato ufficiale Easyfatt-XML e per le cartelle delle fatture elettroniche.
Configurazione e procedure sono in [docs/easyfatt.md](docs/easyfatt.md).

## Connettore Nyxa

Nautilus fa da gestionale per tutto quello che succede dietro Nyxa: aziende e fatture, abbonati privati,
pagamenti online, solleciti, assistenza e mailing list.

1. In NYXA Admin create un **token di accesso di lunga durata** (`nyxa_lla_…`) con i permessi:
   - `companies.view`: legge le aziende, che diventano clienti;
   - `billing.view`: legge fatture (in Nautilus diventano bozze da controllare ed emettere), abbonati privati e registro dei pagamenti;
   - `billing.manage`: per i solleciti via Nyxa e per segnare pagate su Nyxa le fatture incassate in Nautilus;
   - `support.manage`: per l'assistenza (legge le richieste, risponde da Nautilus);
   - `campaigns.manage`: per la mailing list e il phishing simulato;
   - per la pagina *Piattaforma* anche `companies.manage`, `employees.manage`, `breaches.manage`, `privateUsers.manage`,
     `promo.manage`, `metrics.view` e, per gli indirizzi esclusi dagli invii, `settings.manage`.
   Se manca un permesso, Nautilus dice quale aggiungere al token.
2. *Impostazioni → Nyxa*: indirizzo, token (salvato cifrato), cosa sincronizzare, poi **Prova** e **Sincronizza**.

Cosa arriva da Nyxa:

- **Aziende e fatture**. Gli indirizzi di fatturazione di Nyxa sono testo libero: Nautilus li scompone in via, CAP, comune e provincia;
  quando non ci riesce, la fattura segnala di completare la scheda del cliente prima di emetterla.
  Una fattura già pagata online su Nyxa risulta incassata appena emessa.
- **Abbonati privati**: solo chi paga o deve pagare (non gli account gratuiti). Diventano clienti privati con il loro abbonamento:
  piano, prezzo, rinnovo, ritardi e tentativi di addebito. La pagina *Abbonamenti* mostra ricavo ricorrente (MRR), sospesi, nuovi e disdetti.
- **Pagamenti online** (Revolut Pay): registro con esportazione CSV dei corrispettivi (IVA scorporata).
  Per un privato che chiede la fattura, *Fai la fattura* la prepara dal pagamento.
  Come trattare gli incassi dei privati (corrispettivi o fattura) va verificato con il commercialista.
- **Assistenza**: le richieste del modulo contatti, del portale e della Suite diventano ticket. Le risposte partono da Nyxa,
  con il suo mittente, e restano anche nel pannello di Nyxa. I ticket aperti a mano (telefono, email) rispondono dalla posta di Nautilus;
  le risposte del cliente per email non rientrano da sole nel ticket: si incollano con «Messaggio del cliente».

**Solleciti**. Per i privati Nyxa ritenta l'addebito da sola e avvisa il cliente a ogni tentativo; per le aziende manda i promemoria di rinnovo.
Da Nautilus si aggiunge un sollecito quando serve (Nyxa ne accetta al massimo uno ogni 3 giorni per fattura o abbonato),
oppure si accendono i solleciti automatici delle fatture in *Impostazioni → Solleciti di pagamento*.

**Mailing list**: iscritti, consensi e disiscrizioni restano su Nyxa. Da Nautilus si scrivono le mail, si manda una prova e
(solo l'amministratore) si invia a tutti gli iscritti.

**Piattaforma**. Nautilus inoltra a Nyxa solo un elenco chiuso di operazioni (`server/lib/piattaforma.js`), con i campi ammessi
e il ruolo che serve in Nautilus; ogni modifica finisce nel registro con il nome di chi l'ha fatta. Solo l'amministratore lancia
campagne di phishing, importa l'elenco delle persone (che vale come elenco completo: chi non c'è viene messo in uscita),
sospende e riattiva, crea rivenditori. Restano apposta sul pannello di Nyxa: eliminazioni definitive (che il token non può fare),
listini, configurazione, clip, sviluppo ed esploratore del database. I mesi chiusi si fatturano da qui: la fattura nasce su Nyxa
e arriva subito in Nautilus come bozza da emettere.

Le funzioni di Nautilus che parlano con Nyxa richiedono la versione di Nyxa con le API del gestionale
(`/billing/ledger`, `/billing/subscribers`, solleciti).

## Dal vecchio SimpCRM

*Impostazioni → Manutenzione → Importa da SimpCRM* carica il file `instance/appointments.db`.
In alternativa:

```bash
npm run importa-simpcrm -- percorso/appointments.db
```

Si importano posizioni, consulenti con gerarchia, clienti, appuntamenti, follow-up e note. L'import si può ripetere senza creare doppioni.
Il vecchio codice è in `legacy/simpcrm-flask/` solo come riferimento.

## Sviluppo

```bash
npm run dev
```

```bash
npm run dev:web
```

```bash
npm test
```

- Server: Express 5 e `node:sqlite` (`server/`).
- Interfaccia: React e Vite (`web/`).
- Test: `test/`, con validazione XSD dell'XML FatturaPA.
