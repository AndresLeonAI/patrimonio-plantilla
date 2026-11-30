// Servidor local (solo 127.0.0.1): API JSON + archivos estáticos + actualización automática de precios.
// Es el modo de desarrollo y el respaldo local. Producción vive en api/index.mjs (Vercel + Supabase).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Service } from './lib/service.mjs';
import { FileStore } from './lib/filestore.mjs';
import { newState } from './lib/newstate.mjs';
import { LedgerError } from './lib/ledger.mjs';
import { send, json, csrfProblem } from './lib/http.mjs';
import { handleData } from './lib/routes.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8',
};
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const hostName = (h) => String(h || '').replace(/:\d+$/, '');

export function createApp(service, { log = () => {} } = {}) {
  const state = { refreshing: null };

  /** Una sola actualización a la vez; las demás esperan la misma. */
  function doRefresh(svc = service, opts = {}) {
    if (state.refreshing) return state.refreshing;
    state.refreshing = svc.refresh(opts).finally(() => { state.refreshing = null; });
    return state.refreshing;
  }

  async function api(req, res, url) {
    const problem = csrfProblem(req, { allowedHosts: (h) => LOCAL_HOSTS.has(hostName(h)) });
    if (problem) return json(res, 403, { error: problem });
    const p = url.pathname;
    if (req.method === 'GET' && p === '/api/auth/session') return json(res, 200, { authenticated: true, mode: 'local', email: null, aal: 'aal2', needs: null, factor_id: null });
    if (req.method === 'GET' && p === '/api/health') return json(res, 200, { ok: true, time: new Date().toISOString() });
    const handled = await handleData({ service, req, res, url, doRefresh, extra: () => ({ refreshing: !!state.refreshing }) });
    if (!handled) json(res, 404, { error: 'No encontrado.' });
  }

  function serveStatic(req, res, url) {
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Solicitud inválida'); }
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC + path.sep) && file !== PUBLIC) return send(res, 403, 'Prohibido');
    fs.readFile(file, (err, data) => {
      if (err) return send(res, 404, 'No encontrado', { 'Content-Type': 'text/plain; charset=utf-8' });
      send(res, 200, data, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!LOCAL_HOSTS.has(hostName(req.headers.host))) return send(res, 403, 'Host no permitido');
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Método no permitido');
      return serveStatic(req, res, url);
    } catch (e) {
      if (e instanceof LedgerError || e instanceof RangeError) return json(res, 400, { error: e.message });
      log('ERROR', e);
      return json(res, 500, { error: 'Error interno.' });
    }
  });

  return { server, doRefresh: (opts) => doRefresh(service, opts) };
}

// ---------- arranque ----------
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const PORT = Number(process.env.PORT || 4317);
  const DATA = process.env.PATRIMONIO_DATA || path.join(ROOT, 'data');
  fs.mkdirSync(DATA, { recursive: true });
  const log = (...a) => console.log(new Date().toISOString(), ...a);
  const seedPath = path.join(ROOT, 'seed', 'seed.json');
  if (!fs.existsSync(path.join(DATA, 'patrimonio.json')) && !fs.existsSync(seedPath)) {
    // Copia nueva sin datos: se crea un patrimonio vacío (solo con la TRM de hoy) para empezar a registrar.
    log('No hay datos locales ni semilla: se crea un patrimonio vacío.');
    try { new FileStore({ dataDir: DATA, seedPath }).save(await newState({}), { backup: false }); }
    catch (e) { log('No pude consultar la TRM para empezar (' + e.message + '). Revisa tu conexión e inténtalo de nuevo.'); process.exit(1); }
  }
  const service = new Service({ dataDir: DATA, seedPath });
  const { server, doRefresh } = createApp(service, { log });
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') { log(`El puerto ${PORT} ya está en uso: probablemente la app ya está en ejecución.`); process.exit(0); }
    throw e;
  });
  server.listen(PORT, '127.0.0.1', () => {
    log(`Patrimonio listo en http://localhost:${PORT}  (datos: ${DATA})`);
    const run = (opts, label) => doRefresh(opts).then((r) => log(label, JSON.stringify(r))).catch((e) => log(label, 'falló:', e.message));
    run({}, 'actualización inicial');
    setInterval(() => run({ fx: false }, "precios y dólar en vivo"), 45_000).unref();
    setInterval(() => run({ quotes: false }, 'TRM'), 1_800_000).unref();
  });
}
