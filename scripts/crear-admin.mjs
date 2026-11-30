// Crea (o restablece) el acceso del administrador en Supabase Auth. La contraseña se genera al azar,
// se escribe SOLO en el archivo indicado (para entregarla por un canal privado) y nunca se imprime.
// Uso: node --env-file=<archivo .env> scripts/crear-admin.mjs --password-file <ruta> [--reset]
import crypto from 'node:crypto';
import fs from 'node:fs';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_EMAIL } = process.env;
const i = process.argv.indexOf('--password-file');
const out = i > 0 ? process.argv[i + 1] : null;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !ADMIN_EMAIL || !out) { console.error('Faltan SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_EMAIL o --password-file'); process.exit(2); }

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
function genPassword() {
  for (;;) {
    const s = Array.from({ length: 20 }, () => ALPHA[crypto.randomInt(ALPHA.length)]).join('');
    if (/[A-Z]/.test(s) && /[a-z]/.test(s) && /\d/.test(s)) return s.match(/.{4}/g).join('-');
  }
}
const h = { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' };
const api = async (path, method = 'GET', body) => { const r = await fetch(`${SUPABASE_URL}/auth/v1${path}`, { method, headers: h, body: body && JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { ok: r.ok, status: r.status, j }; };

const list = await api('/admin/users?per_page=200');
const existing = (list.j?.users || []).find((u) => (u.email || '').toLowerCase() === ADMIN_EMAIL.toLowerCase());
const password = genPassword();
let id;
if (existing) {
  if (!process.argv.includes('--reset')) { console.log(JSON.stringify({ user_id: existing.id, created: false, note: 'Ya existe; use --reset para generar otra contraseña.' })); process.exit(0); }
  const r = await api(`/admin/users/${existing.id}`, 'PUT', { password, email_confirm: true });
  if (!r.ok) { console.error('No se pudo restablecer:', r.status); process.exit(1); }
  id = existing.id;
} else {
  const r = await api('/admin/users', 'POST', { email: ADMIN_EMAIL, password, email_confirm: true, user_metadata: { role: 'owner' } });
  if (!r.ok) { console.error('No se pudo crear el usuario:', r.status, r.j?.msg || ''); process.exit(1); }
  id = r.j.id;
}
fs.writeFileSync(out, password, { mode: 0o600 });
console.log(JSON.stringify({ user_id: id, created: !existing, password_written_to: out }));
