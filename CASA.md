# Cota para toda la casa

Cota se queda en un ordenador y los demás aparatos de tu red entran con su dirección. No hay que abrir puertos en el router.

## En el ordenador donde estará Cota (Windows)
1. Instala Node.js desde https://nodejs.org.
2. Copia la carpeta de Cota. Si ya la usabas en otro ordenador, cópiala con su carpeta `datos`, que tiene tus cuentas y entrenos.
3. Cierra las ventanas negras de Cota que tengas abiertas.
4. Abre `permitir-casa.bat` y acepta el permiso. Solo hace falta una vez.
5. Abre `iniciar-casa.bat`. La ventana negra muestra la dirección, por ejemplo `http://192.168.1.50:8020`. Déjala abierta.

En Mac, abre `iniciar-casa.command` y permite las conexiones de «node».

**Para que la dirección no cambie:** en el router, busca «reserva DHCP» o «IP fija» y asigna siempre la misma a ese ordenador.
**Para que arranque solo:** pulsa Windows + R, escribe `shell:startup` y pega ahí un acceso directo a `iniciar-casa.bat`. Desactiva también la suspensión del ordenador.

## En los demás aparatos
Abre la dirección, con `http://` delante, y entra con tu cuenta.

- **TV Samsung:** escríbela en la aplicación Internet. Es Cota entera, con tu cuenta. La TV no tiene Bluetooth para la bici, así que el entreno se empieza en el ordenador que está junto a la bici, y en la TV pulsas «Ver el entreno en directo». Las TV antiguas, que no pueden con la aplicación, van directas al entreno en directo.
- **Móvil y tableta:** igual que la TV.

## La bici
El Bluetooth es el del aparato donde abres Cota, que tiene que estar cerca de la bici.

- Si es el mismo ordenador donde está Cota, usa la ventana que se abre sola.
- Si es otro ordenador con Windows, copia en él `abrir-en-otro-pc.bat` y ábrelo. Pide la dirección la primera vez. Hace falta porque Chrome solo permite el Bluetooth en direcciones con https, y este archivo le indica que confíe en la tuya.

## Strava
Conéctalo una vez desde el ordenador donde está Cota. Después sirve en todos.

## Actualizar
1. Cierra la ventana negra.
2. Copia los archivos nuevos encima, sin borrar `datos`.
3. Abre otra vez `iniciar-casa.bat`. La TV y los demás aparatos se recargan solos en menos de un minuto.

## Desde fuera de casa
No abras el puerto 8020 en el router: la conexión no va cifrada, y Cota rechaza a quien no esté en tu red. Para usarla desde fuera hace falta https, como se explica en `DESPLEGAR.md`.
