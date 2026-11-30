// Movimiento con GSAP (cargado localmente como vendor/gsap.min.js). Si GSAP no estuviera, todo funciona sin animar.
import { $, $$ } from './format.js';

export const gsap = window.gsap || null;
const mq = matchMedia('(prefers-reduced-motion: reduce)');
export const reduced = () => mq.matches || !gsap;
const fine = matchMedia('(hover: hover) and (pointer: fine)');

if (gsap) gsap.defaults({ ease: 'power3.out', duration: 0.6 });

/** Entrada escalonada de los bloques `.reveal` de un contenedor. */
export function reveal(root, { y = 22, stagger = 0.07 } = {}) {
  const els = $$('.reveal', root);
  if (reduced() || !els.length) return;
  gsap.fromTo(els, { y, opacity: 0, scale: 0.985 }, { y: 0, opacity: 1, scale: 1, duration: 0.8, stagger, ease: 'expo.out', clearProps: 'transform,opacity' });
}

const prev = new Map(); // clave → último valor mostrado (para animar solo lo que cambia)

/**
 * Anima cifras: `<span data-count="clave" data-v="123.4" data-fmt="cop|usd|usd4|pct|n2">`.
 * En la primera carga cuenta desde cero; después solo anima (y destella) lo que cambió.
 */
export function animateCounts(root, formatters, { first = false } = {}) {
  for (const el of $$('[data-count]', root)) {
    const key = el.dataset.count, to = Number(el.dataset.v), fmt = formatters[el.dataset.fmt] || String;
    if (!Number.isFinite(to)) continue;
    const before = prev.get(key);
    prev.set(key, to);
    const from = before == null ? (first ? 0 : to) : before;
    if (reduced() || from === to) { el.textContent = fmt(to); continue; }
    const o = { v: from };
    const dir = to > from ? 'up' : 'dn';
    gsap.to(o, {
      v: to, duration: before == null ? 1.5 : 0.9, ease: before == null ? 'expo.out' : 'power2.out',
      onUpdate: () => { el.textContent = fmt(o.v); },
      onComplete: () => { el.textContent = fmt(to); },
    });
    if (before != null && !el.dataset.noflash) {
      el.classList.remove('flash-up', 'flash-dn'); void el.offsetWidth; el.classList.add(dir === 'up' ? 'flash-up' : 'flash-dn');
    }
  }
}
export const forgetCounts = () => prev.clear();

/** Mueve un indicador (píldora) bajo el botón activo de un contenedor. */
export function slideIndicator(container, indSel, activeSel, { instant = false } = {}) {
  const ind = $(indSel, container), act = $(activeSel, container);
  if (!ind || !act) return;
  const x = act.offsetLeft, w = act.offsetWidth;
  if (reduced() || instant) { if (gsap) gsap.set(ind, { x, width: w }); else { ind.style.transform = `translateX(${x}px)`; ind.style.width = w + 'px'; } return; }
  gsap.to(ind, { x, width: w, duration: 0.5, ease: 'expo.out' });
}

/** Panel/diálogo: abre con resorte suave. */
export function sheetIn(dlg, side = false) {
  if (!dlg.open) dlg.showModal();
  if (reduced()) return;
  const mobile = innerWidth <= 820;
  gsap.fromTo(dlg, side && !mobile ? { x: 60, opacity: 0 } : { y: mobile ? 80 : 26, opacity: 0, scale: mobile ? 1 : 0.975 }, { x: 0, y: 0, scale: 1, opacity: 1, duration: 0.6, ease: 'expo.out', clearProps: 'transform,opacity' });
  const kids = $$('.sheet-b > *', dlg).slice(0, 14);
  gsap.fromTo(kids, { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.55, stagger: 0.035, delay: 0.1, clearProps: 'transform,opacity' });
}
/** Cierra con fundido (el diálogo nativo se cierra al terminar). */
export function sheetOut(dlg) {
  if (!dlg.open) return;
  if (reduced()) { dlg.close(); return; }
  const mobile = innerWidth <= 820;
  gsap.to(dlg, { y: mobile ? 60 : 14, opacity: 0, duration: 0.22, ease: 'power2.in', onComplete: () => { dlg.close(); gsap.set(dlg, { clearProps: 'transform,opacity' }); } });
}

export function toastIn(el) {
  if (reduced()) return () => el.remove();
  gsap.fromTo(el, { y: 24, opacity: 0, scale: 0.94 }, { y: 0, opacity: 1, scale: 1, duration: 0.5, ease: 'back.out(1.6)' });
  return () => gsap.to(el, { y: 10, opacity: 0, duration: 0.25, onComplete: () => el.remove() });
}

export function shake(el) {
  if (reduced() || !el) return;
  gsap.fromTo(el, { x: -9 }, { x: 0, duration: 0.6, ease: 'elastic.out(1.2, 0.3)', clearProps: 'transform' });
}

export function spin(el, on) {
  if (reduced() || !el) return;
  if (on) gsap.to(el, { rotation: '+=360', duration: 0.9, ease: 'power2.inOut', repeat: -1 });
  else { gsap.killTweensOf(el); gsap.to(el, { rotation: 0, duration: 0.3 }); }
}

export function pulse(el) {
  if (reduced() || !el) return;
  gsap.fromTo(el, { scale: 1 }, { scale: 1.12, duration: 0.25, yoyo: true, repeat: 1, ease: 'power2.out' });
}

/** Botones «magnéticos»: siguen el puntero unos píxeles (solo con ratón). */
export function initMagnets() {
  if (!gsap) return;
  document.addEventListener('pointermove', (e) => {
    if (!fine.matches || reduced()) return;
    const b = e.target.closest?.('.btn.primary, .fab');
    if (!b) return;
    const r = b.getBoundingClientRect();
    gsap.to(b, { x: (e.clientX - r.left - r.width / 2) * 0.18, y: (e.clientY - r.top - r.height / 2) * 0.28, duration: 0.35, overwrite: 'auto' });
  });
  document.addEventListener('pointerout', (e) => {
    const b = e.target.closest?.('.btn.primary, .fab');
    if (b && !b.contains(e.relatedTarget)) gsap.to(b, { x: 0, y: 0, duration: 0.6, ease: 'elastic.out(1, 0.45)', overwrite: 'auto' });
  });
}

/** Aurora de fondo: deriva lenta y casi imperceptible. */
export function initAurora() {
  if (reduced()) return;
  $$('.aurora i').forEach((el, i) => {
    gsap.to(el, { x: (i % 2 ? -1 : 1) * (60 + i * 30), y: (i === 1 ? 1 : -1) * (50 + i * 20), scale: 1.08 + i * 0.04, duration: 18 + i * 5, ease: 'sine.inOut', yoyo: true, repeat: -1 });
  });
}

/** Barras que crecen y trazos que se dibujan. */
export function growBars(root) {
  if (reduced()) return;
  gsap.fromTo($$('.bar i', root), { scaleX: 0 }, { scaleX: 1, duration: 1.1, stagger: 0.08, ease: 'expo.out', delay: 0.25 });
}
export function drawPath(path, { duration = 1.4, delay = 0 } = {}) {
  if (!path || reduced()) return;
  const len = path.getTotalLength();
  gsap.fromTo(path, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration, delay, ease: 'power2.inOut', onComplete: () => { path.style.strokeDasharray = ''; path.style.strokeDashoffset = ''; } });
}
export function fadeIn(els, delay = 0.2, duration = 0.9) {
  if (reduced() || !els || (els.length === 0)) return;
  gsap.fromTo(els, { opacity: 0 }, { opacity: 1, duration, delay, clearProps: 'opacity' });
}
