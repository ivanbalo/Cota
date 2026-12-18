# Cota como app de la TV Samsung

Es la pantalla de la TV de Cota dentro de una app: muestra el entreno que haces desde el móvil o el ordenador y toca la música en la TV. No usa el navegador de la TV.

## Instalarla en tu TV
Samsung solo deja instalar apps de fuera de su tienda en modo desarrollador, firmadas con un certificado tuyo de Samsung. Se hace una vez y tarda una media hora.

1. **Descarga el proyecto:** `Cota-TV-Samsung.zip` de https://github.com/ivanbalo/Cota/releases/tag/tv y descomprímelo en una carpeta, por ejemplo `C:\Cota-TV`. Ya lleva puesta la dirección `https://cotabarrera.duckdns.org`.
2. **Modo desarrollador en la TV:** abre Apps, pulsa 1 2 3 4 5 con el mando, activa «Developer mode», escribe la IP de tu ordenador (en `cmd`, con `ipconfig`) y reinicia la TV apagándola del todo.
3. **En el ordenador:** instala Visual Studio Code y, dentro de él, la extensión «Tizen» de Samsung. Ábrela y deja que instale lo que pida.
4. **Certificado:** en la extensión, «Certificate Manager», crea un certificado de tipo **Samsung**, para **TV**, iniciando sesión con tu cuenta de Samsung. Cuando pida el DUID, conecta antes la TV (paso 5) para que lo rellene solo.
5. **Conectar la TV:** en «Device Manager», añade la TV con su IP (en la TV: Ajustes, General, Red, Estado de la red).
6. **Instalar:** abre en VS Code la carpeta `C:\Cota-TV` y elige «Run on TV». La app aparece en la TV como **Cota**.
7. **Vincular:** la app enseña un código. En el móvil, entra en Cota, pulsa el icono de la TV y escríbelo. Solo se hace la primera vez.

Con el botón rojo del mando se cambia la dirección de Cota. Con «Volver» se sale.

## Actualizar
La pantalla y la música viven dentro de la app, así que si cambian hay que repetir los pasos 1 y 6. El resto de Cota se actualiza solo. Si no reinstalas, la app sigue funcionando con la versión que tiene.

## La tienda de Samsung
Para publicarla hace falta una cuenta de vendedor en Samsung Apps TV Seller Office, una política de privacidad, una cuenta de prueba para quien la revisa y pasar su revisión, que suele tardar semanas. La app está hecha como Samsung pide: todo va dentro del paquete y solo recibe datos de tu servidor. Pero solo sirve a quien tenga un servidor de Cota, y eso puede ser motivo de rechazo.

## El sonido
**Spotify:** mientras compartes una ruta, tu música de Spotify pasa sola a la TV (Ajustes, «Spotify en la TV», viene marcado). La app de Cota de la TV se apunta como altavoz de Spotify con el nombre «Cota TV». Si la TV no puede, Cota usa la app de Spotify de la TV si está abierta; si tampoco, sigue sonando en el ordenador y lo avisa.

En el móvil o el ordenador, abre Ajustes y marca «Música en la TV». Con la TV conectada, la música de los entrenos por potencia suena en ella y no en el móvil. Si la TV enseña «Pulsa OK en el mando para oír la música», pulsa OK: algunos navegadores no dejan sonar nada hasta que se toca el mando.
