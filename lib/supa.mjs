// Clientes mínimos de Supabase por REST (GoTrue para autenticación y PostgREST para datos), sin dependencias.
import { encrypt, decrypt } from './crypto.mjs';

export class ConflictError extends Error {
  constructor() { super('Los datos cambiaron desde otra sesión. Recarga e inténtalo de nuevo.'); this.status = 409; }
}
export class AuthError extends Error {
  constructor(msg, status = 401, extra = {}) { super(msg); this.status = status; Object.assign(this, extra); }
}

async function call(fetchImpl, url, { method = 'GET', headers = {}, body, timeoutMs = 12000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal });
    const text = await r.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* no es JSON */ }
    return { ok: r.ok, status: r.status, json, text };
  } finally { clearTimeout(t); }
}

// ---------- GoTrue (autenticación) ----------
export class GoTrue {
  constructor({ url, anonKey, fetchImpl = fetch }) { this.url = url.replace(/\/$/, ''); this.anon = anonKey; this.f = fetchImpl; }
  #h(token) { return { apikey: this.anon, Authorization: `Bearer ${token || this.anon}` }; }
  #go(path, opts) { return call(this.f, `${this.url}/auth/v1${path}`, opts); }

  async passwordLogin(email, password) {
    const r = await this.#go('/token?grant_type=password', { method: 'POST', headers: this.#h(), body: { email, password } });
    if (!r.ok) throw new AuthError(r.status === 429 ? 'Demasiados intentos. Espera unos minutos.' : 'Correo o contraseña incorrectos.', r.status === 429 ? 429 : 401);
    return r.json;
  }
  async refresh(refreshToken) {
    const r = await this.#go('/token?grant_type=refresh_token', { method: 'POST', headers: this.#h(), body: { refresh_token: refreshToken } });
    if (!r.ok) throw new AuthError('La sesión expiró. Inicia sesión de nuevo.');
    return r.json;
  }
  async user(token) {
    const r = await this.#go('/user', { headers: this.#h(token) });
    if (!r.ok) throw new AuthError('Sesión inválida.');
    return r.json;
  }
  async enroll(token) {
    const r = await this.#go('/factors', { method: 'POST', headers: this.#h(token), body: { factor_type: 'totp', friendly_name: `Patrimonio ${Date.now().toString(36)}`, issuer: 'Patrimonio' } });
    if (!r.ok) throw new AuthError(r.json?.msg || r.json?.message || 'No se pudo iniciar la activación del segundo factor.', 400);
    return r.json;
  }
  deleteFactor(token, id) { return this.#go(`/factors/${encodeURIComponent(id)}`, { method: 'DELETE', headers: this.#h(token) }); }
  async challengeVerify(token, factorId, code) {
    const ch = await this.#go(`/factors/${encodeURIComponent(factorId)}/challenge`, { method: 'POST', headers: this.#h(token), body: {} });
    if (!ch.ok) throw new AuthError('No se pudo iniciar la verificación.', 400);
    const v = await this.#go(`/factors/${encodeURIComponent(factorId)}/verify`, { method: 'POST', headers: this.#h(token), body: { challenge_id: ch.json.id, code: String(code) } });
    if (!v.ok) throw new AuthError('Código incorrecto o vencido.', 400);
    return v.json;
  }
  async updatePassword(token, password) {
    const r = await this.#go('/user', { method: 'PUT', headers: this.#h(token), body: { password } });
    if (!r.ok) throw new AuthError(r.json?.msg || r.json?.message || 'No se pudo cambiar la contraseña.', 400);
    return true;
  }
  /** scope: 'global' (todas las sesiones), 'others' (todas menos la actual) o 'local'. */
  async logout(token, scope = 'global') { try { const r = await this.#go(`/logout?scope=${scope}`, { method: 'POST', headers: this.#h(token) }); return r.ok; } catch { return false; } }
}

// ---------- PostgREST + cifrado: el estado del patrimonio ----------
export class SupabaseStore {
  sync = false;
  /** `token` = JWT del usuario (RLS) o la clave de servicio (cron). `keys` = [clave vigente, clave anterior?]. */
  constructor({ url, apikey, token, userId, keys, fetchImpl = fetch }) {
    this.url = url.replace(/\/$/, ''); this.apikey = apikey; this.token = token; this.userId = userId; this.keys = keys; this.f = fetchImpl;
    this.version = null;
  }
  #h(extra = {}) { return { apikey: this.apikey, Authorization: `Bearer ${this.token}`, Accept: 'application/json', ...extra }; }

  async load() {
    const r = await call(this.f, `${this.url}/rest/v1/portfolio_state?user_id=eq.${this.userId}&select=version,payload`, { headers: this.#h() });
    if (r.status === 401 || r.status === 403) throw new AuthError('Acceso denegado a los datos.', 401);
    if (!r.ok) throw new Error(`Base de datos: HTTP ${r.status}`);
    if (!r.json?.length) return null;
    this.version = Number(r.json[0].version);
    return decrypt(r.json[0].payload, this.keys, this.userId);
  }

  async save(state, { kind = 'user' } = {}) {
    const payload = encrypt(state, this.keys[0], this.userId);
    if (this.version == null) {
      const r = await call(this.f, `${this.url}/rest/v1/portfolio_state`, { method: 'POST', headers: this.#h({ Prefer: 'return=minimal' }), body: { user_id: this.userId, version: 1, payload, kind } });
      if (r.status === 409) throw new ConflictError();
      if (!r.ok) throw new Error(`Base de datos: HTTP ${r.status}`);
      this.version = 1;
      return;
    }
    const r = await call(this.f, `${this.url}/rest/v1/portfolio_state?user_id=eq.${this.userId}&version=eq.${this.version}`, {
      method: 'PATCH', headers: this.#h({ Prefer: 'return=representation' }), body: { version: this.version + 1, payload, kind },
    });
    if (!r.ok) throw new Error(`Base de datos: HTTP ${r.status}`);
    if (!Array.isArray(r.json) || r.json.length !== 1) throw new ConflictError(); // otro dispositivo escribió primero
    this.version += 1;
  }
}
