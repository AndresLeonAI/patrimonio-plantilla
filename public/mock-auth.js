// MAQUETA de las pantallas de acceso para desarrollo. Solo se carga con `?mock=auth` (ver docs/UI.md).
// Simula /api/auth/* en el navegador; los demás /api/* pasan al servidor real. No es seguridad: no hay secretos aquí.
const real = window.fetch.bind(window);
const q = new URLSearchParams(location.search);
const step = q.get('step') || 'login'; // login | mfa_enroll | mfa_verify | authed
const st = { authed: step !== 'login', aal: step === 'authed' ? 'aal2' : step === 'login' ? null : 'aal1', enrolled: step === 'authed' || step === 'mfa_verify', wrong: 0 };

const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const needs = () => (!st.authed ? 'login' : !st.enrolled ? 'mfa_enroll' : st.aal !== 'aal2' ? 'mfa_verify' : null);
const session = () => ({ authenticated: st.authed, mode: 'prod', email: st.authed ? 'propietario@ejemplo.test' : null, aal: st.aal, needs: needs(), factor_id: st.enrolled ? 'mock-factor' : null });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const QR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29" shape-rendering="crispEdges"><rect width="29" height="29" fill="#fff"/>' +
  Array.from({ length: 29 * 29 }, (_, i) => { const x = i % 29, y = (i / 29) | 0; const finder = (x < 8 && y < 8) || (x > 20 && y < 8) || (x < 8 && y > 20); const on = finder ? (x % 7 === 0 || y % 7 === 0 || x % 7 === 6 || y % 7 === 6 || ((x % 7) > 1 && (x % 7) < 5 && (y % 7) > 1 && (y % 7) < 5)) : ((x * 7 + y * 13 + x * y) % 5 < 2); return on ? `<rect x="${x}" y="${y}" width="1" height="1" fill="#111"/>` : ''; }).join('') + '</svg>';

window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  const path = new URL(url, location.origin).pathname;
  const method = (init.method || 'GET').toUpperCase();
  const body = init.body ? JSON.parse(init.body) : {};
  if (!path.startsWith('/api/')) return real(input, init);
  if (path === '/api/auth/session') { await wait(150); return json(session()); }
  if (path === '/api/auth/login' && method === 'POST') {
    await wait(700);
    if (body.password === 'lock') return json({ error: 'Demasiados intentos. Espera un momento.', retry_after: 8 }, 429, { 'Retry-After': '8' });
    if (!body.email || String(body.password || '').length < 8) return json({ error: 'Credenciales inválidas' }, 401);
    st.authed = true; st.aal = 'aal1'; return json(session());
  }
  if (path === '/api/auth/mfa/enroll' && method === 'POST') { await wait(600); return json({ factor_id: 'mock-factor', qr_svg: QR, secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/Patrimonio:demo?secret=JBSWY3DPEHPK3PXP' }); }
  if (path === '/api/auth/mfa/verify' && method === 'POST') {
    await wait(600);
    if (body.code === '123456') { st.enrolled = true; st.aal = 'aal2'; return json(session()); }
    st.wrong += 1;
    return st.wrong >= 5 ? json({ error: 'Demasiados intentos. Espera un momento.', retry_after: 10 }, 429) : json({ error: 'Código incorrecto' }, 400);
  }
  if (path === '/api/auth/password' && method === 'POST') { await wait(500); return String(body.password || '').length >= 12 && body.current ? json({ ok: true }) : json({ error: 'La contraseña debe tener al menos 12 caracteres.' }, 400); }
  if (path === '/api/auth/logout' && method === 'POST') { st.authed = false; st.aal = null; return json({ ok: true }); }
  if (needs()) return json({ error: 'Sesión requerida', needs: needs() }, 401);
  return real(input, init);
};
console.info('[mock-auth] activo. Contraseña ≥ 8 caracteres; código TOTP 123456; contraseña «lock» simula bloqueo.');
