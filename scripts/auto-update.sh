#!/bin/sh
# Nautilus / SimpCRM — auto updater per NAS
# Ogni 5 minuti (via cron / Synology Task Scheduler):
#   git fetch -> se origin/main è avanti rispetto a HEAD, fa pull --ff-only
#   e poi ricrea il container con `docker compose up -d --build`.
# Se non ci sono novità non fa niente. Se l'albero di lavoro è sporco
# (modifiche locali non committate, es. docker-compose.yml adattato al NAS)
# salta l'aggiornamento e lo scrive nel log, per non sovrascrivere nulla.
# I dati restano nel volume ./dati e non vengono toccati dal pull.
set -eu

# --- configurazione (sovrascrivibile con variabili d'ambiente) ---
BRANCH="${NAUTILUS_BRANCH:-main}"
REMOTE="${NAUTILUS_REMOTE:-origin}"
PORT="${NAUTILUS_PORT:-4780}"

# La cartella dell'app è la radice del repo: lo script sta in scripts/
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

LOG_DIR="$APP_DIR/dati"
mkdir -p "$LOG_DIR" 2>/dev/null || LOG_DIR="$APP_DIR"
LOG_FILE="$LOG_DIR/auto-update.log"
LOCK_DIR="$APP_DIR/.git/auto-update.lock"

log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')" "$*" >> "$LOG_FILE"; }

# Lock anti-sovrapposizione: se un run precedente è ancora in corso, esci.
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  log "run precedente ancora in corso, esco"
  exit 0
fi
trap 'rmdir "$LOCK_DIR" 2>/dev/null || true' EXIT INT TERM

command -v git >/dev/null 2>&1 || { log "ERRORE: git non trovato"; exit 1; }

# 1. Albero sporco? Non toccare niente.
# Si controllano solo i file tracciati modificati: i file non tracciati
# (es. il log in dati/, che in produzione è ignorato da git) non bloccano.
if ! git diff --quiet || ! git diff --cached --quiet; then
  log "albero di lavoro sporco, aggiornamento saltato (controlla le modifiche locali)"
  exit 0
fi

# 2. Controlla se ci sono novità, senza scaricare i file.
git fetch --quiet "$REMOTE" "$BRANCH" || { log "ERRORE: git fetch fallito"; exit 1; }

LOCAL="$(git rev-parse HEAD)"
REMOTE_SHA="$(git rev-parse "$REMOTE/$BRANCH")"

if [ "$LOCAL" = "$REMOTE_SHA" ]; then
  log "nessuna novità ($LOCAL)"
  exit 0
fi

log "novità trovate: $LOCAL -> $REMOTE_SHA, pull in corso"

# 3. Pull solo fast-forward: se servirebbe un merge, si ferma e non fa danni.
if ! git pull --ff-only "$REMOTE" "$BRANCH" >> "$LOG_FILE" 2>&1; then
  log "ERRORE: git pull --ff-only fallito, aggiornamento annullato"
  exit 1
fi

# 4. Ricrea il container con la nuova versione.
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  COMPOSE="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE="docker-compose"
else
  log "ERRORE: docker compose non trovato, codice aggiornato ma container non riavviato"
  exit 1
fi

if ! $COMPOSE up -d --build >> "$LOG_FILE" 2>&1; then
  log "ERRORE: docker compose up -d --build fallito"
  exit 1
fi

# 5. Aspetta che torni su (healthcheck dell'app: /api/stato).
i=0
while [ "$i" -lt 12 ]; do
  if curl -fsS "http://127.0.0.1:$PORT/api/stato" >/dev/null 2>&1; then
    log "aggiornato a $REMOTE_SHA, Nautilus di nuovo su (porta $PORT)"
    exit 0
  fi
  i=$((i + 1))
  sleep 5
done

log "ATTENZIONE: aggiornato a $REMOTE_SHA ma /api/stato non risponde dopo 60s, controlla i log del container"
exit 1
