#!/usr/bin/env bash
# Añade Cota a un nginx que ya funciona: un archivo propio, sin tocar los de las demás webs. Uso: sudo bash nginx.sh dominio
set -euo pipefail
dom=$1; ETC=${NGINX_ETC:-/etc/nginx}; LE=${LE_DIR:-/etc/letsencrypt/live}; WEB=${COTA_WEB:-/var/www/cota}; N=${NGINX_CMD:-nginx}
recargar() { if [[ -n ${NGINX_RELOAD:-} ]]; then $NGINX_RELOAD; else systemctl reload nginx; fi; }
if [[ -d $ETC/sites-enabled ]] && grep -Rqs 'sites-enabled' "$ETC/nginx.conf"; then sitio=$ETC/sites-enabled/cota.conf; else sitio=$ETC/conf.d/cota.conf; fi

repe=$(grep -RlsE "server_name[^;]*[[:space:]]${dom//./\\.}[[:space:];]" "$ETC/sites-enabled" "$ETC/conf.d" | grep -vx "$sitio" || true)
if [[ -n $repe ]]; then
  echo "El dominio $dom ya lo usa otra web de este nginx. Crea otro para Cota."; exit 1
fi
poner() { # prueba la configuración nueva y, si nginx la rechaza, deja la de antes
  local antes; antes=$(mktemp); [[ -f $sitio ]] && cp "$sitio" "$antes" || rm -f "$antes"
  cat >"$sitio"
  if $N -t 2>/tmp/cota-nginx.log; then recargar; rm -f "$antes"; return; fi
  cat /tmp/cota-nginx.log; if [[ -f $antes ]]; then mv "$antes" "$sitio"; else rm -f "$sitio"; fi
  echo "nginx no acepta la configuración de Cota. La he retirado y lo demás sigue igual."; exit 1
}
http() { cat <<F
# Cota. Lo crea /opt/cota/servidor/nginx.sh
server {
    listen 80;
${v6:+    listen [::]:80;
}    server_name $dom;
    location ^~ /.well-known/acme-challenge/ { root $WEB; }
    location / { return 301 https://\$host\$request_uri; }
}
F
}
https() { cat <<F
server {
    listen 443 ssl;
${v6:+    listen [::]:443 ssl;
}    server_name $dom;
    ssl_certificate $LE/$dom/fullchain.pem;
    ssl_certificate_key $LE/$dom/privkey.pem;
    client_max_body_size 64m;
    location / {
        proxy_pass http://127.0.0.1:8020;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_buffering off;
        proxy_read_timeout 1h;
    }
}
F
}
mkdir -p "$WEB"; v6=; [[ ! -s /proc/net/if_inet6 ]] || v6=1
if [[ ! -f $LE/$dom/fullchain.pem ]]; then
  http | poner
  echo "Pido el certificado a Let's Encrypt. Si pregunta, escribe tu correo y acepta sus condiciones."
  certbot certonly --webroot -w "$WEB" -d "$dom" --deploy-hook "systemctl reload nginx" || { echo "No hay certificado. Comprueba que $dom apunta a esta máquina y repite: sudo bash /opt/cota/servidor/instalar.sh"; exit 1; }
fi
{ http; https; } | poner
echo "nginx ya sirve https://$dom"
