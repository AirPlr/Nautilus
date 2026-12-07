@echo off
setlocal
title Nautilus
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js non e' installato. Scaricalo da https://nodejs.org ^(versione 22.13 o successiva^) e riprova.
  pause
  exit /b 1
)

node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Serve Node.js 22.13 o successivo. Versione installata:
  node -v
  pause
  exit /b 1
)

if not exist node_modules (
  echo Prima installazione: scarico i componenti...
  call npm install
  if errorlevel 1 goto errore
)

if not exist web\dist\index.html (
  echo Preparo l'interfaccia...
  call npm run build
  if errorlevel 1 goto errore
)

echo Avvio Nautilus. Per chiuderlo chiudi questa finestra.
node --no-warnings server/index.js
pause
exit /b 0

:errore
echo Qualcosa e' andato storto: leggi i messaggi qui sopra.
pause
exit /b 1
