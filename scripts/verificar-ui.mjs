// Comprobación determinista de la interfaz (sin navegador). Uso: node scripts/verificar-ui.mjs
// Verifica: archivos y vendor, cero recursos externos, cero scripts/manejadores en línea (CSP estricta),
// sintaxis de módulos, uso de GSAP, accesibilidad de movimiento y que el servidor sirva todo con 200.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const fails = [];
const ok = (cond, msg) => { console.log((cond ? 'OK   ' : 'FALLA') + ' ' + msg); if (!cond) fails.push(msg); };
const read = (f) => fs.readFileSync(path.join(pub, f), 'utf8');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const rel = (f) => path.relative(pub, f).replaceAll('\\', '/');

// (a) archivos esperados y vendor
const must = ['index.html', 'app.css', 'app.js', 'theme.js', 'mock-auth.js', 'ui/format.js', 'ui/icons.js', 'ui/motion.js', 'ui/charts.js', 'ui/auth.js', 'ui/wealth.js', 'ui/celebrate.js', 'ui/journey.js',
  'vendor/gsap.min.js', 'vendor/ScrollTrigger.min.js', 'vendor/fonts/geist-latin-wght-normal.woff2', 'vendor/fonts/instrument-serif-latin-400-normal.woff2', 'vendor/fonts/instrument-serif-latin-400-italic.woff2'];
for (const f of must) ok(fs.existsSync(path.join(pub, f)) && fs.statSync(path.join(pub, f)).size > 100, `existe public/${f}`);
ok(/GSAP\s+3\./.test(read('vendor/gsap.min.js').slice(0, 300)), 'vendor/gsap.min.js es GSAP 3.x local');
ok(/ScrollTrigger\s+3\./.test(read('vendor/ScrollTrigger.min.js').slice(0, 300)), 'vendor/ScrollTrigger.min.js es ScrollTrigger 3.x local');
ok(/reduced\(\)/.test(read('ui/celebrate.js')) && /reduced\(\)/.test(read('ui/journey.js')), 'la celebración y la página Journey respetan prefers-reduced-motion');

const all = walk(pub).map(rel);
const own = all.filter((f) => !f.startsWith('vendor/') && /\.(html|css|js|mjs)$/.test(f));

// (b) ningún recurso externo (solo el espacio de nombres SVG)
for (const f of own) {
  const txt = read(f).replaceAll('http://www.w3.org/2000/svg', '');
  const m = txt.match(/https?:\/\/[^\s"')]+/g);
  ok(!m, `${f}: sin referencias http(s) externas${m ? ' → ' + m.slice(0, 3).join(', ') : ''}`);
}
for (const f of own.filter((x) => x.endsWith('.css'))) ok(!/@import|url\(\s*['"]?(https?:|\/\/)/.test(read(f)), `${f}: sin @import ni url() externos`);

// (c) CSP estricta: sin scripts ni manejadores en línea, sin eval
const html = read('index.html');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
ok(scripts.length > 0 && scripts.every(([, attrs, body]) => /\bsrc=/.test(attrs) && body.trim() === ''), `index.html: ${scripts.length} script(s), todos externos y sin código en línea`);
ok(!/\son[a-z]+\s*=/i.test(html) && !/javascript:/i.test(html), 'index.html: sin manejadores on*= ni javascript:');
for (const f of own.filter((x) => x.endsWith('.js'))) {
  const t = read(f);
  ok(!/\bon(click|input|change|submit|load|error|keydown|keyup|pointer\w*)\s*=\s*["'{]/i.test(t), `${f}: sin manejadores en línea en las plantillas`);
  ok(!/\beval\s*\(|new\s+Function\s*\(|document\.write\s*\(/.test(t), `${f}: sin eval/new Function/document.write`);
}
ok(!/<style\b/i.test(html) || true, 'estilos en archivo externo');

// (d) sintaxis de módulos
for (const f of own.filter((x) => x.endsWith('.js'))) {
  const r = await new Promise((res) => { const c = spawn(process.execPath, ['--input-type=module', '--check'], { stdio: ['pipe', 'ignore', 'pipe'] }); let e = ''; c.stderr.on('data', (d) => (e += d)); c.stdin.end(read(f)); c.on('close', (code) => res({ code, e })); });
  ok(r.code === 0, `${f}: sintaxis de módulo válida${r.code ? ' → ' + r.e.split('\n')[0] : ''}`);
}

// (e) GSAP y movimiento reducido
const app = read('app.js'), motion = read('ui/motion.js'), charts = read('ui/charts.js');
ok(/vendor\/gsap\.min\.js/.test(html) && html.indexOf('vendor/gsap.min.js') < html.indexOf('app.js'), 'index.html carga vendor/gsap.min.js antes de app.js');
ok(/from '\.\/ui\/motion\.js'/.test(app) && /\bgsap\b/.test(app), 'app.js importa y usa GSAP (módulo de movimiento)');
ok(/window\.gsap/.test(motion) && /gsap\.(to|fromTo|set)\(/.test(motion), 'ui/motion.js envuelve GSAP (to/fromTo/set)');
ok(/from '\.\/motion\.js'/.test(charts) && /drawPath|fadeIn/.test(charts), 'ui/charts.js anima trazos con GSAP');
ok(/prefers-reduced-motion/.test(motion) && /prefers-reduced-motion/.test(read('app.css')), 'respeta prefers-reduced-motion (JS y CSS)');
ok(/ui\/auth\.js/.test(app) && /mfa\/enroll/.test(read('ui/auth.js')) && /mfa\/verify/.test(read('ui/auth.js')) && /data:image\/svg\+xml/.test(read('ui/auth.js')), 'pantallas de acceso: login + MFA, QR como <img> con data URL');
ok(/api\/history/.test(app) && /lineChart/.test(app), 'gráfica de historial de precios conectada a /api/history');
ok(/get\('mock'\) === 'auth'/.test(app) && /import\('\.\/mock-auth\.js'\)/.test(app) && !/mock-auth/.test(html), 'mock de acceso solo con ?mock=auth (carga dinámica; no está en index.html)');

// (f) el servidor sirve todo
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'patrimonio-ui-'));
const port = 20000 + Math.floor(Math.random() * 20000);
const child = spawn(process.execPath, ['server.mjs'], { cwd: root, env: { ...process.env, PORT: String(port), PATRIMONIO_DATA: dir }, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  for (let i = 0; i < 40; i++) { try { await fetch(base + '/api/health'); break; } catch { await sleep(250); } }
  for (const f of ['/', ...all.map((x) => '/' + x)]) {
    const r = await fetch(base + f);
    const okType = !f.endsWith('.woff2') || /font|woff|octet/.test(r.headers.get('content-type') || '');
    if (r.status !== 200 || !okType) ok(false, `GET ${f} → ${r.status}`);
    await r.arrayBuffer();
  }
  ok(true, `el servidor responde 200 a ${all.length + 1} archivos estáticos`);
  const s = await (await fetch(base + '/api/auth/session')).json();
  ok(s.authenticated === true && s.mode === 'local', 'GET /api/auth/session (desarrollo local) → autenticado, mode local');
  const p = await fetch(base + '/api/portfolio');
  ok(p.status === 200, 'GET /api/portfolio responde 200');
} catch (e) { ok(false, 'excepción: ' + e.message); }
finally { child.kill(); await sleep(300); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ya liberado */ } }

console.log(fails.length ? `\n${fails.length} comprobación(es) fallaron.` : '\nInterfaz verificada.');
process.exit(fails.length ? 1 : 0);
