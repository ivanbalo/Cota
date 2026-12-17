@echo off
rem Permite que los aparatos de casa entren en Cota: solo el puerto 8020 y solo desde tu red local.
net session >nul 2>nul || (powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs" & exit /b)
powershell -NoProfile -Command "Get-NetFirewallRule -Direction Inbound -Action Block -Enabled True -ErrorAction SilentlyContinue | Where-Object { ($_ | Get-NetFirewallApplicationFilter).Program -like '*\node.exe' } | Disable-NetFirewallRule; Remove-NetFirewallRule -DisplayName 'Cota casa' -ErrorAction SilentlyContinue; New-NetFirewallRule -DisplayName 'Cota casa' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8020 -RemoteAddress LocalSubnet -Profile Any -ErrorAction Stop | Out-Null"
if errorlevel 1 (echo No se ha podido cambiar el cortafuegos.) else (echo Listo. Prueba otra vez en el otro aparato.)
pause
