# Instalar Cota en un servidor

## Con despliegue automático desde GitHub (Ubuntu, por ejemplo en Oracle Cloud)
En el servidor, una sola vez:

```
sudo git clone https://github.com/ivanbalo/Cota.git /opt/cota
sudo bash /opt/cota/servidor/instalar.sh
```

Si la máquina ya tiene nginx con otras webs, el instalador lo detecta: añade Cota con su propio dominio en `cota.conf` y no toca las demás.

El servidor mira cada minuto la rama `main`. Si hay cambios, los pone en marcha, y si la versión nueva no arranca, vuelve a la anterior.

- Ver qué ha pasado: `journalctl -u cota-actualizar -n 50 --no-pager`
- Desplegar ya: `sudo bash /opt/cota/servidor/actualizar.sh --forzar`
- Cambiar el Gmail que envía los códigos: `sudo bash /opt/cota/servidor/correo.sh`
- Cambiar el dominio o la invitación: edita `/etc/cota/cota.env` y fuerza el despliegue.
- Copias diarias: en `/var/backups/cota`, las 14 últimas. Descárgalas de vez en cuando: si pierdes el servidor, se pierden con él.

No edites archivos en `/opt/cota`: cada despliegue los sustituye. Quien pueda escribir en el repositorio controla el servidor, así que protege tu cuenta de GitHub con verificación en dos pasos.

# A mano, con Docker

## Qué necesitas
- Un servidor Linux con **Docker**, por ejemplo un VPS pequeño (1 GB de memoria basta).
- Un **dominio** o subdominio que apunte a la dirección IP del servidor, por ejemplo `cota.midominio.com`.
- Los puertos **80 y 443** abiertos.
- Una **cuenta de correo** que pueda enviar por SMTP.

El https es obligatorio: sin él, Chrome no deja usar el Bluetooth. Con estos pasos se configura solo.

## Pasos
1. Copia la carpeta de Cota al servidor.
2. Copia `cota.env.ejemplo` con el nombre `cota.env` y rellénalo.
3. En esa carpeta, ejecuta:

   ```
   docker compose --env-file cota.env up -d --build
   ```

4. Abre tu dirección y crea tu cuenta. Recibirás el código por correo.

Para actualizar, copia encima la versión nueva y repite el paso 3. Tus datos se conservan.
Si algo falla, mira los mensajes con `docker compose --env-file cota.env logs`.

## El correo
Con **Gmail**: activa la verificación en dos pasos, crea una «contraseña de aplicación» en https://myaccount.google.com/apppasswords y ponla en `SMTP_PASS`. Vale para un uso personal. Si va a registrarse más gente, usa un servicio de envío con tu propio dominio para que los correos no acaben en spam.
Cota usa TLS en el puerto 465 y STARTTLS en el 587. Algunos proveedores de servidores bloquean la salida de correo: pregunta al tuyo si no llega.

## Quién puede entrar
- Con `COTA_INVITACION` solo se registra quien sepa ese código. Es lo recomendable si es para ti y tu gente.
- Sin él, cualquiera que conozca la dirección puede crear una cuenta, siempre que confirme su correo.
- Cada cuenta solo ve lo suyo, y tiene 500 MB de espacio (`COTA_LIMITE_MB`).

## Strava y Google Maps
- En https://www.strava.com/settings/api cambia «Authorization Callback Domain» por tu dominio, sin `https://`. Cota en tu ordenador seguirá conectando.
- Si usas Google Maps, añade tu dirección a las webs permitidas de la clave, por ejemplo `https://cota.midominio.com/*`.

## Llevar tus datos del ordenador al servidor
Antes de crear ninguna cuenta en el servidor, copia en él tu carpeta `datos` junto a Cota y ejecuta:

```
docker compose --env-file cota.env up -d --build
docker compose --env-file cota.env cp datos/. cota:/datos/
docker compose --env-file cota.env exec -u root cota chown -R node:node /datos
docker compose --env-file cota.env restart cota
```

Después entra con tu correo y tu contraseña de siempre.

## Copias de seguridad
Esta orden guarda una copia de todo en la carpeta `copia`:

```
docker compose --env-file cota.env cp cota:/datos ./copia
```

Guárdala en un sitio seguro: las contraseñas van cifradas, pero las claves de Strava y de Google no.

## Que la bici se conecte sola
Chrome trae apagada la función que recuerda la bici y el reloj. Para activarla, abre `chrome://flags/#enable-web-bluetooth-new-permissions-backend`, elige «Enabled» y reinicia Chrome. Si no, tendrás que elegir la bici cada vez.

## Sin Docker
Con Node 18 o posterior, `node server.js` lee `cota.env` y escucha en el puerto 8020 (cámbialo con `PORT`). Pon delante un proxy con https, como Caddy o nginx. No abras el puerto 8020 a internet: solo debe llegar el proxy. Si no hay proxy, pon `COTA_PROXY=no`.
