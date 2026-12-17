/* Monta la app de la TV Samsung en tv-samsung/app a partir de la pantalla de la TV de Cota (tv.html).
   Uso: node tv-samsung/preparar.js [https://dirección-de-tu-cota]   Después se firma y se instala con la extensión Tizen de VS Code. */
'use strict';
const fs = require('fs'), path = require('path'), R = path.join(__dirname, '..'), A = path.join(__dirname, 'app');
const base = (process.argv[2] || process.env.COTA_TV_BASE || '').replace(/\/+$/, '');
if (base && !/^https?:\/\/[\w.-]+(:\d+)?$/.test(base)) { console.error('La dirección tiene que ser como https://cota.midominio.com'); process.exit(1); }
fs.rmSync(A, { recursive: true, force: true }); fs.mkdirSync(path.join(A, 'fuentes'), { recursive: true });
const copy = (f, to = f) => fs.copyFileSync(path.join(R, f), path.join(A, to));
fs.mkdirSync(path.join(A, 'maplibre')); for (const f of ['maplibre-gl.js', 'maplibre-gl.css', 'LICENSE.txt']) copy('maplibre/' + f);
for (const f of ['music.js', 'calle.js', 'leaflet/leaflet.js', 'leaflet/leaflet.css', 'leaflet/LICENSE']) copy(f, path.basename(f) === 'LICENSE' ? 'LICENSE-leaflet' : path.basename(f));
for (const f of fs.readdirSync(path.join(R, 'fuentes'))) copy('fuentes/' + f);
copy('iconos/icono-512.png', 'icon.png'); fs.copyFileSync(path.join(__dirname, 'config.xml'), path.join(A, 'config.xml'));
// La misma pantalla que ven los navegadores, con los archivos dentro del paquete y la dirección del servidor aparte
const inicio = `<script>/* App de la TV: dirección del servidor y teclas del mando */
(function(){var D=${JSON.stringify(base)},b='';try{b=localStorage.getItem('cota-base')||''}catch(e){}window.COTA_BASE=b||D;
try{tizen.tvinputdevice.registerKey('ColorF0Red')}catch(e){}
function pedir(){var c=document.getElementById('srv');if(c)return;c=document.createElement('div');c.id='srv';c.innerHTML='<p>Escribe la dirección de tu Cota y pulsa Hecho</p><input id="srvI" type="url" autocomplete="off">';document.body.appendChild(c);
 var i=document.getElementById('srvI');i.value=(window.COTA_BASE||'').replace(/^https:\\/\\//,'');i.onchange=function(){var a=i.value.replace(/\\s/g,'').replace(/\\/+$/,'');if(!a)return;if(!/^https?:\\/\\//.test(a))a='https://'+a;try{localStorage.setItem('cota-base',a);localStorage.removeItem('cota-tok')}catch(e){}location.reload()};setTimeout(function(){i.focus()},100)}
document.addEventListener('keydown',function(e){if(e.keyCode===10009&&!document.getElementById('srv')){try{tizen.application.getCurrentApplication().exit()}catch(x){}}if(e.keyCode===403)pedir()});
addEventListener('load',function(){if(!window.COTA_BASE)pedir();var p=document.createElement('p');p.id='red';p.textContent='Botón rojo del mando: cambiar la dirección de Cota';var c=document.getElementById('cover');if(c)c.appendChild(p)});
})();</script>
<style>#srv{position:absolute;z-index:2000;left:0;top:0;right:0;bottom:0;background:#000;display:flex;flex-direction:column;align-items:center;justify-content:center}#srv p{font-size:2.4vw}#srvI{font:700 3vw C,sans-serif;width:60vw;padding:1.5vh 1vw;margin-top:3vh;background:#222;color:#fff;border:3px solid #ffd60a}#red{position:absolute;bottom:4vh;font-size:1.4vw!important;color:#888!important}</style>`;
let h = fs.readFileSync(path.join(R, 'tv.html'), 'utf8');
const rep = [['href="/leaflet.css"', 'href="leaflet.css"'], ['src="/leaflet.js"', 'src="leaflet.js"'], ['src="/music.js"', 'src="music.js"'], ['url(/fuentes/', 'url(fuentes/']];
for (const [a, b] of rep) { if (!h.includes(a)) { console.error('tv.html ha cambiado: falta ' + a); process.exit(1); } h = h.split(a).join(b); }
h = h.replace('<link rel="stylesheet"', inicio + '\n<link rel="stylesheet"');
fs.writeFileSync(path.join(A, 'index.html'), h);
console.log(`App de la TV lista en ${A}` + (base ? `, para ${base}` : ', sin dirección: la pedirá al abrirla'));
