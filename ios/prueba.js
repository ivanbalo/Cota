// Servidor de prueba: Cota más un aviso desde la página para saber si la app la ha abierto y si el puente de Bluetooth responde.
const http = require('http'), fs = require('fs'), path = require('path'), crear = http.createServer;
const chivato = `<script>addEventListener('load',async()=>{let n='error';try{n=(await navigator.bluetooth.getDevices()).length}catch(e){n=e.message}await new Promise(f=>setTimeout(f,4000));fetch('/prueba?ios='+!!window.COTA_IOS+'&conocidos='+encodeURIComponent(n)+'&acceso='+!!document.getElementById('lMail')?.offsetWidth)})</script>`;
http.createServer = f => crear((q, r) => {
  console.log(q.method, q.url);
  if (q.url.startsWith('/prueba')) return r.end();
  if (q.url === '/') { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end(fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8').replace('</body>', chivato + '</body>') + (fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8').includes('</body>') ? '' : chivato)); }
  f(q, r);
});
require('../server.js');
