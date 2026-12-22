/* Envío de correo por SMTP, sin instalar nada. Siempre cifrado: TLS directo (465) o STARTTLS (587). */
'use strict';
const net = require('net'), tls = require('tls'), crypto = require('crypto'), os = require('os');
const E = process.env;
const conf = () => ({ host: E.SMTP_HOST || '', port: Number(E.SMTP_PORT) || 587, user: E.SMTP_USER || '', pass: E.SMTP_PASS || '', from: (E.SMTP_FROM || E.SMTP_USER || '').trim() });
const bare = s => (/<([^<>]+)>\s*$/.exec(s) || [0, s])[1].trim();
const ready = () => { const c = conf(); return !!c.host && /^[^\s@]+@[^\s@]+$/.test(bare(c.from)); };
const b64 = s => Buffer.from(s).toString('base64'), word = s => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`, lines = s => b64(s).replace(/.{76}/g, '$&\r\n');

function send({ to, subject, text, html }) {
  const c = conf(), from = bare(c.from), local = /^(localhost|127\.0\.0\.1)$/.test(c.host);
  return new Promise((ok, ko) => {
    let sock, buf = '', wait = null, all = []; const timer = setTimeout(() => end(new Error('el servidor de correo no responde')), 20000);
    const end = e => { clearTimeout(timer); sock?.destroy(); e ? ko(e) : ok(); };
    const hook = s => { sock = s; s.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); all.push(l); if (/^\d{3}( |$)/.test(l)) { const r = all; all = []; const w = wait; wait = null; w?.(r); } } }); s.on('error', end); s.on('close', () => end(new Error('el servidor de correo ha cortado la conexión'))); };
    const ask = (line, code) => new Promise((yes, no) => { wait = r => { const n = last(r).slice(0, 3); if (n[0] === code[0] && (code.length === 1 || n === code)) yes(r); else { const e = new Error('el servidor de correo responde: ' + last(r)); no(e); } }; if (line != null) sock.write(line + '\r\n'); });
    const last = r => r[r.length - 1], name = 'cota.' + (os.hostname().replace(/[^\w.-]/g, '') || 'local');
    (async () => {
      const secure = c.port === 465; hook(secure ? tls.connect({ host: c.host, port: c.port, servername: net.isIP(c.host) ? undefined : c.host }) : net.connect(c.port, c.host));
      await ask(null, '220'); let cap = (await ask('EHLO ' + name, '250')).join('\n');
      if (!secure && /STARTTLS/i.test(cap)) {
        await ask('STARTTLS', '220'); const raw = sock; raw.removeAllListeners('data'); raw.removeAllListeners('close'); buf = ''; all = []; // nada de lo recibido antes del cifrado es de fiar
        await new Promise((y, n) => { const t = tls.connect({ socket: raw, servername: net.isIP(c.host) ? undefined : c.host }, y); t.once('error', n); hook(t); }); cap = (await ask('EHLO ' + name, '250')).join('\n');
      } else if (!secure && !local) throw new Error('el servidor de correo no ofrece cifrado en ese puerto');
      if (c.user) { if (/AUTH.*PLAIN/i.test(cap)) await ask('AUTH PLAIN ' + b64(`\0${c.user}\0${c.pass}`), '235'); else { await ask('AUTH LOGIN', '334'); await ask(b64(c.user), '334'); await ask(b64(c.pass), '235'); } }
      await ask(`MAIL FROM:<${from}>`, '2'); await ask(`RCPT TO:<${to}>`, '2'); await ask('DATA', '354');
      const B = 'cota-' + crypto.randomBytes(12).toString('hex'), name1 = (/^\s*"?([^"<]*?)"?\s*</.exec(c.from) || [])[1] || 'Equipo Cota';
      const part = (t, s) => `--${B}\r\nContent-Type: text/${t}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${lines(s)}\r\n`;
      const msg = [`From: ${word(name1)} <${from}>`, `To: <${to}>`, `Subject: ${word(subject)}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${crypto.randomBytes(16).toString('hex')}@${from.split('@')[1]}>`, 'MIME-Version: 1.0', 'Auto-Submitted: auto-generated', `Content-Type: multipart/alternative; boundary="${B}"`, '', part('plain', text) + part('html', html) + `--${B}--`].join('\r\n');
      await ask(msg + '\r\n.', '250'); sock.write('QUIT\r\n'); end();
    })().catch(end);
  });
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/* p: párrafos de texto; { code } pone el código en grande. El mismo contenido sale en texto y en HTML. */
function letter(to, subject, title, p) {
  const sign = ['Nos vemos en la próxima subida,', 'Equipo Cota'];
  const tx = x => typeof x === 'string' ? x : x.code ? '    ' + x.code : x.stats ? x.stats.map(([a, b]) => `${a}: ${b}`).join('\n') : x.list ? x.head + '\n' + x.list.map(l => '- ' + l).join('\n') : x.link ? `${x.link.text}: ${x.link.href}` : x;
  const text = ['Hola:', ...p.map(tx), sign.join('\n')].join('\n\n') + '\n';
  const P = s => `<p style="margin:0 0 18px;font:17px/1.55 Arial,Helvetica,sans-serif;color:#222">${s}</p>`;
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title></head><body style="margin:0;background:#ececec"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;background:#fff">
<tr><td style="background:#000;padding:20px 32px;font:bold 28px Arial Narrow,Arial,sans-serif;color:#fff">Cota</td></tr><tr><td style="height:5px;background:#ffd60a;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:32px 32px 16px"><h1 style="margin:0 0 22px;font:bold 26px/1.25 Arial,Helvetica,sans-serif;color:#000">${esc(title)}</h1>${P('Hola:')}${p.map(x => typeof x === 'string' ? P(esc(x)) : x.code ? `<p style="margin:4px 0 24px;padding:18px 8px;background:#f3f3f3;text-align:center;font:bold 38px/1.2 Arial,Helvetica,sans-serif;letter-spacing:5px;color:#000">${x.code}</p>`
    : x.stats ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px"><tr>${x.stats.map(([a, b]) => `<td width="${Math.floor(100 / x.stats.length)}%" style="padding:12px 6px;background:#f3f3f3;border-right:3px solid #fff;text-align:center"><div style="font:bold 26px/1.1 Arial Narrow,Arial,sans-serif;color:#000">${esc(b)}</div><div style="font:13px Arial,Helvetica,sans-serif;color:#555;margin-top:4px">${esc(a)}</div></td>`).join('')}</tr></table>`
    : x.list ? `<p style="margin:0 0 8px;font:bold 17px Arial,Helvetica,sans-serif;color:#000">${esc(x.head)}</p><ul style="margin:0 0 20px;padding-left:22px;font:16px/1.55 Arial,Helvetica,sans-serif;color:#222">${x.list.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`
    : x.link ? `<p style="margin:6px 0 24px"><a href="${esc(x.link.href)}" style="display:inline-block;background:#ffd60a;color:#000;padding:12px 22px;border-radius:6px;font:bold 16px Arial,Helvetica,sans-serif;text-decoration:none">${esc(x.link.text)}</a></p>` : P(esc(x))).join('')}${P(`${sign[0]}<br><b>${sign[1]}</b>`)}</td></tr></table></td></tr></table></body></html>`;
  return send({ to, subject, text, html });
}
const show = c => c.slice(0, 3) + ' ' + c.slice(3);
const SAFE = 'No compartas este código con nadie. El equipo de Cota nunca te lo pedirá por correo, por teléfono ni por mensaje.';
const hm = s => { const m = Math.round(s / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); };
const nf = (x, d = 0) => x.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
const dm = s => { const [, m, d] = s.split('-').map(Number); return d + ' de ' + ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][m - 1]; };
/* Resumen de la semana: w = { n, t, km, up, tss, recs, sug, plan, from, to } */
function weekly(to, w, origin) {
  const p = [w.n ? `Del ${dm(w.from)} al ${dm(w.to)} hiciste ${w.n} ${w.n === 1 ? 'entreno' : 'entrenos'}.` : `Del ${dm(w.from)} al ${dm(w.to)} no hiciste ningún entreno. Esta semana es buena para retomarlo.`];
  if (w.n) p.push({ stats: [['Tiempo', hm(w.t)], ['Distancia', nf(w.km) + ' km'], ['Subida', nf(w.up) + ' m'], ['Carga', nf(w.tss)]] });
  if (w.recs.length) p.push({ head: 'Récords nuevos', list: w.recs });
  p.push({ head: w.plan ? 'Tu plan para esta semana' : 'Para esta semana', list: w.sug });
  if (origin) p.push({ link: { href: origin, text: 'Abrir Cota' } });
  p.push('Recibes este resumen porque lo tienes activado. Se quita en Cota, en tu perfil.');
  return letter(to, w.n ? `Tu semana en Cota: ${hm(w.t)} y ${nf(w.km)} km` : 'Tu semana en Cota', 'Tu semana', p);
}
module.exports = {
  ready, weekly,
  shared: (to, from, what, name, origin) => letter(to, `${from} te ha enviado ${what} en Cota`, `Te han enviado ${what}`, [`${from} te ha enviado ${what} en Cota: «${name}».`, 'Al entrar en Cota la verás arriba del todo. Pulsa «Añadir» para guardarla en tu cuenta, o «No, gracias» para descartarla.', ...(origin ? [{ link: { href: origin, text: 'Abrir Cota' } }] : []), 'Si no conoces a quien te lo envía, simplemente descártalo.']),
  verify: (to, code) => letter(to, `${show(code)} es tu código de verificación de Cota`, 'Confirma tu correo', ['Gracias por crear tu cuenta en Cota. Para terminar el registro, escribe este código en la pantalla donde lo empezaste:', { code: show(code) }, 'El código caduca en 15 minutos y solo se puede usar una vez.', SAFE, 'Si no has sido tú quien ha pedido esta cuenta, puedes ignorar este mensaje. Sin el código, la cuenta no se creará.']),
  exists: to => letter(to, 'Ya tienes una cuenta en Cota', 'Ya tienes una cuenta', ['Alguien ha intentado crear una cuenta de Cota con este correo, pero ya tienes una.', 'Si has sido tú, vuelve a Cota e inicia sesión. Si no recuerdas la contraseña, pulsa «He olvidado la contraseña» y te enviaremos un código para cambiarla.', 'Si no has sido tú, no tienes que hacer nada. Tu cuenta no ha cambiado.']),
  reset: (to, code) => letter(to, `${show(code)} es tu código para cambiar la contraseña de Cota`, 'Cambia tu contraseña', ['Hemos recibido una petición para cambiar la contraseña de tu cuenta de Cota. Escribe este código en la pantalla donde la pediste y elige una contraseña nueva:', { code: show(code) }, 'El código caduca en 15 minutos y solo se puede usar una vez.', SAFE, 'Si no lo has pedido tú, ignora este mensaje. Tu contraseña seguirá siendo la misma.'])
};
