@echo off
rem Copia solo este archivo al ordenador que esta junto a la bici. Abre Cota en su propia ventana y le deja usar el Bluetooth.
title Cota
set "CARPETA=%LOCALAPPDATA%\Cota"
set "GUARDADA=%CARPETA%\direccion.txt"
set "DIR=192.168.1.50:8020"
if not exist "%CARPETA%" mkdir "%CARPETA%"
if exist "%GUARDADA%" set /p DIR=<"%GUARDADA%"
echo Escribe la direccion de Cota, sin http. Pulsa Intro para usar %DIR%
set /p DIR=Direccion: 
>"%GUARDADA%" echo %DIR%
set "NAV="
for %%F in ("%ProgramFiles%\Google\Chrome\Application\chrome.exe" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe") do if not defined NAV if exist %%F set "NAV=%%~F"
if not defined NAV (echo No encuentro Chrome ni Edge. & pause & exit /b)
start "" "%NAV%" --user-data-dir="%CARPETA%\red" --unsafely-treat-insecure-origin-as-secure=http://%DIR% --enable-features=WebBluetoothNewPermissionsBackend --disable-features=CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling --no-first-run --no-default-browser-check --start-maximized --app=http://%DIR%
