// Publica el instalador de Windows y el APK de Android en la web de la app (public/descargas), con su huella SHA-256 para comprobar
// la integridad, y genera la página /descargas/ y versiones.json. Los binarios no guardan datos: solo abren tu app.
// Uso: node scripts/publicar-descargas.mjs --apk <Patrimonio.apk> --exe <Patrimonio-Windows.exe> [--version 1.0.0]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : null; };
const apk = arg('apk'), exe = arg('exe'), version = arg('version') || '1.0';
if (!apk && !exe) { console.error('Uso: node scripts/publicar-descargas.mjs --apk <archivo.apk> --exe <Patrimonio-Windows.exe> [--version 1.0.0]'); process.exit(2); }

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'descargas');
fs.mkdirSync(out, { recursive: true });

const items = {};
function publish(key, src, name) {
  const buf = fs.readFileSync(src);
  fs.writeFileSync(path.join(out, name), buf);
  items[key] = { file: name, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), version };
}
const prev = fs.existsSync(path.join(out, 'versiones.json')) ? JSON.parse(fs.readFileSync(path.join(out, 'versiones.json'), 'utf8')) : {};
Object.assign(items, prev);
if (apk) publish('android', apk, 'Patrimonio.apk');
if (exe) publish('windows', exe, 'Patrimonio-Windows.exe');
fs.writeFileSync(path.join(out, 'versiones.json'), JSON.stringify(items, null, 2) + '\n');

const mb = (n) => (n / 1048576).toFixed(n > 10485760 ? 0 : 1).replace('.', ',') + ' MB';
const card = (title, sub, it, steps, btnLabel) => it ? `
    <section class="card dl-card"><h2>${title}</h2><p class="muted">${sub}</p>
      <a class="btn primary" href="${it.file}" download>${btnLabel} · ${mb(it.size)}</a>
      <ol>${steps.map((s) => `<li>${s}</li>`).join('')}</ol>
      <details><summary>Comprobar la integridad (SHA-256)</summary><code>${it.sha256}</code><p class="muted">Debe coincidir con la huella de tu archivo. En Windows: <code>Get-FileHash Patrimonio-Windows.exe</code></p></details>
    </section>` : '';
const html = `<!doctype html>
<html lang="es" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Descargar Patrimonio</title>
<meta name="robots" content="noindex, nofollow"><meta name="theme-color" content="#06070a"><link rel="icon" href="../icons/icon-192.png"><script src="../theme.js"></script><link rel="stylesheet" href="../app.css">
<style>
  body{min-height:100vh;display:grid;place-items:start center;padding:32px 16px}
  main{max-width:640px;width:100%;display:grid;gap:18px}
  h1{font-family:var(--serif,inherit);font-weight:400;font-size:clamp(30px,6vw,44px);margin:0}
  .dl-card{padding:24px;display:grid;gap:12px;position:relative;z-index:1}.dl-card h2{margin:0}.dl-card p{margin:0}
  .dl-card ol{margin:4px 0 0;padding-left:20px;line-height:1.6;color:var(--text-2,inherit)}
  code{word-break:break-all;font-size:12px}details summary{cursor:pointer;color:var(--muted)}
  .back{color:var(--muted);text-decoration:none}
</style></head>
<body><div class="aurora" aria-hidden="true"><i></i><i></i><i></i></div>
<main>
  <a class="back" href="../">← Volver a Patrimonio</a>
  <h1>Descarga la app</h1>
  <p class="muted">Son una ventana propia para tu patrimonio. No guardan datos: todo sigue en tu base cifrada, con tu contraseña y tu segundo factor, y siempre muestran la última versión.</p>
  ${card('Android', 'Teléfonos y tabletas con Android 8 o superior.', items.android, ['Descarga el archivo y ábrelo.', 'Si Android lo pide, permite «instalar apps de esta fuente».', 'Si Play Protect avisa, es normal en una app propia: elige «Instalar de todos modos».'], 'Descargar para Android')}
  ${card('Windows', 'Windows 10 y 11. Abre tu app en su propia ventana con el Microsoft Edge (o Chrome) que ya tienes, así recibe sus actualizaciones de seguridad automáticamente.', items.windows, ['Descarga el instalador y ábrelo.', 'Si Windows muestra «Windows protegió tu PC», pulsa «Más información → Ejecutar de todos modos» (el instalador no lleva firma de pago; pesa solo unos KB y no instala ningún navegador).', 'Se crea un acceso directo «Patrimonio» en el escritorio y en el menú Inicio.'], 'Descargar para Windows')}
  <section class="card dl-card"><h2>iPhone y iPad</h2><p class="muted">Apple no permite instaladores externos, pero la app se instala igual desde Safari.</p>
    <ol><li>Abre esta web en Safari y entra.</li><li>Pulsa <b>Compartir</b> → <b>Añadir a pantalla de inicio</b>.</li></ol></section>
  <section class="card dl-card"><h2>Desde el navegador (cualquier equipo)</h2><p class="muted">En Chrome o Edge: ícono de instalar en la barra de direcciones, o menú de cuenta → «Instalar la app».</p></section>
</main></body></html>
`;
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log(JSON.stringify({ ok: true, android: items.android && { size: items.android.size, sha256: items.android.sha256.slice(0, 12) }, windows: items.windows && { size: items.windows.size, sha256: items.windows.sha256.slice(0, 12) } }));
