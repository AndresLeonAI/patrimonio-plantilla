// Servicio: persistencia atómica + operaciones sobre el patrimonio. Toda mutación pasa por aquí,
// se valida reproduciendo el historial y deja rastro en `audit`.
import { D } from './decimal.mjs';
import {
  LedgerError, replay, computeView, normalizeMovement, previewMovement, bogotaToday, checkTrm, convertsCurrency, isDate, SUBTYPES,
} from './ledger.mjs';
import { refreshQuotes, refreshFx, refreshSpotFx, fetchYahoo } from './market.mjs';
import { FileStore, migrate } from './filestore.mjs';
import { newState } from './newstate.mjs';
import { computeJourney } from './wealth.mjs';

const clone = (x) => structuredClone(x);

/** Datos descriptivos por tipo de activo (inmueble, bono, fondo, deuda): solo campos conocidos, con límites. */
const DETAIL_FIELDS = {
  property: { str: ['property_type', 'city', 'zone', 'valuation_source'], num: ['area_m2', 'rent_monthly'], date: ['valued_on'] },
  bond: { str: ['issuer', 'coupon_freq'], num: ['coupon_rate', 'face_value'], date: ['matures_on'] },
  fund: { str: ['manager', 'fund_type'], num: [], date: [] },
  other: { str: ['kind_label'], num: [], date: [] },
  debt: { str: ['lender', 'linked_asset'], num: ['rate'], date: ['matures_on'] },
};
export function cleanDetail(kind, d) {
  const f = DETAIL_FIELDS[kind]; const out = {};
  if (!f || !d || typeof d !== 'object') return out;
  for (const k of f.str) if (d[k] != null && String(d[k]).trim()) out[k] = String(d[k]).trim().slice(0, 80);
  for (const k of f.num) if (d[k] != null && d[k] !== '') { try { const x = D(String(d[k])); if (x.isNeg() || x.gt(D('1000000000000'))) throw 0; out[k] = x.toString(); } catch { throw new LedgerError('Dato numérico inválido: ' + k); } }
  for (const k of f.date) if (d[k] != null && d[k] !== '') { if (!isDate(d[k])) throw new LedgerError('Fecha inválida: ' + k); out[k] = d[k]; }
  return out;
}

export class Service {
  /**
   * Dos formas de crearlo:
   *  · local: `new Service({ dataDir, seedPath })`  → persistencia en archivo (síncrona).
   *  · remota: `await Service.open({ store })`       → el almacén es asíncrono (Supabase); tras mutar, `await svc.flush()`.
   */
  constructor({ dataDir, seedPath, store, state, now = () => new Date(), fetchImpl = fetch } = {}) {
    this.now = now;
    this.fetchImpl = fetchImpl;
    this.store = store ?? new FileStore({ dataDir, seedPath, now });
    this.seedPath = seedPath;
    this.pending = null;
    this.state = state ?? this.store.load();
  }

  /** `init` ({ owner }): si la base está vacía se crea un estado vacío (copia nueva, sin datos) en vez de fallar. */
  static async open({ store, now, fetchImpl, seedPath, init } = {}) {
    let state = await store.load();
    let fresh = false;
    if (!state) {
      if (!init) throw new LedgerError('Aún no hay datos cargados en la base. Falta importar el corte inicial.');
      state = await newState({ owner: init.owner, fetchImpl, now });
      fresh = true;
    }
    const svc = new Service({ store, state: migrate(state, seedPath), now, fetchImpl, seedPath });
    if (fresh) { svc.pending = { state: svc.state, backup: false, kind: 'user' }; await svc.flush(); }
    return svc;
  }

  /** Publica `draft` como estado vigente y lo guarda (de inmediato si el almacén es síncrono, o al hacer flush). */
  #commit(draft, opts) {
    this.state = draft;
    if (this.store.sync) { this.store.save(draft, opts); this.pending = null; }
    else this.pending = { state: draft, ...opts };
  }

  /** Persiste lo pendiente en almacenes asíncronos. Lanza si otro dispositivo cambió los datos mientras tanto. */
  async flush() {
    if (!this.pending) return false;
    const { state, ...opts } = this.pending;
    await this.store.save(state, opts);
    this.pending = null;
    return true;
  }

  /** Aplica `fn` sobre una copia; si no lanza, valida, guarda y publica. */
  #mutate(fn, { backup = 'force', check = true } = {}) {
    const draft = clone(this.state);
    const out = fn(draft);
    if (check) {
      const before = replay(this.state).errors.length;
      const after = replay(draft).errors;
      if (after.length > before) throw new LedgerError(after[after.length - 1].message);
    }
    this.#snapshot(draft);
    this.#commit(draft, { backup, kind: backup === false ? 'market' : 'user' });
    return out;
  }

  #audit(s, action, entity, id, detail) {
    s.audit.push({ ts: this.now().toISOString(), action, entity, id, detail: detail ?? null });
    if (s.audit.length > 5000) s.audit.splice(0, s.audit.length - 5000);
  }

  #snapshot(s) {
    try {
      const today = bogotaToday(this.now());
      const v = computeView(s, { today, now: this.now() });
      const row = {
        date: today, ts: this.now().toISOString(), source: 'App', total_usd: D(v.totals.value_usd).toFixed(2), total_cop: D(v.totals.value_cop).toFixed(2),
        trm: v.fx.usd_cop_rate, cost_usd: D(v.totals.cost_usd).toFixed(2), gain_usd: D(v.totals.gain_usd).toFixed(2), incomplete: v.totals.incomplete,
      };
      const i = s.snapshots.findIndex((x) => x.date === today);
      if (i >= 0) s.snapshots[i] = row; else s.snapshots.push(row);
      s.snapshots.sort((a, b) => (a.date < b.date ? -1 : 1));
      // My Wealth Journey: lo confirmado (niveles y logros) queda registrado con su fecha y no se pierde si el mercado baja después.
      const j = computeJourney({ state: s, view: v, today });
      s.wealth ||= { unlocked: {} };
      for (const r of j.to_record) s.wealth.unlocked[r.key] = { at: r.at };
    } catch { /* un snapshot fallido nunca bloquea una operación */ }
  }

  // ---------- lectura ----------
  view() {
    const today = bogotaToday(this.now());
    const v = computeView(this.state, { today, now: this.now() });
    const s = this.state;
    return {
      ...v,
      accounts: s.accounts,
      settings: s.settings,
      snapshots: s.snapshots,
      movements: [...s.movements].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.seq - a.seq)),
      audit: s.audit.slice(-200).reverse(),
      meta: s.meta,
      journey: computeJourney({ state: s, view: v, today }),
      server_time: this.now().toISOString(),
    };
  }

  preview(input) {
    const m = normalizeMovement(input, this.state, { today: bogotaToday(this.now()) });
    return { movement: m, effects: previewMovement(this.state, m) };
  }

  /** Símbolos con precio automático (para el historial de precios). */
  trackedSymbols() {
    return [...new Set(this.state.assets.filter((a) => a.kind === 'holding' && a.include !== false && a.quote?.symbol).map((a) => a.quote.symbol.toUpperCase()))];
  }

  exportJson() { return JSON.stringify(this.state, null, 2); }

  // ---------- movimientos ----------
  addMovement(input) {
    const m = normalizeMovement(input, this.state, { today: bogotaToday(this.now()) });
    return this.#mutate((s) => {
      const seq = Math.max(0, ...s.movements.map((x) => x.seq || 0)) + 1;
      const mov = { seq, id: 'M' + String(seq).padStart(4, '0'), ...m, ts: this.now().toISOString(), fecha_exacta: true, source: 'Registrado en la app' };
      s.movements.push(mov);
      this.#audit(s, 'movimiento.crear', 'movimiento', mov.id, mov);
      return mov;
    });
  }

  voidMovement(id, reason) {
    const why = String(reason || '').trim();
    if (why.length < 3) throw new LedgerError('Escribe el motivo de la anulación (mín. 3 caracteres).');
    return this.#mutate((s) => {
      const m = s.movements.find((x) => x.id === id);
      if (!m) throw new LedgerError('El movimiento no existe.');
      if (m.void) throw new LedgerError('El movimiento ya está anulado.');
      if (m.type === 'apertura' && why.length < 10) throw new LedgerError('Es un saldo inicial del documento: explica con detalle (mín. 10 caracteres) por qué lo anulas.');
      m.void = { ts: this.now().toISOString(), reason: why.slice(0, 300) };
      this.#audit(s, 'movimiento.anular', 'movimiento', id, { motivo: m.void.reason });
      return m;
    });
  }

  patchMovement(id, patch) {
    return this.#mutate((s) => {
      const m = s.movements.find((x) => x.id === id);
      if (!m) throw new LedgerError('El movimiento no existe.');
      if (m.void) throw new LedgerError('El movimiento está anulado.');
      const before = {}, after = {};
      if ('trm' in patch) {
        const v = patch.trm === '' || patch.trm == null ? null : checkTrm(patch.trm);
        const assets = new Map(s.assets.map((x) => [x.id, x]));
        if (m.trm != null && String(v) !== String(m.trm) && convertsCurrency(m, assets)) {
          throw new LedgerError('Este movimiento convirtió pesos y dólares con esa TRM: cambiarla alteraría el saldo. Anúlalo y regístralo de nuevo con la TRM correcta.');
        }
        before.trm = m.trm; m.trm = v ? v.toString() : null; after.trm = m.trm;
      }
      if ('note' in patch) { before.note = m.note ?? null; m.note = String(patch.note || '').trim().slice(0, 300) || null; after.note = m.note; }
      if ('date' in patch) {
        if (!isDate(patch.date)) throw new LedgerError('Fecha inválida.');
        if (patch.date > bogotaToday(this.now())) throw new LedgerError('La fecha no puede estar en el futuro.');
        before.date = m.date; m.date = patch.date; after.date = m.date; m.fecha_exacta = true;
      }
      if (!Object.keys(after).length) throw new LedgerError('Nada que cambiar (solo TRM, fecha y nota son editables; para corregir montos, anule y registre de nuevo).');
      this.#audit(s, 'movimiento.editar', 'movimiento', id, { antes: before, despues: after });
      return m;
    });
  }

  // ---------- activos ----------
  async createAsset(input) {
    const name = String(input.name || '').trim();
    if (name.length < 2 || name.length > 60) throw new LedgerError('Pon un nombre (2 a 60 caracteres).');
    const kind = input.kind;
    if (!['cash', 'vault', 'holding', 'debt'].includes(kind)) throw new LedgerError('Tipo de activo inválido.');
    if (kind === 'debt' && !['COP', 'USD'].includes(input.currency)) throw new LedgerError('Una deuda es en COP o USD.');
    const currency = input.currency;
    if (!['COP', 'USD', 'USDC'].includes(currency)) throw new LedgerError('Moneda inválida.');
    if (kind === 'vault' && !['USD', 'USDC', 'COP'].includes(currency)) throw new LedgerError('Moneda inválida.');
    if (this.state.assets.some((a) => a.name.toLowerCase() === name.toLowerCase())) throw new LedgerError('Ya existe un activo con ese nombre.');

    const asset = { kind, name, currency, owner: 'self', include: true, source: 'Creado en la app', notes: String(input.notes || '').trim().slice(0, 300) || null };
    if (kind === 'vault') asset.vault = this.#vaultFields(input.vault || {}, true);
    if (input.liquidity != null && input.liquidity !== '') {
      if (!['liquid', 'illiquid'].includes(input.liquidity) || kind === 'debt') throw new LedgerError('Liquidez inválida.');
      asset.liquidity = input.liquidity;
    }
    if (kind === 'debt') asset.detail = cleanDetail('debt', input.detail);
    let quote = null;
    if (kind === 'holding') {
      const subtype = input.subtype || 'stock';
      if (!SUBTYPES.includes(subtype)) throw new LedgerError('Tipo de inversión inválido.');
      asset.subtype = subtype;
      if (subtype !== 'stock' && subtype !== 'crypto') asset.detail = cleanDetail(subtype, input.detail);
      const symbol = String(input.symbol || '').trim().toUpperCase();
      if (symbol && !/^[A-Z0-9.\-]{1,12}$/.test(symbol)) throw new LedgerError('Símbolo inválido.');
      asset.symbol = symbol || null;
      if (input.quote_mode === 'live') {
        if (!symbol) throw new LedgerError('Para precio automático indica el símbolo (por ejemplo NVDA).');
        let q;
        try { q = await fetchYahoo(symbol, { fetchImpl: this.fetchImpl }); }
        catch (e) { throw new LedgerError(`No encontré una cotización pública fiable para «${symbol}» (${e.message}). Usa precio manual o corrige el símbolo.`); }
        if (currency !== 'USD') throw new LedgerError('El precio automático solo está disponible para activos en USD.');
        asset.quote = { mode: 'live', provider: 'yahoo', symbol, verified: { name: q.name, exchange: q.exchange, checked_at: this.now().toISOString() } };
        quote = { price: q.price, currency: 'USD', kind: 'live', source: `Yahoo Finance · ${q.exchange || 'mercado'}`, as_of: q.as_of, fetched_at: this.now().toISOString(), prev_close: q.prev_close, market_open: q.market_open, instrument_name: q.name, fetch_error: null };
      } else {
        asset.quote = { mode: 'manual', provider: null, symbol: symbol || null, verified: null };
        if (input.price != null && input.price !== '') {
          const p = D(String(input.price));
          if (!p.gt(0) || p.decimals() > 6) throw new LedgerError('Precio manual inválido.');
          const pd = input.price_date && isDate(input.price_date) && input.price_date <= bogotaToday(this.now()) ? input.price_date : null;
          quote = { price: p.toString(), currency, kind: 'manual', source: 'Valoración manual', as_of: pd ? new Date(pd + 'T12:00:00-05:00').toISOString() : this.now().toISOString(), fetched_at: null, prev_close: null };
          if (subtype === 'property') asset.detail = { ...(asset.detail || {}), valued_on: pd || bogotaToday(this.now()) };
        }
      }
    }

    // plataforma
    return this.#mutate((s) => {
      let acc = s.accounts.find((a) => a.id === input.account_id);
      if (!acc) {
        const label = String(input.account_name || '').trim();
        if (!label) throw new LedgerError('Elige o escribe la plataforma.');
        acc = s.accounts.find((a) => a.label.toLowerCase() === label.toLowerCase());
        if (!acc) {
          acc = { id: 'A_' + (s.accounts.length + 1) + '_' + Math.random().toString(36).slice(2, 6).toUpperCase(), label, provider: label, note: null };
          s.accounts.push(acc);
          this.#audit(s, 'plataforma.crear', 'plataforma', acc.id, { label });
        }
      }
      asset.account_id = acc.id;
      const n = Math.max(0, ...s.assets.map((a) => Number((/^AS(\d+)$/.exec(a.id) || [0, 0])[1]))) + 1;
      asset.id = 'AS' + String(n).padStart(3, '0');
      s.assets.push(asset);
      if (quote) {
        s.quotes[asset.id] = quote;
        s.quote_history.push({ asset_id: asset.id, date: bogotaToday(this.now()), price: quote.price, kind: quote.kind, source: quote.source, as_of: quote.as_of });
      }
      this.#audit(s, 'activo.crear', 'activo', asset.id, asset);
      const op = input.opening;
      if (op && op.quantity !== '' && op.quantity != null) {
        const qty = D(String(op.quantity));
        if (!qty.gt(0)) throw new LedgerError('La cantidad inicial debe ser mayor que cero.');
        const cost = op.cost !== '' && op.cost != null ? D(String(op.cost)) : (kind === 'holding' ? null : qty);
        if (cost == null) throw new LedgerError('Indica el costo (lo invertido) de la posición inicial.');
        if (!cost.gte(0)) throw new LedgerError('El costo no puede ser negativo.');
        const date = op.date || bogotaToday(this.now());
        if (!isDate(date) || date > bogotaToday(this.now())) throw new LedgerError('Fecha inicial inválida.');
        const seq = Math.max(0, ...s.movements.map((x) => x.seq || 0)) + 1;
        const mov = {
          seq, id: 'M' + String(seq).padStart(4, '0'), type: 'apertura', date, asset_id: asset.id, quantity: qty.toString(), cost: cost.toString(),
          trm: op.trm ? checkTrm(op.trm).toString() : null, fecha_exacta: true, note: String(op.note || 'Posición inicial al crear el activo.').slice(0, 300), ts: this.now().toISOString(), source: 'Registrado en la app',
        };
        s.movements.push(mov);
        this.#audit(s, 'movimiento.crear', 'movimiento', mov.id, mov);
      }
      return asset;
    });
  }

  #vaultFields(v, strict) {
    const out = {};
    const ratePct = v.rate_pct ?? (v.rate != null ? D(String(v.rate)).mul(100).toString() : null);
    if (ratePct != null && ratePct !== '') {
      const r = D(String(ratePct));
      if (r.isNeg() || r.gt(1000)) throw new LedgerError('Tasa inválida.');
      out.rate = r.div(100).toString();
    } else if (strict) out.rate = null;
    if (v.term_days != null && v.term_days !== '') {
      const t = Number(v.term_days);
      if (!Number.isInteger(t) || t < 1 || t > 3650) throw new LedgerError('Plazo inválido (días).');
      out.term_days = t;
    } else if (strict) out.term_days = null;
    if ('auto_renew' in v) out.auto_renew = !!v.auto_renew; else if (strict) out.auto_renew = false;
    for (const k of ['opened_on', 'matures_on']) {
      if (k in v) {
        if (v[k] === '' || v[k] == null) out[k] = null;
        else if (isDate(v[k])) out[k] = v[k];
        else throw new LedgerError('Fecha inválida.');
      } else if (strict) out[k] = null;
    }
    return out;
  }

  async patchAsset(id, patch) {
    const a0 = this.state.assets.find((x) => x.id === id);
    if (!a0) throw new LedgerError('El activo no existe.');
    let verified = null;
    if (a0.kind === 'holding' && patch.quote_mode === 'live') {
      const symbol = String(patch.symbol || a0.quote?.symbol || a0.symbol || '').toUpperCase();
      if (!symbol) throw new LedgerError('Indica el símbolo para el precio automático.');
      try { verified = { symbol, q: await fetchYahoo(symbol, { fetchImpl: this.fetchImpl }) }; }
      catch (e) { throw new LedgerError(`No encontré cotización pública para «${symbol}» (${e.message}).`); }
    }
    return this.#mutate((s) => {
      const a = s.assets.find((x) => x.id === id);
      const before = {}, after = {};
      if ('name' in patch) {
        const n = String(patch.name).trim();
        if (n.length < 2 || n.length > 60) throw new LedgerError('Nombre inválido.');
        if (s.assets.some((x) => x.id !== id && x.name.toLowerCase() === n.toLowerCase())) throw new LedgerError('Ya existe un activo con ese nombre.');
        before.name = a.name; a.name = n; after.name = n;
      }
      if ('notes' in patch) { before.notes = a.notes ?? null; a.notes = String(patch.notes || '').trim().slice(0, 300) || null; after.notes = a.notes; }
      if (a.kind === 'vault' && patch.vault) {
        const f = this.#vaultFields(patch.vault, false);
        before.vault = { ...a.vault }; a.vault = { ...a.vault, ...f }; after.vault = { ...a.vault };
      }
      if (a.kind === 'holding' && patch.quote_mode) {
        before.quote = { ...a.quote };
        if (patch.quote_mode === 'live') {
          a.quote = { mode: 'live', provider: 'yahoo', symbol: verified.symbol, verified: { name: verified.q.name, exchange: verified.q.exchange, checked_at: this.now().toISOString() } };
          a.symbol = a.symbol || verified.symbol;
          s.quotes[id] = { price: verified.q.price, currency: 'USD', kind: 'live', source: `Yahoo Finance · ${verified.q.exchange || 'mercado'}`, as_of: verified.q.as_of, fetched_at: this.now().toISOString(), prev_close: verified.q.prev_close, market_open: verified.q.market_open, instrument_name: verified.q.name, fetch_error: null };
        } else if (patch.quote_mode === 'manual') {
          a.quote = { ...a.quote, mode: 'manual' };
        } else throw new LedgerError('Modo de precio inválido.');
        after.quote = { ...a.quote };
      }
      if ('subtype' in patch) {
        if (a.kind !== 'holding' || !SUBTYPES.includes(patch.subtype)) throw new LedgerError('Tipo de inversión inválido.');
        before.subtype = a.subtype ?? 'stock'; a.subtype = patch.subtype; after.subtype = a.subtype;
      }
      if ('liquidity' in patch) {
        if (!['liquid', 'illiquid'].includes(patch.liquidity) || a.kind === 'debt') throw new LedgerError('Liquidez inválida.');
        before.liquidity = a.liquidity ?? null; a.liquidity = patch.liquidity; after.liquidity = a.liquidity;
      }
      if ('detail' in patch) {
        const key = a.kind === 'debt' ? 'debt' : a.kind === 'holding' ? (a.subtype || 'stock') : null;
        if (!key || !DETAIL_FIELDS[key]) throw new LedgerError('Este activo no tiene datos adicionales.');
        before.detail = a.detail ?? null; a.detail = { ...(a.detail || {}), ...cleanDetail(key, patch.detail) }; after.detail = a.detail;
      }
      if (!Object.keys(after).length) throw new LedgerError('Nada que cambiar.');
      this.#audit(s, 'activo.editar', 'activo', id, { antes: before, despues: after });
      return a;
    }, { check: false });
  }

  setManualPrice(id, { price, note, date }) {
    if (date != null && date !== '' && (!isDate(date) || date > bogotaToday(this.now()))) throw new LedgerError('Fecha de valoración inválida.');
    const p = (() => { try { return D(String(price)); } catch { throw new LedgerError('Precio inválido.'); } })();
    if (!p.gt(0) || p.decimals() > 6) throw new LedgerError('Precio inválido: debe ser mayor que cero (máx. 6 decimales).');
    return this.#mutate((s) => {
      const a = s.assets.find((x) => x.id === id);
      if (!a || a.kind !== 'holding') throw new LedgerError('Solo las inversiones con precio admiten valoración manual.');
      const prev = s.quotes[id] || null;
      const iso = date ? new Date(date + 'T12:00:00-05:00').toISOString() : this.now().toISOString();
      if (a.subtype === 'property') a.detail = { ...(a.detail || {}), valued_on: date || bogotaToday(this.now()) };
      s.quotes[id] = { price: p.toString(), currency: a.currency, kind: 'manual', source: 'Valoración manual', as_of: iso, fetched_at: null, prev_close: null, note: String(note || '').trim().slice(0, 200) || null };
      a.quote = { ...(a.quote || {}), mode: 'manual' };
      s.quote_history.push({ asset_id: id, date: date || bogotaToday(this.now()), price: p.toString(), kind: 'manual', source: 'Valoración manual', as_of: iso });
      this.#audit(s, 'precio.manual', 'activo', id, { antes: prev && { price: prev.price, kind: prev.kind }, despues: p.toString(), nota: s.quotes[id].note });
      return s.quotes[id];
    }, { check: false });
  }

  /** Cambia el nombre visible de una plataforma (p. ej. «Bóvedas» → el nombre real de la plataforma cuando se sabe cuál es). */
  renameAccount(id, label) {
    const l = String(label || '').trim();
    if (l.length < 2 || l.length > 60) throw new LedgerError('Nombre de plataforma inválido.');
    return this.#mutate((s) => {
      const acc = s.accounts.find((x) => x.id === id);
      if (!acc) throw new LedgerError('La plataforma no existe.');
      const before = acc.label; acc.label = l; if (!acc.provider) acc.provider = l;
      this.#audit(s, 'plataforma.renombrar', 'plataforma', id, { antes: before, despues: l });
    }, { check: false });
  }
  /** Retira un activo del patrimonio sin borrar nada: exige que todos sus movimientos estén anulados. Queda en el registro de cambios. */
  archiveAsset(id, reason) {
    const why = String(reason || '').trim();
    if (why.length < 10) throw new LedgerError('Explica por qué se retira el activo (mín. 10 caracteres).');
    return this.#mutate((s) => {
      const a = s.assets.find((x) => x.id === id);
      if (!a) throw new LedgerError('El activo no existe.');
      if (a.archived) throw new LedgerError('El activo ya está retirado.');
      const vivo = s.movements.find((m) => !m.void && [m.asset_id, m.to_asset_id, m.funding, m.destination].includes(id));
      if (vivo) throw new LedgerError(`No se puede retirar: el movimiento ${vivo.id} sigue vigente. Anúlalo primero.`);
      a.include = false; a.archived = { at: this.now().toISOString(), reason: why.slice(0, 300) };
      this.#audit(s, 'activo.retirar', 'activo', id, { motivo: a.archived.reason, nombre: a.name });
    });
  }
  setCopCost(enabled) {
    return this.#mutate((s) => { s.settings.cop_cost = !!enabled; }, { backup: false, check: false });
  }
  setDisplayCurrency(cur) {
    if (!['COP', 'USD'].includes(cur)) throw new LedgerError('Moneda inválida.');
    return this.#mutate((s) => { s.settings.display_currency = cur; }, { backup: false, check: false });
  }

  // ---------- mercado ----------
  async refresh({ quotes = true, fx = true, spot = quotes } = {}) {
    // Las llamadas de red se hacen sobre una copia y se publican juntas (sin bloquear lecturas).
    const draft = clone(this.state);
    const res = {};
    const o = { fetchImpl: this.fetchImpl, now: this.now() };
    await Promise.all([ // en paralelo: cada fuente escribe campos distintos del borrador y ninguna espera a las otras
      fx && refreshFx(draft, o).then((r) => { res.fx = r; }),
      spot && refreshSpotFx(draft, o).then((r) => { res.spot = r; }),
      quotes && refreshQuotes(draft, o).then((r) => { res.quotes = r; }),
    ]);
    // Fusiona sobre el estado actual por si hubo mutaciones del usuario mientras tanto.
    const cur = clone(this.state);
    if (fx) { cur.fx.usd_cop = draft.fx.usd_cop; cur.fx.history = draft.fx.history; }
    if (spot && draft.fx.usd_cop_live) cur.fx.usd_cop_live = draft.fx.usd_cop_live;
    if (quotes) {
      for (const id of Object.keys(draft.quotes)) if (cur.assets.some((a) => a.id === id) && cur.assets.find((a) => a.id === id).quote?.mode === 'live') cur.quotes[id] = draft.quotes[id];
      for (const a of draft.assets) { const t = cur.assets.find((x) => x.id === a.id); if (t && a.quote?.verified && t.quote && !t.quote.verified) t.quote.verified = a.quote.verified; }
      cur.quote_history = draft.quote_history.length >= cur.quote_history.length ? draft.quote_history : cur.quote_history;
    }
    this.#snapshot(cur);
    this.#commit(cur, { backup: false, kind: 'market' });
    this.lastRefresh = { at: this.now().toISOString(), ...res };
    return this.lastRefresh;
  }
}
