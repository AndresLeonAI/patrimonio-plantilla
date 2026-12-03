// Emblemas de nivel y de logro, dibujados desde los datos del motor (lib/wealth.mjs): cada nivel tiene su paleta y su geometría propias.
// No hay imágenes: todo es SVG vectorial, nítido en cualquier tamaño.
import { esc } from './format.js';

let uidN = 0;
const pt = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
/** Polígono regular con un vértice hacia arriba. */
const poly = (sides, r, cx = 100, cy = 100, rot = -Math.PI / 2) => Array.from({ length: sides }, (_, i) => pt(cx, cy, r, rot + (i * 2 * Math.PI) / sides).map((v) => v.toFixed(2)).join(',')).join(' ');
const star = (points, ro, ri, cx = 100, cy = 100) => Array.from({ length: points * 2 }, (_, i) => pt(cx, cy, i % 2 ? ri : ro, -Math.PI / 2 + (i * Math.PI) / points).map((v) => v.toFixed(2)).join(',')).join(' ');

/**
 * Emblema del nivel. `state`: unlocked | current | confirming | locked. Las capas llevan clases (`e-ring`, `e-body`, `e-ray`, `e-core`, `e-num`)
 * para que la celebración las dibuje una a una.
 */
export function emblem(L, { state = 'unlocked', label = true } = {}) {
  const id = `em${++uidN}`, [c1, c2, c3] = L.colors, E = L.emblem;
  const sides = E.sides || 0;
  const body = sides ? `<polygon class="e-body" points="${poly(sides, 62)}" fill="url(#${id}m)" stroke="${c2}" stroke-width="1.6" stroke-linejoin="round"/>` : `<circle class="e-body" cx="100" cy="100" r="62" fill="url(#${id}m)" stroke="${c2}" stroke-width="1.6"/>`;
  const inner = sides ? `<polygon class="e-core" points="${poly(sides, 49)}" fill="url(#${id}i)" stroke="${c1}" stroke-opacity=".55" stroke-width="1" stroke-linejoin="round"/>` : `<circle class="e-core" cx="100" cy="100" r="49" fill="url(#${id}i)" stroke="${c1}" stroke-opacity=".55" stroke-width="1"/>`;
  let rings = '';
  for (let i = 0; i < E.rings; i++) rings += `<circle class="e-ring" cx="100" cy="100" r="${72 + i * 7.5}" fill="none" stroke="${i % 2 ? c1 : c2}" stroke-opacity="${(0.62 - i * 0.12).toFixed(2)}" stroke-width="${i === 0 ? 1.4 : 0.8}" ${i % 2 ? 'stroke-dasharray="2 5"' : ''}/>`;
  let rays = '';
  for (let i = 0; i < E.rays; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / E.rays, p1 = pt(100, 100, 68 + E.rings * 7.5, a), p2 = pt(100, 100, 92, a);
    rays += `<line class="e-ray" x1="${p1[0].toFixed(1)}" y1="${p1[1].toFixed(1)}" x2="${p2[0].toFixed(1)}" y2="${p2[1].toFixed(1)}" stroke="${c2}" stroke-width="1.6" stroke-linecap="round"/>`;
  }
  const starSvg = E.star ? `<polygon class="e-star" points="${star(8, 40, 17)}" fill="${c1}" fill-opacity=".16" stroke="${c2}" stroke-opacity=".55" stroke-width=".8"/>` : '';
  const num = String(L.n).padStart(2, '0');
  const svg = `<svg class="emb ${state}" viewBox="0 0 200 200" role="img" aria-label="${label ? esc(`Emblema del nivel ${L.n}: ${L.name}`) : ''}" ${label ? '' : 'aria-hidden="true"'} focusable="false">
    <defs>
      <linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c2}"/><stop offset=".45" stop-color="${c1}"/><stop offset="1" stop-color="${c3}"/></linearGradient>
      <radialGradient id="${id}i" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="${c1}" stop-opacity=".55"/><stop offset=".6" stop-color="${c3}"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></radialGradient>
      <radialGradient id="${id}g" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${c1}" stop-opacity=".55"/><stop offset="1" stop-color="${c1}" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <clipPath id="${id}c">${sides ? `<polygon points="${poly(sides, 62)}"/>` : '<circle cx="100" cy="100" r="62"/>'}</clipPath>
    </defs>
    <circle class="e-glow" cx="100" cy="100" r="98" fill="url(#${id}g)"/>
    ${rings}${rays}${body}${inner}${starSvg}
    <g clip-path="url(#${id}c)"><rect class="e-sheen" x="-80" y="30" width="46" height="150" fill="url(#${id}s)" transform="rotate(18 100 100)"/></g>
    <text class="e-num" x="100" y="${E.star ? 117 : 118}" text-anchor="middle" font-size="46" fill="${c2}" font-family="'Instrument Serif', Georgia, serif" font-style="italic">${num}</text>
  </svg>`;
  return svg;
}

// ---- logros: insignia hexagonal con glifo propio ----
const GLYPH = {
  'first-100': { t: '100' }, 'first-500': { t: '500' }, 'first-1k': { t: '1K' }, 'first-10k': { t: '10K' },
  'first-investment': { d: 'M5 19 11 12l4 3 5-8M15 7h5v5' },
  'first-100-returns': { d: 'M6 19v-6M12 19V7M18 19v-9M4 19h16' },
  'first-1k-returns': { t: '+1K' },
  'consistent-investor': { d: 'M5 6h14v13H5zM5 10h14M9 4v4M15 4v4M9 14h2M13 14h2' },
  'diversification-master': { d: 'M12 4v8l6.5 4.5M12 4a8 8 0 1 0 6.5 12.5' },
  'passive-income-builder': { d: 'M4 12a8 8 0 0 1 14-5M20 4v5h-5M20 12a8 8 0 0 1-14 5M4 20v-5h5' },
};
const FAMILY_COLOR = { patrimonio: ['#e8c88f', '#fff1cf', '#2a2010'], 'inversión': ['#6fd3c0', '#c8f5ec', '#0d2a26'], rendimientos: ['#62dcae', '#c9f7e5', '#0e2b20'], 'hábito': ['#9b8cff', '#d6cfff', '#1c1643'], estructura: ['#f08fb0', '#ffd3e2', '#3a1626'], 'ingreso pasivo': ['#9db4ff', '#d9e3ff', '#14203f'] };

export function badge(A, { size = 64 } = {}) {
  const id = `bd${++uidN}`, [c1, c2, c3] = FAMILY_COLOR[A.family] || FAMILY_COLOR.patrimonio, g = GLYPH[A.id] || { t: '★' };
  const st = A.unlocked ? 'unlocked' : A.confirming ? 'confirming' : 'locked';
  return `<svg class="bdg ${st}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true" focusable="false">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c2}"/><stop offset=".5" stop-color="${c1}"/><stop offset="1" stop-color="${c3}"/></linearGradient></defs>
    <polygon points="${poly(6, 29, 32, 32)}" fill="url(#${id})" stroke="${c2}" stroke-width="1.2" stroke-linejoin="round"/>
    <polygon points="${poly(6, 23.5, 32, 32)}" fill="${c3}" fill-opacity=".88" stroke="${c1}" stroke-opacity=".5" stroke-width=".8" stroke-linejoin="round"/>
    ${g.t ? `<text x="32" y="${g.t.length > 2 ? 37 : 38.5}" text-anchor="middle" font-size="${g.t.length > 2 ? 15 : 19}" font-weight="600" fill="${c2}" font-family="'Instrument Serif', Georgia, serif" font-style="italic">${g.t}</text>`
      : `<g transform="translate(20 20) scale(1)" fill="none" stroke="${c2}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><svg viewBox="0 0 24 24" width="24" height="24" overflow="visible"><path d="${g.d}"/></svg></g>`}
  </svg>`;
}

/** Peldaño de la escalera: la altura sube con el nivel. */
export function stairSvg(levels, nw) {
  const W = 1040, H = 330, pad = 24, n = levels.length, sw = (W - pad * 2) / n, base = H - 52;
  const step = (i) => 34 + ((base - 60) * i) / Math.max(1, n - 1);
  let out = `<svg class="stair-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Escalera de patrimonio: ${n} niveles" focusable="false"><defs>`;
  levels.forEach((L) => { out += `<linearGradient id="st${L.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${L.colors[1]}" stop-opacity=".95"/><stop offset="1" stop-color="${L.colors[0]}" stop-opacity=".18"/></linearGradient>`; });
  out += '</defs>';
  levels.forEach((L, i) => {
    const x = pad + i * sw, h = step(i), y = base - h, cls = L.status === 'confirming' ? 'confirming' : L.status;
    out += `<g class="st-step ${cls}" data-i="${i}" transform="translate(${x.toFixed(1)} 0)">
      <rect class="st-fill" x="3" y="${y.toFixed(1)}" width="${(sw - 6).toFixed(1)}" height="${h.toFixed(1)}" rx="6" fill="url(#st${L.id})"/>
      <rect class="st-top" x="3" y="${y.toFixed(1)}" width="${(sw - 6).toFixed(1)}" height="3" rx="1.5" fill="${L.colors[1]}"/>
      <text class="st-n" x="${(sw / 2).toFixed(1)}" y="${(y + 24).toFixed(1)}" text-anchor="middle">${String(L.n).padStart(2, '0')}</text>
      <text class="st-t" x="${(sw / 2).toFixed(1)}" y="${base + 20}" text-anchor="middle">${fmtK(L.threshold)}</text>
      ${L.status === 'current' ? `<g class="st-here"><circle cx="${(sw / 2).toFixed(1)}" cy="${(y - 18).toFixed(1)}" r="7" fill="${L.colors[1]}"/><circle class="st-ping" cx="${(sw / 2).toFixed(1)}" cy="${(y - 18).toFixed(1)}" r="7" fill="none" stroke="${L.colors[1]}"/></g>` : ''}
    </g>`;
  });
  return out + '</svg>';
}
export const fmtK = (v) => (v >= 1e6 ? `${v / 1e6}M` : v >= 1000 ? `${v / 1000}K` : String(v));
