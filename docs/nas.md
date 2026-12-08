# Nautilus sul NAS, con Nyxa in cloud

Schema:

```
 PC dell'ufficio ──browser──▶ NAS: Nautilus (porta 4780) ──HTTPS in uscita──▶ https://www.nyxa.it/api/admin
        │                         │
        └── Easyfatt ◀── cartelle condivise del NAS (scambio, fatture elettroniche)
```

- Nautilus **chiama** Nyxa; Nyxa non chiama mai Nautilus. Sul router non si apre nessuna porta, non serve IP fisso né dominio.
- Dal NAS deve uscire HTTPS (porta 443) verso `www.nyxa.it`. Se un firewall del NAS o del router filtra l'uscita, va consentito quel nome.
- Nautilus resta nella rete dell'ufficio: **non pubblicatelo su internet** (niente port forwarding della 4780).

## 1. Accesso a Nyxa: il token

Nautilus entra nel pannello admin di Nyxa con un **token di accesso di lunga durata**, non con email, password e 2FA.

1. Un amministratore di Nyxa crea un profilo admin dedicato, per esempio «Nautilus ufficio», con un ruolo che ha solo:
   `companies.view`, `billing.view`, `billing.manage`, `support.manage`, `campaigns.manage` e, per la pagina *Piattaforma*,
   `companies.manage`, `employees.manage`, `breaches.manage`, `privateUsers.manage`, `promo.manage`, `metrics.view`
   (più `settings.manage` se da Nautilus si gestiscono gli indirizzi esclusi dagli invii).
   Il token non può avere permessi che il suo profilo non ha, e non può mai eliminare definitivamente: per quello si entra in Nyxa.
2. Si entra in NYXA Admin (`https://www.nyxa.it/admin`) con quel profilo e, se Nyxa richiede la verifica in due passaggi,
   si registra l'authenticator: finché il profilo non l'ha attivata, anche le chiamate col token vengono rifiutate.
   Poi *Profilo → Token di accesso → Nuovo*:
   si scelgono gli stessi permessi e la durata (di default 365 giorni, al massimo 730). Il valore `nyxa_lla_…` si vede una volta sola.
3. In Nautilus, *Impostazioni → Connettore Nyxa*: indirizzo `https://www.nyxa.it`, il token, **Prova la connessione**.

Il token è salvato cifrato sul NAS (la chiave è `dati/chiave.bin`). Su Nyxa si vede quando e da quale IP è stato usato l'ultima volta,
e si revoca in un attimo da *Token di accesso*. Alla scadenza Nautilus segnala «token non valido o scaduto»: se ne crea uno nuovo.

## 2. Installare Nautilus sul NAS

Serve un NAS che esegue container (Synology con **Container Manager**, QNAP con **Container Station**, o un server Linux con Docker).
Easyfatt è un programma Windows e resta sui PC (o sulla macchina Windows su cui gira oggi): Nautilus non lo tocca, si scambia solo file.

1. Copiate la cartella di Nautilus sul NAS, per esempio in `/volume1/docker/nautilus`.
2. In `docker-compose.yml` sistemate i percorsi delle cartelle condivise di Easyfatt (a sinistra dei «:»).
3. Synology: *Container Manager → Progetto → Crea*, cartella `/volume1/docker/nautilus`, usa il `docker-compose.yml` esistente.
   Da terminale: `docker compose up -d --build`.
4. Dai PC: `http://IP-DEL-NAS:4780`. Al primo avvio si crea l'azienda e l'amministratore.

I dati stanno in `dati/` accanto al compose: includetela nel backup del NAS (Hyper Backup o simili), **con** `chiave.bin`.

Aggiornare: sostituite i file di Nautilus e rifate `docker compose up -d --build`. Il database si aggiorna da solo.

## 3. Cartelle di Easyfatt

Nel container le cartelle montate si chiamano come nel compose: in *Impostazioni → Easyfatt* scrivete quindi

- Cartella di scambio: `/easyfatt/scambio`
- Cartella fatture elettroniche: `/easyfatt/ricevute`

e premete **Verifica**. Dai PC con Easyfatt le stesse cartelle si raggiungono come condivisioni del NAS
(per esempio `\\NAS\Danea\Nautilus`): da lì si importano i `.DefXml` scritti da Nautilus.
Il resto della procedura è in [easyfatt.md](easyfatt.md).

## 4. Posta

Solleciti, risposte ai ticket aperti a mano e invio dei PDF escono dal server SMTP configurato in *Impostazioni → Posta in uscita*
(porta 587 o 465 in uscita dal NAS). Solleciti e risposte ai ticket di Nyxa invece partono da Nyxa.
