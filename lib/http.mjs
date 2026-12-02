// Utilidades HTTP compartidas por el servidor local y la función de producción.
import { LedgerError } from './ledger.mjs';

export function send(res, status, body, headers = {}) {
  const buf = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(buf);
}
export const json = (res, status, obj, headers = {}) => send(res, status, obj, { 'Content-Type': 'application/json; charset=utf-8', ...headers });

export async function readBody(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new LedgerError('Solicitud demasiado grande.');
    chunks.push(c);
  }
  const txt = Buffer.concat(chunks).toString('utf8');
  if (!txt) return {};
  let v; try { v = JSON.parse(txt); } catch { throw new LedgerError('JSON inválido.'); }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new LedgerError('Cuerpo inválido.');
  return v;
}

export function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* cookie corrupta: se ignora */ } }
  }
  return out;
}

/** Cookie HttpOnly, SameSite=Strict (y Secure en producción). `maxAge` en segundos; null borra. */
export function cookie(name, value, { secure = true, maxAge = null } = {}) {
  const parts = [`${name}=${value == null ? '' : encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Strict'];
  if (secure) parts.push('Secure');
  parts.push(value == null ? 'Max-Age=0' : `Max-Age=${maxAge ?? 3600}`);
  return parts.join('; ');
}

/** Rechaza peticiones que cambian datos si no vienen de la propia aplicación (CSRF). Devuelve un mensaje o null. */
export function csrfProblem(req, { allowedHosts }) {
  if (req.method === 'GET' || req.method === 'HEAD') return null;
  if (req.headers['x-requested-with'] !== 'patrimonio') return 'Solicitud no autorizada.';
  const origin = req.headers.origin;
  if (origin) {
    let host;
    try { host = new URL(origin).host; } catch { return 'Origen inválido.'; }
    if (!allowedHosts(host)) return 'Origen no permitido.';
  }
  return null;
}
