// Celebración de nivel: secuencia GSAP (destello → emblema que se arma capa por capa → partículas → contador → mensaje → siguiente meta).
// Cada nivel intensifica la puesta en escena (tier 1 sobrio, 2 con ondas de choque, 3 con doble oleada). Respeta prefers-reduced-motion.
import { $, $$, esc } from './format.js';
import { gsap, reduced } from './motion.js';
import { emblem } from './wealth.js';

const usd0 = (n) => 'US$ ' + new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0, useGrouping: 'always' }).format(Math.round(n));
let busy = null;

/** Partículas en canvas (ligero: un solo canvas, DPR acotado, se detiene al terminar). */
function burst(canvas, { x, y, colors, count, rays, tier }) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const resize = () => { canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  resize();
  const P = [];
  const make = (n, wave = 0) => {
    for (let i = 0; i < n; i++) {
      const dir = rays && Math.random() < 0.55 ? -Math.PI / 2 + (Math.floor(Math.random() * rays) * 2 * Math.PI) / rays + (Math.random() - 0.5) * 0.16 : Math.random() * Math.PI * 2;
      const sp = (wave ? 2.5 : 3.5) + Math.random() * (wave ? 6 : 9);
      P.push({ x, y, vx: Math.cos(dir) * sp, vy: Math.sin(dir) * sp, r: 0.8 + Math.random() * (tier > 1 ? 2.6 : 2), life: 0, ttl: 70 + Math.random() * 80, c: colors[(Math.random() * colors.length) | 0], g: 0.045 + Math.random() * 0.05, spin: (Math.random() - 0.5) * 0.3, a: Math.random() * 6, bar: tier > 2 && Math.random() < 0.3 });
    }
  };
  make(count);
  let wave2 = tier > 2 ? 28 : -1, alive = true;
  const tick = () => {
    if (!alive) return;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.globalCompositeOperation = 'lighter';
    if (wave2 >= 0 && --wave2 === 0) make(Math.round(count * 0.6), 1);
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i]; p.life++;
      p.vx *= 0.985; p.vy = p.vy * 0.985 + p.g; p.x += p.vx; p.y += p.vy; p.a += p.spin;
      const k = 1 - p.life / p.ttl;
      if (k <= 0) { P.splice(i, 1); continue; }
      ctx.globalAlpha = Math.min(1, k * 1.4); ctx.fillStyle = p.c;
      if (p.bar) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillRect(-p.r * 2.2, -p.r * 0.45, p.r * 4.4, p.r * 0.9); ctx.restore(); }
      else { ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.4 + k * 0.7), 0, 6.283); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    if (!P.length && wave2 < 0) { alive = false; gsap.ticker.remove(tick); ctx.clearRect(0, 0, innerWidth, innerHeight); }
  };
  gsap.ticker.add(tick);
  return () => { alive = false; gsap.ticker.remove(tick); ctx.clearRect(0, 0, innerWidth, innerHeight); };
}

const chars = (s) => [...s].map((c) => `<span class="ch" style="display:inline-block">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('');

/**
 * Muestra la celebración de un nivel. Devuelve una promesa que se resuelve al cerrarla.
 * @param {object} L nivel (de journey.levels)  @param {object} ctx { nw, prev, next, fmtGoal }
 */
export function celebrateLevel(L, { nw, prevThreshold = 0, next = null, distance = 0, progress = 0, also = [] } = {}) {
  if (busy) return busy.then(() => celebrateLevel(L, { nw, prevThreshold, next, distance, progress, also }));
  const tier = L.n <= 4 ? 1 : L.n <= 9 ? 2 : 3;
  const motion = !reduced();
  const root = document.createElement('div');
  root.className = 'cele'; root.style.setProperty('--lv', L.colors[0]); root.style.setProperty('--lv2', L.colors[1]); root.style.setProperty('--lv3', L.colors[2]);
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', `Nivel desbloqueado: ${L.name}`);
  root.innerHTML = `<canvas class="cele-fx" aria-hidden="true"></canvas><div class="cele-flash" aria-hidden="true"></div><div class="cele-rings" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="cele-stage">
      <div class="cele-emb">${emblem(L, { state: 'current' })}</div>
      <div class="cele-eyebrow">Nivel ${String(L.n).padStart(2, '0')} desbloqueado</div>
      <h2 class="cele-name">${chars(L.name)}</h2>
      <div class="cele-amount"><span class="num" id="celeNum">${usd0(prevThreshold)}</span></div>
      <p class="cele-msg">${esc(L.message)}</p>
      ${also.length ? `<p class="cele-also">${also.length > 3 ? `También desbloqueaste ${also.length} niveles anteriores` : `También desbloqueaste: ${also.map(esc).join(', ')}`}</p>` : ''}
      ${next ? `<div class="cele-next"><div class="cele-next-h"><span>Siguiente meta · <b>${esc(next.name)}</b></span><span class="num">${usd0(next.threshold)}</span></div><div class="cele-bar"><i></i></div><small>Faltan ${usd0(distance)} · ${(progress * 100).toFixed(0)} % del camino</small></div>` : '<div class="cele-next"><small>Has llegado a la cima de la escalera.</small></div>'}
      <button class="btn primary cele-go" type="button">Continuar</button>
    </div>`;
  document.body.appendChild(root);
  const prevFocus = document.activeElement;
  const go = $('.cele-go', root);
  const emb = $('.cele-emb', root), svg = $('svg', root);
  const num = $('#celeNum', root), bar = $('.cele-bar i', root);
  const stopFx = { fn: null };
  let resolve; const done = new Promise((r) => { resolve = r; });
  busy = done;
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    document.removeEventListener('keydown', onKey, true);
    stopFx.fn?.();
    document.body.classList.remove('cele-open');
    const fin = () => { root.remove(); busy = null; try { prevFocus?.focus?.(); } catch { /* sin foco previo */ } resolve(); };
    if (motion) gsap.to(root, { opacity: 0, duration: 0.45, ease: 'power2.in', onComplete: fin }); else fin();
  };
  const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  go.addEventListener('click', close);
  document.body.classList.add('cele-open');
  go.focus({ preventScroll: true });

  const final = () => { num.textContent = usd0(nw); if (bar) bar.style.transform = `scaleX(${Math.max(0.02, progress)})`; };
  if (!motion) { final(); return done; }

  // ---- secuencia ----
  const layers = { rings: $$('.e-ring', svg), rays: $$('.e-ray', svg), body: $$('.e-body, .e-core', svg), star: $$('.e-star', svg), num: $$('.e-num', svg), glow: $$('.e-glow', svg) };
  const r = () => { const b = emb.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; };
  const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
  gsap.set(root, { opacity: 0 });
  gsap.set(emb, { scale: 0.35, rotate: -18, opacity: 0, transformOrigin: '50% 50%' });
  gsap.set([layers.rings, layers.rays, layers.body, layers.star, layers.num, layers.glow].flat(), { opacity: 0, svgOrigin: '100 100' });
  gsap.set([$('.cele-eyebrow', root), $('.cele-amount', root), $('.cele-msg', root), $('.cele-also', root), $('.cele-next', root), go].filter(Boolean), { opacity: 0, y: 18 });
  gsap.set($$('.ch', root), { opacity: 0, y: 26, filter: 'blur(8px)' });
  if (bar) gsap.set(bar, { scaleX: 0 });
  for (const c of layers.rings) { const len = c.getTotalLength?.() || 600; gsap.set(c, { strokeDasharray: c.getAttribute('stroke-dasharray') ? c.getAttribute('stroke-dasharray') : len, strokeDashoffset: c.getAttribute('stroke-dasharray') ? 0 : len }); }

  tl.to(root, { opacity: 1, duration: 0.4, ease: 'power1.out' }, 0)
    .fromTo($('.cele-flash', root), { opacity: 0 }, { opacity: 0.85, duration: 0.12, ease: 'power1.in' }, 0.1)
    .to($('.cele-flash', root), { opacity: 0, duration: 0.9, ease: 'power2.out' }, 0.24)
    .to(emb, { scale: 1, rotate: 0, opacity: 1, duration: 1.15, ease: 'expo.out' }, 0.2)
    .to(layers.glow, { opacity: 1, duration: 1.2 }, 0.25)
    .to(layers.rings, { opacity: 1, strokeDashoffset: 0, duration: 1.1, stagger: 0.14, ease: 'power2.inOut' }, 0.3)
    .fromTo(layers.body, { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.7, stagger: 0.1, ease: 'back.out(1.5)' }, 0.55)
    .to(layers.star, { opacity: 1, duration: 0.6 }, 0.9)
    .to(layers.rays, { opacity: 1, duration: 0.5, stagger: { each: 0.025, from: 'start' } }, 0.8)
    .to(layers.num, { opacity: 1, duration: 0.6 }, 1.0)
    .add(() => {
      const { x, y } = r();
      stopFx.fn = burst($('.cele-fx', root), { x, y, colors: [L.colors[0], L.colors[1], '#ffffff', L.colors[1]], count: 70 + L.n * 12, rays: L.emblem.rays, tier });
    }, 0.95)
    .to($$('.ch', root), { opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.9, stagger: 0.045, ease: 'expo.out', clearProps: 'filter' }, 1.05)
    .to($('.cele-eyebrow', root), { opacity: 1, y: 0, duration: 0.7 }, 0.95)
    .to($('.cele-amount', root), { opacity: 1, y: 0, duration: 0.6 }, 1.35)
    .add(() => { const o = { v: prevThreshold }; gsap.to(o, { v: nw, duration: 1.7, ease: 'power2.out', onUpdate: () => { num.textContent = usd0(o.v); }, onComplete: () => { num.textContent = usd0(nw); } }); }, 1.4)
    .to($('.cele-msg', root), { opacity: 1, y: 0, duration: 0.9 }, 2.0)
    .to([$('.cele-also', root), $('.cele-next', root)].filter(Boolean), { opacity: 1, y: 0, duration: 0.8 }, 2.5)
    .to(go, { opacity: 1, y: 0, duration: 0.6 }, 3.0);
  if (tier >= 2) {
    $$('.cele-rings i', root).forEach((el, i) => tl.fromTo(el, { scale: 0.2, opacity: 0.7 }, { scale: 3.2 + i * 0.7, opacity: 0, duration: 1.6 + i * 0.25, ease: 'power2.out' }, 0.95 + i * 0.18));
    tl.fromTo(emb, { y: 0 }, { y: -6, duration: 0.18, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 1.0);
  }
  if (bar) tl.to(bar, { scaleX: Math.max(0.02, progress), duration: 1.6, ease: 'expo.out' }, 2.7);
  if (tier >= 3) tl.fromTo($('.cele-stage', root), { x: -6 }, { x: 0, duration: 0.8, ease: 'elastic.out(1.6, 0.25)' }, 1.0);
  // brillo que cruza el emblema una vez armado, y respiración suave
  const sheen = $('.e-sheen', svg);
  if (sheen) tl.fromTo(sheen, { x: 0 }, { x: 260, duration: 1.4, ease: 'power2.inOut' }, 1.6);
  tl.add(() => { gsap.to(layers.glow, { opacity: 0.55, duration: 2.4, yoyo: true, repeat: -1, ease: 'sine.inOut' }); }, 2.6);
  root.addEventListener('click', (e) => { if (e.target === root && tl.time() > 3) close(); });
  return done;
}

/** Aviso discreto para un logro desbloqueado. */
export function celebrateAchievement(A, badgeHtml, toastRoot) {
  const el = document.createElement('div');
  el.className = 'toast ach-toast';
  el.innerHTML = `<span class="ach-toast-b">${badgeHtml}</span><span><small>Logro desbloqueado</small><b>${esc(A.name)}</b></span>`;
  toastRoot.appendChild(el);
  if (!reduced()) { gsap.fromTo(el, { y: 26, opacity: 0, scale: 0.94 }, { y: 0, opacity: 1, scale: 1, duration: 0.6, ease: 'back.out(1.6)' }); gsap.fromTo($('.ach-toast-b', el), { rotate: -40, scale: 0.4 }, { rotate: 0, scale: 1, duration: 0.9, ease: 'elastic.out(1, 0.5)', delay: 0.1 }); }
  setTimeout(() => { if (reduced()) el.remove(); else gsap.to(el, { y: 10, opacity: 0, duration: 0.3, onComplete: () => el.remove() }); }, 6500);
}
