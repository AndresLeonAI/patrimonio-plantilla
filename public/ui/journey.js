// «My Wealth Journey»: página, tarjeta del tablero y animaciones (GSAP + ScrollTrigger). Solo dibuja lo que calcula lib/wealth.mjs.
import { $, $$, esc, when } from './format.js';
import { gsap, reduced } from './motion.js';
import { emblem, badge, stairSvg } from './wealth.js';
import { lineChart } from './charts.js';

const ST = window.ScrollTrigger || null;
if (gsap && ST) gsap.registerPlugin(ST);

const usd = (n, d = 2) => 'US$ ' + new Intl.NumberFormat('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' }).format(n);
const usd0 = (n) => usd(n, 0);
const pct = (f) => `${Math.round(f * 100)} %`;
const lvStyle = (L) => `--lv:${L.colors[0]};--lv2:${L.colors[1]};--lv3:${L.colors[2]}`;

let gctx = null;
/** Libera animaciones y disparadores de la página anterior. */
export function teardownJourney() {
  if (gctx) { gctx.revert(); gctx = null; }
  if (ST) ST.getAll().forEach((t) => t.kill());
}

function etaLine(j) {
  if (!j.next) return 'Estás en el nivel más alto de la escalera.';
  if (j.pending && j.pending.n >= j.next.n) return `Ya superaste ${usd0(j.pending.threshold)}: el nivel se confirma con el próximo corte diario (un depósito pasajero no desbloquea nada).`;
  if (j.eta) return `Con el ritmo de los últimos ${j.eta.basis_days} días (${usd(j.eta.slope_per_day)} diarios entre aportes y rendimientos) llegarías a <b>${esc(j.next.name)}</b> hacia el <b>${esc(when(j.eta.date))}</b>, en unos ${j.eta.days} días. Es una estimación orientativa.`;
  return 'La fecha estimada aparece cuando hay una semana de historial y el patrimonio crece a un ritmo positivo.';
}

/** Tarjeta compacta del tablero. */
export function journeyMini(j) {
  const L = j.current, nx = j.next;
  return `<button class="card jmini reveal" data-tab="journey" style="${lvStyle(L)}" aria-label="Abrir My Wealth Journey, nivel ${L.n} ${esc(L.name)}">
    <span class="jmini-emb">${emblem(L, { state: 'current', label: false })}</span>
    <span class="jmini-main">
      <span class="eyebrow">Nivel ${String(L.n).padStart(2, '0')} · My Wealth Journey</span>
      <span class="jmini-name serif">${esc(L.name)}</span>
      ${nx ? `<span class="jbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(j.progress * 100)}" aria-label="Progreso hacia ${esc(nx.name)}"><i data-p="${j.progress}" style="transform:scaleX(${j.progress})"></i></span>
      <span class="jmini-s"><b>${usd(j.distance_usd)}</b> para <b>${esc(nx.name)}</b> · ${pct(j.progress)}</span>` : '<span class="jmini-s">Cima de la escalera alcanzada.</span>'}
    </span>
    <span class="jmini-go" aria-hidden="true">›</span>
  </button>`;
}

/** Página completa. */
export function journeyPage(j) {
  const L = j.current, nx = j.next, nw = j.net_worth_usd;
  const stateCls = j.pending && j.next && j.pending.n >= j.next.n ? 'pending' : '';
  const ms = j.next3.map((m, i) => {
    const ratio = Math.max(0, Math.min(1, nw / m.threshold));
    const lv = j.levels.find((x) => x.id === m.id);
    return `<div class="ms jcard reveal-st" style="${lvStyle(lv)}"><span class="ms-emb">${emblem(lv, { state: 'locked', label: false })}</span>
      <div class="ms-b"><span class="eyebrow">${i === 0 ? 'Próxima meta' : `Meta ${i + 1}`} · nivel ${String(m.n).padStart(2, '0')}</span><b class="serif ms-name">${esc(m.name)}</b>
      <span class="ms-t num">${usd0(m.threshold)}</span>
      <span class="jbar sm"><i data-p="${ratio}" style="transform:scaleX(${ratio})"></i></span>
      <small>Faltan <b class="num">${usd(m.remaining)}</b> · ${pct(ratio)}</small></div></div>`;
  }).join('');
  const hist = j.history.map((h) => `<li class="hi reveal-st" style="${lvStyle(h)}"><span class="hi-emb">${emblem(h, { state: h.status === 'current' ? 'current' : 'unlocked', label: false })}</span>
      <div><b class="serif">${esc(h.name)}</b><small>Nivel ${String(h.n).padStart(2, '0')} · ${usd0(h.threshold)}</small></div><time datetime="${esc(h.unlocked_at)}">${esc(when(h.unlocked_at))}</time>
      <button class="btn sm ghost" data-celebrate="${h.n}" aria-label="Ver la celebración del nivel ${esc(h.name)}">Revivir</button></li>`).join('');
  const nUn = j.achievements.filter((a) => a.unlocked).length;
  const ach = j.achievements.map((a) => `<article class="ach jcard reveal-st ${a.unlocked ? 'on' : a.confirming ? 'cf' : 'off'}" data-ach="${esc(a.id)}">
      <span class="ach-b">${badge(a)}</span>
      <div class="ach-t"><b>${esc(a.name)}</b><small>${esc(a.desc)}</small>
      ${a.unlocked ? `<span class="ach-s ok">Desbloqueado${a.date ? ' · ' + esc(when(a.date)) : ''}</span>` : a.confirming ? '<span class="ach-s cf">Cumplido hoy · se confirma con el próximo corte</span>'
        : `<span class="jbar sm"><i data-p="${a.progress}" style="transform:scaleX(${a.progress})"></i></span><span class="ach-s">${esc(a.detail)}</span>`}</div></article>`).join('');
  return `
  <section class="card jhero reveal ${stateCls}" style="${lvStyle(L)}" aria-label="Nivel actual">
    <div class="jhero-glow" aria-hidden="true"></div>
    <div class="jhero-emb" id="jEmb">${emblem(L, { state: 'current' })}</div>
    <div class="jhero-b">
      <span class="eyebrow">My Wealth Journey · Nivel ${String(L.n).padStart(2, '0')} de ${j.levels.length}</span>
      <h1 class="jname serif">${esc(L.name)}</h1>
      <div class="jnw"><span class="num" data-count="jny.nw" data-v="${nw}" data-fmt="usdS" data-noflash="1">${usd(nw)}</span><small>patrimonio neto real · USD</small></div>
      ${nx ? `<div class="jgoal"><div class="jgoal-h"><span>Hacia <b>${esc(nx.name)}</b></span><span class="num">${usd0(nx.threshold)}</span></div>
        <div class="jbar lg" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(j.progress * 100)}" aria-label="Progreso hacia ${esc(nx.name)}"><i id="jFill" data-p="${j.progress}" style="transform:scaleX(${j.progress})"></i><em class="jbar-spark" aria-hidden="true"></em></div>
        <div class="jgoal-f"><span><b class="num" data-count="jny.dist" data-v="${j.distance_usd}" data-fmt="usdS" data-noflash="1">${usd(j.distance_usd)}</b> para el siguiente nivel</span><span class="num">${pct(j.progress)}</span></div>
        <p class="jeta">${etaLine(j)}</p></div>`
        : `<p class="jeta">${etaLine(j)}</p>`}
    </div>
  </section>

  <section class="card jsec reveal-st" aria-label="Escalera de patrimonio"><h2>La escalera del patrimonio <span class="aside">${j.levels.filter((l) => l.unlocked_at).length} de ${j.levels.length} niveles</span></h2>
    <div class="stair-wrap" id="stairWrap">${stairSvg(j.levels, nw)}</div>
    <div class="legend"><span><i class="lg-on"></i>Desbloqueado</span><span><i class="lg-cur"></i>Tu nivel</span><span><i class="lg-off"></i>Por conquistar</span></div>
  </section>

  <div class="grid">
    <section class="card jsec span-7 reveal-st"><h2>Próximos hitos <span class="aside">Los tres siguientes</span></h2><div class="mss">${ms || '<p class="empty">Ya no quedan niveles por delante.</p>'}</div></section>
    <section class="card jsec span-5 reveal-st"><h2>Trayectoria <span class="aside">Patrimonio neto diario</span></h2><div class="chart" id="jchart"></div></section>
  </div>

  <section class="card jsec reveal-st" aria-label="Logros"><h2>Logros <span class="aside">${nUn} de ${j.achievements.length} desbloqueados</span></h2><div class="achs">${ach}</div></section>

  <section class="card jsec reveal-st" aria-label="Historial de niveles"><h2>Historial de niveles</h2><ol class="hist">${hist}</ol></section>

  <p class="foot reveal-st">${esc(j.basis)} Los logros se desbloquean solo con datos reales verificables; ningún movimiento ni dato se modifica por esta sección.</p>`;
}

/** Animaciones de la página (llamar después de insertar el HTML). `animate` = false en las actualizaciones silenciosas. */
export function postJourney(root, j, { animate = true, charts } = {}) {
  teardownJourney();
  // gráfica de trayectoria
  const box = $('#jchart', root);
  if (box) {
    const pts = j.trajectory.map((p) => ({ t: Date.parse(p.date + 'T12:00:00Z'), v: p.usd }));
    if (pts.length < 2) box.innerHTML = '<p class="chart-empty">La trayectoria se dibuja con los cortes diarios; ya tienes el primero y cada día se suma uno.</p>';
    else charts?.push(lineChart(box, {
      series: [{ points: pts.map((p) => [p.t, p.v]), color: 'var(--gold)', area: true, width: 2.6, dots: pts.length <= 10 }],
      height: 220, padX: 26, animate,
      xTicks: (t) => when(new Date(t).toISOString().slice(0, 10), { day: 'numeric', month: 'short' }),
      tip: (t, v) => `${usd(v[0])}<small>${when(new Date(t).toISOString().slice(0, 10))}</small>`,
    }));
  }
  // la escalera arranca centrada en el nivel actual (móvil)
  const wrap = $('#stairWrap', root);
  if (wrap && wrap.scrollWidth > wrap.clientWidth) {
    const here = $('.st-step.current', wrap);
    if (here) { const r = here.getBoundingClientRect(), w = wrap.getBoundingClientRect(); wrap.scrollLeft += r.left - w.left - w.width / 2 + r.width / 2; }
  }
  if (!gsap || reduced()) return;
  gctx = gsap.context(() => {
    // luz que sigue al puntero sobre la tarjeta principal
    const hero = $('.jhero', root);
    if (hero && matchMedia('(hover: hover) and (pointer: fine)').matches) {
      const glow = $('.jhero-glow', hero);
      hero.addEventListener('pointermove', (e) => { const r = hero.getBoundingClientRect(); gsap.to(glow, { x: e.clientX - r.left, y: e.clientY - r.top, duration: 0.8, ease: 'power3.out', overwrite: 'auto' }); });
    }
    // emblema vivo: respira y deja pasar un destello
    const emb = $('#jEmb', root);
    if (emb) {
      gsap.to(emb, { y: -7, duration: 3.4, ease: 'sine.inOut', yoyo: true, repeat: -1 });
      const sheen = $('.e-sheen', emb);
      if (sheen) gsap.fromTo(sheen, { x: 0 }, { x: 260, duration: 1.6, ease: 'power2.inOut', repeat: -1, repeatDelay: 4.2 });
      gsap.to($$('.e-glow', emb), { opacity: 0.5, duration: 2.6, yoyo: true, repeat: -1, ease: 'sine.inOut' });
    }
    const ping = $('.st-ping', root);
    if (ping) gsap.fromTo(ping, { attr: { r: 7 }, opacity: 0.9 }, { attr: { r: 20 }, opacity: 0, duration: 1.8, repeat: -1, ease: 'power2.out' });
    const spark = $('.jbar-spark', root);
    if (spark) gsap.fromTo(spark, { opacity: 0.9, scale: 1 }, { opacity: 0.25, scale: 1.8, duration: 1.2, yoyo: true, repeat: -1, ease: 'sine.inOut' });

    if (!animate) return;
    // entradas: barras que se llenan y bloques que suben al aparecer en pantalla
    for (const i of $$('.jbar i[data-p]', root)) { const p = Number(i.dataset.p); gsap.fromTo(i, { scaleX: 0 }, { scaleX: p, duration: 1.5, ease: 'expo.out', delay: 0.35 }); }
    if (ST) {
      gsap.set($$('.reveal-st', root), { opacity: 0, y: 28 });
      ST.batch($$('.reveal-st', root), { start: 'top 90%', once: true, onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 0.8, stagger: 0.07, ease: 'expo.out', overwrite: true, clearProps: 'transform,opacity' }) });
      gsap.set($$('.st-fill', root), { scaleY: 0, transformOrigin: '50% 100%', transformBox: 'fill-box' });
      gsap.set($$('.st-n, .st-t, .st-here', root), { opacity: 0 });
      ST.create({ trigger: '#stairWrap', start: 'top 85%', once: true, onEnter: () => {
        gsap.to($$('.st-fill', root), { scaleY: 1, duration: 0.9, stagger: 0.07, ease: 'back.out(1.2)' });
        gsap.to($$('.st-n, .st-t, .st-here', root), { opacity: 1, duration: 0.6, stagger: 0.04, delay: 0.3 });
      } });
      // el emblema principal se aleja un poco al bajar (profundidad)
      if (emb) gsap.to('.jhero-emb', { yPercent: 12, ease: 'none', scrollTrigger: { trigger: '.jhero', start: 'top top', end: 'bottom top', scrub: 0.6 } });
    } else {
      gsap.from($$('.reveal-st', root), { opacity: 0, y: 24, duration: 0.7, stagger: 0.06, ease: 'expo.out', clearProps: 'transform,opacity' });
    }
  }, root);
}
