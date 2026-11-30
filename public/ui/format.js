// Formato es-CO (miles con punto, decimales con coma) y utilidades de texto.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
export const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };

export const nf = (max, min = 0) => new Intl.NumberFormat('es-CO', { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: 'always' });
export const N0 = nf(0), N1 = nf(1, 1), N2 = nf(2, 2), N4 = nf(4, 4), N6 = nf(6, 2), N9 = nf(9);
export const MINUS = '−';
export const sgn = (n, plus = false) => (n < 0 ? MINUS : plus && n > 0 ? '+' : '');
export const rnd = (n, d) => Math.round(n * 10 ** d) / 10 ** d; // el signo sale del valor ya redondeado (nunca «−$ 0»)
export const cop = (n, plus) => { const r = rnd(n, 0); return `${sgn(r, plus)}$ ${N0.format(Math.abs(r))}`; };
export const usd = (n, plus, d = 2) => { const r = rnd(n, d); return `${sgn(r, plus)}US$ ${nf(d, d).format(Math.abs(r))}`; };
export const pctf = (f, plus = true) => { if (f == null || Number.isNaN(f)) return '—'; const r = rnd(f * 100, 2); return `${sgn(r, plus)}${N2.format(Math.abs(r))} %`; };
export const gcls = (n) => (n > 0.005 ? 'pos' : n < -0.005 ? 'neg' : '');

export const when = (iso, opt = { day: 'numeric', month: 'short', year: 'numeric' }) => (iso ? new Date(String(iso).length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('es-CO', { ...opt, timeZone: String(iso).length === 10 ? undefined : 'America/Bogota' }) : '—');
export const hhmm = (iso) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Bogota' });
export const stamp = (iso) => (iso ? new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const ago = (iso) => {
  if (!iso) return null;
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'ahora'; if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`; return `hace ${Math.floor(s / 86400)} d`;
};

/** Entrada numérica tolerante: «3.000.000», «3,5», «0.123456789». Devuelve '' (vacío), null (inválido) o cadena canónica. */
export function parseNum(raw, { thousandsDot = false } = {}) {
  let s = String(raw ?? '').trim().replace(/\s|\$|usdc|usd|cop|us/gi, '');
  if (!s) return '';
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  else if (thousandsDot && /^\d{1,3}\.\d{3}$/.test(s)) s = s.replace('.', '');
  return /^\d+(\.\d+)?$/.test(s) ? s : null;
}
export const COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)'];
