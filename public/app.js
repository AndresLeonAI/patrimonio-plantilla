// Patrimonio — interfaz fase 2. Módulos propios + GSAP local. Sin servicios externos.
import { $, $$, esc, lsGet, lsSet, nf, N0, N1, N2, N6, N9, MINUS, rnd, cop, usd, pctf, gcls, when, hhmm, stamp, parseNum, COLORS } from './ui/format.js';
import { ICON, MV_ICON } from './ui/icons.js';
import { gsap, reduced, reveal, animateCounts, forgetCounts, slideIndicator, sheetIn, sheetOut, toastIn, spin, pulse, initMagnets, initAurora, growBars } from './ui/motion.js';
import { lineChart, sparkline, donut } from './ui/charts.js';
import { createGate, getSession, logout, changePassword } from './ui/auth.js';
import { journeyMini, journeyPage, postJourney, teardownJourney } from './ui/journey.js';
import { celebrateLevel, celebrateAchievement } from './ui/celebrate.js';
import { badge } from './ui/wealth.js';

// ---------- estado ----------
const S = {
  data: null, tab: lsGet('pat.tab') || 'resumen', cur: lsGet('pat.cur') || null, range: 'todo', mvFilter: 'todos', mvView: 'movimientos', plat: '',
  refreshing: false, loadError: null, auth: { mode: 'local', email: null }, gated: false, pxRange: lsGet('pat.px') || '3M', timer: null,
};
const TABS = [['resumen', 'Resumen', ICON.home], ['activos', 'Activos', ICON.layers], ['journey', 'Journey', ICON.journey], ['movimientos', 'Movimientos', ICON.list]];
const TRM = () => Number(S.data.fx.usd_cop_rate ?? S.data.fx.usd_cop.rate); // tasa de valoración: dólar en vivo si es reciente, si no la TRM oficial
const FMT = {
  cop: (n) => N0.format(Math.round(n)), usd: (n) => N2.format(n), copS: (n) => cop(n), copP: (n) => cop(n, true), usdS: (n) => usd(n), usdP: (n) => usd(n, true),
};
/** Importe en la moneda de visualización a partir de USD. */
const money = (u, plus) => (S.cur === 'COP' ? cop(u * TRM(), plus) : usd(u, plus));
const amt = (u) => (S.cur === 'COP' ? u * TRM() : u);
const mfmt = (plus) => (S.cur === 'COP' ? (plus ? 'copP' : 'copS') : plus ? 'usdP' : 'usdS');
/** Cifra animada en la moneda elegida. */
const cnt = (key, u, { plus = false, cls = '' } = {}) => `<span class="num ${cls}" data-count="${key}.${S.cur}" data-v="${amt(u)}" data-fmt="${mfmt(plus)}">${money(u, plus)}</span>`;
const showVal = (a, plus) => (a.value_usd == null ? '—' : S.cur === 'COP' ? cop(Number(a.value_cop), plus) : usd(Number(a.value_usd), plus));
const units = (a) => {
  const n = Number(a.units);
  if (a.kind === 'holding') return N9.format(n);
  return a.currency === 'COP' ? `$ ${N0.format(n)}` : `${N6.format(n)} ${a.currency}`;
};
const assetById = (id) => [...S.data.assets, ...S.data.excluded, ...(S.data.archived || [])].find((a) => a.id === id);
const subOf = (a) => a.subtype || 'stock';
const isClosed = (a) => !!a.closed;   // bóveda o cuenta vaciada: se oculta (el historial se conserva)
const isMkt = (a) => ['stock', 'crypto'].includes(subOf(a));   // con precio de mercado en vivo: acciones y criptoactivos
const holdings = () => S.data.assets.filter((a) => a.kind === 'holding' && isMkt(a));
const priced = () => S.data.assets.filter((a) => a.kind === 'holding');                              // todo lo que tiene precio (acciones, fondos, bonos, inmuebles…)
const othersOf = (sub) => S.data.assets.filter((a) => a.kind === 'holding' && subOf(a) === sub && (!S.plat || a.account_id === S.plat));
const debtsList = () => S.data.assets.filter((a) => a.kind === 'debt');
const copOn = () => S.data.settings?.cop_cost !== false;   // costo histórico en pesos con la TRM de compra (se apaga si los ingresos son en dólares)
const natf = (a, v, plus) => (a.currency === 'COP' ? cop(Number(v), plus) : usd(Number(v), plus));   // formato en la moneda propia del activo
const sumUsd = (list, k = 'value_usd') => list.reduce((a, x) => a + (x[k] != null ? Number(x[k]) : 0), 0);
const dialogOpen = () => $('#modal').open || $('#drawer').open;

// ---------- red ----------
async function api(method, url, body) {
  let r;
  try { r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'patrimonio' }, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' }); }
  catch { throw new Error('No hay conexión con la aplicación. Revisa tu internet.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { requireLogin(j); throw new Error('Sesión requerida'); }
  if (r.status === 409) { toast('Los datos cambiaron desde otra sesión, recargando…', true); setTimeout(() => load(), 300); throw new Error(j.error || 'Los datos cambiaron desde otra sesión'); }
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}
function toast(msg, err = false) {
  const el = document.createElement('div'); el.className = 'toast' + (err ? ' err' : ''); el.innerHTML = `${err ? '' : ICON.check}<span></span>`; $('span', el).textContent = msg;
  $('#toasts').append(el);
  const out = toastIn(el); setTimeout(out, err ? 6000 : 3200);
}

// ---------- acceso ----------
const gate = createGate({ root: $('#gate'), onSession: (s) => onSession(s) });
function requireLogin(j = {}) {
  if (S.gated) return;
  S.gated = true; closeAll();
  gate.show(j.needs || 'login', j);
}
function onSession(sess) {
  S.auth = sess;
  const ok = sess.mode === 'local' || (sess.authenticated && sess.aal === 'aal2');
  if (!ok) { S.gated = true; gate.show(sess.needs || 'login', sess); return; }
  S.gated = false; gate.hide(); buildTopbar(); start();
}
function closeAll() { for (const id of ['modal', 'drawer']) { const d = $('#' + id); if (d.open) d.close(); } hidePopovers(); }

// ---------- carga ----------
async function load({ quiet = false } = {}) {
  try {
    const d = await api('GET', '/api/portfolio');
    const firstLoad = !S.data;
    S.data = d; S.loadError = null;
    if (!S.cur) S.cur = d.settings?.display_currency || 'COP';
    updateChrome();
    if (dialogOpen()) return;
    render(firstLoad ? 'first' : quiet ? 'update' : 'nav');
    setTimeout(checkUnlocks, firstLoad ? 1400 : 400);
  } catch (e) {
    if (S.gated) return;
    S.loadError = e.message; updateChrome();
    if (!S.data) { $('#app').innerHTML = `<div class="card"><h2>Sin conexión</h2><p class="empty">${esc(e.message)}</p><button class="btn" id="retryLoad">Reintentar</button></div>`; }
    else if (!quiet) toast(e.message, true);
  }
}
async function mutate(fn, okMsg) {
  try { S.data = await fn(); if (okMsg) toast(okMsg); updateChrome(); render('update'); return true; }
  catch (e) { if (!S.gated) toast(e.message, true); return false; }
}
async function refreshNow() {
  if (S.refreshing) return;
  S.refreshing = true; updateChrome();
  try {
    S.data = await api('POST', '/api/refresh');
    const q = S.data.refresh?.quotes?.errors?.length || 0, fx = S.data.refresh?.fx?.error;
    toast(q || fx ? 'Actualizado con avisos: revisa «Fuentes y límites»' : 'Precios y TRM actualizados', !!(q || fx));
  } catch (e) { if (!S.gated) toast(e.message, true); }
  S.refreshing = false; updateChrome(); if (!dialogOpen() && S.data) render('update');
}
const IDLE_LOCK_MS = 30 * 60_000;
function start() {
  S.lastActive = Date.now();
  if (S.started) { load(); return; }
  S.started = true;
  fetch('/descargas/versiones.json', { method: 'HEAD' }).then((r) => { S.hasDl = r.ok; }).catch(() => {});
  load();
  if (!S.timer) S.timer = setInterval(() => { if (!S.gated && !document.hidden) load({ quiet: true }); }, 30000);
  // Al volver a la app (cambiar de pestaña, desbloquear el celular) se actualiza de inmediato, sin esperar el ciclo.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { S.hiddenAt = Date.now(); return; }
    // Bloqueo por inactividad: si la app estuvo oculta o sin usarse más de 30 min, se cierra la sesión (hay que volver a entrar).
    if (!S.gated && S.data && S.hiddenAt && Date.now() - S.hiddenAt > IDLE_LOCK_MS) { S.hiddenAt = 0; doLogout(); return; }
    S.hiddenAt = 0;
    if (!S.gated && S.data) load({ quiet: true });
  });
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) document.addEventListener(ev, () => { S.lastActive = Date.now(); }, { passive: true });
  setInterval(() => { if (!S.gated && S.data && !document.hidden && Date.now() - (S.lastActive || Date.now()) > IDLE_LOCK_MS) doLogout(); }, 60_000);
}


// ---------- Journey: celebraciones de niveles y logros ----------
const levelStory = (j, L) => {
  const nx = j.levels.find((x) => x.n === L.n + 1) || null, prev = j.levels.find((x) => x.n === L.n - 1);
  const nw = j.net_worth_usd;
  return { nw: Math.max(nw, L.threshold), prevThreshold: prev ? prev.threshold : 0, next: nx, distance: nx ? Math.max(0, nx.threshold - nw) : 0, progress: nx ? Math.max(0, Math.min(1, (nw - L.threshold) / (nx.threshold - L.threshold))) : 1 };
};
let celeRunning = false;
async function checkUnlocks() {
  const j = S.data?.journey;
  if (!j || S.gated || celeRunning || document.hidden || dialogOpen()) return;
  let seen = null;
  try { seen = JSON.parse(lsGet('pat.seen') || 'null'); } catch { seen = null; }
  const lvUn = j.levels.filter((l) => l.unlocked_at), achUn = j.achievements.filter((a) => a.unlocked);
  let toCelebrate = [], toToast = [];
  if (!seen || !Array.isArray(seen.l)) {
    // primera vez en este dispositivo: solo se celebra el nivel más alto si es reciente (≤ 14 días); lo demás se da por visto
    const top = lvUn.at(-1);
    if (top && (Date.now() - Date.parse(top.unlocked_at + 'T12:00:00Z')) / 86400000 <= 14) toCelebrate = [top];
    seen = { l: lvUn.map((l) => l.id), a: achUn.map((a) => a.id) };
  } else {
    toCelebrate = lvUn.filter((l) => !seen.l.includes(l.id));
    toToast = achUn.filter((a) => !seen.a.includes(a.id));
    seen = { l: [...new Set([...seen.l, ...lvUn.map((l) => l.id)])], a: [...new Set([...seen.a, ...achUn.map((a) => a.id)])] };
  }
  lsSet('pat.seen', JSON.stringify(seen));
  // si se confirmaron varios niveles a la vez, la escena es la del más alto y los demás se nombran
  const also = toCelebrate.slice(0, -1).map((l) => l.name);
  if (also.length) toCelebrate = toCelebrate.slice(-1);
  if (!toCelebrate.length && !toToast.length) return;
  celeRunning = true;
  try {
    for (const L of toCelebrate) await celebrateLevel(L, { ...levelStory(j, L), also });
    for (const a of toToast) celebrateAchievement(a, badge(a, { size: 40 }), $('#toasts'));
  } finally { celeRunning = false; }
}
async function replayLevel(n) {
  const j = S.data?.journey, L = j?.levels.find((x) => x.n === n);
  if (!L || celeRunning) return;
  celeRunning = true;
  try { await celebrateLevel(L, levelStory(j, L)); } finally { celeRunning = false; }
}

// ---------- marco: barra superior, dock, estado ----------
function buildTopbar() {
  const prod = S.auth.mode === 'prod';
  $('#topbar').innerHTML = `<div class="topbar-in">
    <a class="brand" href="#" aria-label="Patrimonio"><div class="brand-mark">${ICON.mark}</div><span>Patrimonio</span></a>
    <nav class="nav" id="nav" aria-label="Secciones"><i class="nav-ind"></i>${TABS.map(([k, l]) => `<button data-tab="${k}" ${S.tab === k ? 'aria-current="page"' : ''}>${l}</button>`).join('')}</nav>
    <div class="sp"></div>
    <button class="status" id="btnStatus" aria-haspopup="dialog" aria-expanded="false" aria-label="Fuentes y límites"><span class="dot"></span><span class="lbl"></span><span class="sh"></span></button>
    <button class="icon-btn" id="btnRefresh" aria-label="Actualizar ahora"><span id="refIco" style="display:grid">${ICON.refresh}</span></button>
    <div class="seg" id="cur" role="group" aria-label="Moneda"><i class="seg-ind"></i>${['COP', 'USD'].map((c) => `<button data-cur="${c}" aria-pressed="${S.cur === c}">${c}</button>`).join('')}</div>
    <button class="icon-btn" id="btnTheme" aria-label="Cambiar tema"></button>
    ${prod ? `<button class="avatar" id="btnAccount" aria-haspopup="menu" aria-label="Cuenta">${esc((S.auth.email || 'A')[0].toUpperCase())}</button>` : ''}
    <button class="btn primary add-top" data-act="new-mv">${ICON.plus}Registrar</button></div>`;
  $('#dock').innerHTML = `<div class="dock-in"><i class="dock-ind"></i>${TABS.map(([k, l, ic]) => `<button class="t" data-tab="${k}" ${S.tab === k ? 'aria-current="page"' : ''}>${ic}<span>${l}</span></button>`).join('')}<button class="btn primary fab" data-act="new-mv" aria-label="Registrar movimiento">${ICON.plus}</button></div>`;
  updateChrome(true);
}
function statusInfo() {
  const d = S.data; if (!d) return { cls: 'off', text: 'Cargando…' };
  const live = holdings().filter((a) => a.quote?.mode === 'live');
  const errs = live.filter((a) => a.quote?.fetch_error);
  const fetched = live.map((a) => a.quote?.fetched_at).filter(Boolean).sort().pop();
  if (S.refreshing || d.refreshing) return { cls: '', text: 'Actualizando…' };
  if (S.loadError) return { cls: 'err', text: 'Sin conexión con la app' };
  if (errs.length) return { cls: 'warn', text: `Fuente sin respuesta · último dato ${fetched ? hhmm(fetched) : 'de la captura'}`, short: fetched ? hhmm(fetched) : '' };
  if (!live.length) return { cls: 'off', text: 'Sin precios automáticos' };
  if (!fetched) return { cls: 'warn', text: 'Precios de captura · sin actualizar' };
  return { cls: '', text: `Precios actualizados ${hhmm(fetched)}`, short: hhmm(fetched) };
}
function updateChrome(instant = false) {
  const b = $('#btnStatus'); if (!b) return;
  const st = statusInfo();
  $('.dot', b).className = 'dot ' + st.cls; $('.lbl', b).textContent = st.text; $('.sh', b).textContent = st.short || '';
  $('#btnTheme').innerHTML = document.documentElement.dataset.theme === 'dark' ? ICON.sun : ICON.moon;
  spin($('#refIco'), S.refreshing);
  $$('[data-cur]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.cur === S.cur)));
  $$('[data-tab]').forEach((x) => (S.tab === x.dataset.tab ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current')));
  slideIndicator($('#nav'), '.nav-ind', 'button[aria-current="page"]', { instant });
  slideIndicator($('#cur'), '.seg-ind', 'button[aria-pressed="true"]', { instant });
  slideIndicator($('.dock-in'), '.dock-ind', 'button.t[aria-current="page"]', { instant });
}
function go(tab) {
  if (S.tab === tab) return;
  S.tab = tab; lsSet('pat.tab', tab); updateChrome(); render('nav'); window.scrollTo(0, 0);
}

// ---------- popovers ----------
function hidePopovers() { for (const id of ['popover', 'menu']) { const p = $('#' + id); if (!p.hidden) p.hidden = true; } $('#btnStatus')?.setAttribute('aria-expanded', 'false'); }
function popIn(p) { p.hidden = false; if (!reduced()) gsap.fromTo(p, { y: -8, opacity: 0, scale: 0.97 }, { y: 0, opacity: 1, scale: 1, duration: 0.4, ease: 'expo.out', clearProps: 'transform,opacity' }); }
function sourcesPopover() {
  const d = S.data, fx = d.fx.usd_cop, live = holdings().filter((a) => a.quote?.mode === 'live');
  const fetched = live.map((a) => a.quote?.fetched_at).filter(Boolean).sort().pop();
  const asof = live.map((a) => a.quote?.as_of).filter(Boolean).sort().pop();
  const errs = live.filter((a) => a.quote?.fetch_error);
  const vig = fx.vigente_desde ? `${when(fx.vigente_desde, { day: 'numeric', month: 'short' })}${fx.vigente_hasta ? ' – ' + when(fx.vigente_hasta, { day: 'numeric', month: 'short' }) : ''}` : '';
  return `<h3>Fuentes y límites</h3><ul>
    <li class="${errs.length ? 'bad' : ''}"><i></i><span><b>Precios · Yahoo Finance</b><small>${fetched ? `Consultado ${stamp(fetched)}${asof ? ` · dato de mercado ${stamp(asof)}` : ''}.` : 'Aún sin precios en vivo.'} API no oficial: pueden tener retraso, límites de uso y caídas. Se actualizan cada ~45 s mientras la app está abierta y cada día aunque esté cerrada.</small>${errs.map((a) => `<small class="neg">${esc(a.name)}: ${esc(a.quote.fetch_error.message)}</small>`).join('')}</span></li>
    <li class="${fx.fetch_error ? 'bad' : ''}"><i></i><span><b>${fx.kind === 'TRM' ? 'TRM oficial' : 'Tasa de referencia (no es la TRM oficial)'} · ${N2.format(Number(fx.rate))}</b><small>${esc(fx.source || '')}${vig ? ` · vigente ${vig}` : ''}${fx.fetched_at ? ` · consultada ${stamp(fx.fetched_at)}` : ''}. Se publica por vigencias y a veces tarda; si falla, se conserva la última.</small>${fx.fetch_error ? `<small class="neg">${esc(fx.fetch_error.message)}</small>` : ''}</span></li>
    ${(() => { const lv = d.fx.usd_cop_live; if (!lv) return ''; const ok = d.fx.valuation?.source === 'live'; return `<li class="${lv.fetch_error ? 'bad' : ''}"><i></i><span><b>Dólar en vivo · ${lv.rate ? N2.format(Number(lv.rate)) : '—'}${ok ? ' (valora tu patrimonio)' : ' (caducado: se usa la TRM oficial)'}</b><small>${esc(lv.source || '')}${lv.fetched_at ? ` · consultado ${stamp(lv.fetched_at)}` : ''}${lv.as_of ? ` · dato de mercado ${stamp(lv.as_of)}` : ''}. Se actualiza cada ~45 s. Los costos históricos usan la TRM de compra de cada movimiento, nunca esta tasa.</small>${lv.fetch_error ? `<small class="neg">${esc(lv.fetch_error.message)}</small>` : ''}</span></li>`; })()}
    <li><i></i><span><b>1 USDC = 1 USD</b><small>Supuesto de valoración de las bóvedas; no es una cotización.</small></span></li>
    <li><i></i><span><b>Nada inventado</b><small>Si una fuente falla se conserva el último dato con su fecha. Donde falta información dice «pendiente».</small></span></li></ul>`;
}
function accountMenu() {
  const inst = window.PWA && !window.PWA.standalone() ? `<button data-act="install" role="menuitem">${ICON.plus}Instalar la app (PC y móvil)</button>` : '';
  return `<div class="who"><b>Propietario</b><small>${esc(S.auth.email || '')}</small></div>${inst}${S.hasDl ? `<button data-act="downloads" role="menuitem">${ICON.plus}Descargar la app (Android · Windows)</button>` : ''}<button data-act="copcost" role="menuitem">${ICON.key}Costo en pesos (TRM de compra): ${copOn() ? 'activado' : 'desactivado'}</button><button data-act="pwd" role="menuitem">${ICON.key}Cambiar contraseña</button><button class="dng" data-act="logout" role="menuitem">${ICON.logout}Cerrar sesión</button>`;
}

// ---------- historial de precios (Yahoo vía /api/history) ----------
const histCache = new Map();
function getHistory(symbol, range) {
  const key = symbol + '|' + range, hit = histCache.get(key);
  const ttl = range === '1D' ? 60e3 : 300e3;
  if (hit && Date.now() - hit.at < (hit.err ? 20e3 : ttl)) return hit.p;
  const p = api('GET', `/api/history?symbol=${encodeURIComponent(symbol)}&range=${range}`);
  const rec = { at: Date.now(), p, err: false }; histCache.set(key, rec);
  p.catch(() => { rec.err = true; });
  return p;
}
function loadSparks(root) {
  for (const box of $$('[data-spark]', root)) {
    const sym = box.dataset.spark; if (!sym) continue;
    getHistory(sym, '1M').then((h) => { if (box.isConnected) sparkline(box, h.points, { height: Number(box.dataset.h) || 56, animate: true }); }).catch(() => { if (box.isConnected) box.innerHTML = '<small class="faint" style="font-size:11.5px">sin historial</small>'; });
  }
}

// ---------- render ----------
let charts = [];
function render(mode = 'update') {
  if (!S.data || S.gated) return;
  const app = $('#app'), y = window.scrollY;
  charts.forEach((c) => c.destroy()); charts = []; teardownJourney();
  if (mode !== 'update') forgetCounts();
  app.innerHTML = `<div id="page-${S.tab}">${{ resumen: pageResumen, activos: pageActivos, journey: pageJourney, movimientos: pageMovimientos }[S.tab]()}</div>`;
  if (S.tab === 'resumen' && S.data.assets.length) postResumen(mode);
  if (S.tab === 'journey') postJourney(app, S.data.journey, { animate: mode !== 'update', charts });
  animateCounts(app, FMT, { first: mode !== 'update' });
  loadSparks(app);
  if (mode === 'update') window.scrollTo(0, y); else { reveal(app); growBars(app); }
}

// ---------- RESUMEN ----------
function emptyWelcome() {
  return `<section class="card hero reveal" aria-label="Bienvenida"><div class="hero-head"><span class="eyebrow">Bienvenido</span></div>
    <h1 style="font-family:var(--serif,inherit);font-weight:400;font-size:clamp(30px,5vw,46px);margin:8px 0 10px">Tu centro de mando está listo</h1>
    <p class="muted" style="max-width:560px;line-height:1.6">Aún no hay nada registrado. Empieza por crear tus activos (efectivo, bóvedas, acciones, fondos, bonos o inmuebles) con su saldo inicial; después registra cada compra, venta o ingreso y la app calcula tu patrimonio, tus ganancias y lo actualiza con precios y dólar en vivo.</p>
    <div class="acts" style="margin-top:22px"><button class="btn primary" data-act="new-asset">${ICON.plus}Agregar mi primer activo</button><button class="btn" data-tab="movimientos">Ver movimientos</button></div></section>`;
}
function liquidityCard() {
  const t = S.data.totals, liq = Number(t.liquid_usd), ill = Number(t.illiquid_usd), debt = Number(t.debts_usd);
  if (!ill && !debt) return '';
  const pct = t.liquid_pct == null ? 0 : Number(t.liquid_pct) * 100;
  const row = (label, sub, v, cls = '') => `<div class="lq"><div><b>${label}</b><small>${sub}</small></div><div class="num ${cls}">${v}</div></div>`;
  return `<section class="card reveal span-12" id="liquidez"><h2>Liquidez <span class="aside">${pct.toFixed(0)} % de tus activos es líquido</span></h2>
    <div class="liqbar" role="img" aria-label="Líquido ${pct.toFixed(0)} por ciento"><i style="width:${pct.toFixed(1)}%"></i></div>
    <div class="lqs">${row('Líquido', 'Efectivo, bóvedas, acciones, fondos y bonos', money(liq))}${row('No líquido', 'Inmuebles y activos que marcaste como no líquidos', money(ill))}${debt ? row('Deudas', 'Lo que debes (resta del patrimonio)', '−' + money(debt), 'neg') : ''}${row(debt ? 'Patrimonio neto' : 'Patrimonio total', 'Activos menos deudas', money(Number(t.value_usd)), 'pos')}</div></section>`;
}
function pageResumen() {
  if (!S.data.assets.length) return emptyWelcome();
  const d = S.data, t = d.totals, fx = d.fx.usd_cop;
  const valueU = Number(t.value_usd), gain = Number(t.gain_usd), dayc = Number(t.day_change_usd);
  const hasLive = holdings().some((a) => a.quote?.kind === 'live');
  const missing = t.missing_prices.map((id) => assetById(id)?.name).filter(Boolean);
  const other = S.cur === 'COP' ? usd(valueU) : cop(valueU * TRM());
  const vig = fx.vigente_desde ? `vigente ${when(fx.vigente_desde, { day: 'numeric', month: 'short' })}${fx.vigente_hasta ? '–' + when(fx.vigente_hasta, { day: 'numeric', month: 'short' }) : ''}` : '';
  const val = d.fx.valuation || { source: 'official' };
  const capHtml = val.source === 'live'
    ? `<b>${other}</b> · Dólar en vivo <b>${N2.format(TRM())}</b><small class="live-dot" title="Mercado USD/COP, actualizado ${val.as_of ? stamp(val.as_of) : ''}"></small> · ${fx.kind === 'TRM' ? 'TRM oficial' : 'Referencia'} <b>${N2.format(Number(fx.rate))}</b>${vig ? ` · ${vig}` : ''}`
    : `<b>${other}</b> · ${fx.kind === 'TRM' ? 'TRM oficial' : 'Tasa de referencia'} <b>${N2.format(TRM())}</b>${vig ? ` · ${vig}` : ''}`;
  const dl = (v, label, pctV) => `<span class="delta ${gcls(v)}">${v >= 0 ? ICON.up : ICON.down}${cnt('d.' + label, Math.abs(v))}${pctV != null ? `<small>${pctf(pctV)}</small>` : ''}<small>${label}</small></span>`;
  const span = d.snapshots.length > 1 ? (Date.parse(d.snapshots.at(-1).date) - Date.parse(d.snapshots[0].date)) / 86400000 : 0;
  const total = amt(valueU);
  return `
  <section class="card hero reveal" aria-label="Patrimonio total">
    <div class="hero-head"><span class="eyebrow">${t.has_debts ? 'Patrimonio neto' : 'Patrimonio total'}</span>
      <div class="chips" id="chartRange">${span >= 10 ? ['7', '30', 'todo'].map((r) => `<button class="chip sm" data-range="${r}" aria-pressed="${S.range === r}">${r === 'todo' ? 'Todo' : r + ' d'}</button>`).join('') : ''}</div></div>
    <div class="amount"><span class="sym">${S.cur === 'COP' ? '$' : 'US$'}</span><span class="big num" id="heroNum" data-count="hero.${S.cur}" data-v="${total}" data-fmt="${S.cur === 'COP' ? 'cop' : 'usd'}" data-noflash="1">${S.cur === 'COP' ? N0.format(Math.round(total)) : N2.format(total)}</span><span class="unit">${S.cur}</span></div>
    <div class="cap" id="heroCap" data-base="${esc(capHtml)}">${capHtml}</div>
    <div class="deltas">${dl(gain, 'acumulado', t.gain_pct == null ? null : Number(t.gain_pct))}${hasLive ? dl(dayc, 'hoy', t.day_change_pct == null ? null : Number(t.day_change_pct)) : ''}</div>
    ${missing.length ? `<div class="notice">Falta el precio de <b>${esc(missing.join(', '))}</b>: no se estima. Actualízalo manualmente en Activos.</div>` : ''}
    ${d.ledger_errors.length ? `<div class="notice">Hay ${d.ledger_errors.length} movimiento(s) que no cuadran con el historial. Revisa Movimientos.</div>` : ''}
    <div class="hero-chart chart" id="chart"></div>
    <div class="legend"><span><i style="background:var(--gold)"></i>Valor del patrimonio</span><span><i class="dash"></i>Capital invertido${S.cur === 'COP' ? ' (a la TRM de hoy)' : ''}</span></div>
    <div class="kpis">
      <div class="kpi"><div class="k">Capital invertido</div><div class="v">${cnt('k1', Number(t.cost_usd))}</div><div class="s">${S.cur === 'COP' ? 'Convertido a la TRM de hoy' : 'Lo que has puesto'}</div></div>
      <div class="kpi"><div class="k">Ganancia o pérdida</div><div class="v ${gcls(gain)}">${cnt('k2', gain, { plus: true })}</div><div class="s">${pctf(t.gain_pct == null ? null : Number(t.gain_pct))} sobre el capital${Number(t.realized_usd) ? ' · incluye realizada' : ''}</div></div>
      <div class="kpi"><div class="k">Variación de hoy</div><div class="v ${hasLive ? gcls(dayc) : ''}">${hasLive ? cnt('k3', dayc, { plus: true }) : '—'}</div><div class="s">${hasLive ? `${pctf(t.day_change_pct == null ? null : Number(t.day_change_pct))} en el mercado` : 'Sin precio en vivo'}</div></div>
    </div>
  </section>
  ${d.journey ? journeyMini(d.journey) : ''}
  ${platformCards()}
  <div class="grid">
    ${liquidityCard()}
    <section class="card reveal span-5"><h2>Distribución</h2>${distribution()}</section>
    <section class="card reveal span-7"><h2>Mercado en vivo <span class="aside">${hasLive ? 'En vivo' : ''}</span></h2>${marketList()}</section>
    <section class="card reveal span-12"><h2>Próximos vencimientos</h2>${maturityList()}</section>
  </div>
  <p class="foot reveal">Datos guardados de forma privada. Precios: Yahoo Finance (${esc(statusInfo().text.toLowerCase())}). TRM: ${esc(fx.source || '')}${fx.fetched_at ? ` · consultada ${stamp(fx.fetched_at)}` : ''}. ${d.snapshots.length ? `Seguimiento desde el ${when(d.snapshots[0].date)}. ` : ''}Las bóvedas se valoran a 1 USDC = 1 USD.</p>`;
}
function pageJourney() {
  if (!S.data.journey) return '<section class="card"><p class="empty">Esta sección se activa con la próxima actualización de datos.</p></section>';
  return journeyPage(S.data.journey);
}
function postResumen(mode) {
  const d = S.data, a = d.allocation;
  const box = $('#chart');
  let pts = d.snapshots.filter((s) => !s.incomplete).map((s) => ({ date: s.date, t: Date.parse(s.date + 'T12:00:00Z'), v: S.cur === 'COP' ? Number(s.total_cop) : Number(s.total_usd), c: S.cur === 'COP' ? Number(s.cost_usd) * TRM() : Number(s.cost_usd) }));
  if (pts.length && S.range !== 'todo') { const lim = pts.at(-1).t - Number(S.range) * 86400000; pts = pts.filter((p) => p.t >= lim); }
  if (pts.length < 2) { box.innerHTML = `<p class="chart-empty">La curva comienza con el corte del ${when(d.snapshots[0]?.date)}. Cada día se suma un punto y cada movimiento actualiza el de hoy; las cifras pasadas nunca se reescriben.</p>`; }
  else {
    const f = (v) => (S.cur === 'COP' ? cop(v) : usd(v));
    const padX = innerWidth <= 820 ? 22 : 34;
    const heroNum = $('#heroNum'), cap = $('#heroCap'), base = cap.dataset.base;
    const show = (n) => (S.cur === 'COP' ? N0.format(Math.round(n)) : N2.format(n));
    charts.push(lineChart(box, {
      series: [{ points: pts.map((p) => [p.t, p.v]), color: 'var(--gold)', area: true, width: 2.8, dots: pts.length <= 10 }, { points: pts.map((p) => [p.t, p.c]), color: 'var(--faint)', dash: '5 6', width: 1.6 }],
      height: innerWidth <= 820 ? 200 : 260, padX, animate: mode !== 'update',
      xTicks: (t) => when(new Date(t).toISOString().slice(0, 10), { day: 'numeric', month: 'short' }),
      tip: (t, v) => `${f(v[0])}<small>${when(new Date(t).toISOString().slice(0, 10))} · capital ${f(v[1])}</small>`,
      onScrub: (info) => {
        if (!info) { heroNum.textContent = show(amt(Number(d.totals.value_usd))); cap.innerHTML = base; return; }
        heroNum.textContent = show(info.values[0]);
        cap.innerHTML = `Al <b>${when(new Date(info.t).toISOString().slice(0, 10))}</b> · capital invertido <b>${f(info.values[1])}</b>`;
      },
    }));
  }
  const dbox = $('#donut');
  if (dbox && a.length) {
    const top = a[0], pc = (g) => pctf(Number(g.pct), false).replace(' %', '%');
    const dn = donut(dbox, a.map((g, i) => ({ key: g.key, pct: Number(g.pct), color: COLORS[i % COLORS.length] })), { centerBig: pc(top), centerSmall: top.label });
    $$('.dist .row[data-key]').forEach((r) => {
      const g = a.find((x) => x.key === r.dataset.key);
      r.addEventListener('pointerenter', () => { dn.highlight(r.dataset.key); dn.setCenter(pc(g), g.label); $$('.dist .row').forEach((o) => { o.style.opacity = o === r ? 1 : 0.45; }); });
      r.addEventListener('pointerleave', () => { dn.highlight(null); dn.setCenter(pc(top), top.label); $$('.dist .row').forEach((o) => { o.style.opacity = 1; }); });
    });
  }
}
function distribution() {
  const a = S.data.allocation;
  if (!a.length) return '<p class="empty">Aún no hay activos con valor.</p>';
  const rows = a.map((g, i) => `<div class="row" data-key="${esc(g.key)}"><i class="sw" style="background:${COLORS[i % COLORS.length]}"></i><div class="t">${esc(g.label)}<small>${String(g.key).startsWith('sub:') ? g.count + (g.count === 1 ? ' activo' : ' activos') : g.kind === 'vault' ? g.count + (g.count === 1 ? ' bóveda' : ' bóvedas') : g.kind === 'cash' ? 'Disponible' : 'Acciones'}</small></div><div class="a num">${money(Number(g.value_usd))}<small>${pctf(Number(g.pct), false)}</small></div></div>`).join('');
  return `<div class="dist"><div class="donut" id="donut"></div><div class="rows">${rows}</div></div>`;
}
function platformList() {
  const p = S.data.platforms;
  return `<div class="rows">${p.map((x, i) => `<div class="row"><i class="sw" style="background:${COLORS[i % COLORS.length]}"></i><div class="t">${esc(x.label)}</div><div class="a num">${money(Number(x.value_usd))}<small>${pctf(Number(x.pct), false)}</small></div><div class="bar"><i style="width:${Math.max(2, Number(x.pct) * 100)}%"></i></div></div>`).join('')}</div>`;
}
function marketList() {
  const hs = holdings(); if (!hs.length) return '<p class="empty">Sin acciones ni criptoactivos registrados.</p>';
  return hs.map((a) => {
    const q = a.quote || {}; const price = a.price != null ? usd(Number(a.price)) : '—';
    const day = q.kind === 'live' && q.prev_close != null ? (Number(a.price) - Number(q.prev_close)) / Number(q.prev_close) : null;
    const vs = a.avg_cost != null && a.price != null ? Number(a.price) / Number(a.avg_cost) - 1 : null;
    return `<button class="mk" data-open-asset="${a.id}"><div class="who"><span class="tick">${esc(a.symbol || a.name.slice(0, 4).toUpperCase())}</span><div><b>${esc(a.name)}</b><small>${quoteWhen(a)}</small></div></div>
      <div style="height:42px" data-spark="${esc(a.quote?.symbol || '')}" data-h="42"></div>
      <div class="px num">${price}<small class="${gcls(day)}">${day == null ? '' : 'hoy ' + pctf(day)}</small><small class="${gcls(vs)}">${vs == null ? '' : pctf(vs) + ' vs. compra'}</small></div></button>`;
  }).join('');
}
function quoteWhen(a) {
  const q = a.quote || {};
  if (q.kind === 'live') return `${q.market_open ? 'Mercado abierto' : 'Último cierre'} · ${q.fetched_at ? hhmm(q.fetched_at) : ''}`;
  if (q.kind === 'manual') return `Valoración manual · ${q.as_of ? when(q.as_of) : ''}`;
  if (q.kind === 'captura') return 'Precio de la captura (sin actualizar)';
  return 'Sin precio';
}
function rewardsSummary(m) {
  const r = m.rewards; if (!r || !r.count) return '';
  return `<div class="rwsum"><div><small>Recompensas esperadas al terminar el plazo</small><b class="num pos">${money(Number(r.usd), true)}</b></div><div class="r"><small>${S.cur === 'COP' ? 'En dólares' : 'En pesos'}</small><b class="num">${S.cur === 'COP' ? usd(Number(r.usd)) : cop(Number(r.cop))}</b></div></div>`;
}
function maturityList() {
  const m = S.data.maturities;
  const groups = new Map();
  for (const v of m.upcoming) {   // una fila por fecha de vencimiento: «5 bóvedas vencen el …»
    const key = `${v.matures_on}|${v.currency}|${v.kind || 'vault'}`;
    const g = groups.get(key) || { ...v, n: 0, units: 0, reward: 0, hasReward: false, ids: [] };
    g.n++; g.units += Number(v.units); g.ids.push(v.id);
    if (v.reward != null) { g.reward += Number(v.reward); g.hasReward = true; }
    groups.set(key, g);
  }
  const items = [...groups.values()].slice(0, 6).map((v) => {
    const soon = v.days_left <= 14, term = Number(assetById(v.id)?.vault?.term_days) || 0;
    const frac = term ? Math.min(1, Math.max(0, 1 - v.days_left / term)) : 0.5, C = 2 * Math.PI * 17;
    const txt = v.overdue ? 'Vencida' : v.days_left === 0 ? 'Vence hoy' : `en ${v.days_left} ${v.days_left === 1 ? 'día' : 'días'}`;
    const title = v.n > 1 ? `${v.n} ${v.kind === 'bond' ? 'bonos' : 'bóvedas'}` : v.name;
    return `<div class="vrow"><div class="ring"><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="17" fill="none" stroke="var(--hair)" stroke-width="4"/><circle cx="22" cy="22" r="17" fill="none" stroke="${soon ? 'var(--warn)' : 'var(--c2)'}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(C * frac).toFixed(1)} ${C.toFixed(1)}"/></svg><b>${v.days_left}</b></div><div><b>${esc(title)}</b><div class="muted" style="font-size:12.5px">${when(v.matures_on)}${v.auto_renew ? ' · autorrenueva' : ''}</div></div><div class="num" style="text-align:right"><span class="${soon ? 'warn' : ''}">${txt}</span><div class="muted" style="font-size:12.5px">${N2.format(v.units)} ${v.currency}</div>${v.hasReward ? `<div class="pos" style="font-size:12.5px">+${N2.format(v.reward)} ${v.currency} al vencer</div>` : ''}</div></div>`;
  }).join('');
  const undated = m.undated ? `<div class="empty" style="margin-top:${items ? 16 : 0}px">${m.undated === m.vault_count ? `Las ${m.vault_count} bóvedas aún no tienen fecha de apertura ni vencimiento. Agrégalas y la app calcula el vencimiento y la renovación.` : `${m.undated} bóveda(s) sin fecha de apertura.`}<br><button class="btn small" data-tab="activos" data-focus="vaults">Completar fechas</button></div>` : '';
  return rewardsSummary(m) + items + undated || '<p class="empty">No hay bóvedas registradas.</p>';
}

/** «Tus plataformas»: cuánto dinero hay en cada plataforma y de qué está hecho, en vivo. */
function platformCards() {
  const d = S.data, total = Number(d.totals.assets_usd ?? d.totals.value_usd) || 0, by = new Map();
  for (const a of d.assets) {
    if (a.kind === 'debt' || a.value_usd == null || isClosed(a) || !Number(a.value_usd)) continue;
    const p = by.get(a.account_id) || { id: a.account_id, label: a.account, usd: 0, day: 0, hasDay: false, items: new Map() };
    by.set(a.account_id, p);
    const v = Number(a.value_usd); p.usd += v;
    if (a.day_change_usd != null) { p.day += Number(a.day_change_usd); p.hasDay = true; }
    const key = a.kind === 'vault' ? 'vault' : a.kind === 'cash' ? 'cash' : isMkt(a) ? a.id : 'sub:' + subOf(a);
    const it = p.items.get(key) || { label: a.kind === 'vault' ? 'Bóvedas' : a.kind === 'cash' ? 'Efectivo' : isMkt(a) ? a.name : KIND_LABEL[subOf(a)], usd: 0, n: 0, a };
    it.usd += v; it.n++; p.items.set(key, it);
  }
  const cards = [...by.values()].sort((x, y) => y.usd - x.usd);
  if (!cards.length) return '';
  const sub = (it) => {
    const a = it.a;
    if (a.kind === 'vault') { const r = a.vault?.rate != null ? ' · ' + N1.format(Number(a.vault.rate) * 100).replace(/,0$/, '') + ' % E.A.' : ''; return `${it.n} ${it.n === 1 ? 'bóveda' : 'bóvedas'}${r}`; }
    if (isMkt(a)) {
      const q = a.quote || {}, day = q.kind === 'live' && q.prev_close != null && a.price != null ? Number(a.price) / Number(q.prev_close) - 1 : null;
      const base = subOf(a) === 'crypto' ? ' ' + String(a.symbol || '').split('-')[0] : ' acc.';
      return `${N9.format(Number(a.units))}${base}${day == null ? '' : ` · <span class="${gcls(day)}">hoy ${pctf(day)}</span>`}`;
    }
    return it.n > 1 ? `${it.n} activos` : '';
  };
  return `<div class="plats">${cards.map((p) => {
    const items = [...p.items.values()].sort((x, y) => y.usd - x.usd);
    return `<button class="card pcard reveal" data-plat="${esc(p.id)}" data-tab="activos" aria-label="Ver activos de ${esc(p.label)}">
      <div class="ph"><span class="eyebrow">${esc(p.label)}</span><span class="muted pshare">${pctf(total ? p.usd / total : 0, false)} de tu patrimonio</span></div>
      <div class="ptot">${cnt('pl.' + p.id, p.usd)}${p.hasDay ? `<span class="delta ${gcls(p.day)} sm">${p.day >= 0 ? ICON.up : ICON.down}${money(Math.abs(p.day))}<small>hoy</small></span>` : ''}</div>
      <div class="pbar" aria-hidden="true">${items.map((it, j) => `<i style="flex:${Math.max(0.5, it.usd)};background:${COLORS[j % COLORS.length]}"></i>`).join('')}</div>
      <div class="plist">${items.map((it, j) => `<div class="pit"><i class="sw" style="background:${COLORS[j % COLORS.length]}"></i><div class="t">${esc(it.label)}<small>${sub(it)}</small></div><div class="a num">${money(it.usd)}</div></div>`).join('')}</div></button>`;
  }).join('')}</div>`;
}

// ---------- ACTIVOS ----------
function verifiedBadge(a) {
  const v = a.quote?.verified; if (!v || a.quote?.mode !== 'live') return '';
  const ex = /nasdaq/i.test(v.exchange || '') ? 'Nasdaq' : v.exchange || 'bolsa';
  return `<span class="pill gold" title="${esc(v.name || '')} · ${esc(v.exchange || '')}">${ICON.shield}Cotiza en ${esc(ex)} · verificado</span>`;
}
function pill(a) {
  const q = a.quote || {};
  if (q.kind === 'live') return `<span class="pill live"><i class="dot" style="width:6px;height:6px"></i>${q.market_open ? 'En vivo' : 'Último cierre'}</span>`;
  if (q.kind === 'manual') return '<span class="pill warn">Valoración manual</span>';
  if (q.kind === 'captura') return '<span class="pill warn">Dato de captura</span>';
  return '<span class="pill neg">Sin precio</span>';
}
function holdCard(a) {
  const gain = a.unrealized_usd != null ? Number(a.unrealized_usd) : null;
  const q = a.quote || {};
  const day = q.kind === 'live' && q.prev_close != null ? (Number(a.price) - Number(q.prev_close)) / Number(q.prev_close) : null;
  const copCost = a.cop_hist_complete && a.cost_cop_hist != null;
  return `<button class="card hold reveal" data-open-asset="${a.id}">
    <div class="top"><div class="name"><span class="tick">${esc(a.symbol || '—')}</span>${esc(a.name)}</div>${pill(a)}</div>
    <div class="val num">${a.value_usd == null ? '—' : cnt('hv.' + a.id, Number(a.value_usd))}</div>
    <div class="gl num ${gcls(gain)}">${gain == null ? 'Sin precio' : `${money(gain, true)} · ${pctf(a.unrealized_pct == null ? null : Number(a.unrealized_pct))} <span class="muted" style="font-weight:400">frente a lo invertido</span>`}</div>
    ${q.symbol ? `<div class="sparkbox" data-spark="${esc(q.symbol)}" data-h="70"></div>` : ''}
    <div class="facts">
      <div class="fact"><div class="k">${subOf(a) === 'crypto' ? 'Cantidad' : 'Participaciones'}</div><div class="v num">${N9.format(Number(a.units))}${subOf(a) === 'crypto' ? ' ' + esc(String(a.symbol || '').split('-')[0]) : ''}<small>${esc(a.account)}</small></div></div>
      <div class="fact"><div class="k">Precio actual</div><div class="v num">${a.price != null ? usd(Number(a.price)) : '—'}${day != null ? `<small class="${gcls(day)}">hoy ${pctf(day)}</small>` : ''}</div></div>
      <div class="fact"><div class="k">Precio de compra (prom.)</div><div class="v num">${a.avg_cost != null ? usd(Number(a.avg_cost)) : '—'}<small>costo ÷ participaciones</small></div></div>
      <div class="fact"><div class="k">Inversión inicial</div><div class="v num">${usd(Number(a.cost_native))}<small>${!copOn() ? '' : copCost ? '= ' + cop(Number(a.cost_cop_hist)) + ' (TRM de compra)' : 'TRM de compra pendiente'}</small></div></div>
    </div>
    <div class="meta">${verifiedBadge(a)} ${quoteWhen(a)}${q.source ? ' · ' + esc(q.source) : ''}</div>
  </button>`;
}
function prow(a) {
  const d = a.detail || {}, gain = a.unrealized_native != null ? Number(a.unrealized_native) : null, sub = subOf(a);
  let line;
  if (sub === 'property') line = [d.property_type, d.city, d.zone, d.area_m2 ? N0.format(Number(d.area_m2)) + ' m²' : null, d.rent_monthly ? 'arriendo ' + cop(Number(d.rent_monthly)) + '/mes' : null].filter(Boolean).join(' · ');
  else if (sub === 'bond') line = [d.issuer, d.coupon_rate ? N2.format(Number(d.coupon_rate)) + ' % cupón' : null, d.matures_on ? 'vence ' + when(d.matures_on) : null].filter(Boolean).join(' · ');
  else line = [a.account, a.symbol].filter(Boolean).join(' · ');
  const liq = a.liquidity === 'illiquid' ? ' · no líquido' : '';
  return `<button class="tr simple" data-open-asset="${a.id}"><div><b>${esc(a.name)}</b><small>${esc(line || a.account)}${liq}</small></div>
    <div class="num">${showVal(a)}<small>invertido ${natf(a, a.cost_native)}</small></div>
    <div class="r num ${gcls(gain)}">${gain == null ? 'Sin precio' : natf(a, gain, true)}<small>${a.unrealized_pct == null ? '' : pctf(Number(a.unrealized_pct))}</small></div></button>`;
}
function drow(a) {
  const d = a.detail || {};
  const line = [d.lender, d.rate ? N2.format(Number(d.rate)) + ' % E.A.' : null, d.matures_on ? 'vence ' + when(d.matures_on) : null].filter(Boolean).join(' · ');
  return `<button class="tr simple" data-open-asset="${a.id}"><div><b>${esc(a.name)}</b><small>${esc(line || a.account)}</small></div><div class="num neg">${showVal(a)}<small>${natf(a, a.units)} adeudados</small></div><div class="r"><span class="pill neg">Deuda</span></div></button>`;
}
function pricedSection(id, title, list, foot = '') {
  if (!list.length) return '';
  return `<div class="sec reveal" id="sec-${id}"><div class="h">${title} <span class="aside num">${money(sumUsd(list))}</span></div><div class="table">${list.map(prow).join('')}</div>${foot ? `<p class="foot">${foot}</p>` : ''}</div>`;
}
function pageActivos() {
  const d = S.data, inPlat = (a) => !S.plat || a.account_id === S.plat;
  const all = d.assets.filter(inPlat), closed = all.filter(isClosed), A = all.filter((a) => !isClosed(a));
  const vaults = A.filter((a) => a.kind === 'vault'), cash = A.filter((a) => a.kind === 'cash'), hs = holdings().filter(inPlat);
  const plats = d.platforms.length > 1 ? `<div class="fbar reveal" role="group" aria-label="Plataforma"><button class="chip" data-plat="" aria-pressed="${!S.plat}">Todas</button>${d.platforms.map((p) => `<button class="chip" data-plat="${esc(p.id)}" aria-pressed="${S.plat === p.id}">${esc(p.label)}</button>`).join('')}</div>` : '';
  const vSum = sumUsd(vaults), cSum = sumUsd(cash);
  const vaultCopNow = vaults.reduce((s, v) => s + Number(v.value_cop || 0), 0);
  const copHist = vaults.length && vaults.every((v) => v.cop_hist_complete) ? vaults.reduce((s, v) => s + Number(v.cost_cop_hist), 0) : null;
  const vrow = (a) => {
    const m = a.vault?.maturity; const rate = a.vault?.rate != null ? N1.format(Number(a.vault.rate) * 100).replace(/,0$/, '') + ' % E.A.' : '—';
    const capCop = a.cop_hist_complete && a.cost_cop_hist != null ? ` · ${cop(Number(a.cost_cop_hist))}` : '';
    return `<button class="tr vlt" data-open-asset="${a.id}"><div><b>${esc(a.name)}</b><small>${a.vault?.auto_renew ? 'Autorrenueva' : 'Sin autorrenovación'}${a.currency === 'COP' ? '' : ' · ' + a.currency}</small></div>
      <div class="num">${units(a)}<small>capital ${a.currency === 'COP' ? cop(Number(a.cost_native)) : N2.format(Number(a.cost_native))}${capCop}</small></div>
      <div class="hide-m">${rate}</div><div class="hide-m">${a.vault?.term_days ? a.vault.term_days + ' días' : '—'}</div>
      <div>${m ? `${when(m.date)}<small>${m.overdue ? 'vencida' : m.days_left === 0 ? 'hoy' : `en ${m.days_left} d`}</small>` : '<span class="pend">Agregar fecha</span>'}</div>
      <div class="num rw">${a.vault?.reward_expected != null ? `<span class="pos">+${N2.format(Number(a.vault.reward_expected))}<small>${a.currency}</small></span>` : '—'}</div>
      <div class="r num">${showVal(a)}</div></button>`;
  };
  return `
  <div class="page-title reveal"><h1>Activos</h1><div class="acts"><button class="btn" data-act="new-asset">${ICON.plus}Nuevo activo</button><button class="btn primary" data-act="new-mv">${ICON.plus}Registrar movimiento</button></div></div>
  ${plats}
  <div class="sec"><div class="h">Mercado: acciones y cripto <span class="aside num">${money(sumUsd(hs))}</span></div>
    ${hs.length ? `<div class="cards">${hs.map(holdCard).join('')}</div>` : '<div class="card empty reveal">Sin acciones. Usa «Nuevo activo» para registrar una (también fondos, bonos, inmuebles u otra inversión con valor manual).</div>'}
    <p class="foot">«Precio de compra» es el costo total invertido dividido entre las participaciones.</p></div>
  ${pricedSection('fondos', 'Fondos', othersOf('fund'))}${pricedSection('bonos', 'Renta fija: bonos y TES', othersOf('bond'), 'Los CDT y depósitos a plazo se registran como bóvedas (tasa, plazo y vencimiento).')}${pricedSection('inmuebles', 'Inmuebles', othersOf('property'), 'El valor de un inmueble es una valoración que tú actualizas (avalúo, catastral o estimación); queda con su fecha.')}${pricedSection('otros', 'Otros activos', othersOf('other'))}
  <div class="sec reveal" id="sec-vaults"><div class="h">Bóvedas <span class="aside num">${money(vSum)}</span></div>
    <div class="stripe"><div><small>Capital registrado</small><b class="num">${money(sumUsd(vaults, 'cost_usd'))}</b></div>${copOn() ? `<div><small>Costo histórico en COP${copHist != null ? ` · TRM de compra ${N2.format(copHist / sumUsd(vaults, 'cost_usd'))}` : ''}</small><b class="num">${copHist != null ? cop(copHist) : '<span class="warn">pendiente</span>'}</b></div><div><small>Hoy en COP (${d.fx.valuation?.source === 'live' ? 'dólar en vivo' : 'TRM'} ${N2.format(TRM())})</small><b class="num">${cop(vaultCopNow)}</b></div><div><small>Efecto de la TRM en pesos</small><b class="num ${copHist != null ? gcls(vaultCopNow - copHist) : ''}">${copHist != null ? cop(vaultCopNow - copHist, true) : '<span class="warn">pendiente</span>'}</b></div>` : ''}<div><small>Rendimiento acumulado</small><b class="num ${gcls(sumUsd(vaults, 'unrealized_usd'))}">${money(sumUsd(vaults, 'unrealized_usd'), true)}</b></div><div><small>Recompensas esperadas al vencer (total)</small><b class="num pos">${d.maturities.rewards?.count ? money(Number(d.maturities.rewards.usd), true) : '—'}</b></div></div>
    <div class="table"><div class="tr vlt head"><div>Bóveda</div><div>Saldo</div><div class="hide-m">Tasa</div><div class="hide-m">Plazo</div><div>Vence</div><div>Recompensa esperada</div><div class="r">Valor</div></div>${vaults.map(vrow).join('') || '<div class="tr simple"><div class="empty">Sin bóvedas.</div></div>'}</div></div>
  ${cash.length ? `  <div class="sec reveal"><div class="h">Efectivo y saldos <span class="aside num">${money(cSum)}</span></div>
    <div class="table">${cash.map((a) => `<button class="tr simple" data-open-asset="${a.id}"><div><b>${esc(a.name)}</b><small>${esc(a.account)}</small></div><div class="num">${a.currency === 'USD' ? usd(Number(a.units)) : units(a)}</div><div class="r num">${showVal(a)}</div></button>`).join('') || '<div class="tr simple"><div class="empty">Sin saldos.</div></div>'}</div>
    <p class="foot">Aquí van tus saldos en efectivo, por plataforma o banco. Registra un ingreso para asignar dinero a una plataforma.</p></div>` : ''}
  ${debtsList().length ? `<div class="sec reveal" id="sec-deudas"><div class="h">Deudas <span class="aside num neg">${money(sumUsd(debtsList()))}</span></div><div class="table">${debtsList().map(drow).join('')}</div><p class="foot">Las deudas restan de tu patrimonio. Registra los pagos con «Registrar pago» dentro de cada deuda.</p></div>` : ''}
  ${closed.length ? `<details class="sec reveal fold"><summary class="h">Sin saldo <span class="aside muted">${closed.length} ${closed.length === 1 ? 'cerrada' : 'cerradas'}</span></summary><div class="table">${closed.map((a) => `<button class="tr simple" data-open-asset="${a.id}" style="opacity:.7"><div><b>${esc(a.name)}</b><small>${esc(a.account)} · cerrada</small></div><div class="num">${units(a)}</div><div class="r"><span class="pill">Sin saldo</span></div></button>`).join('')}</div></details>` : ''}
  ${d.excluded.length ? `<details class="sec reveal fold"><summary class="h">Fondos de terceros <span class="aside muted">No cuentan en tu patrimonio</span></summary><div class="table">${d.excluded.map((a) => `<div class="tr simple" style="opacity:.75"><div><b>${esc(a.name)}</b><small>${esc(a.notes || '')}</small></div><div class="num">${N2.format(Number(a.ref_balance))} ${a.currency}<small>${a.vault?.rate != null ? N1.format(Number(a.vault.rate) * 100).replace(/,0$/, '') + ' % E.A. · ' + a.vault.term_days + ' días' : ''}</small></div><div class="r"><span class="pill">Excluido</span></div></div>`).join('')}</div></details>` : ''}`;
}

// ---------- datos por tipo de activo (inmueble, bono, fondo, deuda) ----------
const DETAIL_DEFS = {
  property: [['property_type', 'Tipo', 'select', ['Apartamento', 'Casa', 'Lote', 'Local', 'Oficina', 'Otro']], ['city', 'Ciudad'], ['zone', 'Zona o barrio'], ['area_m2', 'Área (m²)', 'num'], ['rent_monthly', 'Arriendo mensual (COP, si lo alquilas)', 'num'], ['valuation_source', 'Fuente de la valoración', 'select', ['Avalúo comercial', 'Valor catastral', 'Estimación propia', 'Precio de compra']]],
  bond: [['issuer', 'Emisor'], ['coupon_rate', 'Cupón (% anual)', 'num'], ['coupon_freq', 'Pago de cupón', 'select', ['Mensual', 'Trimestral', 'Semestral', 'Anual', 'Al vencimiento']], ['matures_on', 'Vencimiento', 'date'], ['face_value', 'Valor nominal por título', 'num']],
  fund: [['manager', 'Administrador'], ['fund_type', 'Tipo de fondo']],
  other: [['kind_label', '¿Qué es?']],
  debt: [['lender', 'Acreedor'], ['rate', 'Tasa (% E.A.)', 'num'], ['matures_on', 'Vencimiento', 'date']],
};
const detailKey = (a) => (a.kind === 'debt' ? 'debt' : subOf(a));
function detailInputs(key, d = {}, prefix = 'd_') {
  const defs = DETAIL_DEFS[key] || [];
  const cells = defs.map(([k, label, type, opts]) => {
    const v = d[k] ?? '';
    const input = type === 'select' ? `<select class="inp" name="${prefix}${k}"><option value="">—</option>${opts.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`
      : `<input class="inp" ${type === 'date' ? 'type="date"' : type === 'num' ? 'inputmode="decimal"' : 'maxlength="80"'} name="${prefix}${k}" value="${esc(type === 'num' && v !== '' ? String(v).replace('.', ',') : v)}">`;
    return `<div class="field"><label>${label}</label>${input}</div>`;
  });
  let html = '';
  for (let i = 0; i < cells.length; i += 2) html += `<div class="two">${cells[i]}${cells[i + 1] || '<div></div>'}</div>`;
  return html;
}
function readDetail(form, key, prefix = 'd_') {
  const out = {}, f = new FormData(form);
  for (const [k, , type] of DETAIL_DEFS[key] || []) {
    const raw = f.get(prefix + k); if (raw == null || raw === '') continue;
    if (type === 'num') { const n = parseNum(raw, { thousandsDot: k === 'rent_monthly' || k === 'face_value' }); if (n === null) return { error: 'Revisa los números: hay un valor no válido' }; if (n !== '') out[k] = n; } else out[k] = raw;
  }
  return { detail: out };
}
const KIND_LABEL = { stock: 'Acción / inversión', crypto: 'Criptoactivo', fund: 'Fondo', bond: 'Bono / TES', property: 'Inmueble', other: 'Otro activo' };
const kindLabel = (a) => (a.kind === 'holding' ? KIND_LABEL[subOf(a)] : a.kind === 'vault' ? 'Bóveda' : a.kind === 'debt' ? 'Deuda' : 'Efectivo');
function pricedBody(a) {
  const d = a.detail || {}, sub = subOf(a), gain = a.unrealized_native != null ? Number(a.unrealized_native) : null, prop = sub === 'property';
  const rows = [];
  if (prop) {
    if (d.property_type) rows.push(['Tipo', esc(d.property_type)]);
    if (d.city || d.zone) rows.push(['Ubicación', esc([d.city, d.zone].filter(Boolean).join(' · '))]);
    if (d.area_m2) rows.push(['Área', N0.format(Number(d.area_m2)) + ' m²']);
    if (d.area_m2 && a.value_cop != null) rows.push(['Valor por m²', cop(Number(a.value_cop) / Number(d.area_m2))]);
    if (d.rent_monthly) { rows.push(['Arriendo mensual', cop(Number(d.rent_monthly))]); if (a.value_cop) rows.push(['Rentabilidad por arriendo (bruta, anual)', pctf(Number(d.rent_monthly) * 12 / Number(a.value_cop))]); }
    rows.push(['Última valoración', d.valued_on ? when(d.valued_on) + (d.valuation_source ? ' · ' + esc(d.valuation_source) : '') : '<span class="warn">sin fecha</span>']);
  } else if (sub === 'bond') {
    if (d.issuer) rows.push(['Emisor', esc(d.issuer)]);
    if (d.coupon_rate) rows.push(['Cupón', N2.format(Number(d.coupon_rate)) + ' % anual' + (d.coupon_freq ? ' · ' + esc(d.coupon_freq) : '')]);
    if (d.face_value && d.coupon_rate) rows.push(['Cupón anual estimado', natf(a, Number(a.units) * Number(d.face_value) * Number(d.coupon_rate) / 100)]);
    if (d.matures_on) { const left = Math.round((Date.parse(d.matures_on) - Date.parse(S.data.today)) / 86400000); rows.push(['Vencimiento', when(d.matures_on) + ` <span class="muted">· ${left < 0 ? 'vencido' : left === 0 ? 'hoy' : 'en ' + left + ' días'}</span>`]); }
  } else if (sub === 'fund') { if (d.manager) rows.push(['Administrador', esc(d.manager)]); if (d.fund_type) rows.push(['Tipo', esc(d.fund_type)]); }
  else if (d.kind_label) rows.push(['Qué es', esc(d.kind_label)]);
  const copRows = copOn() ? `<dt>Costo en COP (TRM de compra)</dt><dd class="num">${a.cop_hist_complete && a.cost_cop_hist != null ? cop(Number(a.cost_cop_hist)) : '<span class="warn">pendiente</span>'}</dd>` : '';
  return `
    <div class="big-val num">${showVal(a)}</div>
    <div class="num ${gcls(gain)}" style="font-weight:500">${gain == null ? 'Sin valoración' : `${natf(a, gain, true)} · ${pctf(a.unrealized_pct == null ? null : Number(a.unrealized_pct))}`} <span class="muted" style="font-weight:400">frente a lo que pagaste</span></div>
    <dl class="dl" style="margin-top:22px">
      ${prop ? '' : `<dt>Cantidad</dt><dd class="num">${N9.format(Number(a.units))}</dd>`}
      <dt>${prop ? 'Valor actual estimado' : 'Precio actual'}</dt><dd class="num">${a.price != null ? natf(a, a.price) : '—'} ${pill(a)}</dd>
      <dt>${prop ? 'Precio de compra' : 'Invertido'}</dt><dd class="num">${natf(a, a.cost_native)}</dd>
      ${S.cur === 'COP' && a.currency !== 'COP' ? `<dt>Valor en COP</dt><dd class="num">${cop(Number(a.value_cop))}</dd>` : S.cur === 'USD' && a.currency === 'COP' ? `<dt>Valor en USD</dt><dd class="num">${usd(Number(a.value_usd))}</dd>` : ''}
      ${copRows}
      ${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}
    </dl>
    <div class="sub">Liquidez</div>
    <div class="chips" style="margin-top:10px">${[['liquid', 'Líquido'], ['illiquid', 'No líquido']].map(([k, l]) => `<button class="chip" data-liq="${k}" aria-pressed="${a.liquidity === k}">${l}</button>`).join('')}</div>
    <p class="muted" style="font-size:12.5px;margin:8px 0 0">Lo no líquido se muestra aparte en la vista de liquidez (por ejemplo un inmueble).</p>
    <div class="sub">${prop ? 'Actualizar la valoración' : 'Actualizar el precio'}</div>
    <form id="valForm" autocomplete="off"><div class="two"><div class="field"><label>${prop ? 'Valor estimado' : 'Precio por unidad'} (${a.currency})</label><input class="inp" name="price" inputmode="decimal" placeholder="0" value="${a.price != null ? String(rnd(Number(a.price), 4)).replace('.', ',') : ''}"></div>
      <div class="field"><label>Fecha de la valoración</label><input class="inp" type="date" name="date" max="${S.data.today}" value="${S.data.today}"></div></div>
      <div class="field"><label>Fuente o nota (opcional)</label><input class="inp" name="note" maxlength="200" placeholder="${prop ? 'Ej.: avalúo comercial de la corredora' : 'Ej.: extracto del mes'}"></div>
      <div style="margin-top:14px"><button class="btn small" type="submit">Guardar valoración</button></div><div class="hint">Nunca se inventa un valor: este lo pones tú y queda con fecha.</div></form>
    <div class="sub">Datos del activo</div>
    <form id="detailForm" autocomplete="off">${detailInputs(sub, d)}<div style="margin-top:14px"><button class="btn small" type="submit">Guardar datos</button></div></form>`;
}
function debtBody(a) {
  const d = a.detail || {}, r = d.rate ? Number(d.rate) / 100 : null;
  const monthly = r != null ? Number(a.units) * (Math.pow(1 + r, 1 / 12) - 1) : null;
  return `
    <div class="big-val num neg">${showVal(a)}</div><div class="muted num">${natf(a, a.units)} adeudados</div>
    <dl class="dl" style="margin-top:22px">
      ${d.lender ? `<dt>Acreedor</dt><dd>${esc(d.lender)}</dd>` : ''}
      ${d.rate ? `<dt>Tasa</dt><dd class="num">${N2.format(Number(d.rate))} % E.A.</dd>` : ''}
      ${monthly != null ? `<dt>Intereses estimados al mes</dt><dd class="num">≈ ${natf(a, monthly)}</dd>` : ''}
      ${d.matures_on ? `<dt>Vencimiento</dt><dd>${when(d.matures_on)}</dd>` : ''}
    </dl>
    <div class="acts" style="margin-top:18px"><button class="btn primary" data-act="pay-debt" data-asset="${a.id}">Registrar pago</button><button class="btn" data-act="debt-more" data-asset="${a.id}">Aumento o intereses</button></div>
    <p class="muted" style="font-size:12.5px;margin:8px 0 0">Un pago sale de una de tus cuentas y reduce lo que debes: el patrimonio neto no cambia. Un aumento (nuevo desembolso o intereses causados) suma a la deuda.</p>
    <div class="sub">Datos de la deuda</div>
    <form id="detailForm" autocomplete="off">${detailInputs('debt', d)}<div style="margin-top:14px"><button class="btn small" type="submit">Guardar datos</button></div></form>`;
}
// ---------- detalle de activo ----------
const PX_RANGES = [['1D', '1D'], ['1S', '1S'], ['1M', '1M'], ['3M', '3M'], ['6M', '6M'], ['1A', '1A'], ['TODO', 'Todo']];
function openAsset(id) {
  const a = assetById(id); if (!a) return;
  const dr = $('#drawer');
  const movs = S.data.movements.filter((m) => !m.void && (m.asset_id === id || m.to_asset_id === id || m.funding === id || m.destination === id)).slice(0, 8);
  const gain = a.unrealized_usd != null ? Number(a.unrealized_usd) : null;
  let body = '';
  if (a.kind === 'holding' && isMkt(a)) {
    const q = a.quote || {};
    const copCost = a.cop_hist_complete && a.cost_cop_hist != null;
    body = `
      <div class="big-val num">${a.value_usd != null ? money(Number(a.value_usd)) : '—'}</div>
      <div class="num ${gcls(gain)}" style="font-weight:500">${gain == null ? 'Sin precio' : `${money(gain, true)} · ${pctf(a.unrealized_pct == null ? null : Number(a.unrealized_pct))}`} <span class="muted" style="font-weight:400">frente a tu costo de adquisición</span></div>
      <div class="pxbar"><div class="chips" id="pxRanges">${PX_RANGES.map(([k, l]) => `<button class="chip sm" data-pxr="${k}" aria-pressed="${S.pxRange === k}">${l}</button>`).join('')}</div><span class="muted" style="font-size:12.5px" id="pxPeriod"></span></div>
      <div class="chart" id="pxChart" style="margin:10px -6px 0"><div class="chart-load">Cargando historial de precios…</div></div>
      <div class="readout" id="pxRead"></div>
      <dl class="dl" style="margin-top:26px">
        <dt>${subOf(a) === 'crypto' ? 'Cantidad' : 'Participaciones'}</dt><dd class="num">${N9.format(Number(a.units))}${subOf(a) === 'crypto' ? ' ' + esc(String(a.symbol || '').split('-')[0]) : ''} <span class="muted">· en ${esc(a.account)}</span></dd>
        <dt>Precio de compra (promedio)</dt><dd class="num">${a.avg_cost != null ? usd(Number(a.avg_cost), false, 4) : '—'}</dd>
        <dt>Inversión inicial</dt><dd class="num">${usd(Number(a.cost_native))}</dd>
        <dt>Precio actual</dt><dd class="num">${a.price != null ? usd(Number(a.price), false, 4) : '—'} ${pill(a)}</dd>
        <dt>Valor actual</dt><dd class="num">${a.value_usd != null ? usd(Number(a.value_usd)) + ' · ' + cop(Number(a.value_cop)) : '—'}</dd>
        <dt>Ganancia no realizada</dt><dd class="num ${gcls(gain)}">${gain == null ? '—' : `${usd(gain, true)} · ${pctf(a.unrealized_pct == null ? null : Number(a.unrealized_pct))}`}</dd>
        ${copOn() ? `<dt>TRM de compra</dt><dd class="num">${copCost ? `${cop(Number(a.cost_cop_hist))} <span class="muted">costo en COP</span>` : '<span class="warn">pendiente</span>'}</dd>` : ''}
        ${copOn() && a.unrealized_cop_real != null ? `<dt>Ganancia en pesos (con la TRM)</dt><dd class="num ${gcls(Number(a.unrealized_cop_real))}">${cop(Number(a.unrealized_cop_real), true)}</dd>` : ''}
        ${Number(a.realized_usd) ? `<dt>Ganancia realizada</dt><dd class="num ${gcls(Number(a.realized_usd))}">${usd(Number(a.realized_usd), true)}</dd>` : ''}
      </dl>
      ${(S.data.meta.reconciliation || []).filter((r) => r.asset_id === id).map((r) => `<div class="sub">Conciliación con el documento</div><dl class="dl"><dt>${esc(r.title)}</dt><dd class="num">mostrado ${usd(Number(r.reported))} · calculado ${usd(Number(r.derived))}</dd></dl><p class="muted" style="font-size:12.5px;margin:8px 0 0">${esc(r.note)}</p>`).join('')}
      <div class="sub">Fuente del precio</div>
      <dl class="dl"><dt>Fuente</dt><dd>${esc(q.source || '—')}</dd>
        <dt>Dato de mercado de</dt><dd>${stamp(q.as_of)}</dd><dt>Consultado</dt><dd>${stamp(q.fetched_at)}</dd>
        ${q.verified ? `<dt>Instrumento verificado</dt><dd>${esc(q.verified.name || '')} · ${esc(q.verified.exchange || '')}</dd>` : ''}
        ${q.fetch_error ? `<dt class="warn">Último error</dt><dd class="warn">${esc(q.fetch_error.message)}</dd>` : ''}</dl>
      ${q.verified && q.mode === 'live' ? `<p class="muted" style="font-size:12.5px;margin:10px 0 0">${esc(a.name)} es una empresa que cotiza en bolsa: su precio es público y se actualiza solo. Si alguna vez la fuente no fuera fiable, puedes pasar a valoración manual.</p>` : ''}
      <div class="sub">Modo del precio</div>
      <div class="chips" id="modes" style="margin-top:10px">${[['live', 'Automático'], ['manual', 'Manual']].map(([k, l]) => `<button class="chip" data-mode="${k}" aria-pressed="${q.mode === k}">${l}</button>`).join('')}</div>
      <div id="modeBox"></div>`;
  } else if (a.kind === 'holding') {
    body = pricedBody(a);
  } else if (a.kind === 'debt') {
    body = debtBody(a);
  } else if (a.kind === 'vault') {
    const v = a.vault || {}; const m = v.maturity;
    const r = v.rate != null ? Number(v.rate) : null;
    const monthly = r != null ? Number(a.units) * (Math.pow(1 + r, 1 / 12) - 1) : null;
    const termInterest = v.reward_expected != null ? Number(v.reward_expected) : null;
    body = `
      <div class="big-val num">${showVal(a)}</div><div class="muted num">${units(a)} · ${S.cur === 'COP' ? usd(Number(a.value_usd)) : cop(Number(a.value_cop))}</div>
      <dl class="dl" style="margin-top:22px">
        <dt>Capital registrado</dt><dd class="num">${a.currency === 'COP' ? cop(Number(a.cost_native)) : N2.format(Number(a.cost_native)) + ' ' + a.currency}</dd>
        ${copOn() ? `<dt>Costo en COP (TRM original)</dt><dd class="num">${a.cop_hist_complete && a.cost_cop_hist != null ? `${cop(Number(a.cost_cop_hist))} <span class="muted">· TRM de compra ${N2.format(Number(a.cost_cop_hist) / Number(a.cost_native))}</span>` : '<span class="warn">pendiente: falta la TRM de compra</span>'}</dd>` : ''}
        ${copOn() && a.unrealized_cop_real != null ? `<dt>Efecto de la TRM en pesos (en vivo)</dt><dd class="num ${gcls(Number(a.unrealized_cop_real))}">${cop(Number(a.unrealized_cop_real), true)}</dd>` : ''}
        <dt>Rendimiento acumulado</dt><dd class="num ${gcls(Number(a.unrealized_native))}">${a.currency === 'COP' ? cop(Number(a.unrealized_native), true) : (Number(a.unrealized_native) >= 0 ? '+' : MINUS) + N2.format(Math.abs(Number(a.unrealized_native))) + ' ' + a.currency}</dd>
        <dt>Vencimiento</dt><dd>${m ? `${when(m.date)} <span class="muted">· ${m.overdue ? 'vencida' : m.days_left === 0 ? 'hoy' : 'en ' + m.days_left + ' días'}</span>` : '<span class="warn">sin fecha</span>'}</dd>
        ${monthly != null ? `<dt>Referencia a la tasa mostrada</dt><dd class="num">≈ ${a.currency === 'COP' ? cop(monthly) : N2.format(monthly) + ' ' + a.currency} al mes</dd>` : ''}
        ${termInterest != null ? `<dt>Recompensa esperada al vencer</dt><dd class="num">≈ ${a.currency === 'COP' ? cop(termInterest) : N2.format(termInterest) + ' ' + a.currency}</dd>` : ''}
      </dl>
      ${monthly != null ? '<p class="muted" style="font-size:12.5px;margin:8px 0 0">Referencia, no incluida en el saldo: la tasa de una renovación futura puede cambiar. Cuando la plataforma acredite intereses, regístralos como «Rendimiento».</p>' : ''}
      <div class="sub">Condiciones</div>
      <form id="vaultForm" autocomplete="off">
        <div class="two"><div class="field"><label>Tasa (% E.A.)</label><input class="inp" name="rate_pct" inputmode="decimal" value="${r != null ? String(rnd(r * 100, 4)).replace('.', ',') : ''}"></div>
          <div class="field"><label>Plazo (días)</label><input class="inp" name="term_days" inputmode="numeric" value="${v.term_days ?? ''}"></div></div>
        <div class="two"><div class="field"><label>Fecha de apertura</label><input class="inp" type="date" name="opened_on" value="${v.opened_on || ''}"></div>
          <div class="field"><label>Vencimiento (opcional)</label><input class="inp" type="date" name="matures_on" value="${v.matures_on || ''}"></div></div>
        <div class="hint">Si solo indicas la apertura, el vencimiento se calcula con el plazo.</div>
        <label class="check"><input type="checkbox" name="auto_renew" ${v.auto_renew ? 'checked' : ''}> Se autorrenueva</label>
        <div style="margin-top:16px"><button class="btn small" type="submit">Guardar condiciones</button></div>
      </form>`;
  } else {
    body = `<div class="big-val num">${showVal(a)}</div><dl class="dl"><dt>Saldo</dt><dd class="num">${a.currency === 'USD' ? usd(Number(a.units)) : units(a)}</dd>
      ${copOn() ? `<dt>Costo en COP (TRM original)</dt><dd class="num">${a.cop_hist_complete && a.cost_cop_hist != null ? cop(Number(a.cost_cop_hist)) : '<span class="warn">pendiente</span>'}</dd>` : ''}</dl>`;
  }
  dr.innerHTML = `<div class="sheet-in"><div class="sheet-h"><div><h2>${esc(a.name)}</h2><p>${esc(a.account)} · ${kindLabel(a)}${a.include === false ? ' · no cuenta' : ''} ${a.kind === 'holding' ? verifiedBadge(a) : ''}</p></div><button class="icon-btn" data-close aria-label="Cerrar">${ICON.x}</button></div>
    <div class="sheet-b">${a.include === false ? `<p class="empty">${esc(a.notes || '')}</p>` : body}
      ${a.include === false ? '' : `<div class="sub">Nombre</div><form id="nameForm" style="display:flex;gap:10px;margin-top:8px"><input class="inp" name="name" value="${esc(a.name)}" maxlength="60"><button class="btn small" type="submit">Guardar</button></form>`}
      <div class="sub">Últimos movimientos</div>
      ${movs.length ? movs.map((m) => `<div class="mini"><span class="muted">${when(m.date, { day: 'numeric', month: 'short' })}</span><span>${mvTitle(m)}</span><span class="num muted">${mvAmount(m).main}</span></div>`).join('') : '<p class="empty">Sin movimientos.</p>'}
      <p class="muted" style="font-size:12.5px;margin:18px 0 0">Fuente: ${esc(a.source || '—')}${a.notes ? ' · ' + esc(a.notes) : ''}</p></div>
    ${a.include === false ? '' : `<div class="sheet-f"><button class="btn" data-close>Cerrar</button><button class="btn primary" data-act="new-mv" data-asset="${a.id}">${ICON.plus}Registrar movimiento</button></div>`}</div>`;
  sheetIn(dr, true);

  $('#nameForm', dr)?.addEventListener('submit', async (e) => { e.preventDefault(); const name = new FormData(e.target).get('name'); if (await mutate(() => api('PATCH', `/api/assets/${id}`, { name }), 'Nombre actualizado')) openAsset(id); });
  $('#vaultForm', dr)?.addEventListener('submit', async (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    const rate = parseNum(f.get('rate_pct')); if (rate === null) return toast('La tasa no es un número válido', true);
    const vault = { rate_pct: rate === '' ? null : rate, term_days: f.get('term_days') || null, auto_renew: f.get('auto_renew') === 'on', opened_on: f.get('opened_on') || null, matures_on: f.get('matures_on') || null };
    if (await mutate(() => api('PATCH', `/api/assets/${id}`, { vault }), 'Condiciones guardadas')) openAsset(id);
  });
  $$('[data-mode]', dr).forEach((b) => b.addEventListener('click', () => modeBox(a, b.dataset.mode)));
  if (a.kind === 'holding' && !isMkt(a)) {
    $$('[data-liq]', dr).forEach((b) => b.addEventListener('click', async () => { if (await mutate(() => api('PATCH', `/api/assets/${id}`, { liquidity: b.dataset.liq }), 'Liquidez actualizada')) openAsset(id); }));
    $('#valForm', dr)?.addEventListener('submit', async (e) => {
      e.preventDefault(); const f = new FormData(e.target); const price = parseNum(f.get('price'), { thousandsDot: a.currency === 'COP' }); if (!price) return toast('Escribe un valor válido', true);
      if (await mutate(() => api('POST', `/api/assets/${id}/price`, { price, note: f.get('note'), date: f.get('date') || undefined }), 'Valoración guardada')) openAsset(id);
    });
  }
  if ((a.kind === 'holding' && !isMkt(a)) || a.kind === 'debt') {
    $('#detailForm', dr)?.addEventListener('submit', async (e) => {
      e.preventDefault(); const r = readDetail(e.target, detailKey(a)); if (r.error) return toast(r.error, true);
      if (await mutate(() => api('PATCH', `/api/assets/${id}`, { detail: r.detail }), 'Datos guardados')) openAsset(id);
    });
  }
  if (a.kind === 'holding' && isMkt(a)) {
    modeBox(a, a.quote?.mode, true);
    $$('[data-pxr]', dr).forEach((b) => b.addEventListener('click', () => { S.pxRange = b.dataset.pxr; lsSet('pat.px', S.pxRange); $$('[data-pxr]', dr).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); pxChart(a); }));
    pxChart(a);
  }
}
let pxHandle = null;
async function pxChart(a) {
  const box = $('#pxChart'); if (!box) return;
  pxHandle?.destroy(); pxHandle = null;
  const sym = a.quote?.symbol; const read = $('#pxRead'), per = $('#pxPeriod');
  if (!sym) { box.innerHTML = '<p class="chart-empty">Este activo no tiene símbolo en bolsa: no hay historial de mercado. Su valoración es manual.</p>'; read.innerHTML = ''; return; }
  box.innerHTML = '<div class="chart-load">Cargando historial de precios…</div>'; read.innerHTML = ''; per.textContent = '';
  const range = S.pxRange;
  try {
    const h = await getHistory(sym, range);
    if (!box.isConnected || range !== S.pxRange) return;
    const pts = h.points, avg = a.avg_cost != null ? Number(a.avg_cost) : null;
    if (pts.length < 2) { box.innerHTML = '<p class="chart-empty">Aún no hay suficientes puntos de precio en este rango (la acción cotiza hace poco). Prueba con otro rango.</p>'; return; }
    const first = pts[0][1], last = pts.at(-1)[1];
    const intraday = range === '1D' || range === '1S';
    const fmtT = (t) => (intraday ? new Date(t).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : when(new Date(t).toISOString().slice(0, 10)));
    const rd = (px) => `<span>Precio <b class="num">${usd(px, false, 2)}</b></span>${avg != null ? `<span>vs. tu costo <b class="num ${gcls(px - avg)}">${pctf(px / avg - 1)}</b> (${usd(px - avg, true)} por acción)</span>` : ''}`;
    per.innerHTML = `Período <b class="${gcls(last - first)}">${pctf(last / first - 1)}</b>`;
    read.innerHTML = rd(last) + `<span class="faint">${fmtT(pts.at(-1)[0])}</span>`;
    pxHandle = lineChart(box, {
      series: [{ points: pts, color: last >= first ? 'var(--pos)' : 'var(--neg)', area: true, width: 2.3 }],
      ref: avg != null ? { value: avg, label: `Tu costo ${usd(avg)}`, color: 'var(--gold)' } : null,
      height: 250, padX: 6, padBottom: 28,
      xTicks: (t) => (intraday ? new Date(t).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit' }) : when(new Date(t).toISOString().slice(0, 10), { day: 'numeric', month: 'short' })),
      tip: (t, v) => `${usd(v[0])}<small>${fmtT(t)}${avg != null ? ' · ' + pctf(v[0] / avg - 1) + ' vs. costo' : ''}</small>`,
      onScrub: (info) => { read.innerHTML = info ? rd(info.values[0]) + `<span class="faint">${fmtT(info.t)}</span>` : rd(last) + `<span class="faint">${fmtT(pts.at(-1)[0])}</span>`; },
    });
  } catch (e) {
    if (!box.isConnected || S.gated) return;
    box.innerHTML = `<p class="chart-empty">Sin historial: ${esc(e.message)}. La fuente (Yahoo Finance) puede estar limitando consultas; no se muestran datos de relleno. <button class="btn small" id="pxRetry" style="margin-left:6px">Reintentar</button></p>`;
    $('#pxRetry', box)?.addEventListener('click', () => { histCache.delete(sym + '|' + range); pxChart(a); });
  }
}
function modeBox(a, mode, initial = false) {
  const box = $('#modeBox'); if (!box) return;
  $$('[data-mode]', $('#drawer')).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  if (mode === 'live') {
    if (initial) { box.innerHTML = `<p class="muted" style="font-size:13px;margin:10px 0 0">Se actualiza solo (~45 s) desde Yahoo Finance (${esc(a.quote?.symbol || a.symbol || '')}).</p>`; return; }
    box.innerHTML = `<form id="liveForm" class="two" style="align-items:end"><div class="field"><label>Símbolo en bolsa</label><input class="inp" name="symbol" value="${esc(a.quote?.symbol || a.symbol || '')}" maxlength="12" style="text-transform:uppercase"></div><div style="margin-top:16px"><button class="btn small" type="submit">Verificar y activar</button></div></form>`;
    $('#liveForm').addEventListener('submit', async (e) => { e.preventDefault(); const symbol = new FormData(e.target).get('symbol'); if (await mutate(() => api('PATCH', `/api/assets/${a.id}`, { quote_mode: 'live', symbol }), 'Precio automático activado')) openAsset(a.id); });
  } else {
    box.innerHTML = `<form id="manualForm"><div class="two"><div class="field"><label>Precio por participación (${tcur})</label><input class="inp" name="price" inputmode="decimal" placeholder="0,00" value="${a.price != null ? String(rnd(Number(a.price), 4)).replace('.', ',') : ''}"></div><div class="field"><label>Nota (opcional)</label><input class="inp" name="note" maxlength="200" placeholder="Fuente de la valoración"></div></div><div style="margin-top:14px"><button class="btn small" type="submit">Guardar valoración</button></div><div class="hint">Nunca se inventa un precio: este valor lo pones tú y queda con fecha.</div></form>`;
    $('#manualForm').addEventListener('submit', async (e) => { e.preventDefault(); const f = new FormData(e.target); const price = parseNum(f.get('price')); if (!price) return toast('Escribe un precio válido', true); if (await mutate(() => api('POST', `/api/assets/${a.id}/price`, { price, note: f.get('note') }), 'Valoración guardada')) openAsset(a.id); });
  }
}

// ---------- MOVIMIENTOS ----------
const TYPE_LABEL = { ingreso: 'Ingreso', retiro: 'Retiro', rendimiento: 'Rendimiento', traslado: 'Traslado', compra: 'Compra', venta: 'Venta', apertura: 'Saldo inicial' };
function mvTitle(m) {
  const a = assetById(m.asset_id)?.name ?? m.asset_id;
  switch (m.type) {
    case 'traslado': return `Traslado de ${esc(a)} a ${esc(assetById(m.to_asset_id)?.name ?? '')}`;
    case 'compra': return `Compra de ${esc(a)}`;
    case 'venta': return `Venta de ${esc(a)}`;
    case 'apertura': return `Saldo inicial · ${esc(a)}`;
    default: return `${TYPE_LABEL[m.type]} · ${esc(a)}`;
  }
}
const mvSubject = (m) => { const a = esc(assetById(m.asset_id)?.name ?? m.asset_id); return m.type === 'traslado' ? `${a} → ${esc(assetById(m.to_asset_id)?.name ?? '')}` : a; };
function mvAmount(m) {
  const A0 = assetById(m.asset_id) || { currency: 'USD' };
  const cur = (v, c) => (c === 'COP' ? cop(Number(v)) : c === 'USDC' ? `${N2.format(Number(v))} USDC` : usd(Number(v)));
  switch (m.type) {
    case 'apertura': { const a = assetById(m.asset_id); return a?.kind === 'holding' ? { main: `${N9.format(Number(m.quantity))} acc.`, sub: `costo ${natf(A0, m.cost)}`, cls: '' } : { main: cur(m.quantity, a?.currency), sub: m.trm ? `TRM ${N2.format(Number(m.trm))}` : 'corte inicial', cls: '' }; }
    case 'ingreso': case 'rendimiento': return { main: '+' + cur(m.amount, m.currency), sub: m.trm ? `TRM ${N2.format(Number(m.trm))}` : '', cls: 'pos' };
    case 'retiro': return { main: MINUS + cur(m.amount, m.currency), sub: m.trm ? `TRM ${N2.format(Number(m.trm))}` : '', cls: 'neg' };
    case 'traslado': return { main: cur(m.amount, m.currency), sub: m.trm ? `TRM ${N2.format(Number(m.trm))}` : '', cls: '' };
    case 'compra': return { main: `+${N9.format(Number(m.quantity))} acc.`, sub: `a ${natf(A0, m.price)} · ${natf(A0, Number(m.quantity) * Number(m.price) + Number(m.fee || 0))}`, cls: '' };
    case 'venta': return { main: `${MINUS}${N9.format(Number(m.quantity))} acc.`, sub: `a ${natf(A0, m.price)} · ${natf(A0, Number(m.quantity) * Number(m.price) - Number(m.fee || 0))}`, cls: '' };
    default: return { main: '', sub: '', cls: '' };
  }
}
function pageMovimientos() {
  const d = S.data;
  const filters = [['todos', 'Todos'], ['ingreso', 'Ingresos'], ['compra', 'Compras'], ['venta', 'Ventas'], ['rendimiento', 'Rendimientos'], ['retiro', 'Retiros'], ['traslado', 'Traslados'], ['apertura', 'Saldos iniciales']];
  const head = `<div class="page-title reveal"><h1>Movimientos</h1><div class="acts">${S.auth?.mode === 'prod' ? '<button class="btn" data-act="export">Descargar copia</button>' : '<a class="btn" href="/api/export" download>Descargar copia</a>'}<button class="btn primary" data-act="new-mv">${ICON.plus}Registrar</button></div></div>
    <div class="fbar reveal" role="group"><button class="chip" data-mvview="movimientos" aria-pressed="${S.mvView === 'movimientos'}">Movimientos</button><button class="chip" data-mvview="cambios" aria-pressed="${S.mvView === 'cambios'}">Registro de cambios</button></div>`;
  if (S.mvView === 'cambios') {
    return head + `<div class="table reveal">${d.audit.map((a) => `<div class="audit-row"><span class="muted">${stamp(a.ts)}</span><span><b>${esc(a.action)}</b> <span class="muted">${esc(a.id)}</span></span><code>${esc(auditText(a))}</code></div>`).join('') || '<div class="audit-row">Sin cambios registrados.</div>'}</div>`;
  }
  const list = d.movements.filter((m) => S.mvFilter === 'todos' || m.type === S.mvFilter);
  let month = '', html = '';
  for (const m of list) {
    const mo = new Date(m.date + 'T12:00:00').toLocaleDateString('es-CO', { month: 'long', year: 'numeric' });
    if (mo !== month) { if (month) html += '</div>'; month = mo; html += `<div class="month">${esc(mo)}</div><div class="table reveal">`; }
    const am = mvAmount(m);
    html += `<div class="mv ${m.void ? 'void' : ''}"><div class="ico t-${m.type}">${MV_ICON[m.type] || ''}</div>
      <div class="what"><b class="t-${m.type}">${TYPE_LABEL[m.type]}</b> · ${mvSubject(m)}<small>${when(m.date)}${m.fecha_exacta === false ? ' · fecha del corte' : ''}${m.note ? ' · ' + esc(m.note) : ''}</small>${m.void ? `<small class="neg">Anulado: ${esc(m.void.reason)}</small>` : `<small class="faint">${esc(m.id)} · ${esc(m.source || '')}</small>`}</div>
      <div class="amt num ${am.cls}">${am.main}<small>${am.sub}</small></div>
      <div class="act">${m.void ? '' : `<button class="btn small ghost" data-edit-mv="${m.id}">Editar</button><button class="btn small ghost danger" data-void-mv="${m.id}">Anular</button>`}</div></div>`;
  }
  if (month) html += '</div>';
  return head + `<div class="fbar reveal" role="group">${filters.map(([k, l]) => `<button class="chip" data-mvfilter="${k}" aria-pressed="${S.mvFilter === k}">${l}</button>`).join('')}</div>${html || '<div class="card empty">No hay movimientos de este tipo.</div>'}
    <p class="foot">Los movimientos no se borran: se anulan con un motivo y el historial queda en «Registro de cambios». Para corregir un monto, anula y registra de nuevo; solo la fecha, la TRM y la nota se editan.</p>`;
}
function auditText(a) {
  const d = a.detail; if (!d) return '';
  if (a.action === 'movimiento.crear') return `${d.type} ${d.amount ?? d.quantity ?? ''} ${d.currency ?? ''} ${d.note ? '· ' + d.note : ''}`.trim();
  if (a.action === 'movimiento.anular') return `Motivo: ${d.motivo}`;
  return JSON.stringify(d).slice(0, 220);
}

// ---------- formulario de movimiento ----------
let MF = null;
const moneyAssets = () => S.data.assets.filter((a) => (a.kind === 'cash' || a.kind === 'vault') && !isClosed(a));
function optionsFor(list, sel, extra = '') {
  const by = {}; list.forEach((a) => (by[a.account] ||= []).push(a));
  return Object.entries(by).map(([acc, xs]) => `<optgroup label="${esc(acc)}">${xs.map((a) => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)} · ${a.currency}${a.kind === 'debt' ? ' · deuda' : ''}</option>`).join('')}</optgroup>`).join('') + extra;
}
const NEW_ASSET_OPT = '<option value="__new">＋ Nuevo activo…</option>';
const defaultCurrencyFor = (id) => (assetById(id)?.currency === 'COP' ? 'COP' : 'USD');

function openMovement(pre = {}) {
  const first = moneyAssets().find((a) => a.kind === 'cash') || moneyAssets()[0];
  const preAsset = pre.asset ? assetById(pre.asset) : null;
  const type = pre.type || (preAsset?.kind === 'holding' ? 'compra' : 'ingreso');
  MF = { type, date: S.data.today, asset_id: preAsset?.id || (type === 'compra' || type === 'venta' ? priced()[0]?.id : first?.id) || '', to_asset_id: pre.to || '', amount: '', currency: preAsset ? defaultCurrencyFor(preAsset.id) : pre.to ? defaultCurrencyFor(pre.to) : 'COP', trm: String(TRM()).replace('.', ','), quantity: '', price: '', fee: '', funding: 'externo', destination: 'externo', note: '' };
  renderMovementForm();
  sheetIn($('#modal'));
}
function renderMovementForm() {
  const m = $('#modal'); const f = MF; const trade = f.type === 'compra' || f.type === 'venta';
  const types = [['ingreso', 'Ingreso'], ['compra', 'Compra'], ['venta', 'Venta'], ['rendimiento', 'Rendimiento'], ['retiro', 'Retiro'], ['traslado', 'Traslado']];
  const help = { ingreso: 'Dinero que entra a tu patrimonio (salario, pago, aporte). Asígnalo a una plataforma o activo.', retiro: 'Dinero que sale de tu patrimonio (gasto, transferencia a terceros).', rendimiento: 'Intereses o dividendos recibidos: suman ganancia, no capital.', traslado: 'Mover dinero entre tus activos. No cambia el patrimonio.', compra: 'Comprar participaciones de una acción o inversión.', venta: 'Vender participaciones. La ganancia se calcula con el costo promedio.' }[f.type];
  const assetLabel = { ingreso: '¿Dónde entró?', retiro: '¿De dónde salió?', rendimiento: '¿Dónde se generó?', traslado: 'Sale de', compra: 'Activo', venta: 'Activo' }[f.type];
  const flow = f.type === 'ingreso' || f.type === 'retiro';
  const list = trade ? priced() : flow ? [...moneyAssets(), ...debtsList()] : moneyAssets();
  const tcur = assetById(f.asset_id)?.currency === 'COP' ? 'COP' : 'USD';
  const fundOpts = (key, label, ext) => `<div class="field"><label>${label}</label><select class="inp" name="${key}"><option value="externo" ${f[key] === 'externo' ? 'selected' : ''}>${ext}</option>${optionsFor(moneyAssets(), f[key])}</select></div>`;
  m.innerHTML = `<form class="sheet-in" id="mvForm" autocomplete="off" novalidate>
    <div class="sheet-h"><div><h2>Registrar movimiento</h2><p>${esc(help)}</p></div><button type="button" class="icon-btn" data-close aria-label="Cerrar">${ICON.x}</button></div>
    <div class="sheet-b">
      <div class="types" role="group" aria-label="Tipo">${types.map(([k, l]) => `<button type="button" data-type="${k}" aria-pressed="${f.type === k}">${l}</button>`).join('')}</div>
      <div class="two"><div class="field"><label>Fecha</label><input class="inp" type="date" name="date" value="${f.date}" max="${S.data.today}"></div>
        <div class="field"><label>${assetLabel}</label><select class="inp" name="asset_id">${optionsFor(list, f.asset_id, trade && !list.length ? '' : NEW_ASSET_OPT)}</select></div></div>
      ${f.type === 'traslado' ? `<div class="field"><label>Llega a</label><select class="inp" name="to_asset_id"><option value="">Elige…</option>${optionsFor([...moneyAssets(), ...debtsList()].filter((a) => a.id !== f.asset_id), f.to_asset_id)}</select></div>` : ''}
      ${trade ? `
        <div class="two"><div class="field"><label>Cantidad de participaciones</label><input class="inp" name="quantity" inputmode="decimal" placeholder="0,000000000" value="${esc(f.quantity)}"><div class="hint" data-hint="quantity"></div></div>
          <div class="field"><label>Precio por participación (USD)</label><input class="inp" name="price" inputmode="decimal" placeholder="0,00" value="${esc(f.price)}"><div class="hint" data-hint="price"></div></div></div>
        <div class="two"><div class="field"><label>Comisión (opcional)</label><input class="inp" name="fee" inputmode="decimal" placeholder="0,00" value="${esc(f.fee)}"><div class="hint" data-hint="fee"></div></div>
          ${f.type === 'compra' ? fundOpts('funding', 'Pagado con', 'Dinero externo (aporte nuevo)') : fundOpts('destination', 'El dinero llega a', 'Se retira (sale del patrimonio)')}</div>
        <div class="two"><div class="field"><label>TRM del día</label><input class="inp" name="trm" inputmode="decimal" value="${esc(f.trm)}"><div class="hint" data-hint="trm"></div></div><div class="field"><label>Total</label><div class="inp" id="tradeTotal" style="display:flex;align-items:center">—</div></div></div>`
      : `<div class="two"><div class="field"><label>Monto</label><input class="inp" name="amount" inputmode="decimal" placeholder="0" value="${esc(f.amount)}"><div class="hint" data-hint="amount"></div></div>
          <div class="field"><label>Moneda</label><select class="inp" name="currency">${['COP', 'USD'].map((c) => `<option ${f.currency === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div></div>
         <div class="field"><label>TRM del día <span class="faint">(se guarda con el movimiento)</span></label><input class="inp" name="trm" inputmode="decimal" value="${esc(f.trm)}"><div class="hint" data-hint="trm"></div></div>`}
      <div class="field"><label>Nota (opcional)</label><input class="inp" name="note" maxlength="300" placeholder="Ej.: salario de noviembre" value="${esc(f.note)}"></div>
      <div class="preview" id="preview" aria-live="polite"><span class="muted">Completa los datos para ver cómo cambia tu patrimonio.</span></div>
    </div>
    <div class="sheet-f"><button type="button" class="btn" data-close>Cancelar</button><button type="submit" class="btn primary" id="mvSubmit" disabled>Registrar</button></div></form>`;
  const form = $('#mvForm', m);
  $$('[data-type]', form).forEach((b) => b.addEventListener('click', () => {
    collect(); const was = MF.type; MF.type = b.dataset.type;
    const nowTrade = MF.type === 'compra' || MF.type === 'venta', wasTrade = was === 'compra' || was === 'venta';
    if (nowTrade !== wasTrade) MF.asset_id = (nowTrade ? priced()[0]?.id : (moneyAssets().find((a) => a.kind === 'cash') || moneyAssets()[0])?.id) || '';
    renderMovementForm();
    if (!reduced()) gsap.from($$('.sheet-b > *', $('#modal')), { y: 8, opacity: 0, duration: 0.35, stagger: 0.02, clearProps: 'transform,opacity' });
  }));
  form.addEventListener('input', () => { collect(); schedulePreview(); });
  form.addEventListener('change', (e) => {
    collect();
    if (e.target.name === 'asset_id' && e.target.value === '__new') { MF.asset_id = ''; return openAssetForm({ returnToMovement: true, kind: trade ? 'holding' : 'cash' }); }
    if (e.target.name === 'asset_id' && !trade) { if (assetById(MF.asset_id)?.currency === 'COP' && MF.currency !== 'COP') MF.currency = 'COP'; renderMovementForm(); }
    else if (e.target.name === 'to_asset_id') renderMovementForm();
    schedulePreview();
  });
  form.addEventListener('submit', submitMovement);
  schedulePreview(true);
}
function collect() {
  const form = $('#mvForm'); if (!form) return;
  for (const el of form.elements) if (el.name && el.name in MF) MF[el.name] = el.value;
  const trade = MF.type === 'compra' || MF.type === 'venta';
  const hint = (name, raw, opts) => { const h = $(`[data-hint="${name}"]`, form); if (!h) return; if (!raw) { h.textContent = ''; h.className = 'hint'; return; } const p = parseNum(raw, opts); h.className = 'hint' + (p === null ? ' bad' : ''); h.textContent = p === null ? 'Número no válido' : p === '' ? '' : `= ${nf(9).format(Number(p))}`; };
  hint('amount', MF.amount, { thousandsDot: MF.currency === 'COP' }); hint('trm', MF.trm, { thousandsDot: true }); hint('quantity', MF.quantity); hint('price', MF.price); hint('fee', MF.fee);
  if (trade) { const q = parseNum(MF.quantity), p = parseNum(MF.price), fee = parseNum(MF.fee) || '0'; const t = $('#tradeTotal', form); if (t) { const tot = Number(q) * Number(p) + (MF.type === 'compra' ? 1 : -1) * Number(fee); t.textContent = q && p ? (assetById(MF.asset_id)?.currency === 'COP' ? cop(tot) : usd(tot, false, 2)) : '—'; } }
}
function payload() {
  const f = MF, trade = f.type === 'compra' || f.type === 'venta';
  const p = { type: f.type, date: f.date, asset_id: f.asset_id, note: f.note };
  const trm = parseNum(f.trm, { thousandsDot: true }); if (trm === null) return { error: 'La TRM no es un número válido' }; p.trm = trm;
  if (trade) {
    const cc = assetById(f.asset_id)?.currency === 'COP'; const q = parseNum(f.quantity), pr = parseNum(f.price, { thousandsDot: cc }), fee = parseNum(f.fee, { thousandsDot: cc });
    if (!q || q === null) return { wait: true }; if (!pr || pr === null) return { wait: true }; if (fee === null) return { error: 'Comisión no válida' };
    Object.assign(p, { quantity: q, price: pr, fee: fee || '0' }); p[f.type === 'compra' ? 'funding' : 'destination'] = f.type === 'compra' ? f.funding : f.destination;
  } else {
    const a = parseNum(f.amount, { thousandsDot: f.currency === 'COP' });
    if (a === null) return { error: 'El monto no es un número válido' }; if (!a) return { wait: true };
    p.amount = a; p.currency = f.currency;
    if (f.type === 'traslado') { if (!f.to_asset_id) return { wait: true }; p.to_asset_id = f.to_asset_id; }
  }
  if (!p.asset_id || p.asset_id === '__new') return { wait: true };
  return { p };
}
let pvTimer = null, pvSeq = 0;
function schedulePreview(now) { clearTimeout(pvTimer); pvTimer = setTimeout(runPreview, now ? 0 : 220); }
async function runPreview() {
  const box = $('#preview'), btn = $('#mvSubmit'); if (!box) return;
  const r = payload();
  if (r.wait) { box.innerHTML = '<span class="muted">Completa los datos para ver cómo cambia tu patrimonio.</span>'; btn.disabled = true; return; }
  if (r.error) { box.innerHTML = `<span class="err">${esc(r.error)}</span>`; btn.disabled = true; return; }
  const seq = ++pvSeq;
  try {
    const out = await api('POST', '/api/movements/preview', r.p);
    if (seq !== pvSeq || !$('#preview')) return;
    const fmtU = (a, v) => (a.kind === 'holding' ? N9.format(Number(v)) : a.currency === 'COP' ? cop(Number(v)) : a.currency === 'USD' ? usd(Number(v)) : `${N6.format(Number(v))} USDC`);
    box.innerHTML = out.effects.map((e) => { const a = assetById(e.asset_id) || e; const dlt = Number(e.delta); return `<div class="ef"><span>${esc(e.name)}</span><span class="num">${fmtU(a, e.units_before)} → <b class="${dlt >= 0 ? 'pos' : 'neg'}">${fmtU(a, e.units_after)}</b></span></div>`; }).join('') || '<span class="muted">Sin cambios en los saldos.</span>';
    if (r.p.type === 'ingreso' || r.p.type === 'retiro') box.innerHTML += `<div class="muted" style="margin-top:6px;font-size:12.5px">${r.p.type === 'ingreso' ? 'Suma' : 'Resta'} a tu patrimonio. ${r.p.currency === 'COP' ? 'La TRM queda registrada para conservar el costo original.' : ''}</div>`;
    btn.disabled = false;
  } catch (e) { if (seq === pvSeq && $('#preview')) { box.innerHTML = `<span class="err">${esc(e.message)}</span>`; btn.disabled = true; } }
}
async function submitMovement(e) {
  e.preventDefault(); collect(); const r = payload(); if (!r.p) return toast(r.error || 'Completa los datos', true);
  $('#mvSubmit').disabled = true;
  if (await mutate(() => api('POST', '/api/movements', r.p), 'Movimiento registrado: tu patrimonio ya está actualizado')) sheetOut($('#modal'));
  else $('#mvSubmit')?.removeAttribute('disabled');
}

// ---------- formulario de activo nuevo ----------
let AF = null;
const ASSET_TYPES = [['stock', 'Acción / ETF'], ['crypto', 'Cripto'], ['fund', 'Fondo'], ['bond', 'Bono / TES'], ['property', 'Inmueble'], ['other', 'Otro activo'], ['vault', 'Bóveda / CDT'], ['cash', 'Efectivo / saldo'], ['debt', 'Deuda']];
const HOLD_TYPES = ['stock', 'crypto', 'fund', 'bond', 'property', 'other'];
const typeDefaults = (t) => ({ currency: ['property', 'bond', 'debt'].includes(t) ? 'COP' : t === 'vault' ? 'USDC' : 'USD', quote_mode: t === 'stock' || t === 'crypto' ? 'live' : 'manual' });
function openAssetForm(opts = {}) {
  const t = !opts.kind || opts.kind === 'holding' ? 'stock' : opts.kind;
  AF = { type: t, returnToMovement: !!opts.returnToMovement, ...typeDefaults(t) };
  renderAssetForm(); sheetIn($('#modal'));
}
function renderAssetForm() {
  const m = $('#modal'); const t = AF.type, hold = HOLD_TYPES.includes(t);
  const accs = S.data.accounts, cur = AF.currency;
  const names = { stock: 'Ej.: Acciones de Acme', crypto: 'Ej.: Bitcoin', fund: 'Ej.: Fondo de inversión', bond: 'Ej.: TES 2027', property: 'Ej.: Apartamento Chapinero', other: 'Ej.: Obra de arte', vault: 'Ej.: CDT a 12 meses', cash: 'Ej.: Cuenta de ahorros', debt: 'Ej.: Hipoteca' };
  const curOpts = t === 'debt' ? ['COP', 'USD'] : ['COP', 'USD', ...(t === 'vault' || t === 'cash' ? ['USDC'] : [])];
  const qtyLabel = t === 'crypto' ? 'Cantidad (por ejemplo, 0,00555987 BTC)' : t === 'bond' ? 'Cantidad de títulos' : t === 'debt' ? 'Saldo adeudado hoy' : hold ? 'Participaciones' : 'Saldo';
  const priceLabel = t === 'property' ? 'Valor actual estimado' : t === 'bond' ? 'Precio actual por título' : 'Precio actual por participación';
  const trmField = copOn() && cur !== 'COP' && t !== 'debt';
  m.innerHTML = `<form class="sheet-in" id="asForm" autocomplete="off" novalidate>
    <div class="sheet-h"><div><h2>Nuevo activo</h2><p>Solo se guarda lo que escribes: nada se completa por ti.</p></div><button type="button" class="icon-btn" data-close aria-label="Cerrar">${ICON.x}</button></div>
    <div class="sheet-b">
      <div class="types" role="group">${ASSET_TYPES.map(([v, l]) => `<button type="button" data-kind="${v}" aria-pressed="${t === v}">${l}</button>`).join('')}</div>
      <div class="field"><label>Nombre</label><input class="inp" name="name" maxlength="60" placeholder="${names[t]}"></div>
      <div class="two"><div class="field"><label>Plataforma o banco</label><select class="inp" name="account_id">${accs.map((a) => `<option value="${a.id}">${esc(a.label)}</option>`).join('')}<option value="" ${accs.length ? '' : 'selected'}>Otra…</option></select></div>
        <div class="field"><label>Moneda</label><select class="inp" name="currency">${curOpts.map((c) => `<option ${cur === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div></div>
      <div class="field" id="newAcc" ${accs.length ? 'hidden' : ''}><label>Nombre de la plataforma</label><input class="inp" name="account_name" maxlength="60" placeholder="Ej.: Mi banco"></div>
      ${t === 'vault' ? `<div class="two"><div class="field"><label>Tasa (% E.A.)</label><input class="inp" name="rate_pct" inputmode="decimal" placeholder="11,5"></div><div class="field"><label>Plazo (días)</label><input class="inp" name="term_days" inputmode="numeric" placeholder="90"></div></div>
        <div class="two"><div class="field"><label>Fecha de apertura</label><input class="inp" type="date" name="opened_on" max="${S.data.today}"></div><div class="field"><label>Vencimiento (opcional)</label><input class="inp" type="date" name="matures_on"></div></div>
        <label class="check"><input type="checkbox" name="auto_renew"> Se autorrenueva</label>` : ''}
      ${t === 'stock' || t === 'crypto' || t === 'fund' || t === 'other' ? `<div class="two"><div class="field"><label>${t === 'crypto' ? 'Símbolo (ej.: BTC-USD, ETH-USD)' : 'Símbolo en bolsa (opcional)'}</label><input class="inp" name="symbol" maxlength="12" placeholder="${t === 'crypto' ? 'BTC-USD' : 'NVDA'}" style="text-transform:uppercase"></div>
        <div class="field"><label>Precio</label><select class="inp" name="quote_mode"><option value="live" ${AF.quote_mode === 'live' ? 'selected' : ''}>Automático (si cotiza)</option><option value="manual" ${AF.quote_mode === 'manual' ? 'selected' : ''}>Manual</option></select></div></div>
        <div class="field" id="manualPrice" ${AF.quote_mode === 'live' ? 'hidden' : ''}><label>${priceLabel}</label><input class="inp" name="price" inputmode="decimal" placeholder="0,00"><div class="hint">Lo actualizas tú cuando quieras; queda con fecha.</div></div>
        <div class="hint">Con precio automático verifico que exista una cotización pública fiable; si no, te lo digo y puedes usar precio manual.</div>` : ''}
      ${hold && DETAIL_DEFS[t] && t !== 'stock' && t !== 'crypto' ? detailInputs(t, {}) : ''}
      ${t === 'debt' ? detailInputs('debt', {}) : ''}
      ${t === 'property' || t === 'bond' ? `<div class="two"><div class="field"><label>${priceLabel} (${cur})</label><input class="inp" name="price" inputmode="decimal" placeholder="0"></div><div class="field"><label>Fecha de la valoración</label><input class="inp" type="date" name="price_date" max="${S.data.today}" value="${S.data.today}"></div></div>` : ''}
      <div class="sub">${t === 'property' ? 'Compra' : t === 'debt' ? 'Saldo adeudado' : hold ? 'Posición actual (opcional)' : 'Saldo inicial (opcional)'}</div>
      ${t === 'property' ? `<input type="hidden" name="op_quantity" value="1"><div class="two"><div class="field"><label>Precio de compra (${cur})</label><input class="inp" name="op_cost" inputmode="decimal" placeholder="0"></div><div class="field"><label>Fecha de compra</label><input class="inp" type="date" name="op_date" max="${S.data.today}" value="${S.data.today}"></div></div>`
      : `<div class="two"><div class="field"><label>${qtyLabel}</label><input class="inp" name="op_quantity" inputmode="decimal" placeholder="0"></div>
        ${hold ? `<div class="field"><label>Total invertido (en la moneda del activo)</label><input class="inp" name="op_cost" inputmode="decimal" placeholder="0,00"></div>` : `<div class="field"><label>Fecha</label><input class="inp" type="date" name="op_date" max="${S.data.today}" value="${S.data.today}"></div>`}</div>
      ${hold ? `<div class="${trmField ? 'two' : ''}"><div class="field"><label>Fecha de compra</label><input class="inp" type="date" name="op_date" max="${S.data.today}" value="${S.data.today}"></div>${trmField ? `<div class="field"><label>TRM de compra (opcional)</label><input class="inp" name="op_trm" inputmode="decimal" placeholder="${N2.format(TRM())}"></div>` : ''}</div>` : (trmField ? `<div class="field"><label>TRM de ese día (opcional)</label><input class="inp" name="op_trm" inputmode="decimal" placeholder="${N2.format(TRM())}"></div>` : '')}`}
      <div class="preview" id="asErr" hidden></div>
    </div>
    <div class="sheet-f"><button type="button" class="btn" data-close>Cancelar</button><button type="submit" class="btn primary" id="asSubmit">Crear activo</button></div></form>`;
  const form = $('#asForm', m);
  $$('[data-kind]', form).forEach((b) => b.addEventListener('click', () => { AF.type = b.dataset.kind; Object.assign(AF, typeDefaults(AF.type)); renderAssetForm(); }));
  form.elements.account_id.addEventListener('change', (e) => { $('#newAcc', form).hidden = e.target.value !== ''; });
  form.elements.currency.addEventListener('change', (e) => { AF.currency = e.target.value; renderAssetForm(); });
  form.elements.quote_mode?.addEventListener('change', (e) => { AF.quote_mode = e.target.value; $('#manualPrice', form).hidden = e.target.value === 'live'; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); const f = new FormData(form); const g = (n) => f.get(n) ?? '';
    const err = (msg) => { const b = $('#asErr'); b.hidden = false; b.innerHTML = `<span class="err">${esc(msg)}</span>`; };
    const nums = {}; for (const n of ['rate_pct', 'price', 'op_quantity', 'op_cost', 'op_trm']) { const v = parseNum(g(n), { thousandsDot: n === 'op_trm' || (['price', 'op_cost'].includes(n) && g('currency') === 'COP') || (n === 'op_quantity' && g('currency') === 'COP' && !hold) }); if (v === null) return err('Revisa los números: hay un valor no válido'); nums[n] = v; }
    const body = { name: g('name'), kind: hold ? 'holding' : t, currency: g('currency'), account_id: g('account_id') || undefined, account_name: g('account_name'), notes: '' };
    if (hold) body.subtype = t;
    if (t === 'vault') body.vault = { rate_pct: nums.rate_pct || null, term_days: g('term_days') || null, auto_renew: f.get('auto_renew') === 'on', opened_on: g('opened_on') || null, matures_on: g('matures_on') || null };
    if (t === 'stock' || t === 'crypto' || t === 'fund' || t === 'other') { body.symbol = g('symbol'); body.quote_mode = g('quote_mode'); body.price = nums.price; }
    if (t === 'property' || t === 'bond') { body.quote_mode = 'manual'; body.price = nums.price; body.price_date = g('price_date') || undefined; if (!nums.price) return err('Indica ' + (t === 'property' ? 'el valor actual estimado' : 'el precio actual por título') + ': sin valoración el activo no suma al patrimonio.'); }
    if (DETAIL_DEFS[t] && t !== 'stock' && t !== 'crypto') { const r = readDetail(form, t); if (r.error) return err(r.error); body.detail = r.detail; }
    if (nums.op_quantity) body.opening = { quantity: nums.op_quantity, cost: hold ? nums.op_cost : '', date: g('op_date') || S.data.today, trm: nums.op_trm || null };
    $('#asSubmit').disabled = true; $('#asSubmit').textContent = 'Verificando…';
    try {
      S.data = await api('POST', '/api/assets', body);
      const created = S.data.assets.at(-1);
      toast('Activo creado'); render('update');
      if (AF.returnToMovement && created) { MF.asset_id = created.id; renderMovementForm(); } else sheetOut($('#modal'));
    } catch (ex) { if (S.gated) return; err(ex.message); $('#asSubmit').disabled = false; $('#asSubmit').textContent = 'Crear activo'; }
  });
}

// ---------- editar / anular movimiento, contraseña ----------
function openEditMv(id) {
  const mv = S.data.movements.find((m) => m.id === id); const m = $('#modal');
  m.innerHTML = `<form class="sheet-in" id="emForm" autocomplete="off"><div class="sheet-h"><div><h2>Editar ${esc(mv.id)}</h2><p>${mvTitle(mv)}. Solo se pueden cambiar fecha, TRM y nota; el cambio queda en el registro.</p></div><button type="button" class="icon-btn" data-close aria-label="Cerrar">${ICON.x}</button></div>
    <div class="sheet-b"><div class="two"><div class="field"><label>Fecha</label><input class="inp" type="date" name="date" value="${mv.date}" max="${S.data.today}"></div><div class="field"><label>TRM usada</label><input class="inp" name="trm" inputmode="decimal" value="${mv.trm ? String(mv.trm).replace('.', ',') : ''}" placeholder="Pendiente"></div></div>
    <div class="field"><label>Nota</label><input class="inp" name="note" maxlength="300" value="${esc(mv.note || '')}"></div>
    <div class="hint" style="margin-top:12px">Si completas la TRM de una compra original, el costo histórico en pesos se calcula con ella.</div></div>
    <div class="sheet-f"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary" type="submit">Guardar</button></div></form>`;
  sheetIn(m);
  $('#emForm').addEventListener('submit', async (e) => { e.preventDefault(); const f = new FormData(e.target); const trm = parseNum(f.get('trm'), { thousandsDot: true }); if (trm === null) return toast('TRM no válida', true); if (await mutate(() => api('PATCH', `/api/movements/${id}`, { date: f.get('date'), trm, note: f.get('note') }), 'Movimiento actualizado')) sheetOut(m); });
}
function openVoid(id) {
  const mv = S.data.movements.find((x) => x.id === id); const m = $('#modal');
  m.innerHTML = `<form class="sheet-in" id="vdForm" autocomplete="off"><div class="sheet-h"><div><h2>Anular ${esc(mv.id)}</h2><p>${mvTitle(mv)}. No se borra: queda tachado y su efecto se revierte.</p></div><button type="button" class="icon-btn" data-close aria-label="Cerrar">${ICON.x}</button></div>
    <div class="sheet-b"><div class="field"><label>Motivo</label><input class="inp" name="reason" maxlength="300" placeholder="Ej.: lo registré dos veces" required></div></div>
    <div class="sheet-f"><button type="button" class="btn" data-close>Cancelar</button><button class="btn danger" type="submit">Anular movimiento</button></div></form>`;
  sheetIn(m); $('#vdForm input').focus();
  $('#vdForm').addEventListener('submit', async (e) => { e.preventDefault(); if (await mutate(() => api('POST', `/api/movements/${id}/void`, { reason: new FormData(e.target).get('reason') }), 'Movimiento anulado')) sheetOut(m); });
}
function openExport() {
  const m = $('#modal');
  m.innerHTML = `<form class="sheet-in" id="exForm" autocomplete="off"><div class="sheet-h"><div><h2>Descargar copia</h2><p>Es una copia en claro de todo tu patrimonio. Confirma con el código de 6 dígitos de tu app de autenticación y guárdala en un lugar seguro.</p></div><button type="button" class="icon-btn" data-close aria-label="Cerrar">${ICON.x}</button></div>
    <div class="sheet-b"><div class="field"><label>Código de verificación</label><input class="inp" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" required></div><div class="hint bad" id="exHint" style="margin-top:10px"></div></div>
    <div class="sheet-f"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary" type="submit">Descargar</button></div></form>`;
  sheetIn(m);
  $('#exForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const h = $('#exHint'); h.textContent = '';
    const code = e.target.code.value.trim();
    try {
      const r = await fetch('/api/export', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'patrimonio' }, body: JSON.stringify({ code }) });
      if (!r.ok) { const d = await r.json().catch(() => ({})); h.textContent = d.error || 'No se pudo descargar la copia.'; return; }
      const blob = await r.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `patrimonio-${S.data.today}.json`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      toast('Copia descargada. Guárdala en un lugar seguro.'); sheetOut(m);
    } catch { h.textContent = 'Sin conexión. Inténtalo de nuevo.'; }
  });
}
function openPassword() {
  const m = $('#modal');
  m.innerHTML = `<form class="sheet-in" id="pwForm" autocomplete="off"><div class="sheet-h"><div><h2>Cambiar contraseña</h2><p>Mínimo 12 caracteres. Usa una frase larga y única; no reutilices la de tu correo.</p></div><button type="button" class="icon-btn" data-close aria-label="Cerrar">${ICON.x}</button></div>
    <div class="sheet-b"><div class="field"><label>Contraseña actual</label><input class="inp" type="password" name="p0" autocomplete="current-password" required></div>
    <div class="field"><label>Nueva contraseña</label><input class="inp" type="password" name="p1" autocomplete="new-password" minlength="12" required></div>
    <div class="field"><label>Repítela</label><input class="inp" type="password" name="p2" autocomplete="new-password" minlength="12" required></div><div class="hint" id="pwHint" style="margin-top:10px"></div></div>
    <div class="sheet-f"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary" type="submit">Guardar contraseña</button></div></form>`;
  sheetIn(m);
  $('#pwForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target, h = $('#pwHint'); h.className = 'hint bad';
    if (f.p1.value.length < 12) { h.textContent = 'Debe tener al menos 12 caracteres.'; return; }
    if (f.p1.value !== f.p2.value) { h.textContent = 'Las contraseñas no coinciden.'; return; }
    if (!f.p0.value) { h.textContent = 'Escribe tu contraseña actual.'; return; }
    const r = await changePassword(f.p1.value, f.p0.value);
    if (r.status === 401) return requireLogin(r.data);
    if (!r.ok) { h.textContent = r.data.error || 'No se pudo cambiar la contraseña.'; return; }
    toast(r.data.warning || 'Contraseña actualizada. Se cerraron tus otras sesiones.', !!r.data.warning); sheetOut(m);
  });
}

// ---------- eventos globales ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-plat],[data-tab],[data-cur],[data-open-asset],[data-act],[data-celebrate],[data-close],[data-range],[data-mvfilter],[data-mvview],[data-edit-mv],[data-void-mv],#btnRefresh,#btnTheme,#btnStatus,#btnAccount,#retryLoad,.brand');
  const inPop = e.target.closest('#popover, #menu');
  if (!inPop && !t?.matches('#btnStatus, #btnAccount')) hidePopovers();
  if (!t) return;
  if (t.matches('.brand')) { e.preventDefault(); go('resumen'); }
  else if (t.dataset.plat !== undefined) { S.plat = t.dataset.plat; if (t.dataset.tab) go(t.dataset.tab); else render('update'); }
  else if (t.dataset.tab) { go(t.dataset.tab); if (t.dataset.focus === 'vaults') requestAnimationFrame(() => $('#sec-vaults')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }
  else if (t.dataset.cur) { if (S.cur === t.dataset.cur) return; S.cur = t.dataset.cur; lsSet('pat.cur', S.cur); api('PUT', '/api/settings/display-currency', { currency: S.cur }).catch(() => {}); updateChrome(); render('update'); }
  else if (t.dataset.celebrate) replayLevel(Number(t.dataset.celebrate));
  else if (t.dataset.openAsset) openAsset(t.dataset.openAsset);
  else if (t.dataset.act === 'new-mv') { const dr = $('#drawer'); if (dr.open) dr.close(); openMovement({ asset: t.dataset.asset }); }
  else if (t.dataset.act === 'new-asset') openAssetForm({});
  else if (t.dataset.act === 'install') { hidePopovers(); window.PWA.prompt().then((r) => { if (r === 'manual') toast(window.PWA.help()); else if (r === 'accepted') toast('Instalando la app…'); }); }
  else if (t.dataset.act === 'export') openExport();
  else if (t.dataset.act === 'downloads') { hidePopovers(); location.href = '/descargas/'; }
  else if (t.dataset.act === 'pay-debt') { const dr = $('#drawer'); if (dr.open) dr.close(); openMovement({ type: 'traslado', to: t.dataset.asset }); }
  else if (t.dataset.act === 'debt-more') { const dr = $('#drawer'); if (dr.open) dr.close(); openMovement({ type: 'ingreso', asset: t.dataset.asset }); }
  else if (t.dataset.act === 'copcost') { hidePopovers(); mutate(() => api('PUT', '/api/settings/cop-cost', { enabled: !copOn() }), copOn() ? 'Costo en pesos desactivado' : 'Costo en pesos activado'); }
  else if (t.dataset.act === 'pwd') { hidePopovers(); openPassword(); }
  else if (t.dataset.act === 'logout') { hidePopovers(); doLogout(); }
  else if (t.hasAttribute('data-close')) sheetOut(t.closest('dialog') || $('#modal'));
  else if (t.dataset.range) { S.range = t.dataset.range; render('update'); }
  else if (t.dataset.mvfilter) { S.mvFilter = t.dataset.mvfilter; render('update'); }
  else if (t.dataset.mvview) { S.mvView = t.dataset.mvview; render('update'); }
  else if (t.dataset.editMv) openEditMv(t.dataset.editMv);
  else if (t.dataset.voidMv) openVoid(t.dataset.voidMv);
  else if (t.id === 'btnRefresh') { pulse(t); refreshNow(); }
  else if (t.id === 'retryLoad') load();
  else if (t.id === 'btnStatus') { const p = $('#popover'); if (!p.hidden) { hidePopovers(); return; } hidePopovers(); p.innerHTML = sourcesPopover(); popIn(p); t.setAttribute('aria-expanded', 'true'); }
  else if (t.id === 'btnAccount') { const p = $('#menu'); if (!p.hidden) { hidePopovers(); return; } hidePopovers(); p.innerHTML = accountMenu(); popIn(p); }
  else if (t.id === 'btnTheme') { const n = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = n; lsSet('pat.theme', n); updateChrome(); render('update'); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hidePopovers(); });
async function doLogout() {
  await logout(); S.data = null; S.gated = true; closeAll();
  $('#app').innerHTML = ''; gate.show('login');
}
for (const id of ['modal', 'drawer']) {
  const d = $('#' + id);
  d.addEventListener('click', (e) => { if (e.target === d) sheetOut(d); });
  d.addEventListener('cancel', (e) => { e.preventDefault(); sheetOut(d); });
  d.addEventListener('close', () => { pxHandle?.destroy(); pxHandle = null; if (!dialogOpen() && S.data && !S.gated) render('update'); });
}

// ---------- arranque ----------
async function boot() {
  if (new URLSearchParams(location.search).get('mock') === 'auth') await import('./mock-auth.js');
  $('#app').innerHTML = '<div class="skeleton"></div>';
  initAurora(); initMagnets();
  let sess;
  try { sess = await getSession(); }
  catch (e) { $('#app').innerHTML = `<div class="card"><h2>Sin conexión</h2><p class="empty">${esc(e.message)}</p><button class="btn" id="retryBoot">Reintentar</button></div>`; $('#retryBoot').addEventListener('click', boot); return; }
  S.auth = sess;
  onSession(sess);
}
window.addEventListener('resize', (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => { if ($('#nav')) updateChrome(true); }, 150); }; })());
boot();
// (sin window.__S: el estado descifrado no se expone a ningún script de la página)
