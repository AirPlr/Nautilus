# Nautilus e Sibill

Nautilus manda le fatture allo SdI tramite **Sibill**, che fa da intermediario: firma, trasmissione e ricezione degli esiti.
Nautilus prepara l'XML FatturaPA, lo passa a Sibill con le sue API e rilegge da lì lo stato SdI e le fatture dei fornitori.
Il collegamento usa la [Sibill Integration API](https://docs.sibill.com) (v1.1). Nautilus chiama Sibill, Sibill non chiama Nautilus:
non serve aprire porte sul router.

| Direzione | Cosa | Come |
|---|---|---|
| Nautilus → Sibill → SdI | fatture e note di credito emesse | XML FatturaPA 1.2.2 su `POST /documents/invoice` |
| Sibill → Nautilus | stato SdI delle fatture inviate (inviata, consegnata, mancata consegna, scartata, rifiutata) | `GET /documents/{id}`, ogni N minuti |
| Sibill → Nautilus | fatture dei fornitori | `GET /documents` (ricevute) e XML originale |

## 1. Token e company ID

1. In Sibill: **Impostazioni → Integrazioni → Connettori → Genera**. Copiate subito il token: Sibill non lo mostra più.
   Nella stessa pagina c'è il **company ID** dell'azienda.
   Se la voce *Connettori* non c'è, chiedete a un amministratore della vostra azienda in Sibill (*Impostazioni → Team*) di darvi il permesso.
2. In Nautilus: **Impostazioni → Sibill (SdI)**. Inserite token e company ID, scegliete l'ambiente, accendete il collegamento, **Salva** e poi **Prova il collegamento**.

Il token non scade e vale per un'azienda: Nautilus lo salva cifrato (la chiave è `dati/chiave.bin`).
Per revocarlo se ne genera uno nuovo in Sibill.

Dal computer o dal NAS su cui gira Nautilus deve uscire HTTPS (porta 443) verso `integration.sibill.com`
(e `integration.dev.sibill.com` per le prove). Le fatture ricevute si scaricano da un link temporaneo che dà Sibill.

## 2. Prima volta: provate nell'ambiente di sviluppo

Sibill ha un ambiente di prova separato (<https://app.dev.sibill.com>), vuoto e senza effetti fiscali.

1. Registrate l'azienda in `app.dev.sibill.com` e generate lì token e company ID.
2. In Nautilus scegliete **Ambiente: Sviluppo (prove)**.
3. Mandate 2 o 3 fatture diverse: una al 22%, una esente con natura N, una con bollo e pagamento a rate.
   Nell'ambiente di prova le fatture con un codice destinatario vero vengono scartate: per le prove usate
   `WSTACLH`, `WSNOHOR`, `WSUGFIF` (aziende, 7 caratteri) oppure `WSIDKD`, `WSCKDD`, `WSIZUF` (PA, 6 caratteri).
4. Controllate in Sibill cliente, righe, totali, scadenze e numero, e in Nautilus che lo stato SdI si aggiorni.

Quando tutto torna, generate token e company ID nell'account di **produzione** e cambiate l'ambiente.
Cambiando ambiente o azienda Nautilus riparte da capo con le letture.

## 3. Mandare le fatture

1. In Nautilus emettete la fattura: prende numero e data e non si modifica più.
2. In *Documenti* compare l'avviso «N fatture emesse da mandare a Sibill». Premete **Manda tutte a Sibill**, oppure
   selezionate le fatture e premete **Manda N a Sibill**. Dalla scheda della fattura c'è anche **Manda a Sibill**.
3. Sibill la firma e la trasmette allo SdI con il **numero e la data di Nautilus**; nome del file e progressivo d'invio li assegna Sibill.
   Lo stato passa a «Inviata allo SdI» e poi, da solo, a «Consegnata», «Mancata consegna», «Scartata» o «Rifiutata».

Con **Invia subito allo SdI** spento le fatture arrivano in Sibill come **bozze** (stato «Bozza in Sibill»):
le controllate e le inviate dalla WebApp di Sibill, e Nautilus ne legge comunque l'esito.

> **Attenzione ai numeri.**
> - Le fatture si emettono **solo in Nautilus**: se ne create altre direttamente in Sibill, usate lì un sezionale diverso.
> - In Sibill ogni numero deve essere unico. Date alle **note di credito** un sezionale loro (*Impostazioni → Documenti*, per esempio «NC»):
>   altrimenti la nota di credito n. 1 e la fattura n. 1 hanno lo stesso numero e Sibill rifiuta la seconda.
> - Se finora le fatture partivano da un altro programma, fate ripartire Nautilus dal numero giusto prima del primo invio.

### Fattura scartata

Una fattura scartata dallo SdI va corretta e rimandata **con lo stesso numero e la stessa data, entro 5 giorni**.

1. Correggete il dato sbagliato nell'anagrafica del cliente (codice destinatario, partita IVA, PEC…).
2. Aprite la fattura e premete **Rimanda a Sibill**.

In Sibill la fattura scartata tiene occupato il numero: Nautilus la elimina lì e rimanda quella corretta.
In alternativa la si può correggere e rinviare dalla WebApp di Sibill: Nautilus legge comunque il nuovo esito.

## 4. Fatture dei fornitori

Se in *Impostazioni → Sibill* è acceso **Scarica le fatture dei fornitori**, a ogni controllo Nautilus scarica le fatture elettroniche
ricevute in Sibill (dalla data indicata, o dal 1° gennaio dell'anno in corso) e le registra in *Ricezione → Fatture ricevute*,
con le scadenze nello scadenzario delle uscite. Ogni fattura si importa una volta sola, anche se è già stata caricata a mano.
Le autofatture emesse dalla vostra partita IVA vengono saltate.

Il controllo parte da solo ogni 5, 15 o 60 minuti (*Controllo automatico*), oppure a mano da *Ricezione → Controlla ora*.
Gli errori finiscono in *Impostazioni → Registro attività*.

## 5. Caricamento a mano

In *Ricezione* si possono sempre trascinare:

- fatture dei fornitori `.xml` e `.xml.p7m` (per esempio scaricate dal cassetto fiscale);
- ricevute SdI (RC, NS, MC, NE, DT, AT) delle fatture inviate in altro modo, che aggiornano lo stato del documento;
- l'anagrafica clienti in **CSV** esportata da un altro gestionale: le colonne si riconoscono dal nome
  (Denominazione, Partita IVA, Codice fiscale, Indirizzo, CAP, Città, Prov., Email, PEC, Codice destinatario…).
  I clienti già presenti si riconoscono da partita IVA o codice fiscale: vengono completati, non duplicati.

*Clienti → Esporta CSV* produce l'elenco dei clienti di Nautilus nello stesso formato.

## 6. Dettagli tecnici

- Il codice è in `server/lib/sibill.js`; l'XML viene da `server/lib/fatturapa.js` (lo stesso che si scarica dalla scheda della fattura).
- Corrispondenza degli stati Sibill → Nautilus:
  `DRAFT`, `PENDING_ISSUE` → *Bozza in Sibill* · `CREATED`, `SENT` → *Inviata allo SdI* · `DELIVERED` → *Consegnata* ·
  `NOT_DELIVERED` → *Mancata consegna* · `DISCARDED` → *Scartata* · `REFUSED` → *Rifiutata*.
- Limite di Sibill: 10 richieste al secondo. Con un 429 Nautilus aspetta un attimo e riprova una volta.
- I webhook di Sibill non vengono usati: Nautilus gira nella rete dell'ufficio e rilegge lui gli stati.
