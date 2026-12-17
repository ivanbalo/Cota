#!/usr/bin/env bash
# Trae los cambios de GitHub y los pone en marcha. Lo lanza el servidor cada minuto.
# Si la versión nueva no arranca, vuelve sola a la anterior y no la reintenta hasta que haya otro cambio.
set -euo pipefail
APP=${COTA_APP:-/opt/cota}; CONF=${COTA_CONF:-/etc/cota}; RAMA=${COTA_RAMA:-main}; ESPERA=${COTA_ESPERA:-120}

F=(-f "$APP/docker-compose.yml"); if [[ "$(cat "$CONF/modo" 2>/dev/null || true)" == nginx ]]; then F+=(-f "$APP/docker-compose.nginx.yml"); fi
dc() { docker compose --project-directory "$APP" "${F[@]}" --env-file "$CONF/cota.env" "$@"; }
sana() { # espera a que Cota conteste dentro de su contenedor
  local fin=$((SECONDS + ESPERA))
  while ((SECONDS < fin)); do dc exec -T cota wget -qO- http://127.0.0.1:8020/api/version >/dev/null 2>&1 && return 0; sleep 3; done
  return 1
}
levantar() { dc up -d --build --remove-orphans && sana; }

main() {
  mkdir -p "$CONF"; exec 9>"$CONF/.cerrojo"; flock -n 9 || exit 0
  cd "$APP"; git fetch -q origin "$RAMA"
  local nueva vieja; nueva=$(git rev-parse FETCH_HEAD); vieja=$(cat "$CONF/desplegada" 2>/dev/null || true)
  [[ "$nueva" == "$vieja" && "${1:-}" != --forzar ]] && exit 0
  [[ "$nueva" == "$(cat "$CONF/rechazada" 2>/dev/null || true)" && "${1:-}" != --forzar ]] && exit 0
  echo "Desplegando ${nueva:0:7}: $(git log -1 --format=%s "$nueva")"
  git reset -q --hard "$nueva"
  if levantar; then
    echo "$nueva" >"$CONF/desplegada"; rm -f "$CONF/rechazada"; docker image prune -f --filter label=app=cota >/dev/null || true
    echo "Listo: ${nueva:0:7} en marcha"; exit 0
  fi
  echo "ERROR: ${nueva:0:7} no arranca"; dc logs --tail 30 cota || true; echo "$nueva" >"$CONF/rechazada"
  if [[ -n "$vieja" && "$vieja" != "$nueva" ]]; then git reset -q --hard "$vieja"; levantar && echo "He vuelto a ${vieja:0:7}" || echo "Tampoco arranca ${vieja:0:7}"; fi
  exit 1
}
main "$@"; exit
