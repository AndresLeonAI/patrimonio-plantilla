import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { createProdHandler } from '../lib/prod.mjs';
import { Service } from '../lib/service.mjs';
import { SupabaseStore, ConflictError } from '../lib/supa.mjs';
import { encrypt, decrypt, generateKey, parseKey } from '../lib/crypto.mjs';
import { migrate } from '../lib/filestore.mjs';

const SEED = new URL('../seed/seed.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const ADMIN = 'admin@example.com';
const USER_ID = '11111111-2222-3333-4444-555555555555';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => `${b64({ alg: 'none' })}.${b64(claims)}.sig`;
const NOW = new Date('2026-11-30T15:00:00Z');

const yahoo = (symbol, price, prev) => ({ chart: { result: [{ meta: { currency: 'USD', symbol, fullExchangeName: 'NasdaqGS', longName: symbol, regularMarketPrice: price, chartPreviousClose: prev, regularMarketTime: 1796062434, currentTradingPeriod: { regular: { start: 1796049000, end: 1796072400 } } } }], error: null } });

/** Supabase simulado: GoTrue + PostgREST con RLS equivalente a la real (aal2 + correo del administrador). */
function fakeSupabase({ password = 'Clave-Correcta-123', code = '123456' } = {}) {
  const db = { rows: new Map(), writes: 0 };
  const user = { id: USER_ID, email: ADMIN, factors: [] };
  const sessions = new Map();
  const mkTokens = (aal) => {
    const access = jwt({ sub: USER_ID, email: ADMIN, aal, exp: Math.floor(NOW.getTime() / 1000) + 3600, role: 'authenticated' });
    const refresh = 'rt-' + Math.random().toString(36).slice(2);
    sessions.set(refresh, aal);
    return { access_token: access, refresh_token: refresh, expires_in: 3600, user };
  };
  const claimsOf = (h) => { try { return JSON.parse(Buffer.from(String(h.Authorization || h.authorization || '').replace('Bearer ', '').split('.')[1], 'base64url').toString()); } catch { return null; } };
  const res = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)), json: async () => body });
  const f = async (url, opts = {}) => {
    const u = new URL(url); const method = opts.method || 'GET'; const h = opts.headers || {};
    const body = opts.body ? JSON.parse(opts.body) : {};
    if (u.hostname === 'sb.test') {
      f.calls.push(`${method} ${u.pathname}`);
      if (u.pathname === '/auth/v1/token') {
        if (u.searchParams.get('grant_type') === 'password') return body.password === password && body.email === ADMIN ? res(200, mkTokens('aal1')) : res(400, { msg: 'Invalid login credentials' });
        if (u.searchParams.get('grant_type') === 'refresh_token') { const aal = sessions.get(body.refresh_token); return aal ? res(200, mkTokens(aal)) : res(400, { msg: 'bad refresh' }); }
      }
      if (u.pathname === '/auth/v1/user') {
        const c = claimsOf(h); if (!c) return res(401, {});
        if (method === 'PUT') { f.pwChanged = body.password; return res(200, user); }
        return res(200, user);
      }
      if (u.pathname === '/auth/v1/factors' && method === 'POST') { const id = 'fac-' + user.factors.length; user.factors.push({ id, factor_type: 'totp', status: 'unverified' }); return res(200, { id, totp: { qr_code: '<?xml version="1.0"?><svg width="10" xmlns="http://www.w3.org/2000/svg"></svg>', secret: 'ABCDEF', uri: 'otpauth://totp/x' } }); }
      let m;
      if ((m = /^\/auth\/v1\/factors\/([^/]+)$/.exec(u.pathname)) && method === 'DELETE') { user.factors = user.factors.filter((x) => x.id !== m[1]); return res(200, {}); }
      if ((m = /^\/auth\/v1\/factors\/([^/]+)\/challenge$/.exec(u.pathname))) return res(200, { id: 'ch-1' });
      if ((m = /^\/auth\/v1\/factors\/([^/]+)\/verify$/.exec(u.pathname))) {
        if (body.code !== code) return res(400, { msg: 'Invalid TOTP code' });
        user.factors.find((x) => x.id === m[1]).status = 'verified';
        return res(200, mkTokens('aal2'));
      }
      if (u.pathname === '/auth/v1/logout') return res(204);
      if (u.pathname === '/rest/v1/portfolio_state') {
        const c = claimsOf(h);
        const service = c && c.role === 'service_role';
        if (!service && !(c && c.aal === 'aal2' && c.email === ADMIN)) return res(method === 'GET' ? 200 : 403, method === 'GET' ? [] : { message: 'rls' }); // RLS: sin acceso devuelve vacío o rechaza
        const uid = u.searchParams.get('user_id')?.replace('eq.', '');
        if (method === 'GET') return res(200, db.rows.has(uid) ? [{ version: db.rows.get(uid).version, payload: db.rows.get(uid).payload }] : []);
        if (method === 'POST') { if (db.rows.has(body.user_id)) return res(409, {}); db.rows.set(body.user_id, { version: body.version, payload: body.payload, kind: body.kind }); db.writes++; return res(201); }
        if (method === 'PATCH') { const row = db.rows.get(uid); const want = Number(u.searchParams.get('version').replace('eq.', '')); if (!row || row.version !== want) return res(200, []); Object.assign(row, { version: body.version, payload: body.payload, kind: body.kind }); db.writes++; return res(200, [{ version: row.version }]); }
      }
      return res(404, {});
    }
    if (f.hang && (u.hostname.includes('yahoo') || u.hostname.includes('datos.gov.co'))) return new Promise((_, rej) => opts.signal?.addEventListener('abort', () => rej(new Error('abortado'))));
    if (u.hostname.includes('yahoo')) return u.pathname.includes('/ACME') ? res(200, yahoo('ACME', 101.8, 91.9)) : res(200, yahoo('GLOBX', 151.4, 150.5));
    if (u.hostname.includes('datos.gov.co')) return res(200, [{ valor: '3498.46', vigenciadesde: '2026-11-28T00:00:00.000', vigenciahasta: '2026-11-30T00:00:00.000' }]);
    return res(404, {});
  };
  f.calls = []; f.db = db; f.user = user;
  return f;
}

async function boot({ seedDb = true, supa = fakeSupabase(), now = () => NOW } = {}) {
  const key = generateKey();
  const env = { SUPABASE_URL: 'https://sb.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: jwt({ role: 'service_role' }), DATA_ENCRYPTION_KEY: key, ADMIN_EMAIL: ADMIN, ADMIN_USER_ID: USER_ID, CRON_SECRET: 'cron-secret-xyz' };
  if (seedDb) {
    const s = migrate(JSON.parse(fs.readFileSync(SEED, 'utf8')), SEED);
    supa.db.rows.set(USER_ID, { version: 1, payload: encrypt(s, parseKey(key), USER_ID), kind: 'user' });
  }
  const server = http.createServer(createProdHandler({ env, fetchImpl: supa, now }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const jar = {};
  const req = async (method, p, body, extra = {}) => {
    const r = await fetch(base + p, { method, redirect: 'manual', headers: { 'content-type': 'application/json', 'x-requested-with': 'patrimonio', cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const [kv, ...attrs] = c.split(';'); const [k, v] = kv.split('='); if (/Max-Age=0/i.test(attrs.join(';'))) delete jar[k]; else jar[k] = v; r.cookie = r.cookie || []; r.cookie.push(c); }
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch { /* */ }
    return { status: r.status, json: j, text, setCookie: r.headers.getSetCookie() };
  };
  return { supa, env, key, server, req, jar, close: () => server.close() };
}
async function fullLogin(t) {
  let r = await t.req('POST', '/api/auth/login', { email: ADMIN, password: 'Clave-Correcta-123' });
  assert.equal(r.status, 200);
  if (r.json.needs === 'mfa_enroll') {
    const e = await t.req('POST', '/api/auth/mfa/enroll');
    r = await t.req('POST', '/api/auth/mfa/verify', { factor_id: e.json.factor_id, code: '123456' });
  } else r = await t.req('POST', '/api/auth/mfa/verify', { factor_id: r.json.factor_id, code: '123456' });
  assert.equal(r.json.authenticated, true);
  return r;
}

test('Cifrado AES-256-GCM: ida y vuelta, AAD por usuario, clave rotada y manipulación detectada', () => {
  const k1 = parseKey(generateKey()), k2 = parseKey(generateKey());
  const c = encrypt({ saldo: '123.45' }, k1, USER_ID);
  assert.ok(!c.includes('123.45'));
  assert.deepEqual(decrypt(c, [k1], USER_ID), { saldo: '123.45' });
  assert.deepEqual(decrypt(c, [k2, k1], USER_ID), { saldo: '123.45' });           // clave anterior tras rotar
  assert.throws(() => decrypt(c, [k2], USER_ID), /No se pudieron descifrar/);
  assert.throws(() => decrypt(c, [k1], 'otro-usuario'), /No se pudieron descifrar/);   // fila copiada a otro usuario
  const parts = c.split('.'); parts[3] = Buffer.from('xxxx').toString('base64url');
  assert.throws(() => decrypt(parts.join('.'), [k1], USER_ID), /No se pudieron descifrar/);
  assert.throws(() => parseKey('corta'), /32 bytes/);
});

test('SupabaseStore: lectura cifrada, escritura con control de versiones y conflicto', async () => {
  const supa = fakeSupabase(); const key = parseKey(generateKey());
  const mk = () => new SupabaseStore({ url: 'https://sb.test', apikey: 'a', token: jwt({ sub: USER_ID, email: ADMIN, aal: 'aal2' }), userId: USER_ID, keys: [key], fetchImpl: supa });
  const a = mk();
  assert.equal(await a.load(), null);
  await a.save({ x: 1 }, { kind: 'user' });
  assert.ok(!supa.db.rows.get(USER_ID).payload.includes('"x"'));                        // en la base solo hay texto cifrado
  const b = mk(); assert.deepEqual(await b.load(), { x: 1 });
  const c = mk(); await c.load();
  await b.save({ x: 2 });
  await assert.rejects(() => c.save({ x: 3 }), ConflictError);                          // c leyó una versión vieja
  assert.deepEqual(await mk().load(), { x: 2 });
});

test('Sin variables de entorno el servicio no arranca a medias; health no revela nada sensible', async () => {
  const server = http.createServer(createProdHandler({ env: {}, fetchImpl: fakeSupabase(), now: () => NOW }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const h = await (await fetch(base + '/api/health')).json();
    assert.deepEqual(Object.keys(h).sort(), ['configured', 'ok', 'time']); assert.equal(h.configured, false);
    const r = await fetch(base + '/api/portfolio'); assert.equal(r.status, 500);
    assert.ok(!(await r.text()).includes('SUPABASE'));
  } finally { server.close(); }
});

test('Copia nueva: el primer ingreso con la base vacía crea un patrimonio vacío (sin datos de nadie) y lo guarda cifrado', async () => {
  const t = await boot({ seedDb: false });
  try {
    await fullLogin(t);
    let r = await t.req('GET', '/api/portfolio');
    assert.equal(r.status, 200);
    assert.equal(r.json.assets.length, 0); assert.equal(r.json.movements.length, 0);
    assert.equal(r.json.totals.value_usd, '0');
    r = await t.req('GET', '/api/portfolio'); // segundo ingreso: lee lo guardado, no vuelve a crear
    assert.equal(r.status, 200); assert.equal(r.json.assets.length, 0);
  } finally { t.close(); }
});

// ---------- endurecimiento de sesión (datos ficticios: corren en cualquier copia) ----------
test('Sesión: caduca por inactividad en el servidor, y se renueva si hay actividad', async () => {
  let T = NOW.getTime();
  const t = await boot({ seedDb: false, now: () => new Date(T) });
  try {
    await fullLogin(t);
    assert.equal((await t.req('GET', '/api/portfolio')).status, 200);
    T += 2 * 3600_000;                                   // 2 h sin usar: el token (1 h) venció pero la sesión sigue viva
    assert.equal((await t.req('GET', '/api/portfolio')).status, 200);
    T += 9 * 3600_000;                                   // 9 h sin usar: el servidor la cierra aunque el navegador la conserve
    const r = await t.req('GET', '/api/portfolio');
    assert.equal(r.status, 401);
    assert.equal((await t.req('GET', '/api/portfolio')).status, 401);
  } finally { t.close(); }
});

test('Sesión: vida máxima de 7 días aunque haya actividad constante', async () => {
  let T = NOW.getTime();
  const t = await boot({ seedDb: false, now: () => new Date(T) });
  try {
    await fullLogin(t);
    let alive = true;
    for (let i = 0; i < 40 && alive; i++) { T += 5 * 3600_000; alive = (await t.req('GET', '/api/portfolio')).status === 200; }
    assert.equal(alive, false);                          // antes de 40 pasos de 5 h (200 h) tuvo que caer
    assert.ok(T - NOW.getTime() <= 7 * 86400_000 + 5 * 3600_000);
  } finally { t.close(); }
});

test('Sesión: un sello de sesión falsificado se rechaza', async () => {
  const t = await boot({ seedDb: false });
  try {
    await fullLogin(t);
    t.jar.pat_ls = `${NOW.getTime()}.${NOW.getTime()}.firmafalsa`;
    assert.equal((await t.req('GET', '/api/portfolio')).status, 401);
  } finally { t.close(); }
});

test('Exportar la copia en claro exige un código TOTP actual (POST), no basta una sesión abierta', async () => {
  const t = await boot({ seedDb: false });
  try {
    await fullLogin(t);
    assert.equal((await t.req('GET', '/api/export')).status, 405);
    assert.equal((await t.req('POST', '/api/export', {})).status, 400);
    assert.equal((await t.req('POST', '/api/export', { code: '000000' })).status, 400);
    const r = await t.req('POST', '/api/export', { code: '123456' });
    assert.equal(r.status, 200); assert.ok(JSON.parse(r.text).assets);
  } finally { t.close(); }
});

test('Segundo factor: con uno ya verificado, un factor sin verificar nunca abre sesión', async () => {
  const t = await boot({ seedDb: false });
  try {
    await fullLogin(t);                                  // deja un factor verificado (fac-0)
    await t.req('POST', '/api/auth/logout');
    const intruso = await t.supa('https://sb.test/auth/v1/factors', { method: 'POST', headers: { Authorization: 'Bearer ' + jwt({ sub: USER_ID }) }, body: JSON.stringify({ factor_type: 'totp' }) });
    const fid = (await intruso.json()).id;               // un autenticador «del atacante», sin verificar
    await t.req('POST', '/api/auth/login', { email: ADMIN, password: 'Clave-Correcta-123' });
    const r = await t.req('POST', '/api/auth/mfa/verify', { factor_id: fid, code: '123456' });
    assert.equal(r.status, 400);
    assert.match(r.json.error, /no está verificado/);
    assert.equal((await t.req('GET', '/api/portfolio')).status, 401);
  } finally { t.close(); }
});

test('Sesión: sin el sello (cookie borrada) no hay sesión, aunque los tokens sigan siendo válidos', async () => {
  const t = await boot({ seedDb: false });
  try {
    await fullLogin(t);
    assert.equal((await t.req('GET', '/api/portfolio')).status, 200);
    delete t.jar.pat_ls;
    assert.equal((await t.req('GET', '/api/portfolio')).status, 401);
  } finally { t.close(); }
});

test('Ráfaga paralela de códigos TOTP: solo unos pocos llegan a Supabase, el resto recibe 429', async () => {
  const t = await boot({ seedDb: false });
  try {
    await fullLogin(t);
    await t.req('POST', '/api/auth/logout');
    await t.req('POST', '/api/auth/login', { email: ADMIN, password: 'Clave-Correcta-123' });
    const before = t.supa.calls.length;
    const out = await Promise.all(Array.from({ length: 40 }, () => t.req('POST', '/api/auth/mfa/verify', { factor_id: 'fac-0', code: '000000' })));
    const verifies = t.supa.calls.slice(before).filter((c) => /\/verify$/.test(c)).length;
    assert.ok(verifies <= 5, `llegaron ${verifies} intentos a Supabase`);
    assert.ok(out.filter((r) => r.status === 429).length >= 35);
  } finally { t.close(); }
});

test('Export: la ráfaga de códigos también queda contenida', async () => {
  const t = await boot({ seedDb: false });
  try {
    await fullLogin(t);
    const before = t.supa.calls.length;
    const out = await Promise.all(Array.from({ length: 30 }, () => t.req('POST', '/api/export', { code: '000000' })));
    const verifies = t.supa.calls.slice(before).filter((c) => /\/verify$/.test(c)).length;
    assert.ok(verifies <= 5, `llegaron ${verifies} intentos a Supabase`);
    assert.ok(out.filter((r) => r.status === 429).length >= 20);
  } finally { t.close(); }
});
