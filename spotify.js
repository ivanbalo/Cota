/* Spotify en Cota: un reproductor debajo del perfil de la ruta para poner tus listas mientras ruedas.
   En el ordenador suena en el propio navegador (Web Playback SDK de Spotify). En el móvil, o si el navegador no puede,
   maneja el Spotify que tengas abierto en otro aparato (Spotify Connect). Las dos formas piden Spotify Premium. */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const API = self.COTA_SPOTIFY_API || 'https://api.spotify.com/v1', SDK = self.COTA_SPOTIFY_SDK || 'https://sdk.scdn.co/spotify-player.js';
  const MOBILE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const TVNAME = 'Cota TV';
  const S = { tvWant: false, tvSince: 0, tvDone: false, tvDev: '', st: null, uid: '', tok: '', exp: 0, mode: '', starting: null, player: null, own: '', dev: '', devs: [], pls: null, open: false, playing: false, track: null, pos: 0, vol: 60, shuf: false, pl: '', poll: 0, err: '', note: '' };
  const app = () => self.COTA_APP || {}, toast = m => (app().toast || alert)(m);
  const key = () => 'cota-spot-' + S.uid;
  const prefs = () => { try { return JSON.parse(localStorage.getItem(key()) || '{}'); } catch { return {}; } };
  const keep = () => { try { localStorage.setItem(key(), JSON.stringify({ pl: S.pl, vol: S.vol, shuf: S.shuf, dev: S.mode === 'connect' ? S.dev : prefs().dev })); } catch {} };
  const wait = ms => new Promise(r => setTimeout(r, ms));

  async function status() {
    if (!/^http/.test(location.protocol) || app().PREVIEW) { S.st = null; return; }
    try { const r = await fetch('/api/me'); if (!r.ok) return; const j = await r.json(); S.st = j.spotify || { clientId: '', connected: false }; if (S.uid !== j.id) { S.uid = j.id; const p = prefs(); S.pl = p.pl || ''; S.vol = p.vol ?? 60; S.shuf = !!p.shuf; } } catch {}
    setUi();
  }
  async function token(force) {
    if (!force && S.tok && S.exp - 60e3 > Date.now()) return S.tok;
    const r = await fetch('/api/spotify/token' + (force ? '?force=1' : '')), j = await r.json().catch(() => ({}));
    if (!r.ok) { if (r.status === 401 && S.st) { S.st.connected = false; stopAll(); } throw new Error(j.error || 'No se ha podido hablar con Spotify.'); }
    S.tok = j.access; S.exp = j.expires; return S.tok;
  }
  const why = (st, j) => {
    const m = String(j?.error?.message || j?.error?.reason || ''), r = String(j?.error?.reason || '');
    if (st === 404 || r === 'NO_ACTIVE_DEVICE') return S.mode === 'connect' ? 'No hay ningún Spotify abierto. Ábrelo en el móvil o en el ordenador y elige dónde suena.' : 'El reproductor se ha desconectado. Vuelve a elegir la lista.';
    if (r === 'PREMIUM_REQUIRED' || /premium/i.test(m)) return 'Para poner música desde Cota hace falta Spotify Premium.';
    if (/not registered|developer dashboard/i.test(m)) return 'Tu cuenta no está en la lista de usuarios de tu aplicación de Spotify. Añádela en «User Management».';
    if (st === 429) return 'Spotify pide esperar un momento. Vuelve a probar en unos segundos.';
    return 'Spotify ha respondido con un error' + (m ? ': ' + m : ` (${st}).`);
  };
  async function api(path, { method = 'GET', body } = {}, again = true) {
    const tok = await token(), r = await fetch(API + path, { method, headers: { authorization: 'Bearer ' + tok, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401 && again) { await token(true); return api(path, { method, body }, false); }
    if (r.status === 204 || r.status === 202) return null;
    const j = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error(why(r.status, j)); e.status = r.status; throw e; }
    return j;
  }

  /* ---------- Interfaz ---------- */
  const ICON = { play: 'i-play', pause: 'i-pause' };
  function setUi() {
    const bar = $('spot'); if (!bar) return; const st = S.st; bar.hidden = !st;
    const setT = $('spSetT'), setB = $('spSetB'); if (setT) { $('spSetR').hidden = !st; if (st) { setT.textContent = st.connected ? `Conectado${st.name ? ' como ' + st.name : ''}. Tus listas, debajo del perfil de las rutas.` : 'Pon tus listas de Spotify mientras haces una ruta.'; setB.textContent = st.connected ? 'Opciones' : st.clientId ? 'Iniciar sesión' : 'Conectar'; } }
    if (!st) return;
    const ready = st.connected && !!S.mode, t = S.track;
    $('spGo').hidden = st.connected && !S.err.startsWith('!');
    $('spGo').textContent = st.connected ? 'Volver a iniciar sesión' : st.clientId ? 'Iniciar sesión con Spotify' : 'Conectar Spotify';
    $('spOpt').hidden = !(st.clientId && (!st.connected || S.err));
    $('spCtl').hidden = $('spCtl2').hidden = $('spPl').hidden = !ready; $('spDev').hidden = !(ready && (S.mode === 'connect' || S.devs.length > 1));
    const art = t?.album?.images?.slice().sort((a, b) => a.width - b.width).find(i => i.width >= 60) || t?.album?.images?.[0];
    $('spArt').hidden = !art; if (art && $('spArt').src !== art.url) $('spArt').src = art.url;
    $('spT').textContent = !st.connected ? 'Spotify' : t ? t.name : S.starting ? 'Preparando Spotify' : ready ? (S.pl ? 'Pulsa reproducir' : 'Elige una lista') : 'Spotify';
    $('spA').textContent = S.err ? S.err.replace(/^!/, '') : !st.connected ? 'Escucha tus listas mientras ruedas.' : t ? (t.artists || []).map(a => a.name).join(', ') + (S.mode === 'sdk' && !local() && S.dev ? ', en ' + devName(S.devs.find(d => d.id === S.dev)) : '') : S.note || (S.mode === 'sdk' ? 'Suena en este aparato.' : S.mode === 'connect' ? 'Suena en el Spotify que elijas.' : '');
    $('spA').className = S.err ? 'err' : '';
    $('spPlay').innerHTML = `<svg class="i" aria-hidden="true"><use href="#${S.playing ? ICON.pause : ICON.play}"/></svg>`; $('spPlay').setAttribute('aria-label', S.playing ? 'Pausar Spotify' : 'Reproducir Spotify');
    $('spShuf').setAttribute('aria-pressed', S.shuf); $('spShuf').classList.toggle('lit', S.shuf);
    if (document.activeElement !== $('spVol')) $('spVol').value = S.vol;
    $('spot').classList.toggle('on', !!t && S.playing);
  }
  function fillPls() {
    const s = $('spPl'); s.innerHTML = ''; const o0 = new Option(S.pls?.length ? 'Elige una lista de Spotify' : S.pls ? 'No tienes listas en Spotify' : 'Cargando tus listas', ''); o0.disabled = true; s.append(o0);
    for (const p of S.pls || []) { const n = (p.items || p.tracks || {}).total; s.append(new Option(p.name + (n != null ? ` (${n})` : ''), p.id)); }
    s.value = S.pls?.some(p => p.id === S.pl) ? S.pl : '';
  }
  const devName = d => !d ? 'otro aparato' : d.id === S.own ? 'Este aparato' : d.name === TVNAME ? 'TV (Cota)' : d.name + (d.type && d.type !== 'Computer' ? ' (' + ({ Smartphone: 'móvil', Speaker: 'altavoz', TV: 'TV', Tablet: 'tableta' }[d.type] || d.type.toLowerCase()) + ')' : '');
  function fillDevs() {
    const s = $('spDev'); s.innerHTML = '';
    const o0 = new Option(S.devs.length ? 'Elige dónde suena' : 'Ningún Spotify abierto', ''); o0.disabled = true; s.append(o0);
    for (const d of S.devs) s.append(new Option(devName(d), d.id));
    s.append(new Option('Buscar otra vez', '?'));
    s.value = S.devs.some(d => d.id === S.dev) ? S.dev : '';
  }

  /* ---------- Arranque del reproductor ---------- */
  let sdkP = null;
  const loadSdk = () => sdkP || (sdkP = new Promise((ok, ko) => {
    if (self.Spotify?.Player) return ok();
    const t = setTimeout(() => ko(new Error('sdk')), 15000);
    self.onSpotifyWebPlaybackSDKReady = () => { clearTimeout(t); ok(); };
    const s = document.createElement('script'); s.src = SDK; s.async = true; s.onerror = () => { clearTimeout(t); sdkP = null; ko(new Error('sdk')); }; document.head.append(s);
  }));
  async function sdk() {
    await loadSdk();
    return new Promise((ok, ko) => {
      const p = new self.Spotify.Player({ name: 'Cota', volume: S.vol / 100, getOAuthToken: cb => token().then(cb).catch(e => { S.err = e.message; setUi(); }) });
      const t = setTimeout(() => { p.disconnect(); ko(new Error('tiempo')); }, 15000); let done = false;
      const fail = e => { if (!done) { done = true; clearTimeout(t); p.disconnect(); ko(e); } };
      p.addListener('ready', ({ device_id }) => { S.own = S.dev = device_id; S.mode = 'sdk'; S.player = p; if (!done) { done = true; clearTimeout(t); ok(); } setUi(); });
      p.addListener('not_ready', () => { S.note = 'Reconectando con Spotify'; setUi(); });
      p.addListener('initialization_error', () => fail(new Error('init')));
      p.addListener('authentication_error', ({ message }) => { const e = new Error('!Spotify no acepta el permiso. Vuelve a conectar tu cuenta.'); e.auth = true; if (done) { S.err = e.message; setUi(); } else fail(e); console.warn('Spotify:', message); if (done) token(true).catch(() => setUi()); });
      p.addListener('account_error', () => { const e = new Error('Para que suene en Cota hace falta Spotify Premium.'); e.fatal = true; if (done) { S.err = e.message; setUi(); } else fail(e); });
      p.addListener('playback_error', ({ message }) => { console.warn('Spotify:', message); toast('Spotify no ha podido poner esa canción.'); });
      p.addListener('autoplay_failed', () => { S.playing = false; S.note = 'Pulsa reproducir para que empiece.'; setUi(); });
      p.addListener('player_state_changed', s => {
        if (S.dev !== S.own) return; // la música está en otro aparato: manda lo que diga Spotify
        if (!s) { S.track = null; S.playing = false; setUi(); return; }
        S.track = s.track_window?.current_track || null; S.playing = !s.paused; S.shuf = !!s.shuffle; S.err = ''; S.note = '';
        const ctx = /spotify:playlist:(\w+)/.exec(s.context?.uri || ''); if (ctx && ctx[1] !== S.pl) { S.pl = ctx[1]; $('spPl').value = S.pls?.some(p => p.id === S.pl) ? S.pl : ''; }
        setUi();
      });
      p.connect().then(r => { if (!r) fail(new Error('init')); });
    });
  }
  async function connectMode() { S.mode = 'connect'; await devices(); await readState(); }
  function ticking() { clearInterval(S.poll); S.poll = setInterval(tick, 3000); }
  let ticks = 0;
  async function tick() {
    if (!S.open || !S.mode || document.hidden) return;
    try { await tvTick(); if (!local()) await readState(); else if (++ticks % 5 === 0) await devices(); } catch {}
  }
  /* TV: mientras compartes la ruta, la música va al altavoz «Cota TV» que abre la propia pantalla de TV
     o, si su navegador no puede, a la app de Spotify de TV. Al dejar de compartir vuelve aquí. */
  const tvWanted = () => { const a = app(), n = a.net?.(); return !!(a.cfg && a.cfg.spTv !== false && n?.on && n.clients > 0 && a.ride?.() && S.open); }; // rutas y actividades de potencia: el reproductor está abierto en ese entreno
  async function tvTick() {
    const want = tvWanted();
    if (want !== S.tvWant) {
      S.tvWant = want; S.tvSince = Date.now(); S.tvDone = false;
      if (!want) { if (S.tvDev && S.dev === S.tvDev) await moveTo(S.preTv || (S.mode === 'sdk' ? S.own : '')).catch(() => {}); S.tvDev = ''; S.note = ''; }
    }
    if (!want || S.tvDone) return;
    await devices();
    const d = S.devs.find(x => x.name === TVNAME) || (Date.now() - S.tvSince > 12000 ? S.devs.find(x => x.type === 'TV') : null);
    if (d) { S.tvDev = d.id; S.tvDone = true; S.note = ''; if (S.dev !== d.id) { S.preTv = S.dev; await moveTo(d.id); if (S.track) toast('Spotify suena ahora en TV.'); } }
    else if (Date.now() - S.tvSince > 25000) { S.tvDone = true; S.note = 'No encuentro Spotify en TV, así que suena aquí. Abre la app de Spotify en TV o actualiza la app de Cota de TV.'; }
    setUi();
  }
  async function moveTo(id) {
    if (!id || id === S.dev) return;
    const was = S.dev; S.dev = id; fillDevs(); setUi();
    if (S.track || S.playing) {
      if (was === S.own && S.player) S.player.pause?.().catch(() => {});
      await api('/me/player', { method: 'PUT', body: { device_ids: [id], play: S.playing } });
      if (id === S.own && S.player) { S.player.activateElement?.(); setTimeout(() => S.player?.getCurrentState?.().then(st => { if (st) { S.track = st.track_window?.current_track || S.track; S.playing = !st.paused; setUi(); } }).catch(() => {}), 800); }
      else setTimeout(() => readState().catch(() => {}), 900);
    }
  }
  async function devices() {
    const j = await api('/me/player/devices'); S.devs = (j?.devices || []).filter(d => !d.is_restricted && d.id);
    const act = S.devs.find(d => d.is_active), saved = prefs().dev;
    if (S.own && !S.devs.some(d => d.id === S.own)) S.devs.unshift({ id: S.own, name: 'Cota', type: 'Computer' });
    if (!S.devs.some(d => d.id === S.dev)) S.dev = S.mode === 'sdk' ? S.own : act?.id || (S.devs.some(d => d.id === saved) ? saved : '');
    if (S.mode === 'connect') S.note = S.devs.length ? '' : 'Abre Spotify en el móvil o en el ordenador y elige dónde suena.';
    fillDevs(); setUi();
  }
  async function readState() {
    const s = await api('/me/player'); if (!s) { S.playing = false; setUi(); return; }
    S.playing = !!s.is_playing; S.track = s.item?.type === 'track' ? s.item : s.item || S.track; S.shuf = !!s.shuffle_state;
    if (s.device?.id && s.device.id !== S.dev && !local()) { S.dev = s.device.id; if (!S.devs.some(d => d.id === S.dev)) S.devs.push(s.device); fillDevs(); }
    if (s.device?.volume_percent != null && !local() && Date.now() - volT > 3000) S.vol = s.device.volume_percent;
    S.err = ''; setUi();
  }
  async function loadPls() {
    if (S.pls) return fillPls(); fillPls(); const out = [];
    for (let off = 0; off < 300; off += 50) { const j = await api(`/me/playlists?limit=50&offset=${off}`); out.push(...(j?.items || []).filter(p => p && p.id)); if (!j?.next) break; }
    S.pls = out; fillPls();
  }
  function start() {
    if (S.starting || S.mode) return S.starting || Promise.resolve();
    S.err = ''; S.note = '';
    S.starting = (async () => {
      setUi();
      try {
        if (MOBILE) await connectMode();
        else try { await sdk(); devices().catch(() => {}); } catch (e) { if (e.auth || e.fatal) throw e; await connectMode(); }
        ticking(); tick(); await loadPls();
      } catch (e) { S.mode = ''; S.err = e.auth ? e.message : e.message; }
      finally { S.starting = null; setUi(); }
    })();
    return S.starting;
  }

  /* ---------- Mandos ---------- */
  const target = () => S.dev || (S.mode === 'sdk' ? S.own : '');
  const local = () => S.mode === 'sdk' && !!S.player && S.dev === S.own;
  async function guard(fn) { try { S.err = ''; await fn(); } catch (e) { S.err = e.message; } setUi(); }
  async function play(id) {
    const dev = target(); if (!dev) { S.err = 'Elige primero dónde suena Spotify.'; return setUi(); }
    const p = S.pls?.find(x => x.id === id), n = (p?.items || p?.tracks || {}).total || 0;
    S.player?.activateElement?.();
    await guard(async () => {
      await api(`/me/player/shuffle?state=${!!S.shuf}&device_id=${dev}`, { method: 'PUT' }).catch(() => {});
      await api(`/me/player/play?device_id=${dev}`, { method: 'PUT', body: { context_uri: 'spotify:playlist:' + id, offset: { position: S.shuf && n > 1 ? Math.floor(Math.random() * Math.min(n, 500)) : 0 }, position_ms: 0 } });
      S.pl = id; S.playing = true; keep();
      await api(`/me/player/shuffle?state=${!!S.shuf}&device_id=${dev}`, { method: 'PUT' }).catch(() => {});
      if (!local()) setTimeout(() => readState().catch(() => {}), 900);
    });
  }
  async function toggle() {
    S.player?.activateElement?.();
    if (!S.track && S.pl) return play(S.pl);
    if (!S.track) { S.err = 'Elige una lista de Spotify.'; return setUi(); }
    if (local()) { await guard(() => S.player.togglePlay()); return; }
    const dev = target();
    await guard(async () => { await api(`/me/player/${S.playing ? 'pause' : 'play'}${dev ? '?device_id=' + dev : ''}`, { method: 'PUT' }); S.playing = !S.playing; });
  }
  async function skip(d) {
    if (local()) return guard(() => d > 0 ? S.player.nextTrack() : S.player.previousTrack());
    await guard(() => api(`/me/player/${d > 0 ? 'next' : 'previous'}${S.dev ? '?device_id=' + S.dev : ''}`, { method: 'POST' })); setTimeout(() => readState().catch(() => {}), 700);
  }
  let volT = 0, volQ = 0;
  function volume(v) {
    S.vol = v; keep(); volT = Date.now();
    if (local()) return S.player.setVolume(v / 100).catch(() => {});
    clearTimeout(volQ); volQ = setTimeout(() => api(`/me/player/volume?volume_percent=${v}${S.dev ? '&device_id=' + S.dev : ''}`, { method: 'PUT' }).catch(e => { S.err = e.message; setUi(); }), 350);
  }
  async function shuffle() { S.shuf = !S.shuf; keep(); setUi(); if (S.track) await guard(() => api(`/me/player/shuffle?state=${S.shuf}${target() ? '&device_id=' + target() : ''}`, { method: 'PUT' })); }
  function stopAll() { clearInterval(S.poll); S.poll = 0; try { S.player?.disconnect(); } catch {} Object.assign(S, { player: null, mode: '', own: '', dev: '', tok: '', exp: 0, track: null, playing: false, pls: null }); }

  /* ---------- Conectar la cuenta ---------- */
  const back = () => location.origin.replace('//localhost', '//127.0.0.1') + '/spotify/callback';
  const riding = () => { const r = app().ride?.(); return !!(r && (r.state === 'riding' || r.samples?.length)); };
  let watch = 0;
  function login(w) {
    w = w || window.open('/spotify/login?pop=1', 'cotaspot', 'width=520,height=760');
    if (!w) { if (riding()) return toast('Tu navegador ha bloqueado la ventana de Spotify. Permite las ventanas emergentes de Cota y vuelve a probar.'); location.href = '/spotify/login'; return; }
    try { if (w.location.href === 'about:blank') w.location.href = '/spotify/login?pop=1'; } catch {}
    S.waitPop = { w, done: false }; clearInterval(watch);
    watch = setInterval(async () => {
      const p = S.waitPop; if (!p || !p.w.closed) return; clearInterval(watch); S.waitPop = null; if (p.done) return;
      await status(); if (!S.st?.connected) dialog(true); // se cerró sin terminar: casi siempre un Client ID que ya no existe o la dirección de vuelta
    }, 500);
  }
  function helpText() {
    const st = S.st || {};
    if (st.app && !st.admin) return 'Spotify no ha terminado de conectar. Si su ventana decía que tu cuenta no está registrada, pide a quien gestiona Cota que te añada en «User Management» de la aplicación de Spotify (hasta 5 personas). Si decía «Invalid client», es la aplicación de Spotify del servidor la que hay que revisar.';
    return `Spotify no ha terminado de conectar. Si su ventana decía «INVALID_CLIENT: Invalid client», esa aplicación ya no existe (por ejemplo, si la borraste): pon aquí el Client ID de la nueva. Si decía «Invalid redirect URI», añade en tu aplicación de Spotify la dirección ${back()}.`;
  }
  function dialog(help) {
    const st = S.st || {}, canEdit = !st.app || st.admin;
    $('spState').textContent = st.connected ? `Conectado${st.name ? ' como ' + st.name : ''}.` : st.clientId ? 'Inicia sesión con tu cuenta de Spotify para poner tus listas en las rutas. Hace falta Spotify Premium.' : 'Para poner tus listas, Spotify pide una aplicación registrada. Se crea gratis y una sola vez.';
    $('spHelp').hidden = !help; $('spHelp').textContent = help ? helpText() : '';
    $('spLogin').hidden = !st.clientId; $('spLogin').textContent = st.connected ? 'Iniciar sesión con otra cuenta' : 'Iniciar sesión con Spotify'; $('spOutB').hidden = !st.connected;
    $('spAppL').hidden = !st.clientId; $('spAppL').textContent = st.app ? `Aplicación de Spotify de este servidor, termina en …${st.appEnd}.` + (st.admin ? ' La usan todas las cuentas: los demás solo inician sesión.' : '') : st.clientId ? `Tu aplicación de Spotify, termina en …${st.clientId.slice(-4)}.` : '';
    $('spChange').hidden = !st.clientId || !canEdit;
    showForm(!st.clientId || (help && canEdit));
    $('dSpot').open || $('dSpot').showModal();
  }
  function showForm(on) {
    const st = S.st || {}; $('fSpot').hidden = !on; $('spChange').hidden = on || $('spChange').hidden; $('spLogin').classList.toggle('main', !on);
    if (!on) return; $('spId').value = ''; $('spErr').hidden = true; $('spForce').hidden = true; $('spBack').textContent = back();
    $('spLocal').hidden = location.hostname !== 'localhost'; $('spAllL').hidden = !st.admin; $('spAll').checked = !!st.admin;
  }
  function connectClick() {
    if (!S.st) return;
    if (S.st.connected) { stopAll(); S.err = ''; }
    if (!S.st.clientId) return dialog();
    login();
  }
  async function disconnect() {
    stopAll(); await fetch('/api/spotify/disconnect', { method: 'POST' }).catch(() => {}); await status(); toast('Spotify desconectado.');
  }
  async function afterLogin(ok) { if (S.waitPop) S.waitPop.done = true; await status(); if (ok && S.st?.connected) { $('dSpot').open && $('dSpot').close(); toast(`Spotify conectado${S.st.name ? ' como ' + S.st.name : ''}.`); if (S.open) start(); } else if (!ok) dialog(true); }
  async function saveId(force) {
    const w = window.open('about:blank', 'cotaspot', 'width=520,height=760'), all = !$('spAllL').hidden && $('spAll').checked;
    const r = await fetch('/api/spotify/config', { method: 'POST', body: JSON.stringify({ clientId: $('spId').value.trim(), all, force }) }).catch(() => null), j = r ? await r.json().catch(() => ({})) : { error: 'No hay conexión con Cota.' };
    if (!r?.ok || !j.ok) { w?.close(); $('spErr').textContent = j.error || 'No se ha podido guardar.'; $('spErr').hidden = false; $('spForce').hidden = j.check !== 'no'; return; }
    stopAll(); S.err = ''; $('dSpot').close(); await status(); login(w);
  }

  /* ---------- Lo que usa la aplicación ---------- */
  async function open(pl) { S.open = true; if (pl) { if (!S.st) await status(); S.pl = pl; S.shuf = false; if (!S.playing) S.track = null; if ($('spPl')) $('spPl').value = S.pls?.some(p => p.id === pl) ? pl : ''; } if (!S.st) await status(); else setUi(); if (S.st?.connected) { start(); if (S.mode === 'connect') { devices().catch(() => {}); readState().catch(() => {}); } } }
  async function close() {
    S.open = false; S.tvWant = false; S.tvDev = ''; if (!S.playing) return;
    if (local()) { const p = S.player, v = S.vol / 100; for (let i = 1; i <= 10; i++) { await p.setVolume(v * (1 - i / 10)).catch(() => {}); await wait(90); } await p.pause().catch(() => {}); await p.setVolume(v).catch(() => {}); }
    else await api(`/me/player/pause${S.dev ? '?device_id=' + S.dev : ''}`, { method: 'PUT' }).catch(() => {});
    S.playing = false; setUi();
  }
  /* Al empezar un entreno con lista: suena desde la primera canción, no lo que estuviera sonando. Si Spotify aún no está listo, espera hasta 20 s */
  async function startList(id) {
    if (!id) return; S.pl = id; S.shuf = false; S.player?.activateElement?.();
    for (let i = 0; i < 40 && !target(); i++) { if (!S.open) return; await wait(500); }
    if (!S.open || !target()) return; await play(id);
  }
  const tvFlag = () => !!(S.st?.connected && S.mode && tvWanted());
  self.CotaSpot = { open, close, status, S, start, api, tvFlag, startList, _test: { play, toggle, skip, volume, shuffle, afterLogin } };

  function wire() {
    if (!$('spot')) return;
    $('spGo').onclick = connectClick;
    $('spPlay').onclick = toggle; $('spNext').onclick = () => skip(1); $('spPrev').onclick = () => skip(-1); $('spShuf').onclick = shuffle;
    $('spVol').oninput = e => volume(+e.target.value);
    $('spPl').onchange = e => { if (e.target.value) play(e.target.value); };
    $('spDev').onfocus = () => { if (S.mode === 'connect') devices().catch(() => {}); };
    $('spDev').onchange = async e => {
      const v = e.target.value; if (v === '?') { e.target.value = S.dev; return guard(devices); }
      S.tvDone = true; await guard(() => moveTo(v)); keep();
    };
    $('spSetB').onclick = () => { if (S.st) dialog(); };
    $('spOpt').onclick = () => dialog(!!S.err);
    $('fSpot').onsubmit = e => { e.preventDefault(); saveId(false); };
    $('spForce').onclick = () => saveId(true);
    $('spLogin').onclick = () => { stopAll(); S.err = ''; $('dSpot').close(); login(); };
    $('spChange').onclick = () => showForm(true);
    $('spOutB').onclick = async () => { $('dSpot').close(); await disconnect(); };
    $('spCopy').onclick = () => navigator.clipboard?.writeText(back()).then(() => toast('Dirección copiada.')).catch(() => {});
    addEventListener('message', e => { if (e.origin === location.origin && e.data && 'cotaSpotify' in e.data) afterLogin(!!e.data.cotaSpotify); });
    addEventListener('focus', () => { if (S.st && !S.st.connected && S.st.clientId) status().then(() => { if (S.st?.connected && S.open) start(); }); });
    const q = new URLSearchParams(location.search), b = q.get('spotify');
    if (b) { history.replaceState(null, '', location.pathname + location.hash); setTimeout(() => toast({ ok: 'Spotify conectado. Tus listas salen debajo del perfil cuando haces una ruta.', cancelado: 'No se ha conectado Spotify.', caducado: 'El permiso de Spotify ha caducado. Vuelve a probar.', error: 'Spotify no ha dado permiso.' }[b] || 'Spotify'), 600); if (b === 'error') setTimeout(() => status().then(() => dialog(true)), 900); }
    status();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
