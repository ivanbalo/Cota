@echo off
title Cota
cd /d "%~dp0"
where node >nul 2>nul || (echo Falta Node.js. Instalalo desde https://nodejs.org y vuelve a abrir este archivo. & pause & exit /b)
node server.js --abrir
if errorlevel 1 pause
