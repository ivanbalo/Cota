#!/usr/bin/env bash
# Instala Cota en Ubuntu. Uso: sudo bash /opt/cota/servidor/instalar.sh
# Se puede repetir: conserva los datos y lo que ya esté configurado.
set -euo pipefail
APP=/opt/cota; CONF=/etc/cota
[[ $EUID -eq 0 ]] || { echo "Ejecútalo con sudo."; exit 1; }
[[ -d $APP/.git ]] || { echo "Falta el repositorio en $APP."; exit 1; }

# Si nginx ya atiende las webs de esta máquina, Cota se pone detrás de él. Si no, trae su propio servidor web.
modo=$(cat $CONF/modo 2>/dev/null || true)
if [[ -z $modo ]]; then
  ocupado=$(ss -ltnpH '( sport = :80 or sport = :443 )' || true); otros=$(grep -v '"nginx"' <<<"$ocupado" || true)
  if [[ -z $ocupado ]]; then modo=caddy
  elif [[ -z $otros ]] && command -v nginx >/dev/null; then modo=nginx
  else
    echo "Los puertos 80 o 443 ya los usa otro programa, y no voy a tocarlo:"; echo "$ocupado"
    echo "Pásale esto a Claude para poner Cota detrás de ese programa."; exit 1
  fi
  if [[ $modo == nginx && -n $(ss -ltnH 'sport = :8020') ]]; then echo "El puerto 8020 ya lo usa otro programa. Díselo a Claude."; exit 1; fi
fi
if [[ $modo == nginx ]]; then
  echo "== Esta máquina ya usa nginx. Cota tendrá su propio dominio y las demás webs no se tocan."
  nginx -t 2>/dev/null || { echo "La configuración actual de nginx tiene un error, anterior a Cota. No sigo:"; nginx -t; exit 1; }
fi

echo "== Programas"
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1
faltan=()
command -v docker >/dev/null || faltan+=(docker.io docker-buildx)
docker compose version >/dev/null 2>&1 || faltan+=(docker-compose-v2)
[[ $modo == nginx ]] && ! command -v certbot >/dev/null && faltan+=(certbot)
if ((${#faltan[@]})); then apt-get update -q; apt-get install -yq "${faltan[@]}"; fi
systemctl is-active -q docker || systemctl enable --now docker

if [[ $modo == caddy ]]; then
  echo "== Puertos 80 y 443 en esta máquina"
  for p in 80 443; do
    iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport $p -j ACCEPT
    # También en el archivo que Ubuntu de Oracle carga al arrancar, sin guardar las reglas de Docker
    if [[ -f /etc/iptables/rules.v4 ]] && ! grep -q -- "--dport $p -j ACCEPT" /etc/iptables/rules.v4; then
      cp -n /etc/iptables/rules.v4 /etc/iptables/rules.v4.antes-de-cota
      sed -i "0,/^-A INPUT/s//-A INPUT -p tcp -m tcp --dport $p -j ACCEPT\n-A INPUT/" /etc/iptables/rules.v4
    fi
  done
fi

mkdir -p $CONF; chmod 700 $CONF
if [[ ! -f $CONF/cota.env ]]; then
  echo "== Configuración"
  while :; do read -rp "Dominio, sin https (por ejemplo micota.duckdns.org): " dom; [[ $dom =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] && break; echo "Ese dominio no vale."; done
  read -rp "Código de invitación para registrarse (inventa uno): " inv
  read -rp "Gmail que enviará los códigos: " mail
  read -rsp "Contraseña de aplicación de ese Gmail (no se ve al escribir): " pass; echo
  pass=${pass// /}; for v in "$inv" "$mail" "$pass"; do [[ $v != *"'"* ]] || { echo "No uses comillas simples."; exit 1; }; done
  (umask 077; cat >$CONF/cota.env <<F
COTA_URL='https://$dom'
COTA_INVITACION='$inv'
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER='$mail'
SMTP_PASS='$pass'
SMTP_FROM='Equipo Cota <$mail>'
F
  )
fi
dom=$(sed -n "s/^COTA_URL='\{0,1\}https:\/\/\([^'/]*\).*/\1/p" $CONF/cota.env)
ip=$(curl -4fsS --max-time 10 https://api.ipify.org || true); apunta=$(getent ahostsv4 "$dom" | awk 'NR==1{print $1}' || true)
[[ -n $ip && $ip == "$apunta" ]] || echo "AVISO: $dom apunta a '${apunta:-nada}' y este servidor es '${ip:-desconocida}'. Corrígelo o no habrá https."

echo "$modo" >$CONF/modo

echo "== Despliegue automático y copia diaria"
unidad() { # nombre, descripción, cuándo
  printf '[Unit]\nDescription=%s\nAfter=docker.service network-online.target\n[Service]\nType=oneshot\nEnvironment=HOME=/root\nTimeoutStartSec=20min\nExecStart=/bin/bash %s/servidor/%s.sh\n' "$2" "$APP" "$1" >"/etc/systemd/system/cota-$1.service"
  printf '[Unit]\nDescription=%s\n[Timer]\n%s\n[Install]\nWantedBy=timers.target\n' "$2" "$3" >"/etc/systemd/system/cota-$1.timer"
}
unidad actualizar "Cota: despliega los cambios de GitHub" $'OnBootSec=1min\nOnUnitInactiveSec=1min'
unidad copia "Cota: copia de seguridad diaria" $'OnCalendar=*-*-* 04:20\nPersistent=true'
systemctl daemon-reload
bash $APP/servidor/actualizar.sh --forzar
systemctl enable --now cota-actualizar.timer cota-copia.timer
[[ $modo != nginx ]] || { echo "== Dominio y https en nginx"; bash $APP/servidor/nginx.sh "$dom"; }
echo; echo "Cota está en https://$dom"
