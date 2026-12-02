// Comprueba contra TU Supabase real que una sesión con solo contraseña (aal1) NO puede añadir un segundo factor TOTP cuando el
// usuario ya tiene uno verificado. Sin esa regla, quien robara la contraseña podría registrar su propio autenticador.
// Usa un usuario temporal (nunca el tuyo) que se borra al terminar.
// Uso: node --env-file=.env scripts/verificar-mfa.mjs   (necesita SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY)
import crypto from 'node:crypto';

const { SUPABASE_URL: U, SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SVC } = process.env;
if (!U || !ANON || !SVC) { console.error('Faltan SUPABASE_URL, SUPABASE_ANON_KEY o SUPABASE_SERVICE_ROLE_KEY'); process.exit(2); }
let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'OK  ' : 'FALLA'}  ${m}`); if (!c) fails++; };

function b32decode(s) { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const c of s.replace(/=+$/, '').toUpperCase()) bits += A.indexOf(c).toString(2).padStart(5, '0'); const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); }
function totp(secret, t = Date.now()) {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = crypto.createHmac('sha1', b32decode(secret)).update(counter).digest();
  const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, '0');
}
const call = async (p, { method = 'GET', key = ANON, token, body } = {}) => {
  const r = await fetch(U + p, { method, headers: { apikey: key, Authorization: `Bearer ${token || key}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ }
  return { status: r.status, j };
};

const email = `prueba-mfa-${crypto.randomBytes(5).toString('hex')}@example.com`;
const password = 'Tmp-' + crypto.randomBytes(12).toString('base64url') + 'aA1';
const created = await call('/auth/v1/admin/users', { method: 'POST', key: SVC, body: { email, password, email_confirm: true } });
if (created.status >= 300) { console.error('No pude crear el usuario temporal:', created.status); process.exit(1); }
const uid = created.j.id;
try {
  let r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  const aal1 = r.j?.access_token; ok(!!aal1, 'el usuario temporal entra con contraseña (aal1)');
  r = await call('/auth/v1/factors', { method: 'POST', token: aal1, body: { factor_type: 'totp', friendly_name: 'prueba-1', issuer: 'Patrimonio' } });
  ok(r.status === 200, 'sin factor previo, aal1 puede activar el primero (así funciona el primer ingreso)');
  const secret = r.j.totp.secret, fid = r.j.id;
  const ch = await call(`/auth/v1/factors/${fid}/challenge`, { method: 'POST', token: aal1 });
  const ver = await call(`/auth/v1/factors/${fid}/verify`, { method: 'POST', token: aal1, body: { challenge_id: ch.j?.id, code: totp(secret) } });
  ok(ver.status === 200 && !!ver.j?.access_token, 'el primer factor queda verificado (aal2)');
  const aal2 = ver.j?.access_token;

  // ---- lo importante: con un factor ya verificado, solo contraseña NO basta para añadir otro ----
  r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  const again1 = r.j?.access_token;
  r = await call('/auth/v1/factors', { method: 'POST', token: again1, body: { factor_type: 'totp', friendly_name: 'intruso', issuer: 'Patrimonio' } });
  ok(r.status >= 400 && r.status < 500, `con un factor ya verificado, una sesión solo con contraseña NO puede registrar otro autenticador (HTTP ${r.status})`);
  if (r.status === 200) { // el hueco existe: se limpia y se avisa
    await call(`/auth/v1/factors/${r.j.id}`, { method: 'DELETE', token: again1 }).catch(() => {});
    console.error('\nAVISO: Supabase deja a aal1 añadir factores. Hay que protegerlo en la app (ver docs/SEGURIDAD.md).');
  }
  // con aal2 sí debe poder (para agregar un segundo dispositivo legítimo)
  r = await call('/auth/v1/factors', { method: 'POST', token: aal2, body: { factor_type: 'totp', friendly_name: 'segundo-dispositivo', issuer: 'Patrimonio' } });
  ok(r.status === 200, 'con la sesión completa (aal2) sí se puede añadir un segundo dispositivo');
} finally {
  await call(`/auth/v1/admin/users/${uid}`, { method: 'DELETE', key: SVC });
}
console.log(fails ? `\n${fails} comprobación(es) fallaron.` : '\nTodo en orden.');
process.exit(fails ? 1 : 0);
