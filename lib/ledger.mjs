// Libro de movimientos: reproduce el historial (replay) y calcula posiciones, costos y valoración.
// Toda la aritmética es decimal exacta (lib/decimal.mjs). Este archivo no hace E/S.
import { Dec, D, ZERO_DEC as Z } from './decimal.mjs';

export class LedgerError extends Error {}
export const LIVE_FX_MAX_AGE_MS = 15 * 60_000;

export const MOVEMENT_TYPES = ['ingreso', 'retiro', 'rendimiento', 'traslado', 'compra', 'venta', 'apertura'];
export const MONEY_KINDS = new Set(['cash', 'vault', 'debt']);
/** Tipos de activo con precio (kind 'holding'): acción, fondo, bono/TES, inmueble u otro. El tipo por omisión es 'stock'. */
export const SUBTYPES = ['stock', 'crypto', 'fund', 'bond', 'property', 'other'];
export const subtypeOf = (a) => a.subtype || 'stock';
/** Liquidez: los inmuebles no son líquidos por omisión; el resto sí. Se puede cambiar por activo. */
export const liquidityOf = (a) => a.liquidity || (a.kind === 'holding' && subtypeOf(a) === 'property' ? 'illiquid' : 'liquid');
const CURRENCIES = new Set(['COP', 'USD', 'USDC']);
const isUsd = (c) => c === 'USD' || c === 'USDC';

// ---------- fechas (America/Bogota, sin horario de verano) ----------
export function bogotaToday(now = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}
export const isDate = (s) => typeof s === 'string' && s >= '2000-01-01' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
export function addDays(s, n) {
  const d = new Date(s + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function diffDays(a, b) { // b - a en días
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

// ---------- conversión de monedas ----------
function usdcRate(state) { return D(state?.fx?.usdc_usd?.rate ?? '1'); }
function rateToUsd(cur, usdc) { return cur === 'USDC' ? usdc : D(1); }

export function conv(amount, from, to, trm, usdc) {
  if (from === to) return amount;
  if (isUsd(from) && isUsd(to)) return amount.mul(rateToUsd(from, usdc)).div(rateToUsd(to, usdc));
  if (isUsd(from) && to === 'COP') {
    if (!trm) throw new LedgerError('Falta la TRM para convertir entre USD y COP.');
    return amount.mul(rateToUsd(from, usdc)).mul(trm);
  }
  if (from === 'COP' && isUsd(to)) {
    if (!trm) throw new LedgerError('Falta la TRM para convertir entre COP y USD.');
    return amount.div(trm).div(rateToUsd(to, usdc));
  }
  throw new LedgerError(`Moneda no soportada: ${from} → ${to}`);
}
const roundUnits = (x, cur) => D(x.toFixed(cur === 'COP' ? 2 : 6));

// ---------- reproducción del historial ----------
const cmpMov = (a, b) =>
  a.date < b.date ? -1 : a.date > b.date ? 1 : (a.type === 'apertura' ? 0 : 1) - (b.type === 'apertura' ? 0 : 1) || a.seq - b.seq;

function newPos() {
  return { units: Z, cost: Z, cost_cop: Z, cop_complete: true, realized: Z, movements: 0 };
}

function inflow(s, a, units, cost, trm, copOverride) {
  s.units = s.units.add(units);
  s.cost = s.cost.add(cost);
  s.movements++;
  if (cost.isZero()) return;
  if (copOverride !== undefined) {
    if (copOverride === null) s.cop_complete = false; else s.cost_cop = s.cost_cop.add(copOverride);
  } else if (a.currency === 'COP') s.cost_cop = s.cost_cop.add(cost);
  else if (trm) s.cost_cop = s.cost_cop.add(cost.mul(trm));
  else s.cop_complete = false;
}

/** Saca `units` de la posición con costo promedio. Devuelve costo y costo-COP retirados. */
function outflow(s, a, units) {
  if (units.gt(s.units)) throw new LedgerError(`Saldo insuficiente en «${a.name}».`);
  let costOut, copOut;
  if (units.eq(s.units)) { costOut = s.cost; copOut = s.cost_cop; }
  else {
    costOut = s.cost.mul(units).div(s.units);
    copOut = s.cost_cop.mul(units).div(s.units);
  }
  s.units = s.units.sub(units);
  s.cost = s.cost.sub(costOut);
  s.cost_cop = s.cost_cop.sub(copOut);
  s.movements++;
  return { costOut, copOut, copKnown: s.cop_complete };
}

function money(assets, id, role) {
  const a = assets.get(id);
  if (!a) throw new LedgerError(`${role}: el activo no existe.`);
  if (a.include === false) throw new LedgerError(`«${a.name}» no cuenta en tu patrimonio (fondos de terceros).`);
  if (!MONEY_KINDS.has(a.kind)) throw new LedgerError(`«${a.name}» no es efectivo, bóveda ni deuda.`);
  return a;
}
function holding(assets, id) {
  const a = assets.get(id);
  if (!a) throw new LedgerError('El activo no existe.');
  if (a.include === false) throw new LedgerError(`«${a.name}» no cuenta en tu patrimonio.`);
  if (a.kind !== 'holding') throw new LedgerError(`«${a.name}» no es una acción o inversión con precio.`);
  return a;
}
const optD = (v) => (v === null || v === undefined || v === '' ? null : D(v));

function applyMovement(m, assets, st, usdc) {
  const trm = optD(m.trm);
  switch (m.type) {
    case 'apertura': {
      const a = assets.get(m.asset_id);
      if (!a) throw new LedgerError('Apertura: el activo no existe.');
      const units = D(m.quantity);
      const cost = D(m.cost ?? m.quantity);
      inflow(st.get(a.id), a, units, cost, trm);
      return;
    }
    case 'ingreso': {
      const a = money(assets, m.asset_id, 'Destino');
      const units = roundUnits(conv(D(m.amount), m.currency, a.currency, trm, usdc), a.currency);
      // Si el dinero entró en pesos, el costo histórico en COP es exactamente lo recibido.
      const cop = a.currency !== 'COP' && m.currency === 'COP' ? D(m.amount) : undefined;
      inflow(st.get(a.id), a, units, units, trm, cop);
      return;
    }
    case 'retiro': {
      const a = money(assets, m.asset_id, 'Origen');
      const units = roundUnits(conv(D(m.amount), m.currency, a.currency, trm, usdc), a.currency);
      const s = st.get(a.id);
      const o = outflow(s, a, units);
      s.realized = s.realized.add(units.sub(o.costOut)); // rendimiento retirado queda como ganancia realizada
      return;
    }
    case 'rendimiento': {
      const a = money(assets, m.asset_id, 'Activo');
      const units = roundUnits(conv(D(m.amount), m.currency, a.currency, trm, usdc), a.currency);
      inflow(st.get(a.id), a, units, Z, trm); // sin costo: es ganancia
      return;
    }
    case 'traslado': {
      const from = money(assets, m.asset_id, 'Origen');
      const to = money(assets, m.to_asset_id, 'Destino');
      if (from.id === to.id) throw new LedgerError('Origen y destino son el mismo activo.');
      if (from.kind === 'debt') throw new LedgerError('Una deuda no puede ser el origen de un traslado.');
      const amt = D(m.amount);
      const uOut = roundUnits(conv(amt, m.currency, from.currency, trm, usdc), from.currency);
      const uIn = roundUnits(conv(amt, m.currency, to.currency, trm, usdc), to.currency);
      const sf = st.get(from.id);
      const o = outflow(sf, from, uOut);
      sf.realized = sf.realized.add(uOut.sub(o.costOut));
      if (to.kind === 'debt') { // pago de deuda: sale del origen y reduce el saldo adeudado
        const sd = st.get(to.id);
        outflow(sd, to, uIn);
        return;
      }
      const sameFamily = (isUsd(from.currency) && isUsd(to.currency)) || (from.currency === 'COP' && to.currency === 'COP');
      let copIn = !trm && sameFamily ? (o.copKnown ? o.copOut : null) : undefined;
      if (m.currency === 'COP' && to.currency !== 'COP') copIn = amt;
      inflow(st.get(to.id), to, uIn, uIn, trm, copIn);
      return;
    }
    case 'compra': {
      const a = holding(assets, m.asset_id);
      const qty = D(m.quantity);
      const cost = D(qty.mul(D(m.price)).add(D(m.fee ?? 0)).toFixed(6));
      let copIn; // costo en pesos que hereda la compra cuando se paga con dinero cuyo costo en COP ya se conoce (p. ej. una bóveda comprada a una TRM documentada)
      if (m.funding && m.funding !== 'externo') {
        const f = money(assets, m.funding, 'Pagado con');
        const fu = roundUnits(conv(cost, a.currency, f.currency, trm, usdc), f.currency);
        const sf = st.get(f.id);
        const o = outflow(sf, f, fu);
        sf.realized = sf.realized.add(fu.sub(o.costOut));
        if (!trm && isUsd(a.currency) && isUsd(f.currency) && o.copKnown) copIn = o.copOut;
      }
      inflow(st.get(a.id), a, qty, cost, trm, copIn);
      return;
    }
    case 'venta': {
      const a = holding(assets, m.asset_id);
      const qty = D(m.quantity);
      const proceeds = D(qty.mul(D(m.price)).sub(D(m.fee ?? 0)).toFixed(6));
      if (proceeds.isNeg()) throw new LedgerError('La comisión supera el valor de la venta.');
      let dest = null, destUnits = null;
      if (m.destination && m.destination !== 'externo') {
        dest = money(assets, m.destination, 'Destino');
        destUnits = roundUnits(conv(proceeds, a.currency, dest.currency, trm, usdc), dest.currency);
      }
      const s = st.get(a.id);
      const o = outflow(s, a, qty);
      s.realized = s.realized.add(proceeds.sub(o.costOut));
      if (dest) inflow(st.get(dest.id), dest, destUnits, destUnits, trm);
      return;
    }
    default:
      throw new LedgerError(`Tipo de movimiento desconocido: ${m.type}`);
  }
}

export function replay(state) {
  const assets = new Map(state.assets.map((a) => [a.id, a]));
  const st = new Map(state.assets.map((a) => [a.id, newPos()]));
  const errors = [];
  const usdc = usdcRate(state);
  const list = state.movements.filter((m) => !m.void).slice().sort(cmpMov);
  for (const m of list) {
    try { applyMovement(m, assets, st, usdc); }
    catch (e) {
      if (e instanceof LedgerError || e instanceof RangeError) errors.push({ id: m.id, message: e.message });
      else throw e;
    }
  }
  return { st, errors };
}

// ---------- vencimiento de bóvedas ----------
export function vaultMaturity(v, today) {
  if (!v) return null;
  const term = Number(v.term_days) || 0;
  let m = v.matures_on || (v.opened_on && term ? addDays(v.opened_on, term) : null);
  if (!m) return null;
  let cycles = 0;
  if (m < today && v.auto_renew && term > 0) {
    while (m < today) { m = addDays(m, term); cycles++; }
  }
  return { date: m, days_left: diffDays(today, m), renewals_applied: cycles, overdue: m < today };
}

/** Recompensa esperada al terminar el plazo: capital × ((1 + tasa E.A.)^(plazo/365) − 1), truncada a centavos como hacen las plataformas
 *  (300 USDc, 8,5 % E.A., 90 días → 6,09). Es una estimación: no se suma al patrimonio. Devuelve Dec o null. */
export function vaultReward(v, units) {
  const rate = v?.rate != null && v.rate !== '' ? Number(v.rate) : NaN;
  const term = Number(v?.term_days);
  const cap = Number(units?.toString?.() ?? units);
  if (!Number.isFinite(rate) || rate < 0 || !(term > 0) || !(cap > 0)) return null;
  const r = Math.floor(cap * (Math.pow(1 + rate, term / 365) - 1) * 100 + 1e-9) / 100;
  return D(r.toFixed(2));
}

// ---------- vista calculada ----------
function quoteOf(state, a) { return state.quotes?.[a.id] || null; }

export function computeView(state, { today, now = new Date() } = {}) {
  today = today || bogotaToday(now);
  const { st, errors } = replay(state);
  // Tasa de valoración: dólar en vivo (mercado) si es reciente; si no, la TRM oficial vigente.
  // Los costos históricos NUNCA usan esta tasa: usan la TRM guardada en cada movimiento.
  const official = D(state.fx.usd_cop.rate);
  const live = state.fx.usd_cop_live;
  const liveOk = !!(live?.rate && live.fetched_at && now.getTime() - Date.parse(live.fetched_at) < LIVE_FX_MAX_AGE_MS);
  const trm = liveOk ? D(live.rate) : official;
  const usdc = usdcRate(state);
  const toUsd = (n, cur) => (cur === 'COP' ? n.div(trm) : n.mul(rateToUsd(cur, usdc)));
  const toCop = (n, cur) => (cur === 'COP' ? n : n.mul(rateToUsd(cur, usdc)).mul(trm));

  const accounts = new Map(state.accounts.map((x) => [x.id, x]));
  const assets = [];
  const excluded = [];
  const archived = []; // activos retirados (no eran suyos o se cerraron): no cuentan, solo se conservan para el historial
  for (const a of state.assets) {
    if (a.archived) { archived.push({ id: a.id, name: a.name, kind: a.kind, currency: a.currency, account: accounts.get(a.account_id)?.label ?? a.account_id, notes: a.archived.reason ?? null }); continue; }
    if (a.include === false) { excluded.push({ ...a, ref_balance: a.ref_balance ?? null }); continue; }
    const s = st.get(a.id);
    const q = a.kind === 'holding' ? quoteOf(state, a) : null;
    let price = null, value = null, valued = true;
    if (a.kind === 'holding') {
      if (q && q.price != null) {
        price = D(q.price);
        const sameQty = q.qty_at_report != null && s.units.eq(D(q.qty_at_report));
        value = q.value_reported != null && sameQty ? D(q.value_reported) : s.units.mul(price);
      } else if (s.units.isZero()) { value = Z; }
      else { valued = false; }
    } else if (a.kind === 'debt') { price = D(1); value = Z.sub(s.units); }
    else { price = D(1); value = s.units; }

    const view = {
      id: a.id, name: a.name, kind: a.kind, currency: a.currency, symbol: a.symbol ?? null,
      account_id: a.account_id, account: accounts.get(a.account_id)?.label ?? a.account_id,
      notes: a.notes ?? null, source: a.source ?? null,
      subtype: a.kind === 'holding' ? subtypeOf(a) : null, detail: a.detail ?? null, liquidity: a.kind === 'debt' ? null : liquidityOf(a),
      units: s.units.toString(),
      avg_cost: s.units.isZero() ? null : s.cost.div(s.units).toString(),
      cost_native: s.cost.toString(),
      realized_native: s.realized.toString(),
      realized_usd: toUsd(s.realized, a.currency).toString(),
      valued,
      price: price ? price.toString() : null,
      quote: a.kind === 'holding' ? { ...(q || {}), mode: a.quote?.mode ?? 'manual', symbol: a.quote?.symbol ?? null, provider: a.quote?.provider ?? null, verified: a.quote?.verified ?? null } : null,
      cost_usd: toUsd(s.cost, a.currency).toString(),
      cost_cop_hist: s.cop_complete ? s.cost_cop.toString() : null,
      cop_hist_complete: s.cop_complete,
      movement_count: s.movements,
      closed: (a.kind === 'vault' || a.kind === 'cash') && s.units.isZero(),   // bóveda o cuenta ya vaciada: no se muestra
    };
    if (valued) {
      const vUsd = toUsd(value, a.currency);
      const gain = value.sub(s.cost);
      view.value_native = value.toString();
      view.value_usd = vUsd.toString();
      view.value_cop = toCop(value, a.currency).toString();
      view.unrealized_native = gain.toString();
      view.unrealized_usd = toUsd(gain, a.currency).toString();
      view.unrealized_pct = s.cost.isZero() ? null : gain.div(s.cost).toString();
      view.unrealized_cop_real = s.cop_complete ? toCop(value, a.currency).sub(s.cost_cop).toString() : null;
      if (a.kind === 'debt') { // una deuda resta del patrimonio; no tiene costo ni ganancia
        view.cost_native = '0'; view.cost_usd = '0'; view.cost_cop_hist = '0'; view.cop_hist_complete = true;
        view.realized_native = '0'; view.realized_usd = '0';
        view.unrealized_native = '0'; view.unrealized_usd = '0'; view.unrealized_pct = null; view.unrealized_cop_real = null;
      }
    } else {
      view.value_native = view.value_usd = view.value_cop = view.unrealized_native = view.unrealized_usd = view.unrealized_pct = view.unrealized_cop_real = null;
    }
    if (a.kind === 'vault') {
      const maturity = vaultMaturity(a.vault, today);
      const rw = maturity?.overdue && !a.vault?.auto_renew ? null : vaultReward(a.vault, s.units);
      view.vault = { ...a.vault, maturity, reward_expected: rw ? rw.toString() : null };
    }
    if (a.kind === 'holding' && q && q.kind === 'live' && q.prev_close != null && valued) {
      const d = s.units.mul(D(q.price).sub(D(q.prev_close)));
      view.day_change_native = d.toString();
      view.day_change_usd = toUsd(d, a.currency).toString();
    }
    assets.push(view);
  }

  // ---- totales ----
  const sumOf = (key) => assets.reduce((acc, x) => (x[key] != null ? acc.add(D(x[key])) : acc), Z);
  const valueUsd = sumOf('value_usd');
  const costUsd = sumOf('cost_usd');
  const costValued = assets.filter((x) => x.valued).reduce((acc, x) => acc.add(D(x.cost_usd)), Z);
  const unrealUsd = sumOf('unrealized_usd');
  const realUsd = sumOf('realized_usd');
  const gainUsd = unrealUsd.add(realUsd);
  const dayUsd = sumOf('day_change_usd');
  const missing = assets.filter((x) => !x.valued).map((x) => x.id);
  const copComplete = assets.every((x) => x.cop_hist_complete);
  const costCop = copComplete ? assets.reduce((acc, x) => acc.add(D(x.cost_cop_hist)), Z) : null;
  const valueCop = valueUsd.mul(trm);
  const debtList = assets.filter((x) => x.kind === 'debt');
  const debtsUsd = debtList.reduce((acc, x) => acc.sub(D(x.value_usd)), Z);   // positivo: lo que se debe
  const assetsUsd = valueUsd.add(debtsUsd);                                     // activos sin restar deudas
  const liqOf = (l) => assets.filter((x) => x.kind !== 'debt' && x.valued && x.liquidity === l).reduce((acc, x) => acc.add(D(x.value_usd)), Z);
  const liquidUsd = liqOf('liquid'), illiquidUsd = liqOf('illiquid');
  const dayBase = valueUsd.sub(dayUsd);
  const totals = {
    value_usd: valueUsd.toString(),
    value_cop: valueCop.toString(),
    cost_usd: costUsd.toString(),
    cost_cop_hist: costCop ? costCop.toString() : null,
    cop_hist_complete: copComplete,
    unrealized_usd: unrealUsd.toString(),
    realized_usd: realUsd.toString(),
    gain_usd: gainUsd.toString(),
    gain_pct: costValued.isZero() ? null : gainUsd.div(costValued).toString(),
    gain_cop_equiv: gainUsd.mul(trm).toString(),
    gain_cop_real: costCop ? assetsUsd.mul(trm).sub(costCop).add(realUsd.mul(trm)).toString() : null,
    assets_usd: assetsUsd.toString(), debts_usd: debtsUsd.toString(), has_debts: debtList.length > 0,
    liquid_usd: liquidUsd.toString(), illiquid_usd: illiquidUsd.toString(),
    liquid_pct: assetsUsd.isZero() ? null : liquidUsd.div(assetsUsd).toString(),
    day_change_usd: dayUsd.toString(),
    day_change_pct: dayBase.isZero() || dayUsd.isZero() ? null : dayUsd.div(dayBase).toString(),
    incomplete: missing.length > 0,
    missing_prices: missing,
  };

  // ---- distribución ----
  const groups = new Map();
  const GROUP = { crypto: ['sub:crypto', 'Criptoactivos'], fund: ['sub:fund', 'Fondos'], bond: ['sub:bond', 'Renta fija'], property: ['sub:property', 'Inmuebles'], other: ['sub:other', 'Otros activos'] };
  for (const x of assets) {
    if (!x.valued || x.kind === 'debt' || D(x.value_usd).isZero()) continue;
    const grp = x.kind === 'holding' ? GROUP[x.subtype] : null;
    const key = grp ? grp[0] : x.kind === 'holding' ? x.id : x.kind;
    const label = grp ? grp[1] : x.kind === 'holding' ? x.name : x.kind === 'vault' ? 'Bóvedas' : 'Efectivo y saldos';
    const g = groups.get(key) || { key, label, kind: x.kind, value_usd: Z, count: 0 };
    g.value_usd = g.value_usd.add(D(x.value_usd)); g.count++;
    groups.set(key, g);
  }
  const pct = (v) => (assetsUsd.isZero() ? '0' : v.div(assetsUsd).toString());
  const allocation = [...groups.values()].sort((a, b) => b.value_usd.cmp(a.value_usd))
    .map((g) => ({ key: g.key, label: g.label, kind: g.kind, count: g.count, value_usd: g.value_usd.toString(), value_cop: g.value_usd.mul(trm).toString(), pct: pct(g.value_usd) }));

  const plat = new Map();
  for (const x of assets) {
    if (!x.valued || x.kind === 'debt' || D(x.value_usd).isZero()) continue;
    const p = plat.get(x.account_id) || { id: x.account_id, label: x.account, value_usd: Z };
    p.value_usd = p.value_usd.add(D(x.value_usd));
    plat.set(x.account_id, p);
  }
  const platforms = [...plat.values()].sort((a, b) => b.value_usd.cmp(a.value_usd))
    .map((p) => ({ id: p.id, label: p.label, value_usd: p.value_usd.toString(), value_cop: p.value_usd.mul(trm).toString(), pct: pct(p.value_usd) }));

  // ---- vencimientos ----
  const vaults = assets.filter((x) => x.kind === 'vault' && !D(x.units).isZero());
  const dated = vaults.filter((v) => v.vault?.maturity).map((v) => ({
    id: v.id, name: v.name, units: v.units, currency: v.currency,
    matures_on: v.vault.maturity.date, days_left: v.vault.maturity.days_left, overdue: v.vault.maturity.overdue,
    auto_renew: !!v.vault.auto_renew,
    reward: v.vault.reward_expected,
    reward_usd: v.vault.reward_expected != null ? toUsd(D(v.vault.reward_expected), v.currency).toString() : null,
    reward_cop: v.vault.reward_expected != null ? toCop(D(v.vault.reward_expected), v.currency).toString() : null,
  })).sort((a, b) => a.days_left - b.days_left);
  const bonds = assets.filter((x) => x.kind === 'holding' && x.subtype === 'bond' && x.detail?.matures_on && !D(x.units).isZero()).map((x) => {
    const d = vaultMaturity({ matures_on: x.detail.matures_on, auto_renew: false }, today);
    return { id: x.id, name: x.name, units: x.value_native ?? x.units, currency: x.currency, matures_on: d.date, days_left: d.days_left, overdue: d.overdue, auto_renew: false, kind: 'bond', reward: null, reward_usd: null, reward_cop: null };
  });
  const undatedVaults = vaults.length - dated.length;
  dated.push(...bonds); dated.sort((a, b) => a.days_left - b.days_left);
  const rewarded = vaults.filter((v) => v.vault?.reward_expected != null);
  const rewards = {
    count: rewarded.length, vault_count: vaults.length,
    usd: rewarded.reduce((acc, v) => acc.add(toUsd(D(v.vault.reward_expected), v.currency)), Z).toString(),
    cop: rewarded.reduce((acc, v) => acc.add(toCop(D(v.vault.reward_expected), v.currency)), Z).toString(),
  };
  const maturities = { upcoming: dated, undated: undatedVaults, vault_count: vaults.length, rewards };

  return {
    today, assets, excluded, archived, totals, allocation, platforms, maturities,
    ledger_errors: errors,
    fx: { ...state.fx, usd_cop_rate: trm.toString(), valuation: { rate: trm.toString(), source: liveOk ? 'live' : 'official', as_of: liveOk ? live.as_of : (state.fx.usd_cop.fetched_at ?? null), official_rate: official.toString() } },
  };
}

// ---------- validación de entradas ----------
/** La TRM (COP por USD) debe ser plausible: un error de tecleo no puede mover el patrimonio. */
export function checkTrm(v, name = 'TRM') {
  const d = reqDec(v, name, { dp: 4 });
  if (d.lt(500) || d.gt(20000)) throw new LedgerError(`${name}: ${d.toString()} no es plausible (se espera entre 500 y 20.000 COP por USD). Escribe, por ejemplo, 3498,46.`);
  return d;
}

/** ¿El movimiento convierte entre COP y USD (y por tanto su saldo depende de la TRM)? */
export function convertsCurrency(m, assets) {
  const fam = (c) => (c === 'COP' ? 'COP' : 'USD');
  const a = assets.get(m.asset_id);
  if (!a) return false;
  switch (m.type) {
    case 'ingreso': case 'retiro': case 'rendimiento': return fam(m.currency) !== fam(a.currency);
    case 'traslado': { const b = assets.get(m.to_asset_id); return fam(m.currency) !== fam(a.currency) || (b && fam(m.currency) !== fam(b.currency)); }
    case 'compra': case 'venta': { const o = assets.get(m.type === 'compra' ? m.funding : m.destination); return !!o && fam(o.currency) !== fam(a.currency); }
    default: return false;
  }
}

function reqDec(v, name, { dp = 6, positive = true, allowZero = false } = {}) {
  let d;
  try { d = D(typeof v === 'number' ? String(v) : v); } catch { throw new LedgerError(`${name}: número inválido.`); }
  if (positive && !allowZero && !d.gt(0)) throw new LedgerError(`${name}: debe ser mayor que cero.`);
  if (allowZero && d.isNeg()) throw new LedgerError(`${name}: no puede ser negativo.`);
  if (d.decimals() > dp) throw new LedgerError(`${name}: máximo ${dp} decimales.`);
  if (d.gt(D('1000000000000'))) throw new LedgerError(`${name}: valor fuera de rango.`);
  return d;
}

/** Valida y normaliza un movimiento nuevo. No lo agrega: eso lo hace addMovement. */
export function normalizeMovement(input, state, { today = bogotaToday() } = {}) {
  const t = input.type;
  if (!MOVEMENT_TYPES.includes(t) || t === 'apertura') throw new LedgerError('Tipo de movimiento inválido.');
  const date = input.date || today;
  if (!isDate(date)) throw new LedgerError('Fecha inválida.');
  if (date > addDays(today, 1)) throw new LedgerError('La fecha no puede estar en el futuro.');
  const assets = new Map(state.assets.map((a) => [a.id, a]));
  const m = { type: t, date, asset_id: String(input.asset_id || '') };
  if (!assets.has(m.asset_id)) throw new LedgerError('Elige un activo.');
  const a = assets.get(m.asset_id);
  if (a.include === false) throw new LedgerError(`«${a.name}» no cuenta en tu patrimonio (fondos de terceros).`);

  if (input.trm != null && input.trm !== '') m.trm = checkTrm(input.trm).toString(); else m.trm = null;
  if (input.currency != null && input.currency !== '' && !CURRENCIES.has(input.currency)) throw new LedgerError('Moneda inválida (use COP o USD).');

  const note = (input.note ?? '').toString().trim();
  if (note.length > 300) throw new LedgerError('La nota es demasiado larga (máx. 300).');
  m.note = note || null;

  if (['ingreso', 'retiro', 'rendimiento', 'traslado'].includes(t)) {
    if (!MONEY_KINDS.has(a.kind)) throw new LedgerError(`«${a.name}» no admite este movimiento: use compra o venta.`);
    if (a.kind === 'debt' && t === 'rendimiento') throw new LedgerError(`«${a.name}» es una deuda: registra un pago (retiro) o un aumento (ingreso).`);
    m.amount = reqDec(input.amount, 'Monto', { dp: 6 }).toString();
    m.currency = CURRENCIES.has(input.currency) ? input.currency : a.currency;
    if (t === 'traslado') {
      m.to_asset_id = String(input.to_asset_id || '');
      if (!assets.has(m.to_asset_id)) throw new LedgerError('Elige el activo de destino.');
      if (assets.get(m.to_asset_id).include === false) throw new LedgerError('El destino no cuenta en tu patrimonio.');
    }
  } else {
    if (a.kind !== 'holding') throw new LedgerError(`«${a.name}» no es una acción o inversión: use ingreso o retiro.`);
    m.quantity = reqDec(input.quantity, 'Cantidad', { dp: 9 }).toString();
    m.price = reqDec(input.price, 'Precio', { dp: 6 }).toString();
    m.fee = input.fee === '' || input.fee == null ? '0' : reqDec(input.fee, 'Comisión', { dp: 6, allowZero: true }).toString();
    const key = t === 'compra' ? 'funding' : 'destination';
    m[key] = input[key] && input[key] !== 'externo' ? String(input[key]) : 'externo';
    if (m[key] !== 'externo' && !assets.has(m[key])) throw new LedgerError('El activo elegido no existe.');
  }
  return m;
}

/** Efecto de un movimiento candidato sobre cada activo (para la vista previa). */
export function previewMovement(state, m) {
  const before = replay(state);
  const nextSeq = Math.max(0, ...state.movements.map((x) => x.seq || 0)) + 1;
  const cand = { ...m, id: 'PREVIEW', seq: nextSeq };
  const after = replay({ ...state, movements: [...state.movements, cand] });
  if (after.errors.length > before.errors.length) {
    const e = after.errors.find((x) => x.id === 'PREVIEW') || after.errors[after.errors.length - 1];
    throw new LedgerError(e.message);
  }
  const effects = [];
  for (const a of state.assets) {
    const b = before.st.get(a.id), c = after.st.get(a.id);
    if (!b.units.eq(c.units) || !b.cost.eq(c.cost)) {
      effects.push({ asset_id: a.id, name: a.name, currency: a.currency, kind: a.kind, units_before: b.units.toString(), units_after: c.units.toString(), delta: c.units.sub(b.units).toString() });
    }
  }
  return effects;
}
