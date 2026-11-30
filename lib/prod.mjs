// Función de producción (Vercel): autenticación con sesión en cookies HttpOnly + segundo factor (TOTP),
// datos cifrados en Supabase protegidos por RLS, y actualización de mercado en cada consulta o por cron.
import crypto from 'node:crypto';
import { Service } from './service.mjs';
import { LedgerError } from './ledger.mjs';
import { json, readBody, parseCookies, cookie, csrfProblem } from './http.mjs';
import { handleData } from './routes.mjs';
import { parseKey } from './crypto.mjs';
import { GoTrue, SupabaseStore, AuthError, ConflictError } from './supa.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFRESH_BUDGET_MS = 9_000; // si las fuentes de mercado tardan, se muestra lo último guardado (ajustable con REFRESH_BUDGET_MS)
const STALE_QUOTES_MS = 45_000;
const STALE_FX_MS = 30 * 60_000;
const MAX_FAILS = 5;
const FAIL_WINDOW_MS = 10 * 60_000;

function decodeClaims(token) {
  try { return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')); } catch { return null; }
}
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export function createProdHandler({ env = process.env, fetchImpl = fetch, now = () => new Date() } = {}) {
  const cfg = () => {
    const need = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'DATA_ENCRYPTION_KEY', 'ADMIN_EMAIL'];
    const miss = need.filter((k) => !env[k]);
    if (miss.length) throw new Error(`Faltan variables de entorno: ${miss.join(', ')}`);
    return {
      url: env.SUPABASE_URL, anon: env.SUPABASE_ANON_KEY, service: env.SUPABASE_SERVICE_ROLE_KEY, adminEmail: String(env.ADMIN_EMAIL).toLowerCase(), adminId: env.ADMIN_USER_ID,
      keys: [parseKey(env.DATA_ENCRYPTION_KEY), env.DATA_ENCRYPTION_KEY_PREV ? parseKey(env.DATA_ENCRYPTION_KEY_PREV, 'DATA_ENCRYPTION_KEY_PREV') : null].filter(Boolean),
    };
  };
  const fails = new Map(); // limitador de intentos (por instancia; GoTrue aplica además el suyo)

  const failKey = (req, what) => `${what}:${String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '?').split(',')[0].trim()}`;
  const tooMany = (k) => { const e = fails.get(k); return !!e && e.n >= MAX_FAILS && now().getTime() - e.t < FAIL_WINDOW_MS; };
  const noteFail = (k) => { const t = now().getTime(); const e = fails.get(k); fails.set(k, e && t - e.t < FAIL_WINDOW_MS ? { n: e.n + 1, t: e.t } : { n: 1, t }); };

  const isSecure = (req) => req.headers['x-forwarded-proto'] === 'https';
  const names = (secure) => (secure ? { at: '__Host-pat_at', rt: '__Host-pat_rt' } : { at: 'pat_at', rt: 'pat_rt' });
  function addCookies(res, list) { const prev = res.getHeader('Set-Cookie'); res.setHeader('Set-Cookie', [].concat(prev || [], list)); }
  function setSession(res, req, s) {
    const n = names(isSecure(req)), secure = isSecure(req);
    addCookies(res, [cookie(n.at, s.access_token, { secure, maxAge: Math.max(60, Number(s.expires_in) || 3600) }), cookie(n.rt, s.refresh_token, { secure, maxAge: 60 * 60 * 24 * 14 })]);
  }
  function clearSession(res, req) { const n = names(isSecure(req)), secure = isSecure(req); addCookies(res, [cookie(n.at, null, { secure }), cookie(n.rt, null, { secure })]); }

  /** Devuelve { token, claims } con el token vigente (renovándolo con la cookie de refresco si hace falta) o null. */
  async function getSession(req, res, c, gt) {
    const n = names(isSecure(req)), ck = parseCookies(req);
    const at = ck[n.at], rt = ck[n.rt];
    const claims = at ? decodeClaims(at) : null;
    if (claims && claims.exp * 1000 - now().getTime() > 30_000) return { token: at, claims };
    if (rt) {
      try { const s = await gt.refresh(rt); setSession(res, req, s); return { token: s.access_token, claims: decodeClaims(s.access_token) }; }
      catch { clearSession(res, req); }
    }
    return null;
  }

  async function sessionInfo(sess, c, gt) {
    if (!sess) return { authenticated: false, mode: 'prod', email: null, aal: null, needs: 'login', factor_id: null };
    const user = await gt.user(sess.token);
    if (String(user.email || '').toLowerCase() !== c.adminEmail) throw new AuthError('Esta cuenta no tiene acceso.', 403);
    const verified = (user.factors || []).filter((f) => f.factor_type === 'totp' && f.status === 'verified');
    const aal = sess.claims?.aal || 'aal1';
    let needs = null, factor_id = null;
    if (aal !== 'aal2') { if (verified.length) { needs = 'mfa_verify'; factor_id = verified[0].id; } else needs = 'mfa_enroll'; }
    return { authenticated: aal === 'aal2', mode: 'prod', email: user.email, aal, needs, factor_id, _user: user };
  }
  const pub = ({ _user, ...rest }) => rest;

  async function authRoutes(req, res, url, c, gt) {
    const p = url.pathname, m = req.method;
    if (m === 'GET' && p === '/api/auth/session') {
      const sess = await getSession(req, res, c, gt);
      try { return json(res, 200, pub(await sessionInfo(sess, c, gt))); }
      catch (e) { if (e instanceof AuthError) { clearSession(res, req); return json(res, 200, { authenticated: false, mode: 'prod', email: null, aal: null, needs: 'login', factor_id: null }); } throw e; }
    }
    if (m === 'POST' && p === '/api/auth/login') {
      const { email, password } = await readBody(req);
      const fk = failKey(req, 'login');
      if (tooMany(fk)) return json(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' });
      if (typeof email !== 'string' || typeof password !== 'string' || !password) return json(res, 400, { error: 'Escribe tu correo y tu contraseña.' });
      if (email.trim().toLowerCase() !== c.adminEmail) { noteFail(fk); return json(res, 401, { error: 'Correo o contraseña incorrectos.' }); }
      let s;
      try { s = await gt.passwordLogin(email.trim().toLowerCase(), password); }
      catch (e) { if (e instanceof AuthError) { noteFail(fk); return json(res, e.status, { error: e.message }); } throw e; }
      fails.delete(fk);
      setSession(res, req, s);
      return json(res, 200, pub(await sessionInfo({ token: s.access_token, claims: decodeClaims(s.access_token) }, c, gt)));
    }
    const sess = await getSession(req, res, c, gt);
    if (!sess) return json(res, 401, { error: 'Inicia sesión.', needs: 'login' });
    if (m === 'POST' && p === '/api/auth/mfa/enroll') {
      const info = await sessionInfo(sess, c, gt);
      if (info.needs !== 'mfa_enroll') return json(res, 400, { error: 'El segundo factor ya está activo.' });
      for (const f of info._user.factors || []) if (f.status !== 'verified') await gt.deleteFactor(sess.token, f.id); // limpia activaciones abandonadas
      const f = await gt.enroll(sess.token);
      let qr = f.totp?.qr_code || '';
      // Supabase entrega el SVG como XML crudo (empieza por «<?xml»): se envía como data URL base64 lista para <img>.
      if (!qr.startsWith('data:')) qr = `data:image/svg+xml;base64,${Buffer.from(qr, 'utf8').toString('base64')}`;
      else if (qr.startsWith('data:image/svg+xml;utf-8,')) qr = qr.replace('data:image/svg+xml;utf-8,', 'data:image/svg+xml;utf8,');
      return json(res, 200, { factor_id: f.id, qr_svg: qr, secret: f.totp?.secret, uri: f.totp?.uri });
    }
    if (m === 'POST' && p === '/api/auth/mfa/verify') {
      const { factor_id, code } = await readBody(req);
      const fk = failKey(req, 'mfa');
      if (tooMany(fk)) return json(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' });
      if (!/^\d{6}$/.test(String(code || ''))) return json(res, 400, { error: 'El código tiene 6 dígitos.' });
      const info = await sessionInfo(sess, c, gt);
      if (!(info._user.factors || []).some((f) => f.id === factor_id)) return json(res, 400, { error: 'Factor desconocido.' });
      let s;
      try { s = await gt.challengeVerify(sess.token, factor_id, code); }
      catch (e) { if (e instanceof AuthError) { noteFail(fk); return json(res, e.status, { error: e.message }); } throw e; }
      fails.delete(fk);
      setSession(res, req, s);
      return json(res, 200, pub(await sessionInfo({ token: s.access_token, claims: decodeClaims(s.access_token) }, c, gt)));
    }
    if (m === 'POST' && p === '/api/auth/password') {
      if (sess.claims?.aal !== 'aal2') return json(res, 401, { error: 'Verifica tu segundo factor primero.', needs: 'mfa_verify' });
      const { password } = await readBody(req);
      if (typeof password !== 'string' || password.length < 12 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
        return json(res, 400, { error: 'Mínimo 12 caracteres con mayúscula, minúscula y número.' });
      }
      await gt.updatePassword(sess.token, password);
      return json(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/api/auth/logout') { await gt.logout(sess.token); clearSession(res, req); return json(res, 200, { ok: true }); }
    return json(res, 404, { error: 'No encontrado.' });
  }

  const staleness = (svc) => {
    const t = now().getTime();
    const live = svc.state.assets.filter((a) => a.kind === 'holding' && a.include !== false && a.quote?.mode === 'live');
    const quotes = live.some((a) => { const f = svc.state.quotes[a.id]?.fetched_at; return !f || t - Date.parse(f) > STALE_QUOTES_MS; });
    const f = svc.state.fx.usd_cop?.fetched_at;
    const fx = !f || t - Date.parse(f) > STALE_FX_MS;
    const lf = svc.state.fx.usd_cop_live?.fetched_at;
    const spot = quotes || !lf || t - Date.parse(lf) > STALE_QUOTES_MS;
    return { quotes, fx, spot };
  };

  async function cron(req, res, c) {
    const secret = env.CRON_SECRET;
    if (!secret || !c.service || !c.adminId || !safeEq(req.headers.authorization || '', `Bearer ${secret}`)) return json(res, 401, { error: 'No autorizado.' });
    const store = new SupabaseStore({ url: c.url, apikey: c.service, token: c.service, userId: c.adminId, keys: c.keys, fetchImpl });
    const svc = await Service.open({ store, now, fetchImpl });
    const out = await svc.refresh({ quotes: true, fx: true, spot: true });
    await svc.flush();
    return json(res, 200, { ok: true, at: now().toISOString(), quotes: out.quotes?.updated ?? [], errors: [...(out.quotes?.errors ?? []), ...(out.fx?.error ? [{ fx: out.fx.error }] : [])] });
  }

  return async function handler(req, res) {
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;
      if (p === '/api/health') {
        let configured = true; try { cfg(); } catch { configured = false; }
        const cronReady = !!(env.SUPABASE_SERVICE_ROLE_KEY && env.ADMIN_USER_ID && env.CRON_SECRET);
        return json(res, 200, { ok: true, configured, cron_ready: cronReady, time: now().toISOString() });
      }
      const c = cfg();
      const gt = new GoTrue({ url: c.url, anonKey: c.anon, fetchImpl });
      if (p === '/api/cron/daily') return await cron(req, res, c);
      const problem = csrfProblem(req, { allowedHosts: (h) => h === req.headers.host });
      if (problem) return json(res, 403, { error: problem });
      if (p.startsWith('/api/auth/')) return await authRoutes(req, res, url, c, gt);

      // ---- datos: exigen sesión con segundo factor ----
      const sess = await getSession(req, res, c, gt);
      if (!sess) return json(res, 401, { error: 'Inicia sesión.', needs: 'login' });
      if (sess.claims?.aal !== 'aal2' || String(sess.claims?.email || '').toLowerCase() !== c.adminEmail) {
        const info = await sessionInfo(sess, c, gt).catch(() => null);
        return json(res, 401, { error: 'Falta verificar el segundo factor.', needs: info?.needs || 'login' });
      }
      if (!UUID.test(String(sess.claims?.sub || ''))) return json(res, 401, { error: 'Sesión inválida.', needs: 'login' });
      const store = new SupabaseStore({ url: c.url, apikey: c.anon, token: sess.token, userId: sess.claims.sub, keys: c.keys, fetchImpl });
      const service = await Service.open({ store, now, fetchImpl, init: { owner: 'Propietario' } });
      let refreshed = null;
      const doRefresh = async (svc) => { refreshed = await svc.refresh({}); return refreshed; };
      if (req.method === 'GET' && p === '/api/portfolio') {
        const st = staleness(service);
        if (st.quotes || st.fx || st.spot) {
          // La lectura nunca falla por el mercado: presupuesto de tiempo y cualquier error se ignora (se muestra lo último guardado).
          let timer;
          const budget = new Promise((r) => { timer = setTimeout(() => r('timeout'), Number(env.REFRESH_BUDGET_MS) || REFRESH_BUDGET_MS); });
          try {
            const done = await Promise.race([service.refresh({ quotes: st.quotes, fx: st.fx, spot: st.spot }).then(() => 'ok'), budget]);
            if (done === 'ok') await service.flush();
          } catch (e) { if (!(e instanceof ConflictError)) console.error('Refresco de mercado omitido:', e?.message || e); }
          finally { clearTimeout(timer); }
        }
      }
      const handled = await handleData({ service, req, res, url, doRefresh });
      if (!handled) json(res, 404, { error: 'No encontrado.' });
    } catch (e) {
      if (res.headersSent) return;
      if (e instanceof AuthError) return json(res, e.status || 401, { error: e.message, ...(e.status === 401 ? { needs: 'login' } : {}) });
      if (e instanceof ConflictError) return json(res, 409, { error: e.message });
      if (e instanceof LedgerError || e instanceof RangeError) return json(res, 400, { error: e.message });
      console.error('Error interno:', e?.message || e); // nunca se registran cuerpos, cabeceras ni tokens
      return json(res, 500, { error: 'Error interno.' });
    }
  };
}
