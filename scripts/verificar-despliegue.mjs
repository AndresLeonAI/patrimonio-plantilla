// Comprueba tu despliegue sin necesitar contraseña: la app responde, las cabeceras de seguridad están, los datos exigen sesión,
// el cron está protegido y no hay archivos sensibles expuestos.
// Uso: node scripts/verificar-despliegue.mjs https://tu-app.vercel.app
const base = String(process.argv[2] || '').replace(/\/+$/, '');
if (!/^https:\/\//.test(base)) { console.error('Uso: node scripts/verificar-despliegue.mjs https://tu-app.vercel.app'); process.exit(2); }
let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'OK  ' : 'FALLA'}  ${m}`); if (!c) fails++; };
const get = (p, init = {}) => fetch(base + p, { redirect: 'manual', ...init });

const home = await get('/');
ok(home.status === 200, `la app responde (HTTP ${home.status})`);
const csp = home.headers.get('content-security-policy') || '';
ok(/script-src 'self'/.test(csp) && !/unsafe-eval/.test(csp), 'CSP estricta para scripts');
ok(/max-age=\d+/.test(home.headers.get('strict-transport-security') || ''), 'HSTS activo');
ok(home.headers.get('x-frame-options') === 'DENY', 'anti-clickjacking');
const h = await get('/api/health').then((r) => r.json()).catch(() => null);
ok(h?.ok === true && h?.configured === true, 'la API está viva y con las variables de acceso configuradas');
ok(!('cron_ready' in (h || {})), 'el estado público no revela detalles de la configuración');
// Con tu CRON_SECRET (opcional) se comprueba también que el cron diario está listo: CRON_SECRET=... node scripts/verificar-despliegue.mjs <url>
if (process.env.CRON_SECRET) {
  const hh = await get('/api/health', { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } }).then((r) => r.json()).catch(() => null);
  ok(hh?.cron_ready === true, hh?.cron_ready === true ? 'cron diario configurado' : 'faltan variables del cron diario (SUPABASE_SERVICE_ROLE_KEY o ADMIN_USER_ID)');
}
ok((await get('/api/portfolio')).status === 401, 'los datos exigen iniciar sesión (401 sin sesión)');
ok([401, 403].includes((await get('/api/cron/daily')).status), 'el cron no responde sin el secreto');
ok((await get('/api/portfolio', { method: 'POST', body: '{}' })).status >= 400, 'sin la cabecera de la app, las escrituras se rechazan');
for (const f of ['/app.js', '/app.css', '/manifest.webmanifest', '/sw.js', '/icons/icon-192.png']) ok((await get(f)).status === 200, `estático ${f}`);
for (const f of ['/.env', '/seed/seed.json', '/data/patrimonio.json', '/package.json', '/supabase/migrations/001_init.sql']) {
  const r = await get(f); const t = r.status === 200 ? await r.text() : '';
  ok(r.status !== 200 || /<!doctype html/i.test(t), `no se expone ${f}`);
}
const js = await get('/app.js').then((r) => r.text());
ok(!/service_role|eyJhbGciOi|DATA_ENCRYPTION_KEY=/.test(js), 'el JavaScript público no contiene claves');
console.log(fails ? `\n${fails} comprobación(es) fallaron.` : '\nTodo en orden.');
process.exit(fails ? 1 : 0);
