# Nautilus

CRM locale con fatturazione elettronica e invio allo SdI tramite **Sibill**, con connettore per **Nyxa**.
Gira sul computer dell'ufficio (nessun cloud): i dati restano in un file SQLite nella cartella `dati/`.

Cosa fa:

- **Clienti**: anagrafica completa con validazione di partita IVA, codice fiscale, codice destinatario e PEC, referenti, diario dei contatti, unione dei doppioni.
- **Documenti**: fatture, note di credito, preventivi e proforma, con PDF, invio per email, incassi e scadenze.
  Sulle fatture con bonifico il PDF porta il **QR di pagamento SEPA** (EPC): il cliente lo inquadra con l'app della banca e trova IBAN, importo e causale.
- **Fatturazione elettronica**:
  - *invio*: genera l'XML FatturaPA 1.2.2 (validato) e lo manda a Sibill, che lo firma e lo trasmette allo SdI; l'esito (consegnata, scartata…) torna da solo;
  - *ricezione*: scarica da Sibill le fatture dei fornitori; a mano importa anche fatture passive (XML e P7M) e ricevute SdI.
- **Banca** (Revolut Business): legge i bonifici in arrivo e li abbina da solo alle fatture aperte quando importo e numero in causale (o chi paga) tornano; gli altri li propone da confermare con un clic.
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
- Windows, macOS o Linux. Per l'invio allo SdI serve un account [Sibill](https://sibill.com) e l'accesso a internet verso `integration.sibill.com`.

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
Guida completa, con Nyxa e Sibill in cloud: [docs/nas.md](docs/nas.md).

Variabili d'ambiente utili:

| Variabile | Default | A cosa serve |
|---|---|---|
| `NAUTILUS_PORT` | `4780` | Porta del server |
| `NAUTILUS_HOST` | `127.0.0.1` | `0.0.0.0` per usarlo da altri PC della rete |
| `NAUTILUS_DATA` | `./dati` | Cartella dei dati |
| `NAUTILUS_APRI_BROWSER` | `1` | `0` per non aprire il browser all'avvio |

## Dagli altri PC dell'ufficio: il programma Nautilus

Sugli altri PC non serve il browser: c'è il programma **Nautilus** (cartella `client/`, scritto in Rust con Tauri)
per Windows, macOS e Linux. Ha una finestra sua, trova da solo il server nella rete e lo riapre a ogni avvio.

1. Sul computer del gestionale avviate Nautilus **aperto alla rete**: `NAUTILUS_HOST=0.0.0.0` (con Docker lo è già).
   All'avvio scrive «Ricerca in rete attiva». Il firewall deve lasciar passare la porta TCP **4780** e la UDP **4781** (ricerca).
   Con Docker la ricerca automatica funziona solo con `network_mode: host` (il broadcast non attraversa la rete di Docker): altrimenti sui PC si scrive l'indirizzo del NAS una volta, e il programma lo ricorda.
2. Sugli altri PC installate il programma: si scarica dagli *Artifacts* dell'azione **Programma per i PC** su GitHub
   (Windows `.exe`, macOS `.dmg`, Linux `.deb`/`.AppImage`).
3. Al primo avvio il programma cerca Nautilus nella rete e, se ce n'è uno solo, si collega da solo;
   altrimenti si sceglie dall'elenco o si scrive l'indirizzo (es. `192.168.1.20`). Si entra con il proprio utente di Nautilus.

Dentro il programma:
- PDF, CSV, XML e backup vanno nella cartella **Download** e si aprono col programma predefinito;
- i link verso altri siti (per esempio Nyxa) si aprono nel browser;
- menu *Nautilus → Cambia server…* (Ctrl/Cmd+Maiusc+S), *Ricarica* (Ctrl/Cmd+R), zoom con Ctrl/Cmd + e −;
- l'interfaccia arriva dal server, quindi è sempre aggiornata: si aggiorna il server, non i PC.

Il programma ricorda solo l'ultimo server usato (non salva password) e le pagine del server non possono usare le sue funzioni interne.
Su Linux l'anteprima dei PDF nella pagina del documento non si vede (il motore WebKitGTK non la mostra): il pulsante *PDF* funziona.

Per compilarlo a mano serve [Rust](https://rustup.rs) e Node: `cd client && npm install && npx tauri build`.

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

## Banca: bonifici da Revolut Business

Nautilus legge i movimenti del conto con la **Revolut Business API**, in sola lettura, e chiude le fatture pagate con bonifico.

1. Su [developer.revolut.com](https://developer.revolut.com/console) → *API keys* → *New*: prodotto Business, permesso **Accounts → Transactions: Read** e nient'altro.
   Facoltativo ma consigliato: una chiave di firma Ed25519 (`openssl genpkey -algorithm ed25519 -out private.pem`, poi `openssl pkey -in private.pem -pubout -out public.pem`; la pubblica si carica nella console, la privata si incolla in Nautilus).
   Se limitate gli indirizzi IP della chiave, mettete quello pubblico dell'ufficio o del NAS.
2. *Impostazioni → Banca*: chiave API, ambiente (conto vero o sandbox), eventuale chiave privata, **Prova la chiave**, poi accendete il collegamento e scegliete ogni quanto leggere.
3. Pagina **Banca**: *Leggi i bonifici*. Ogni bonifico in entrata finisce in uno di questi stati:
   - **Abbinato** da solo: una sola fattura aperta con lo stesso importo, e la causale ne cita il numero («Fattura 12 del…», «fatt. n. 12/2026», «FT 12») o chi paga è il cliente;
   - **Da confermare**: c'è una fattura probabile (solo l'importo torna, più fatture possibili, o numero giusto ma importo diverso): un clic sul candidato;
   - **Da abbinare**: nessuna fattura aperta torna (si può *Ignorare* se non è un incasso da fattura).
   Un abbinamento si annulla e la fattura torna da incassare.

Con il **QR di pagamento** sulle fatture la causale arriva già giusta, quindi quasi tutti i bonifici si abbinano da soli.
Le fatture incassate così risultano pagate anche su Nyxa alla sincronizzazione, se «segna pagate» è acceso.
I pagamenti online di Nyxa (Revolut Pay) non passano da qui: arrivano già incassati dal connettore Nyxa.

## Sibill (invio allo SdI)

Le fatture emesse partono verso lo SdI tramite le API di Sibill; da Sibill tornano gli esiti e le fatture dei fornitori.
Configurazione, prove nell'ambiente di sviluppo e fatture scartate: [docs/sibill.md](docs/sibill.md).

## Pulire il database

Per un'installazione senza Docker c'è lo script `scripts/pulisci-db.js` (su Windows anche `Pulisci database.bat`).
Chiudete Nautilus prima di lanciarlo: prima di ogni modifica salva una copia in `dati/backup/`.

```bash
npm run pulisci-db
```

Toglie i resti di Danea Easyfatt (colonne, impostazioni, stato «In Easyfatt») e le sessioni scadute, poi compatta il file. I dati di lavoro restano.
Le fatture che erano state passate a Easyfatt risultano «Inviate», così non si rimandano per sbaglio con Sibill.

```bash
npm run pulisci-db -- --dati
```

Cancella anche clienti, documenti, fatture ricevute, scadenze, appuntamenti, ticket e movimenti; restano utenti, impostazioni, consulenti, listino, aliquote e pagamenti.

```bash
npm run pulisci-db -- --tutto
```

Cancella il database: al prossimo avvio Nautilus riparte come appena installato. Le opzioni `--dati` e `--tutto` chiedono di scrivere PULISCI (o si aggiunge `--si`).

## Connettore Nyxa

Nautilus fa da gestionale per tutto quello che succede dietro Nyxa: aziende e fatture, abbonati privati,
pagamenti online, solleciti, assistenza e mailing list.

1. In NYXA Admin create un **token di accesso di lunga durata** (`nyxa_lla_…`) con i permessi:
   - `companies.view`: legge le aziende, che diventano clienti;
   - `billing.view`: legge fatture (in Nautilus diventano bozze da controllare ed emettere), abbonati privati e registro dei pagamenti;
   - `billing.manage`: per i solleciti via Nyxa, per segnare pagate su Nyxa le fatture incassate in Nautilus e per rimandare a Nyxa i dati fiscali delle aziende;
   - `support.manage`: per l'assistenza (legge le richieste, risponde da Nautilus);
   - `campaigns.manage`: per la mailing list e il phishing simulato;
   - per la pagina *Piattaforma* anche `companies.manage`, `employees.manage`, `breaches.manage`, `privateUsers.manage`,
     `promo.manage`, `metrics.view` e, per gli indirizzi esclusi dagli invii, `settings.manage`.
   Se manca un permesso, Nautilus dice quale aggiungere al token.
2. *Impostazioni → Nyxa*: indirizzo, token (salvato cifrato), cosa sincronizzare, poi **Prova** e **Sincronizza**.

Cosa arriva da Nyxa:

- **Aziende e fatture**. Gli indirizzi di fatturazione di Nyxa sono testo libero: Nautilus li scompone in via, CAP, comune e provincia;
  quando non ci riesce, la fattura segnala di completare la scheda del cliente prima di emetterla.
  Chi si iscrive da solo a Nyxa non inserisce P.IVA, indirizzo e codice destinatario: completati sulla scheda del cliente,
  Nautilus li **rimanda a Nyxa** (subito, e a ogni sincronizzazione quello che non è partito), così le fatture successive
  arrivano già complete. Si manda solo ciò che a Nyxa manca o è diverso; i partner con contratto firmato non si toccano.
  Serve Nyxa con la rotta `PUT /api/admin/companies/:id/billing-details`. Si spegne in *Impostazioni → Nyxa*.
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
