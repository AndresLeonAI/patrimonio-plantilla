// Pruebas del motor de niveles y logros con datos 100 % ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, ACHIEVEMENTS, computeJourney, confirmedDate, estimateEta, monthStreak, seriesOf } from '../lib/wealth.mjs';

const snap = (date, usd, extra = {}) => ({ date, total_usd: String(usd), gain_usd: '0', incomplete: false, ...extra });
const view = (nw, assets = [], extra = {}) => ({ totals: { value_usd: String(nw), assets_usd: String(nw), gain_usd: '0', ...extra }, assets, fx: { usd_cop_rate: '4000' } });
const J = (snaps, nw, o = {}) => computeJourney({ state: { snapshots: snaps, movements: o.movements || [], wealth: o.wealth }, view: o.view || view(nw), today: o.today || '2026-12-10' });

test('Los 13 niveles: umbrales ascendentes, ids únicos y datos completos para dibujarlos', () => {
  assert.equal(LEVELS.length, 13);
  assert.deepEqual(LEVELS.map((l) => l.threshold), [0, 2000, 5000, 10000, 15000, 20000, 25000, 50000, 75000, 100000, 250000, 500000, 1000000]);
  assert.equal(new Set(LEVELS.map((l) => l.id)).size, 13);
  assert.equal(new Set(LEVELS.map((l) => l.name)).size, 13);
  for (const l of LEVELS) { assert.equal(l.colors.length, 3); assert.ok(l.message.length > 20); assert.ok(l.emblem); }
  assert.deepEqual(LEVELS.slice(0, 3).map((l) => l.name), ['Genesis', 'First Capital', 'Capital Builder']);
  assert.equal(LEVELS[12].name, 'Millionaire');
});

test('Sin historial: nivel Genesis, siguiente First Capital y progreso exacto', () => {
  const j = J([], 1900);
  assert.equal(j.current.name, 'Genesis'); assert.equal(j.next.name, 'First Capital');
  assert.equal(j.distance_usd, 100); assert.equal(j.progress, 0.95);
  assert.deepEqual(j.next3.map((n) => n.name), ['First Capital', 'Capital Builder', 'Five Figures']);
  assert.equal(j.next3[1].remaining, 3100);
});

test('Un nivel se confirma solo con dos cortes diarios consecutivos sobre el umbral', () => {
  let j = J([snap('2026-12-01', 1900), snap('2026-12-02', 2100)], 2100);
  assert.equal(j.current.name, 'Genesis'); assert.equal(j.pending.name, 'First Capital'); assert.equal(j.progress, 1);
  j = J([snap('2026-12-01', 1900), snap('2026-12-02', 2100), snap('2026-12-03', 2150)], 2150);
  assert.equal(j.current.name, 'First Capital'); assert.equal(j.current.unlocked_at, '2026-12-02'); assert.equal(j.pending, null);
  assert.equal(j.history.map((h) => h.name).join(), 'Genesis,First Capital');
});

test('Un depósito pasajero que infla un solo día NO desbloquea el nivel', () => {
  const j = J([snap('2026-12-01', 1900), snap('2026-12-02', 5200), snap('2026-12-03', 1900)], 1900);
  assert.equal(j.current.name, 'Genesis'); assert.equal(j.levels.find((l) => l.id === 'capital-builder').unlocked_at, null);
});

test('Los cortes incompletos (falta algún precio) se ignoran', () => {
  const j = J([snap('2026-12-01', 1900), snap('2026-12-02', 2100, { incomplete: true }), snap('2026-12-03', 2100, { incomplete: true })], 2100);
  assert.equal(j.current.name, 'Genesis');
  assert.equal(seriesOf([snap('2026-12-01', 5, { incomplete: true })]).length, 0);
});

test('Lo desbloqueado no se pierde si el patrimonio baja; el progreso nunca es negativo', () => {
  const j = J([snap('2026-12-01', 2100), snap('2026-12-02', 2100), snap('2026-12-03', 1800)], 1800, { wealth: { unlocked: { 'level:first-capital': { at: '2026-12-01' } } } });
  assert.equal(j.current.name, 'First Capital'); assert.equal(j.next.name, 'Capital Builder');
  assert.equal(j.progress, 0);
});

test('Estimación de fecha: solo con datos suficientes y ritmo positivo', () => {
  const s = Array.from({ length: 8 }, (_, i) => ({ date: `2026-12-0${i + 1}`, usd: 1000 + i * 10 }));
  const e = estimateEta(s, 1070, 2000, '2026-12-08');
  assert.equal(e.days, 93); assert.equal(e.date, '2027-03-11');   // 930 / 10 por día
  assert.equal(estimateEta(s.slice(0, 3), 1020, 2000, '2026-12-03'), null);                // pocos puntos
  assert.equal(estimateEta(s.map((p, i) => ({ ...p, usd: 1000 - i * 5 })), 960, 2000, '2026-12-08'), null);   // ritmo negativo
});

test('Logros de patrimonio: confirmación y progreso', () => {
  const j = J([snap('2026-12-01', 120), snap('2026-12-02', 140)], 140);
  const a = (id) => j.achievements.find((x) => x.id === id);
  assert.equal(a('first-100').unlocked, true); assert.equal(a('first-100').date, '2026-12-01');
  assert.equal(a('first-500').unlocked, false); assert.equal(Math.round(a('first-500').progress * 100), 28);
});

const A = (id, kind, extra = {}) => ({ id, kind, name: id, currency: 'USD', value_usd: '0', units: '1', unrealized_usd: '0', realized_usd: '0', ...extra });

test('First Investment, retornos y diversificación salen de los datos reales', () => {
  const assets = [
    A('V1', 'vault', { value_usd: '400', vault: { rate: '0.085' } }),
    A('S1', 'holding', { subtype: 'stock', value_usd: '300', unrealized_usd: '120' }),
    A('C1', 'holding', { subtype: 'crypto', value_usd: '200' }),
    A('F1', 'holding', { subtype: 'fund', value_usd: '100' }),
  ];
  const movements = [{ id: 'M1', type: 'apertura', date: '2026-11-27', asset_id: 'S1' }];
  const j = J([snap('2026-12-01', 1000), snap('2026-12-02', 1000)], 1000, { view: view(1000, assets, { gain_usd: '120' }), movements });
  const a = (id) => j.achievements.find((x) => x.id === id);
  assert.equal(a('first-investment').unlocked, true); assert.equal(a('first-investment').date, '2026-11-27');
  assert.equal(a('diversification-master').unlocked, true);                       // 4 clases con ≥ 5 %
  assert.equal(a('first-100-returns').unlocked, false);                           // 120 hoy, pero aún sin dos cortes que lo confirmen
  assert.equal(a('first-100-returns').confirming, true);
  assert.equal(a('first-1k-returns').unlocked, false);
  assert.equal(a('passive-income-builder').unlocked, false); assert.equal(a('passive-income-builder').progress, 0.34);   // 400 × 8,5 % = 34
});

test('Retornos: se confirman con dos cortes diarios seguidos sobre US$ 100 de ganancia', () => {
  const assets = [A('S1', 'holding', { subtype: 'stock', value_usd: '500', unrealized_usd: '120' })];
  const j = J([snap('2026-12-01', 1000, { gain_usd: '110' }), snap('2026-12-02', 1000, { gain_usd: '120' })], 1000, { view: view(1000, assets, { gain_usd: '120' }) });
  const r = j.achievements.find((x) => x.id === 'first-100-returns');
  assert.equal(r.unlocked, true); assert.equal(r.date, '2026-12-01');
});

test('Ingreso pasivo proyectado y sin inversiones: no se desbloquea nada que no esté respaldado', () => {
  const j = J([], 1200, { view: view(1200, [A('V1', 'vault', { value_usd: '1200', vault: { rate: '0.1' } })]) });
  const a = (id) => j.achievements.find((x) => x.id === id);
  assert.equal(a('passive-income-builder').unlocked, true);                       // 1200 × 10 % = 120 al año
  assert.equal(a('first-investment').unlocked, false);                            // sin movimientos registrados
  assert.equal(a('first-100-returns').unlocked, false);
});

test('Consistent Investor: 3 meses calendario consecutivos', () => {
  const mv = (date, asset = 'S1') => ({ id: date, type: 'compra', date, asset_id: asset });
  assert.deepEqual(monthStreak(['2026-10', '2026-11', '2026-12'], 3, '2026-12'), { best: 3, current: 3, hitAt: '2026-12' });
  assert.equal(monthStreak(['2026-10', '2026-12'], 3, '2026-12').best, 1);
  const base = { view: view(500, [A('S1', 'holding', { subtype: 'stock' })]) };
  const ci = (movements) => J([], 500, { ...base, movements }).achievements.find((x) => x.id === 'consistent-investor');
  assert.equal(ci([mv('2026-10-05'), mv('2026-11-05'), mv('2026-12-05')]).unlocked, true);
  assert.equal(ci([mv('2026-10-05'), mv('2026-12-05')]).unlocked, false);
  assert.equal(ci([{ ...mv('2026-10-05'), void: { reason: 'x' } }, mv('2026-11-05'), mv('2026-12-05')]).unlocked, false);   // lo anulado no cuenta
});

test('to_record: lo confirmado se registra con su fecha y no se repite', () => {
  const j1 = J([snap('2026-12-01', 2100), snap('2026-12-02', 2100)], 2100);
  assert.ok(j1.to_record.some((r) => r.key === 'level:first-capital' && r.at === '2026-12-01'));
  const wealth = { unlocked: Object.fromEntries(j1.to_record.map((r) => [r.key, { at: r.at }])) };
  const j2 = J([snap('2026-12-01', 2100), snap('2026-12-02', 2100)], 2100, { wealth });
  assert.deepEqual(j2.to_record.filter((r) => r.key.startsWith('level:')), []);
});

test('Agregar un nivel solo exige agregarlo a la lista: el motor lo recorre sin cambios', () => {
  assert.equal(ACHIEVEMENTS.length, 10);
  const j = J([], 1_500_000);
  assert.equal(j.levels.length, LEVELS.length); assert.equal(j.pending.name, 'Millionaire');
  assert.equal(confirmedDate([{ date: 'a', usd: 5 }, { date: 'b', usd: 5 }], 5), 'a');
});
