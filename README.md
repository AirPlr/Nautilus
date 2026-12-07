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
- In base a come vende l'azienda: **agenda** e appuntamenti, **richiami** post-vendita, **rete vendita** con provvigioni, **trattative** in kanban.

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

Porta in Nautilus le aziende clienti e le fatture create su Nyxa.

1. In NYXA Admin create un **token di accesso di lunga durata** (`nyxa_lla_…`) con i permessi:
   - `companies.view`: legge le aziende, che diventano clienti;
   - `billing.view`: legge le fatture, che arrivano in Nautilus come bozze da controllare ed emettere;
   - `billing.manage`: serve solo se attivate «segna pagate su Nyxa gli incassi registrati in Nautilus».
2. *Impostazioni → Nyxa*: indirizzo, token (salvato cifrato), opzioni, poi **Prova** e **Sincronizza**.

Gli indirizzi di fatturazione di Nyxa sono testo libero: Nautilus li scompone in via, CAP, comune e provincia.
Quando non ci riesce, la fattura segnala di completare la scheda del cliente prima di emetterla.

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
