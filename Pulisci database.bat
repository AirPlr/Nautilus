@echo off
setlocal
title Nautilus - pulizia del database
cd /d "%~dp0"
echo Chiudi Nautilus prima di continuare.
echo.
echo   1  Togli i resti di Danea Easyfatt e compatta (i dati restano)
echo   2  Cancella i dati di lavoro (restano utenti e impostazioni)
echo   3  Cancella tutto (Nautilus riparte da zero)
echo.
set /p scelta=Scelta (1, 2 o 3): 
if "%scelta%"=="1" node --no-warnings scripts\pulisci-db.js
if "%scelta%"=="2" node --no-warnings scripts\pulisci-db.js --dati
if "%scelta%"=="3" node --no-warnings scripts\pulisci-db.js --tutto
pause
