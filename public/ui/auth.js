// Puerta de entrada: correo + contraseña → verificación en dos pasos (TOTP). El navegador nunca ve los tokens
// (viajan en cookies HttpOnly que gestiona el servidor); aquí solo se muestran los pasos del contrato docs/API.md.
import { $, $$, esc } from './format.js';
import { ICON } from './icons.js';
import { gsap, reduced, shake } from './motion.js';

const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'patrimonio' };

async function call(method, url, body) {
  let r;
  try { r = await fetch(url, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' }); }
  catch { return { ok: false, status: 0, data: { error: 'Sin conexión con el servidor. Revisa tu internet e inténtalo de nuevo.' } }; }
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data, retry: Number(r.headers.get('Retry-After')) || data.retry_after || 0 };
}

export const getSession = async () => {
  const r = await call('GET', '/api/auth/session');
  if (!r.ok) throw new Error(r.data.error || `Error ${r.status}`);
  return r.data;
};
export const logout = () => call('POST', '/api/auth/logout');
export const changePassword = (password, current) => call('POST', '/api/auth/password', { password, current });

/** Caja de 6 dígitos con autoavance, retroceso y pegado. */
function otp(root, onComplete) {
  const inputs = $$('input', root);
  const value = () => inputs.map((i) => i.value).join('');
  const fill = (s) => { s.replace(/\D/g, '').slice(0, 6).split('').forEach((c, i) => { inputs[i].value = c; }); const n = Math.min(s.replace(/\D/g, '').length, 5); inputs[n].focus(); if (value().length === 6) onComplete(value()); };
  inputs.forEach((el, i) => {
    el.addEventListener('input', () => { el.value = el.value.replace(/\D/g, '').slice(-1); if (el.value && i < 5) inputs[i + 1].focus(); if (value().length === 6) onComplete(value()); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !el.value && i > 0) { inputs[i - 1].focus(); inputs[i - 1].value = ''; } if (e.key === 'ArrowLeft' && i > 0) inputs[i - 1].focus(); if (e.key === 'ArrowRight' && i < 5) inputs[i + 1].focus(); });
    el.addEventListener('paste', (e) => { e.preventDefault(); fill((e.clipboardData || window.clipboardData).getData('text')); });
    el.addEventListener('focus', () => el.select());
  });
  return { focus: () => inputs[0].focus(), clear: () => { inputs.forEach((i) => { i.value = ''; }); inputs[0].focus(); }, value, setDisabled: (d) => inputs.forEach((i) => { i.disabled = d; }) };
}
const otpHtml = () => `<div class="otp" role="group" aria-label="Código de 6 dígitos">${[0, 1, 2, 3, 4, 5].map((i) => `<input inputmode="numeric" pattern="[0-9]*" maxlength="1" autocomplete="${i === 0 ? 'one-time-code' : 'off'}" aria-label="Dígito ${i + 1}">`).join('')}</div>`;
const SPIN = `<span class="spin" style="display:inline-grid">${ICON.refresh}</span>`;

export function createGate({ root, onSession }) {
  let current = null, lockTimer = null;

  function show(step, session = {}) {
    current = { step, session };
    root.hidden = false;
    root.innerHTML = `<div class="gate-card" role="dialog" aria-modal="true" aria-labelledby="gt">
      <div class="brand-mark">${ICON.mark}</div><div id="gbody"></div>
      <div class="gate-foot">${ICON.lock}<span>Conexión cifrada · acceso privado del propietario</span></div></div>`;
    if (!reduced()) gsap.fromTo($('.gate-card', root), { y: 30, opacity: 0, scale: 0.96 }, { y: 0, opacity: 1, scale: 1, duration: 0.9, ease: 'expo.out' });
    ({ login, mfa_enroll: enroll, mfa_verify: verify }[step] || login)(session);
  }
  function hide() {
    if (root.hidden) return;
    if (reduced()) { root.hidden = true; root.innerHTML = ''; return; }
    gsap.to(root, { opacity: 0, duration: 0.35, onComplete: () => { root.hidden = true; root.innerHTML = ''; gsap.set(root, { clearProps: 'opacity' }); } });
  }
  const body = () => $('#gbody', root);
  const err = (msg) => {
    let e = $('.gate-err', root);
    if (!msg) { e?.remove(); return; }
    if (!e) { e = document.createElement('div'); e.className = 'gate-err'; e.setAttribute('role', 'alert'); const a = $('form', root) || $('.otp', root); if (a) a.after(e); else body().append(e); }
    e.textContent = msg; shake($('.gate-card', root));
  };
  const busy = (btn, on, label) => { btn.disabled = on; btn.innerHTML = on ? `${SPIN}<span>Verificando…</span>` : label; };

  function lock(seconds, btn, label) {
    clearInterval(lockTimer);
    let s = Math.max(1, Math.ceil(seconds));
    btn.disabled = true;
    const tick = () => { if (s <= 0) { clearInterval(lockTimer); btn.disabled = false; btn.innerHTML = label; err(''); return; } btn.textContent = `Reintenta en ${s} s`; s -= 1; };
    tick(); lockTimer = setInterval(tick, 1000);
  }

  function login() {
    body().innerHTML = `<h1 id="gt">Bienvenido</h1><p>Accede a tu patrimonio. Solo el propietario puede entrar.</p>
      <form id="fl" novalidate><div class="field"><label for="ge">Correo</label><input class="inp" id="ge" name="email" type="email" autocomplete="username" inputmode="email" required placeholder="tu@correo.com"></div>
      <div class="field"><label for="gp">Contraseña</label><input class="inp" id="gp" name="password" type="password" autocomplete="current-password" required placeholder="••••••••••••"></div>
      <button class="btn primary block" type="submit">Continuar</button></form><p class="muted" id="dlLink" hidden style="margin:18px 0 0;font-size:13px;text-align:center"><a href="/descargas/" style="color:inherit">Descargar la app para Android y Windows</a></p>`;
    fetch('/descargas/versiones.json', { method: 'HEAD' }).then((r) => { const l = $('#dlLink', root); if (r.ok && l) l.hidden = false; }).catch(() => {});
    const f = $('#fl', root), btn = $('button', f), label = 'Continuar';
    $('#ge', root).focus();
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); err('');
      const email = f.email.value.trim(), password = f.password.value;
      if (!email || !password) return err('Escribe tu correo y tu contraseña.');
      busy(btn, true);
      const r = await call('POST', '/api/auth/login', { email, password });
      if (r.ok) { f.password.value = ''; return onSession(r.data); }
      busy(btn, false, label);
      if (r.status === 429) { err(r.data.error || 'Demasiados intentos. Espera un momento.'); return lock(r.retry || 30, btn, label); }
      err(r.status === 401 ? 'Correo o contraseña incorrectos.' : r.data.error || 'No se pudo iniciar sesión.');
      f.password.select();
    });
  }

  async function enroll(session) {
    body().innerHTML = `<h1 id="gt">Protege tu cuenta</h1><p>Primer ingreso: activa la verificación en dos pasos con una app de autenticación (Google Authenticator, 1Password, Authy…).</p><div id="enr"><p class="muted" style="margin-top:26px">${SPIN} Preparando…</p></div>`;
    const r = await call('POST', '/api/auth/mfa/enroll');
    if (!r.ok) { $('#enr', root).innerHTML = `<div class="gate-err">${esc(r.data.error || 'No se pudo preparar la verificación.')}</div><button class="btn block" id="retry" style="margin-top:16px">Reintentar</button>`; $('#retry', root).addEventListener('click', () => enroll(session)); return; }
    const { factor_id, qr_svg, secret } = r.data;
    const src = String(qr_svg).startsWith('data:') ? qr_svg : 'data:image/svg+xml;utf8,' + encodeURIComponent(qr_svg);
    $('#enr', root).innerHTML = `<div class="qr"><img alt="Código QR para tu app de autenticación" src="${esc(src)}"></div>
      <div class="secret"><span id="sec">${esc(secret || '')}</span><button type="button" class="icon-btn" id="cp" aria-label="Copiar clave">${ICON.copy}</button></div>
      <p style="margin-top:14px;font-size:13px">¿No puedes escanear? Escribe esta clave en la app. Luego ingresa el código de 6 dígitos.</p>${otpHtml()}`;
    $('#cp', root).addEventListener('click', async () => { try { await navigator.clipboard.writeText(secret); $('#cp', root).innerHTML = ICON.check; } catch { /* sin portapapeles */ } });
    const o = otp($('.otp', root), (code) => submitCode(factor_id, code, o));
    o.focus();
  }

  function verify(session) {
    body().innerHTML = `<h1 id="gt">Verificación</h1><p>Ingresa el código de 6 dígitos de tu app de autenticación.</p>${otpHtml()}`;
    const o = otp($('.otp', root), (code) => submitCode(session.factor_id, code, o));
    o.focus();
  }

  async function submitCode(factor_id, code, o) {
    err(''); o.setDisabled(true);
    const r = await call('POST', '/api/auth/mfa/verify', { factor_id, code });
    o.setDisabled(false);
    if (r.ok) return onSession(r.data);
    o.clear();
    if (r.status === 429) return err(r.data.error || 'Demasiados intentos. Espera un momento.');
    err(r.data.error || 'Código incorrecto. Revisa que la hora de tu teléfono sea automática e inténtalo de nuevo.');
  }

  return { show, hide, get step() { return current?.step; } };
}
