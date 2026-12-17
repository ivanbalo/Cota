#!/usr/bin/env bash
# Cambia el Gmail que envía los códigos. Comprueba la contraseña con Gmail antes de guardar nada. Uso: sudo bash /opt/cota/servidor/correo.sh
set -euo pipefail
CONF=${COTA_CONF:-/etc/cota}; AQUI=$(dirname "$(readlink -f "$0")")
[[ -w $CONF/cota.env ]] || { echo "Ejecútalo con sudo, después de instalar Cota."; exit 1; }
read -rp "Gmail que enviará los códigos: " mail
read -rsp "Contraseña de aplicación de ESE Gmail (no se ve al escribir): " pass; echo
MAIL=$mail PASS=$pass ENVF=$CONF/cota.env python3 - <<'P'
import os, re, smtplib, sys
mail, pw, f = os.environ['MAIL'].strip(), re.sub(r'\s', '', os.environ['PASS']), os.environ['ENVF']
if not re.fullmatch(r"[^\s@'<>$\\]+@[^\s@'<>$\\]+\.[A-Za-z]+", mail): sys.exit('Ese correo no vale. Escríbelo entero, con @gmail.com.')
if not re.fullmatch('[A-Za-z]{16}', pw): sys.exit('La contraseña de aplicación tiene 16 letras. Cópiala entera.')
try:
    with smtplib.SMTP(os.environ.get('PRUEBA_HOST', 'smtp.gmail.com'), int(os.environ.get('PRUEBA_PORT', 587)), timeout=20) as s:
        if 'PRUEBA_HOST' not in os.environ: s.starttls()
        s.login(mail, pw)
except smtplib.SMTPAuthenticationError: sys.exit(f'Gmail no acepta esa contraseña para {mail}. Créala con esa misma cuenta abierta. No he cambiado nada.')
except Exception as e: sys.exit(f'No he podido hablar con Gmail ({e}). No he cambiado nada.')
t = open(f).read()
for k, v in {'SMTP_HOST': 'smtp.gmail.com', 'SMTP_PORT': '587', 'SMTP_USER': f"'{mail}'", 'SMTP_PASS': f"'{pw}'", 'SMTP_FROM': f"'Equipo Cota <{mail}>'"}.items():
    t = re.sub(rf'(?m)^{k}=.*\n?', '', t).rstrip('\n') + f'\n{k}={v}\n'
open(f, 'w').write(t); print('Gmail la acepta. Guardado.')
P
unset pass
bash "$AQUI/actualizar.sh" --forzar
echo "Hecho. Ya puedes crear la cuenta en la web."
