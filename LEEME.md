# Cota: rutas GPX en la Stages SB20

Las funciones nuevas están explicadas en `NOVEDADES.md`. Para usar Cota desde internet, sigue `DESPLEGAR.md`.


**Para entrar desde otros aparatos de casa o desde la TV, mira `CASA.md`.**

## Qué necesitas
- Un ordenador con Bluetooth (Windows, Mac) y **Chrome** o **Edge**.
- **Node.js** 18 o posterior: https://nodejs.org (versión LTS).

## Arrancar
**Windows:** descomprime la carpeta y haz doble clic en `iniciar.bat`.

**Mac:** descomprime la carpeta y haz doble clic en `iniciar.command`. La primera vez macOS lo bloqueará: ve a Ajustes del Sistema > Privacidad y seguridad y pulsa «Abrir igualmente». Si no te deja, abre Terminal, escribe `node ` (con el espacio), arrastra encima `server.js`, añade ` --abrir` y pulsa Intro. Cuando Chrome pida permiso para usar Bluetooth, acéptalo.

Cota se abre en su propia ventana. Deja abierta la otra, la negra, mientras entrenas.

Si ya usabas la versión anterior, descomprime esta **encima de la misma carpeta**. La primera cuenta que crees recoge tus rutas, tus entrenos y la conexión con Strava.

## Tu cuenta
- Crea una cuenta con correo y contraseña. La sesión se mantiene 90 días en ese navegador.
- Cada cuenta tiene su Strava, su FTP, sus ajustes, sus rutas y sus entrenos.
- Las cuentas están en `datos/usuarios.json`, en este ordenador. Las contraseñas se guardan cifradas, pero las claves de Strava y de Google van sin cifrar: no compartas esa carpeta.
- Las rutas y los entrenos se guardan en el navegador y en la carpeta `datos`. Copia esa carpeta para tener un respaldo.
- Crea tus propias rutas tocando puntos en el mapa, con «Crear ruta».
- Cota trae 23 rutas de Asturias. Puedes buscarlas y filtrarlas, igual que las tuyas, por país, provincia, distancia y desnivel.
- Para recibir el código de verificación por correo también en tu ordenador, copia `cota.env.ejemplo` como `cota.env`, deja `COTA_URL` vacía y rellena los datos del correo.
- Contraseña olvidada: usa «He olvidado la contraseña». Si no has configurado el correo, ejecuta en la carpeta de Cota `node server.js --nueva-clave tu@correo.com`. Cierra Cota antes de hacerlo.

## Conectar
- **Bici:** pedalea para despertarla y cierra Stages Link, Zwift o cualquier app que la use. Pulsa «Conectar SB20» y elige `Stages Bike XXXX`.
- **Garmin Fenix 8:** abre en el reloj la actividad **Carrera virtual** y déjala en pantalla, sin empezarla. Pulsa «Conectar pulso» y luego «Buscar». Algunos Fenix 8 tienen un fallo y con «Transmitir frecuencia cardiaca» solo emiten por ANT+, que el navegador no puede leer.
- **Strava:** crea una aplicación en https://www.strava.com/settings/api, con `localhost` en «Authorization Callback Domain», y copia el **Client ID** y el **Client Secret** (no el Access Token). Solo se hace una vez por cuenta. Strava exige una suscripción activa. Sin ella, descarga el FIT al acabar y súbelo en https://www.strava.com/upload/select.

## Satélite
- Sin hacer nada verás la foto aérea del Instituto Geográfico Nacional, que solo cubre España.
- Para usar **Google Maps**: en https://console.cloud.google.com crea un proyecto, activa la facturación y la «Maps JavaScript API», crea una clave, limítala a `http://localhost:8020/*` y pégala en Ajustes. Google incluye 10.000 cargas de mapa gratis al mes; cada entreno gasta una como mucho.

## Entrenar por potencia
- Pon tu FTP en Ajustes.
- **Entreno libre:** elige un porcentaje y cámbialo con los botones, con las flechas del teclado (1 %) o con los botones del manillar (5 %).
- **Por bloques:** crea el entrenamiento con la duración y el porcentaje de cada bloque. Puedes añadir series, subir o bajar la intensidad y saltar bloques. Suena un aviso en cada cambio.
- Si bajas de 40 rpm, la bici suelta el freno y lo recupera poco a poco cuando vuelves a pedalear.
- En Strava se sube como ciclismo en interior, con una vuelta por bloque y sin mapa.

## Primera prueba, de 1 km
1. Conecta la bici y el pulsómetro y abre la ficha de Gijón - Noreña - Gijón.
2. Escribe **11** en «Desde el km» y pulsa «Hacer la ruta». Ahí empieza la subida; el primer kilómetro de la ruta es casi llano.
3. Pulsa «Empezar» y pedalea. La resistencia debe subir poco a poco con la pendiente.
4. Al llegar a 1 km, pulsa «Terminar», «Guardar» y después «Subir a Strava».

La actividad se sube como paseo virtual, con la visibilidad que tengas por defecto en Strava.

## Cómo funciona
- **Desnivel:** el GPX se remuestrea cada 10 m, se quitan los picos aislados y se suaviza. En Ajustes eliges la intensidad y la pendiente máxima.
- **Resistencia:** la bici recibe la pendiente y tu peso, y calcula la resistencia según la marcha. Puedes cambiar de marcha con las manetas. «Dureza» reduce la pendiente que nota la bici, no la de la ruta.
- **Velocidad:** se calcula con tus vatios, el peso y la pendiente real, como en una carretera.
- **Marchas:** elige en Ajustes los mismos platos y casete que en la app de Stages. Cota no los cambia en la bici.
- **Pausa:** si dejas de pedalear, la velocidad baja a cero en unos segundos y el tiempo se detiene. En Ajustes puedes elegir seguir rodando con la inercia.
- **App de Stages:** ciérrala mientras uses Cota, porque las dos pueden cambiar la resistencia.
- **Si se cierra el navegador:** al volver podrás continuar. Se guarda cada 10 segundos.

## Si algo falla
En Ajustes, «Copiar registro Bluetooth» copia los mensajes entre la bici y la aplicación. Sirve para ver qué ocurre.

El protocolo de la SB20 sale de la documentación del proyecto openstages/openstage-python (licencia MIT).
Tipografía Barlow (licencia OFL). El mapa usa Leaflet (licencia BSD 2). Ortofotos: PNOA, © Instituto Geográfico Nacional de España.
