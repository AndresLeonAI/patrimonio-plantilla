// My Wealth Journey: niveles patrimoniales y logros. Módulo PURO (sin E/S): lee el patrimonio ya calculado y su historial y devuelve el estado de
// la progresión. Nunca modifica datos financieros.
//
// Reglas (ver docs/JOURNEY.md):
//  • El nivel se mide sobre el PATRIMONIO NETO real en USD (activos valorados con precio y TRM de mercado, menos deudas). Un ingreso de dinero no es
//    «ganancia», pero sí aumenta el patrimonio: por eso un nivel solo se CONFIRMA cuando el patrimonio se mantiene en o sobre el umbral en dos cortes
//    diarios consecutivos. Un depósito pasajero (entra y sale el mismo día) no desbloquea nada.
//  • Los traslados entre cuentas son neutros para el patrimonio (el libro ya los trata así), así que nada se cuenta dos veces.
//  • Lo desbloqueado queda registrado (state.wealth.unlocked) y no se pierde si el mercado baja después; el progreso hacia el siguiente sí es en vivo.
//  • Los logros solo se desbloquean con condiciones verificables sobre los datos reales; ninguno depende de la interfaz.

/** Para añadir un nivel basta con agregar un objeto a esta lista (en orden ascendente de `threshold`). La interfaz se dibuja desde aquí. */
export const LEVELS = [
  { n: 1, id: 'genesis', name: 'Genesis', threshold: 0, colors: ['#8fa3ad', '#d5dee3', '#27333a'], emblem: { sides: 0, rays: 0, rings: 1, star: false },
    message: 'Todo patrimonio empieza con un punto de partida. El tuyo ya está en marcha.' },
  { n: 2, id: 'first-capital', name: 'First Capital', threshold: 2000, colors: ['#c27c4a', '#f3bf8f', '#33200f'], emblem: { sides: 3, rays: 0, rings: 1, star: false },
    message: 'Dos mil dólares de capital propio. Dejaste de ahorrar para empezar a construir.' },
  { n: 3, id: 'capital-builder', name: 'Capital Builder', threshold: 5000, colors: ['#b08d57', '#ecd09b', '#2d2312'], emblem: { sides: 4, rays: 0, rings: 2, star: false },
    message: 'Cinco mil. La base ya tiene forma: cada aporte nuevo se apoya sobre algo sólido.' },
  { n: 4, id: 'five-figures', name: 'Five Figures', threshold: 10000, colors: ['#6f8fb8', '#bcd2f2', '#16212f'], emblem: { sides: 5, rays: 0, rings: 2, star: false },
    message: 'Cinco cifras. Lo que viene ya no es empezar: es acelerar.' },
  { n: 5, id: 'wealth-architect', name: 'Wealth Architect', threshold: 15000, colors: ['#3fae8a', '#9ae6c8', '#0f2a22'], emblem: { sides: 6, rays: 0, rings: 2, star: false },
    message: 'Quince mil, y una estructura que ya se sostiene sola. Estás diseñando, no improvisando.' },
  { n: 6, id: 'twenty-thousand-club', name: 'Twenty Thousand Club', threshold: 20000, colors: ['#4a6fe0', '#a5b9ff', '#101a3d'], emblem: { sides: 6, rays: 6, rings: 2, star: false },
    message: 'Veinte mil. Entras en un club donde el interés compuesto empieza a trabajar para ti.' },
  { n: 7, id: 'emerging-investor', name: 'Emerging Investor', threshold: 25000, colors: ['#8a63e0', '#cdb6ff', '#1e1238'], emblem: { sides: 7, rays: 7, rings: 2, star: false },
    message: 'Veinticinco mil. Ya no eres alguien que prueba: eres un inversionista en ascenso.' },
  { n: 8, id: 'capital-strategist', name: 'Capital Strategist', threshold: 50000, colors: ['#d9608a', '#ffb7d0', '#3a1022'], emblem: { sides: 8, rays: 8, rings: 3, star: false },
    message: 'Cincuenta mil. Cada decisión de asignación pesa; es momento de pensar como estratega.' },
  { n: 9, id: 'wealth-accelerator', name: 'Wealth Accelerator', threshold: 75000, colors: ['#e0703a', '#ffc796', '#3a1a0a'], emblem: { sides: 9, rays: 9, rings: 3, star: false },
    message: 'Setenta y cinco mil. Tres cuartas partes del camino a los seis dígitos.' },
  { n: 10, id: 'six-figures-club', name: 'Six Figures Club', threshold: 100000, colors: ['#cfd6e4', '#ffffff', '#222a3a'], emblem: { sides: 10, rays: 10, rings: 3, star: false },
    message: 'Seis cifras. Cien mil dólares construidos con constancia: un hito que cambia lo que es posible.' },
  { n: 11, id: 'wealth-operator', name: 'Wealth Operator', threshold: 250000, colors: ['#e8c88f', '#fff1cf', '#2a2010'], emblem: { sides: 12, rays: 12, rings: 3, star: true },
    message: 'Un cuarto de millón. Ya no persigues el patrimonio: lo operas.' },
  { n: 12, id: 'half-million', name: 'Half Million', threshold: 500000, colors: ['#6fd3c0', '#c6b8ff', '#0f2a30'], emblem: { sides: 14, rays: 14, rings: 4, star: true },
    message: 'Medio millón. La mitad del primer millón: la parte más difícil del camino quedó atrás.' },
  { n: 13, id: 'millionaire', name: 'Millionaire', threshold: 1000000, colors: ['#ffd27a', '#fff6dc', '#33260a'], emblem: { sides: 16, rays: 16, rings: 4, star: true },
    message: 'Un millón de dólares. Diez años de disciplina, convertidos en un hecho.' },
];

const DAY = 86400000;
const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
const dayNum = (d) => Math.floor(Date.parse(d + 'T00:00:00Z') / DAY);

/** Serie diaria confiable: un punto por fecha, sin cortes incompletos (falta algún precio). */
export function seriesOf(snapshots) {
  const by = new Map();
  for (const s of snapshots || []) {
    if (!s || s.incomplete || !/^\d{4}-\d{2}-\d{2}$/.test(s.date || '')) continue;
    const usd = Number(s.total_usd);
    if (!Number.isFinite(usd)) continue;
    by.set(s.date, { date: s.date, usd, gain: num(s.gain_usd) });
  }
  return [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Primera fecha en que `pick(punto) >= umbral` se mantiene en dos cortes diarios CONSECUTIVOS de la serie; null si aún no se confirma. */
export function confirmedDate(series, threshold, pick = (p) => p.usd) {
  for (let i = 0; i + 1 < series.length; i++) {
    if (pick(series[i]) >= threshold && pick(series[i + 1]) >= threshold) return series[i].date;
  }
  return null;
}

/** Fecha estimada para llegar a `target` según el ritmo reciente (regresión lineal de los últimos 30 días); null si no hay datos suficientes. */
export function estimateEta(series, nw, target, today) {
  const recent = series.filter((p) => dayNum(p.date) >= dayNum(today) - 30);
  if (recent.length < 4) return null;
  const x0 = dayNum(recent[0].date), xs = recent.map((p) => dayNum(p.date) - x0), ys = recent.map((p) => p.usd);
  const span = xs[xs.length - 1];
  if (span < 6) return null;
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  if (sxx === 0) return null;
  const slope = sxy / sxx;                       // USD por día
  if (!(slope > 0)) return null;
  const days = Math.ceil(Math.max(0, target - nw) / slope);
  if (days > 3650) return null;
  const d = new Date(Date.parse(today + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10);
  return { days, date: d, slope_per_day: Math.round(slope * 100) / 100, basis_days: span, basis_points: n };
}

// ---------------- logros ----------------
const CLASS_OF = (a) => (a.kind === 'vault' ? 'bovedas' : a.kind === 'cash' ? 'efectivo' : a.kind === 'holding' ? ({ stock: 'acciones', crypto: 'cripto', fund: 'fondos', bond: 'renta_fija', property: 'inmuebles', other: 'otros' }[a.subtype || 'stock'] || 'otros') : null);
const CLASS_LABEL = { bovedas: 'Bóvedas', efectivo: 'Efectivo', acciones: 'Acciones', cripto: 'Cripto', fondos: 'Fondos', renta_fija: 'Renta fija', inmuebles: 'Inmuebles', otros: 'Otros' };

function investmentMonths(movements, kindOf) {
  const months = new Set();
  for (const m of movements) {
    if (m.void) continue;
    const a = kindOf(m.asset_id), b = kindOf(m.to_asset_id);
    const isInv = m.type === 'compra'
      || ((m.type === 'ingreso' || m.type === 'traslado') && ((m.type === 'ingreso' && (a === 'vault' || a === 'holding')) || (m.type === 'traslado' && b === 'vault')));
    if (isInv && /^\d{4}-\d{2}/.test(m.date || '')) months.add(m.date.slice(0, 7));
  }
  return [...months].sort();
}
const nextMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };

/** Racha de meses consecutivos con inversión; devuelve la mejor racha, la racha actual y el mes en que se alcanzó `need`. */
export function monthStreak(months, need, thisMonth) {
  let best = 0, run = 0, prev = null, hitAt = null;
  for (const mo of months) {
    run = prev && nextMonth(prev) === mo ? run + 1 : 1; prev = mo;
    if (run > best) best = run;
    if (run === need && !hitAt) hitAt = mo;
  }
  const last = months[months.length - 1];
  const live = last && (last === thisMonth || nextMonth(last) === thisMonth) ? run : 0;
  return { best, current: live, hitAt };
}

function passiveIncomeUsd(view) {
  let usd = 0;
  const trm = num(view.fx?.usd_cop_rate) || 1;
  for (const a of view.assets || []) {
    if (a.kind === 'vault' && a.vault?.rate != null) usd += num(a.value_usd) * num(a.vault.rate);
    else if (a.kind === 'holding' && a.subtype === 'bond' && a.detail?.coupon_rate && a.detail?.face_value) {
      const annual = num(a.units) * num(a.detail.face_value) * num(a.detail.coupon_rate) / 100;
      usd += a.currency === 'COP' ? annual / trm : annual;
    } else if (a.kind === 'holding' && a.subtype === 'property' && a.detail?.rent_monthly) usd += num(a.detail.rent_monthly) * 12 / trm;
  }
  return usd;
}

export const ACHIEVEMENTS = [
  { id: 'first-100', name: 'First $100', desc: 'Tu patrimonio neto supera los US$ 100 (confirmado en dos cortes diarios).', family: 'patrimonio' },
  { id: 'first-500', name: 'First $500', desc: 'Tu patrimonio neto supera los US$ 500.', family: 'patrimonio' },
  { id: 'first-1k', name: 'First $1,000', desc: 'Tu patrimonio neto supera los US$ 1.000.', family: 'patrimonio' },
  { id: 'first-10k', name: 'First $10K', desc: 'Tu patrimonio neto supera los US$ 10.000.', family: 'patrimonio' },
  { id: 'first-investment', name: 'First Investment', desc: 'Registraste tu primera inversión: bóveda, acción, fondo, cripto, bono o inmueble.', family: 'inversión' },
  { id: 'first-100-returns', name: 'First $100 in Investment Returns', desc: 'Tus inversiones de mercado acumulan al menos US$ 100 de ganancia (no realizada más realizada).', family: 'rendimientos' },
  { id: 'first-1k-returns', name: 'First $1K in Returns', desc: 'Tu ganancia total acumulada supera los US$ 1.000.', family: 'rendimientos' },
  { id: 'consistent-investor', name: 'Consistent Investor', desc: 'Invertiste en 3 meses calendario consecutivos (compras o depósitos en bóvedas).', family: 'hábito' },
  { id: 'diversification-master', name: 'Diversification Master', desc: 'Tienes al menos 4 clases de activos distintas, cada una con 5 % o más de tus activos.', family: 'estructura' },
  { id: 'passive-income-builder', name: 'Passive Income Builder', desc: 'Tus bóvedas, cupones y arriendos proyectan al menos US$ 100 de ingreso pasivo al año.', family: 'ingreso pasivo' },
];

function evalAchievements(ctx) {
  const { nw, series, view, movements, today } = ctx;
  const out = {};
  const nwAch = (id, T) => {
    const d = confirmedDate(series, T);
    out[id] = { unlocked: !!d, confirming: !d && nw >= T, date: d, progress: Math.min(1, nw / T), detail: `${Math.round(Math.min(1, nw / T) * 100)} % de US$ ${T.toLocaleString('en-US')}` };
  };
  nwAch('first-100', 100); nwAch('first-500', 500); nwAch('first-1k', 1000); nwAch('first-10k', 10000);

  const kindOf = (id) => (view.assets || []).find((a) => a.id === id)?.kind ?? ctx.kinds?.get(id) ?? null;
  const invDates = movements.filter((m) => !m.void && ['apertura', 'compra', 'ingreso', 'traslado'].includes(m.type)
    && (['vault', 'holding'].includes(kindOf(m.type === 'traslado' ? m.to_asset_id : m.asset_id)))).map((m) => m.date).sort();
  out['first-investment'] = { unlocked: invDates.length > 0, date: invDates[0] ?? null, progress: invDates.length ? 1 : 0, detail: invDates.length ? `${invDates.length} movimientos de inversión registrados` : 'Aún no hay inversiones registradas' };

  const mkt = (view.assets || []).filter((a) => a.kind === 'holding');
  const mktGain = mkt.reduce((s, a) => s + num(a.unrealized_usd) + num(a.realized_usd), 0);
  const gdate = confirmedDate(series, 100, (p) => p.gain);
  out['first-100-returns'] = { unlocked: mktGain >= 100 && (!!gdate || series.length < 2), confirming: mktGain >= 100 && !gdate && series.length >= 2, date: gdate, progress: Math.max(0, Math.min(1, mktGain / 100)), detail: `Ganancia de inversiones: US$ ${mktGain.toFixed(2)}` };
  const totalGain = num(view.totals?.gain_usd);
  const g1k = confirmedDate(series, 1000, (p) => p.gain);
  out['first-1k-returns'] = { unlocked: !!g1k, confirming: !g1k && totalGain >= 1000, date: g1k, progress: Math.max(0, Math.min(1, totalGain / 1000)), detail: `Ganancia total: US$ ${totalGain.toFixed(2)}` };

  const months = investmentMonths(movements, kindOf);
  const st = monthStreak(months, 3, today.slice(0, 7));
  out['consistent-investor'] = { unlocked: st.best >= 3, date: st.hitAt ? `${st.hitAt}-01` : null, progress: Math.min(1, Math.max(st.current, st.best >= 3 ? 3 : st.current) / 3), detail: `Racha actual: ${st.current} de 3 meses (mejor: ${st.best})` };

  const assetsTotal = num(view.totals?.assets_usd) || num(view.totals?.value_usd);
  const byClass = {};
  for (const a of view.assets || []) { const c = CLASS_OF(a); if (!c || a.value_usd == null) continue; byClass[c] = (byClass[c] || 0) + Math.max(0, num(a.value_usd)); }
  const big = Object.entries(byClass).filter(([, v]) => assetsTotal > 0 && v / assetsTotal >= 0.05).map(([c]) => CLASS_LABEL[c]);
  out['diversification-master'] = { unlocked: big.length >= 4, date: null, progress: Math.min(1, big.length / 4), detail: `${big.length} de 4 clases (${big.join(', ') || 'ninguna'})` };

  const passive = passiveIncomeUsd(view);
  out['passive-income-builder'] = { unlocked: passive >= 100, date: null, progress: Math.min(1, passive / 100), detail: `Proyección anual: US$ ${passive.toFixed(2)}` };
  return out;
}

/**
 * Estado completo de la progresión.
 * @param {{state:object, view:object, today:string}} a  `view` = salida de computeView (patrimonio ya valorado).
 */
export function computeJourney({ state, view, today }) {
  const nw = num(view.totals?.value_usd);
  const series = seriesOf(state.snapshots);
  const recorded = state.wealth?.unlocked || {};
  const movements = state.movements || [];

  // niveles: confirmados (histórico + registro) y alcanzados sin confirmar
  const levels = LEVELS.map((L) => {
    let date = L.threshold === 0 ? (series[0]?.date ?? today) : confirmedDate(series, L.threshold);
    const rec = recorded['level:' + L.id]?.at ?? null;
    if (rec && (!date || rec < date)) date = rec;
    const unlocked = !!date;
    return { ...L, unlocked, unlocked_at: date, reached: nw >= L.threshold, ratio: L.threshold ? Math.min(1, nw / L.threshold) : 1 };
  });
  let curIdx = 0;
  levels.forEach((L, i) => { if (L.unlocked) curIdx = i; });
  const current = levels[curIdx];
  const next = levels[curIdx + 1] || null;
  const pending = levels.slice(curIdx + 1).filter((L) => L.reached).pop() || null;   // alcanzado hoy, falta confirmarlo en un segundo corte

  let progress = 1, distance = 0, eta = null;
  if (next) {
    const span = next.threshold - current.threshold;
    progress = Math.max(0, Math.min(1, (nw - current.threshold) / span));
    distance = Math.max(0, next.threshold - nw);
    eta = distance > 0 ? estimateEta(series, nw, next.threshold, today) : null;
  }
  const status = (L, i) => (i < curIdx ? 'unlocked' : i === curIdx ? 'current' : pending && L.n <= pending.n ? 'confirming' : 'locked');
  const out = levels.map((L, i) => ({ n: L.n, id: L.id, name: L.name, threshold: L.threshold, colors: L.colors, emblem: L.emblem, message: L.message, status: status(L, i), unlocked_at: L.unlocked_at, ratio: L.ratio }));
  const next3 = levels.slice(curIdx + 1, curIdx + 4).map((L, k) => {
    const base = levels[curIdx + k].threshold;
    return { n: L.n, id: L.id, name: L.name, threshold: L.threshold, remaining: Math.max(0, L.threshold - nw), progress: Math.max(0, Math.min(1, (nw - base) / (L.threshold - base))) };
  });

  const kinds = new Map((view.assets || []).map((a) => [a.id, a.kind]));
  const ach = evalAchievements({ nw, series, view, movements, today, kinds });
  const achievements = ACHIEVEMENTS.map((A) => {
    const r = ach[A.id]; const rec = recorded['ach:' + A.id]?.at ?? null;
    const unlocked = r.unlocked || !!rec;
    const date = r.date && rec ? (r.date < rec ? r.date : rec) : (r.date || rec || null);
    return { ...A, unlocked, confirming: !unlocked && !!r.confirming, date, progress: unlocked ? 1 : r.progress, detail: r.detail };
  });

  // lo que hay que registrar (lo hace el servicio al guardar): nuevos niveles/logros confirmados que aún no constan
  const toRecord = [];
  for (const L of levels) if (L.unlocked && !recorded['level:' + L.id]) toRecord.push({ key: 'level:' + L.id, at: L.unlocked_at });
  for (const A of achievements) if (A.unlocked && !recorded['ach:' + A.id]) toRecord.push({ key: 'ach:' + A.id, at: A.date || today });

  return {
    net_worth_usd: nw, current: out[curIdx], next: next ? out[curIdx + 1] : null, pending: pending ? { n: pending.n, id: pending.id, name: pending.name, threshold: pending.threshold } : null,
    progress, distance_usd: distance, eta, levels: out, next3, history: out.filter((L) => L.unlocked_at).sort((a, b) => (a.unlocked_at < b.unlocked_at ? -1 : a.unlocked_at > b.unlocked_at ? 1 : a.n - b.n)),
    achievements, trajectory: series.map((p) => ({ date: p.date, usd: p.usd })), to_record: toRecord,
    basis: 'Patrimonio neto real en USD (activos a precio de mercado menos deudas). Un nivel se confirma cuando el patrimonio se mantiene en o sobre el umbral en dos cortes diarios consecutivos.',
  };
}
