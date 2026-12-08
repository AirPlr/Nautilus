# Nautilus e Danea Easyfatt

Nautilus non manda le fatture allo SdI da solo: **l'invio resta a Easyfatt**, che ha già l'intermediario, la firma e la conservazione.
Nautilus prepara i documenti, li passa a Easyfatt e poi rilegge quello che torna: ricevute SdI e fatture dei fornitori.

Lo scambio avviene solo con file, nessuna connessione diretta al database di Easyfatt:

| Direzione | File | Formato |
|---|---|---|
| Nautilus → Easyfatt | fatture, note di credito, preventivi, proforma con i dati del cliente | Easyfatt-XML (`.DefXml`) |
| Easyfatt → Nautilus | documenti esportati, con i clienti | Easyfatt-XML (`.DefXml`) |
| Easyfatt → Nautilus | anagrafica clienti | CSV (`;` o tabulazione) |
| SdI → Nautilus | fatture ricevute | FatturaPA `.xml` o `.xml.p7m` |
| SdI → Nautilus | ricevute delle fatture emesse (RC, NS, MC, NE, DT, AT) | `.xml` |

## 1. Le cartelle

In *Impostazioni → Easyfatt*:

- **Cartella di scambio**: qui Nautilus scrive i file `.DefXml` da importare in Easyfatt, e da qui legge quelli esportati da Easyfatt.
  Usate una cartella che Easyfatt vede, per esempio `C:\Nautilus\scambio`, o una cartella condivisa se Easyfatt sta su un altro PC.
- **Cartella fatture elettroniche**: la cartella in cui Easyfatt (o il vostro intermediario) scarica le fatture ricevute e le ricevute SdI.
  Nautilus la legge senza spostare né cancellare nulla.
- **Controllo automatico**: ogni quanti minuti rileggere le cartelle. Con 0 si leggono solo a mano, da *Ricezione → Leggi i file nuovi*.
- **Codice cliente**: se attivo, i clienti senza codice Easyfatt ricevono un codice `NAU00001`, `NAU00002`… così Easyfatt li riconosce agli invii successivi invece di creare doppioni.

Il pulsante **Verifica** controlla che le cartelle esistano e che Nautilus possa scriverci.

## 2. Mandare le fatture a Easyfatt

1. In Nautilus emettete la fattura: prende numero e data e non si modifica più.
2. In *Documenti* compare l'avviso «N fatture emesse da passare a Easyfatt». Premete **Passa tutte a Easyfatt**, oppure selezionate le fatture e premete **Passa N a Easyfatt**.
3. Nautilus scrive un file `.DefXml` nella cartella di scambio. Se la cartella non è impostata, il file viene scaricato dal browser.
4. In Easyfatt: **Strumenti → Importa → Documenti da file Easyfatt-XML** (la voce può cambiare leggermente fra le versioni), poi scegliete il file.
   Easyfatt crea o aggiorna il cliente e registra il documento con lo stesso numero.
5. Da Easyfatt inviate la fattura elettronica allo SdI come fate di solito.

In Nautilus la fattura passa allo stato SdI «In Easyfatt». Lo stato definitivo arriva dalle ricevute (punto 4).

> **Attenzione ai numeri.** Nautilus e Easyfatt non devono numerare le stesse fatture tutti e due.
> Emettete le fatture in un solo programma, oppure usate un sezionale diverso in Nautilus (*Impostazioni → Documenti*).

## 3. Prima volta: provate su un archivio di prova

I nomi dei campi seguono le specifiche Easyfatt-XML pubblicate da Danea. Le versioni di Easyfatt però interpretano alcuni campi in modo diverso: aliquote, pagamenti e bollo.
Prima di usarlo sull'archivio vero:

1. In Easyfatt create un **archivio di prova** (*File → Nuovo archivio*) o fate una copia di quello vero.
2. Importate un file con 2–3 fatture diverse: una con IVA al 22%, una con aliquota esente/natura N, una con bollo e pagamento a rate.
3. Controllate in Easyfatt cliente (P.IVA, codice destinatario, PEC), righe, aliquote, totali, scadenze e numero.
4. Generate l'XML della fattura elettronica da Easyfatt e confrontatelo con quello che scarica Nautilus dalla scheda del documento.

Se qualcosa non torna, annotate il campo e la versione di Easyfatt: la correzione si fa in `server/lib/easyfatt.js`.

## 4. Fatture ricevute e ricevute SdI

Nautilus legge da sola la cartella delle fatture elettroniche, oppure potete trascinare i file in *Ricezione*. Riconosce:

- **Fatture dei fornitori** (`.xml` e `.xml.p7m` firmati): entrano in *Ricezione → Fatture ricevute* con le scadenze nello scadenzario delle uscite.
  Ogni fattura si importa una volta sola, anche se il file è ripetuto in più cartelle.
  Le fatture che risultano emesse dalla vostra stessa partita IVA vengono saltate.
- **Ricevute SdI** delle fatture emesse: aggiornano lo stato SdI del documento (consegnata, scartata, mancata consegna…).
  La fattura si trova dal nome del file inviato o dall'identificativo SdI. Se Nautilus non la trova, la ricevuta resta in *Ricezione → Notifiche* e si abbina a mano con **Abbina**.
- **File Easyfatt-XML esportati** da Easyfatt: aggiornano la rubrica dei clienti.

L'esito di ogni file è uno di: *importato*, *aggiornato*, *doppione*, *saltato*, *sconosciuto* (file non riconosciuto), *errore*.

## 5. Allineare i clienti

Per portare in Nautilus i clienti che avete già in Easyfatt:

1. In Easyfatt: **Anagrafiche → Clienti → Esporta** in CSV o Excel (salvato come CSV).
2. In Nautilus trascinate il file in *Ricezione*.

Le colonne si riconoscono dal nome (Codice, Denominazione, Partita IVA, Codice fiscale, Indirizzo, CAP, Città, Prov., Email, PEC, Cod. destinatario…).
I clienti già presenti si riconoscono da codice Easyfatt, partita IVA o codice fiscale: vengono aggiornati, non duplicati.

Al contrario, *Clienti → CSV per Easyfatt* produce un file da importare in Easyfatt da **Anagrafiche → Clienti → Importa**.
