// Gráficas SVG propias: línea con relleno, referencia, lectura al deslizar; sparkline; anillo de distribución.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
import { $ } from './format.js';
import { gsap, reduced, drawPath, fadeIn } from './motion.js';

/** Curva monótona cúbica (sin sobreimpulsos): ideal para series de precios. */
function monotone(pts) {
  const n = pts.length;
  if (n < 2) return '';
  if (n === 2) return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}L${pts[1][0].toFixed(1)},${pts[1][1].toFixed(1)}`;
  const dx = [], m = [], t = new Array(n);
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0] || 1e-6; m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) { // limitador de Fritsch–Carlson
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${(pts[i][0] + h).toFixed(1)},${(pts[i][1] + t[i] * h).toFixed(1)} ${(pts[i + 1][0] - h).toFixed(1)},${(pts[i + 1][1] - t[i + 1] * h).toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
  }
  return d;
}

const NS = 'http://www.w3.org/2000/svg';
let uid = 0;

/**
 * lineChart(box, { series:[{points:[[t,v]], color, area, width, dash}], ref:{value,label,color}|null,
 *   height, tip:(t, values[])=>html, onScrub:(info|null)=>void, xTicks:(t)=>string, animate })
 * El primer elemento de `series` gobierna el cursor.
 */
export function lineChart(box, opts) {
  const { series, ref = null, height = 240, tip, onScrub, xTicks, animate = true, padX = 0, padTop = 22, padBottom = 30 } = opts;
  const id = 'c' + (++uid);
  let ro = null, dead = false;

  function paint(withAnim) {
    if (dead) return;
    const W = Math.max(260, box.clientWidth || 700), H = height;
    const prim = series[0].points;
    const all = series.flatMap((s) => s.points);
    const t0 = Math.min(...prim.map((p) => p[0])), t1 = Math.max(...prim.map((p) => p[0]));
    let lo = Math.min(...all.map((p) => p[1]), ...(ref ? [ref.value] : [])), hi = Math.max(...all.map((p) => p[1]), ...(ref ? [ref.value] : []));
    const pad = (hi - lo) * 0.16 || Math.abs(hi) * 0.02 || 1; lo -= pad; hi += pad;
    const X = (t) => padX + ((t - t0) / (t1 - t0 || 1)) * (W - padX * 2);
    const Y = (v) => padTop + (1 - (v - lo) / (hi - lo)) * (H - padTop - padBottom);
    const xy = (s) => s.points.map((p) => [X(p[0]), Y(p[1])]);
    const base = H - padBottom;

    const grid = [0, 1, 2, 3].map((i) => { const y = padTop + (i / 3) * (H - padTop - padBottom); return `<line x1="${padX}" x2="${W - padX}" y1="${y}" y2="${y}" stroke="var(--hair)" stroke-dasharray="2 7"/>`; }).join('');
    const defs = series.map((s, i) => s.area ? `<linearGradient id="${id}g${i}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".30"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient>` : '').join('');
    const paths = series.map((s, i) => {
      const pts = xy(s), d = monotone(pts);
      const area = s.area && pts.length > 1 ? `<path class="area" d="${d}L${pts.at(-1)[0].toFixed(1)},${base}L${pts[0][0].toFixed(1)},${base}Z" fill="url(#${id}g${i})"/>` : '';
      const line = `<path class="ln" data-i="${i}" d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2.4}" stroke-linecap="round" stroke-linejoin="round" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''}/>`;
      const dots = s.dots ? pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="3.6" fill="var(--bg)" stroke="${s.color}" stroke-width="2"/>`).join('') : '';
      return area + line + dots;
    }).join('');
    const refLine = ref ? `<g class="ref"><line x1="${padX}" x2="${W - padX}" y1="${Y(ref.value)}" y2="${Y(ref.value)}" stroke="${ref.color || 'var(--gold)'}" stroke-width="1.4" stroke-dasharray="3 6" opacity=".8"/><text x="${W - padX - 2}" y="${Y(ref.value) - 8}" text-anchor="end" font-size="11.5" fill="${ref.color || 'var(--gold)'}" font-weight="600" stroke="var(--glass-solid)" stroke-width="4" paint-order="stroke" stroke-linejoin="round">${ref.label}</text></g>` : '';
    const lab = (t, a) => `<text x="${a === 'start' ? padX : a === 'end' ? W - padX : X(t)}" y="${H - 8}" text-anchor="${a}" font-size="12" fill="var(--faint)">${xTicks ? xTicks(t) : ''}</text>`;
    const mid = (t0 + t1) / 2;
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Gráfica"><defs>${defs}</defs>${grid}${refLine}${paths}${xTicks ? lab(t0, 'start') + (t1 - t0 > 86400000 * 3 || true ? lab(mid, 'middle') : '') + lab(t1, 'end') : ''}
      <line class="cl" y1="${padTop}" y2="${base}" stroke="var(--line-2)" opacity="0"/><circle class="cc" r="6.5" fill="${series[0].color}" stroke="var(--bg)" stroke-width="3" opacity="0"/><rect class="hit" x="0" y="0" width="${W}" height="${H}" fill="transparent"/></svg><div class="tip"></div>`;

    if (withAnim && animate) {
      const lines = box.querySelectorAll('.ln');
      lines.forEach((p, i) => { if (series[i].dash) fadeIn(p, 0.4, 0.8); else drawPath(p, { duration: 1.5 }); });
      fadeIn(box.querySelectorAll('.area'), 0.5, 1.2);
      fadeIn(box.querySelectorAll('.ref'), 0.7, 0.8);
    }

    const hit = $('.hit', box), tipEl = $('.tip', box), cl = $('.cl', box), cc = $('.cc', box);
    const nearest = (x) => { let bi = 0, bd = Infinity; for (let i = 0; i < prim.length; i++) { const d = Math.abs(X(prim[i][0]) - x); if (d < bd) { bd = d; bi = i; } else if (d > bd) break; } return bi; };
    const move = (ev) => {
      const r = hit.getBoundingClientRect(), x = ((ev.clientX - r.left) / r.width) * W;
      const i = nearest(x), p = prim[i], px = X(p[0]), py = Y(p[1]);
      cl.setAttribute('x1', px); cl.setAttribute('x2', px); cl.setAttribute('opacity', 1);
      cc.setAttribute('cx', px); cc.setAttribute('cy', py); cc.setAttribute('opacity', 1);
      const others = series.map((s) => { let b = s.points[0], bd = Infinity; for (const q of s.points) { const d = Math.abs(q[0] - p[0]); if (d < bd) { bd = d; b = q; } } return b[1]; });
      if (tip) {
        tipEl.innerHTML = tip(p[0], others);
        const tw = tipEl.offsetWidth || 120, left = Math.min(Math.max((px / W) * r.width, tw / 2 + 4), r.width - tw / 2 - 4);
        tipEl.style.left = left + 'px'; tipEl.style.top = Math.max(18, (py / H) * r.height - 14) + 'px'; tipEl.style.opacity = 1;
      }
      onScrub?.({ t: p[0], values: others, index: i });
    };
    const leave = () => { tipEl.style.opacity = 0; cl.setAttribute('opacity', 0); cc.setAttribute('opacity', 0); onScrub?.(null); };
    hit.addEventListener('pointermove', move); hit.addEventListener('pointerdown', move); hit.addEventListener('pointerleave', leave); hit.addEventListener('pointercancel', leave);
  }

  paint(true);
  let last = box.clientWidth, timer;
  if (window.ResizeObserver) {
    ro = new ResizeObserver(() => { if (Math.abs(box.clientWidth - last) < 2) return; last = box.clientWidth; clearTimeout(timer); timer = setTimeout(() => paint(false), 120); });
    ro.observe(box);
  }
  return { destroy() { dead = true; ro?.disconnect(); } };
}

/** Sparkline sin ejes. `tone`: 'auto' (verde/rojo según tendencia) o un color CSS. */
export function sparkline(box, points, { tone = 'auto', height = 56, animate = true } = {}) {
  if (!points || points.length < 2) { box.innerHTML = ''; return; }
  const W = Math.max(60, box.clientWidth || 120), H = height, p = 4;
  const vs = points.map((q) => q[1]), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const t0 = points[0][0], t1 = points.at(-1)[0];
  const xy = points.map((q) => [p + ((q[0] - t0) / (t1 - t0 || 1)) * (W - p * 2), p + (1 - (q[1] - lo) / span) * (H - p * 2)]);
  const color = tone === 'auto' ? (vs.at(-1) >= vs[0] ? 'var(--pos)' : 'var(--neg)') : tone;
  const id = 's' + (++uid), d = monotone(xy);
  box.innerHTML = `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path class="area" d="${d}L${xy.at(-1)[0].toFixed(1)},${H}L${xy[0][0].toFixed(1)},${H}Z" fill="url(#${id})"/><path class="ln" d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/><circle cx="${xy.at(-1)[0].toFixed(1)}" cy="${xy.at(-1)[1].toFixed(1)}" r="0" fill="${color}"/></svg>`;
  if (animate) { drawPath($('.ln', box), { duration: 1.2 }); fadeIn($('.area', box), 0.4, 1); }
}

/** Anillo de distribución. slices: [{key,label,pct(0..1),color}] */
export function donut(box, slices, { centerBig = '', centerSmall = '' } = {}) {
  const R = 78, C = 2 * Math.PI * R, gap = slices.length > 1 ? 5 : 0;
  let acc = 0;
  const segs = slices.map((s) => {
    const len = Math.max(0, s.pct * C - gap), off = -acc * C; acc += s.pct;
    return `<circle class="seg" data-key="${esc(s.key)}" cx="100" cy="100" r="${R}" fill="none" stroke="${s.color}" stroke-width="16" stroke-linecap="round" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${off.toFixed(2)}"/>`;
  }).join('');
  box.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="${R}" fill="none" stroke="var(--hair)" stroke-width="16"/>${segs}</svg><div class="ctr"><b class="num">${esc(centerBig)}</b><small>${esc(centerSmall)}</small></div>`;
  if (!reduced()) {
    gsap.fromTo(box.querySelectorAll('.seg'), { opacity: 0, strokeWidth: 4 }, { opacity: 1, strokeWidth: 16, duration: 1, stagger: 0.12, ease: 'expo.out' });
  }
  return {
    highlight(key) {
      box.querySelectorAll('.seg').forEach((el) => { el.style.opacity = !key || el.dataset.key === key ? 1 : 0.22; el.style.transition = 'opacity .25s'; });
    },
    setCenter(big, small) { const b = box.querySelector('.ctr b'), s = box.querySelector('.ctr small'); if (b) b.textContent = big; if (s) s.textContent = small; },
  };
}
export { NS };
