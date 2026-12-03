// Fuentes de mercado. Nunca se inventa un precio: si una fuente falla, se conserva el último dato
// conocido con su fecha y el error queda a la vista.
import { D } from './decimal.mjs';
import { bogotaToday } from './ledger.mjs';

const UA = 'Mozilla/5.0 (compatible; patrimonio-personal/1.0)';

async function getJson(url, { fetchImpl = fetch, timeoutMs = 9000, headers = {} } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  t.unref?.();
  try {
    const r = await fetchImpl(url, { signal: ctrl.signal, headers: { 'User-Agent': UA, Accept: 'application/json', ...headers } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// ---------- Yahoo Finance (cotización de acciones con mercado público) ----------
export function parseYahoo(json, symbol, nowSec = Math.floor(Date.now() / 1000)) {
  const res = json?.chart?.result?.[0];
  const meta = res?.meta;
  if (!meta) throw new Error(json?.chart?.error?.description || 'Respuesta sin datos');
  if (String(meta.symbol).toUpperCase() !== symbol.toUpperCase()) throw new Error(`Símbolo distinto: ${meta.symbol}`);
  if (meta.currency !== 'USD') throw new Error(`Moneda inesperada: ${meta.currency}`);
  const price = Number(meta.regularMarketPrice);
  if (!Number.isFinite(price) || price <= 0) throw new Error('Precio inválido');
  const prev = Number(meta.chartPreviousClose ?? meta.previousClose);
  const reg = meta.currentTradingPeriod?.regular;
  // Las criptomonedas cotizan 24/7: el mercado siempre está abierto.
  const open = String(meta.instrumentType || '').toUpperCase() === 'CRYPTOCURRENCY' ? true : reg ? nowSec >= reg.start && nowSec < reg.end : null;
  return {
    price: D(price.toString()).toString(),
    prev_close: Number.isFinite(prev) && prev > 0 ? D(prev.toString()).toString() : null,
    currency: 'USD',
    as_of: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null,
    market_open: open,
    name: meta.longName || meta.shortName || null,
    exchange: meta.fullExchangeName || meta.exchangeName || null,
  };
}

export async function fetchYahoo(symbol, opts = {}) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`;
  const json = await getJson(url, opts);
  return parseYahoo(json, symbol);
}

// Rangos del historial de precios (Yahoo Finance): clave → [range, interval]
export const HISTORY_RANGES = { '1D': ['1d', '5m'], '1S': ['5d', '30m'], '1M': ['1mo', '1d'], '3M': ['3mo', '1d'], '6M': ['6mo', '1d'], '1A': ['1y', '1d'], 'TODO': ['max', '1wk'] };

export function parseYahooHistory(json, symbol) {
  const res = json?.chart?.result?.[0];
  if (!res?.meta) throw new Error(json?.chart?.error?.description || 'Respuesta sin datos');
  if (String(res.meta.symbol).toUpperCase() !== symbol.toUpperCase()) throw new Error(`Símbolo distinto: ${res.meta.symbol}`);
  const ts = res.timestamp || [];
  const close = res.indicators?.quote?.[0]?.close || [];
  const points = [];
  for (let i = 0; i < ts.length; i++) {
    const c = Number(close[i]);
    if (close[i] != null && Number.isFinite(c) && c > 0) points.push([ts[i] * 1000, Math.round(c * 10000) / 10000]);
  }
  if (!points.length) throw new Error('Sin puntos de precio');
  return { symbol: res.meta.symbol, currency: res.meta.currency, points, first_trade: res.meta.firstTradeDate ? res.meta.firstTradeDate * 1000 : null, as_of: res.meta.regularMarketTime ? res.meta.regularMarketTime * 1000 : null };
}

export async function fetchHistory(symbol, range = '3M', opts = {}) {
  const r = HISTORY_RANGES[range];
  if (!r) throw new Error('Rango inválido');
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${r[0]}&interval=${r[1]}`;
  const out = parseYahooHistory(await getJson(url, opts), symbol);
  return { ...out, range, source: 'Yahoo Finance', fetched_at: new Date().toISOString() };
}

// ---------- TRM oficial (datos.gov.co, serie de la Superintendencia Financiera) ----------
export function parseTrm(rows, today = bogotaToday()) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('Sin datos de TRM');
  const ok = rows
    .map((r) => ({ rate: r.valor, from: String(r.vigenciadesde || '').slice(0, 10), to: String(r.vigenciahasta || '').slice(0, 10) }))
    .filter((r) => /^\d+(\.\d+)?$/.test(r.rate) && /^\d{4}-\d{2}-\d{2}$/.test(r.from) && Number(r.rate) > 0)
    .sort((a, b) => (a.from < b.from ? 1 : -1));
  if (!ok.length) throw new Error('TRM inválida');
  const vigente = ok.find((r) => r.from <= today) || ok[0];
  return { rate: D(vigente.rate).toString(), vigente_desde: vigente.from, vigente_hasta: vigente.to, kind: 'TRM' };
}

export async function fetchTrm(opts = {}) {
  const url = 'https://www.datos.gov.co/resource/32sa-8pi3.json?$limit=5&$order=vigenciadesde%20DESC';
  return parseTrm(await getJson(url, opts));
}

export function parseErApi(json) {
  const r = Number(json?.rates?.COP);
  if (json?.result !== 'success' || !Number.isFinite(r) || r <= 0) throw new Error('Tasa de referencia inválida');
  const t = json.time_last_update_unix ? new Date(json.time_last_update_unix * 1000).toISOString().slice(0, 10) : bogotaToday();
  return { rate: D(r.toFixed(4)).toString(), vigente_desde: t, vigente_hasta: null, kind: 'referencia' };
}
export async function fetchErApi(opts = {}) {
  return parseErApi(await getJson('https://open.er-api.com/v6/latest/USD', opts));
}

// ---------- Dólar en vivo (mercado, Yahoo Finance COP=X) ----------
export function parseSpotFx(json, nowSec = Math.floor(Date.now() / 1000)) {
  const meta = json?.chart?.result?.[0]?.meta;
  if (!meta) throw new Error(json?.chart?.error?.description || 'Respuesta sin datos');
  if (meta.symbol !== 'COP=X' || meta.currency !== 'COP') throw new Error(`Instrumento inesperado: ${meta.symbol}/${meta.currency}`);
  const r = Number(meta.regularMarketPrice);
  if (!Number.isFinite(r) || r < 500 || r > 20000) throw new Error('Tasa fuera de rango plausible');
  const prev = Number(meta.chartPreviousClose);
  return {
    rate: D(r.toFixed(4)).toString(),
    prev_close: Number.isFinite(prev) && prev > 0 ? D(prev.toFixed(4)).toString() : null,
    as_of: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null,
    age_s: meta.regularMarketTime ? nowSec - meta.regularMarketTime : null,
  };
}
export async function fetchSpotFx(opts = {}) {
  return parseSpotFx(await getJson('https://query1.finance.yahoo.com/v8/finance/chart/COP%3DX?interval=1m&range=1d', opts));
}

/** Actualiza el dólar en vivo. Si falla, conserva el último valor y registra el error (la valoración vuelve a la TRM oficial cuando caduca). */
export async function refreshSpotFx(state, { fetchImpl = fetch, now = new Date() } = {}) {
  try {
    const q = await fetchSpotFx({ fetchImpl, timeoutMs: 8000 });
    state.fx.usd_cop_live = { rate: q.rate, prev_close: q.prev_close, as_of: q.as_of, fetched_at: now.toISOString(), source: 'Yahoo Finance · USD/COP en vivo (mercado, no es la TRM oficial)', fetch_error: null };
    return { updated: true, rate: q.rate };
  } catch (e) {
    const cur = state.fx.usd_cop_live;
    if (cur) cur.fetch_error = { message: String(e.message || e), at: now.toISOString() };
    else state.fx.usd_cop_live = { rate: null, fetched_at: null, source: 'Yahoo Finance · USD/COP en vivo', fetch_error: { message: String(e.message || e), at: now.toISOString() } };
    return { updated: false, error: String(e.message || e) };
  }
}

// ---------- orquestación ----------
/** Actualiza cotizaciones de los activos con modo «live». Muta `state`; devuelve un resumen. */
export async function refreshQuotes(state, { fetchImpl = fetch, now = new Date() } = {}) {
  const out = { updated: [], errors: [] };
  const today = bogotaToday(now);
  for (const a of state.assets) {
    if (a.kind !== 'holding' || a.include === false || a.quote?.mode !== 'live' || !a.quote?.symbol) continue;
    try {
      const q = await fetchYahoo(a.quote.symbol, { fetchImpl });
      state.quotes[a.id] = {
        price: q.price, currency: q.currency, kind: 'live', source: `Yahoo Finance · ${q.exchange || 'mercado'}`,
        as_of: q.as_of, fetched_at: now.toISOString(), prev_close: q.prev_close, market_open: q.market_open,
        instrument_name: q.name, fetch_error: null,
      };
      // La captura original queda en quote_history; aquí se guarda el último precio del día.
      const hist = state.quote_history;
      const i = hist.findIndex((h) => h.asset_id === a.id && h.date === today && h.kind === 'live');
      const row = { asset_id: a.id, date: today, price: q.price, kind: 'live', source: 'Yahoo Finance', as_of: q.as_of };
      if (i >= 0) hist[i] = row; else hist.push(row);
      if (a.quote.verified == null) a.quote.verified = { name: q.name, exchange: q.exchange, checked_at: now.toISOString() };
      out.updated.push(a.id);
    } catch (e) {
      const prev = state.quotes[a.id];
      if (prev) prev.fetch_error = { message: String(e.message || e), at: now.toISOString() };
      out.errors.push({ asset_id: a.id, message: String(e.message || e) });
    }
  }
  return out;
}

/** Actualiza la TRM. No reemplaza una vigencia más reciente por otra más antigua. */
export async function refreshFx(state, { fetchImpl = fetch, now = new Date() } = {}) {
  const today = bogotaToday(now);
  let got = null, error = null;
  try {
    try { got = await fetchTrm({ fetchImpl, timeoutMs: 8000 }); }
    catch { got = await fetchTrm({ fetchImpl, timeoutMs: 8000 }); } // datos.gov.co a veces tarda: un reintento
  } catch (e) {
    error = String(e.message || e);
    try { got = await fetchErApi({ fetchImpl }); } catch (e2) { error += ' · ' + String(e2.message || e2); }
  }
  if (!got) {
    if (state.fx.usd_cop) state.fx.usd_cop.fetch_error = { message: error, at: now.toISOString() };
    return { updated: false, error };
  }
  const cur = state.fx.usd_cop;
  const older = cur && cur.kind === 'TRM' && got.kind === 'TRM' && cur.vigente_desde && got.vigente_desde < cur.vigente_desde;
  // Una TRM oficial aún vigente no se reemplaza por una tasa de referencia; una vencida sí (y se rotula como referencia).
  const refOverTrm = cur && cur.kind === 'TRM' && got.kind === 'referencia' && (cur.vigente_hasta || cur.vigente_desde) >= today;
  if (older || refOverTrm) {
    cur.fetched_at = now.toISOString();
    cur.fetch_error = null;
    return { updated: false, kept: true, reason: older ? 'vigencia más antigua' : 'TRM oficial reciente' };
  }
  state.fx.usd_cop = {
    rate: got.rate, kind: got.kind, vigente_desde: got.vigente_desde, vigente_hasta: got.vigente_hasta,
    source: got.kind === 'TRM' ? 'TRM oficial · Superintendencia Financiera (datos.gov.co)' : 'Tasa de referencia de mercado (open.er-api.com), no es la TRM oficial',
    fetched_at: now.toISOString(), fetch_error: null,
  };
  const h = state.fx.history;
  if (!h.some((x) => x.vigente_desde === got.vigente_desde && x.kind === got.kind)) {
    h.push({ rate: got.rate, kind: got.kind, vigente_desde: got.vigente_desde, vigente_hasta: got.vigente_hasta, source: state.fx.usd_cop.source });
  }
  return { updated: true, rate: got.rate };
}
