#!/usr/bin/env bash
# Copia diaria de cuentas, rutas y entrenos en /var/backups/cota. Guarda las 14 últimas.
set -euo pipefail
APP=${COTA_APP:-/opt/cota}; CONF=${COTA_CONF:-/etc/cota}; DEST=${COTA_COPIAS:-/var/backups/cota}
umask 077; mkdir -p "$DEST"; f="$DEST/cota-$(date +%F-%H%M).tar.gz"
docker compose --project-directory "$APP" -f "$APP/docker-compose.yml" --env-file "$CONF/cota.env" exec -T cota tar -C /datos -czf - . >"$f.tmp"
gzip -t "$f.tmp"; mv "$f.tmp" "$f"
find "$DEST" -name 'cota-*.tar.gz' -printf '%T@ %p\n' | sort -rn | tail -n +15 | cut -d' ' -f2- | xargs -r -d '\n' rm -f --
echo "Copia guardada en $f"
