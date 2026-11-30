import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { D } from '../lib/decimal.mjs';
import { computeView, normalizeMovement, previewMovement, replay, vaultMaturity, vaultReward, LedgerError } from '../lib/ledger.mjs';

const seed = () => JSON.parse(fs.readFileSync(new URL('../seed/seed.json', import.meta.url), 'utf8'));
const TODAY = '2026-11-27';
const view = (s, today = TODAY) => computeView(s, { today });
const add = (s, input) => {
  const m = normalizeMovement(input, s, { today: '2026-12-31' });
  const seq = Math.max(...s.movements.map((x) => x.seq)) + 1;
  s.movements.push({ seq, id: 'M' + String(seq).padStart(4, '0'), ts: 'x', ...m });
  return s.movements.at(-1);
};

test('Decimal: exactitud y redondeo', () => {
  assert.equal(D('0.1').add('0.2').toString(), '0.3');
  assert.equal(D('4.123456789').toString(), '4.123456789');
  assert.equal(D('1000.50').mul('3600.25').toString(), '3602050.125');
  assert.equal(D('3602050.125').toFixed(2), '3602050.13');
  assert.equal(D('-17.045').toFixed(2), '-17.05');
  assert.equal(D('2.5').toFixed(0), '3');
  assert.equal(D('1').div('3').toString(), '0.333333333333');
  assert.throws(() => D('1,5'));
  assert.equal(D('-0.001').toFixed(2), '0.00'); // sin «-0.00»
});

test('Vencimiento de bóvedas: fecha de apertura + plazo, y autorrenovación', () => {
  const v = { term_days: 90, auto_renew: true, opened_on: '2026-09-01', matures_on: null };
  assert.deepEqual(vaultMaturity(v, '2026-11-20'), { date: '2026-11-30', days_left: 10, renewals_applied: 0, overdue: false });
  const r = vaultMaturity(v, '2026-12-01');
  assert.equal(r.date, '2027-02-28');
  assert.equal(r.renewals_applied, 1);
  assert.equal(vaultMaturity({ ...v, auto_renew: false }, '2026-12-01').overdue, true);
  assert.equal(vaultMaturity({ term_days: 90, auto_renew: true, opened_on: null, matures_on: null }, '2026-11-27'), null);
});

test('Recompensa esperada de una bóveda: capital × ((1+E.A.)^(plazo/365) − 1), truncada a centavos como las plataformas', () => {
  const v = { rate: '0.085', term_days: 90 };
  assert.equal(vaultReward(v, '300').toString(), '6.09');   // referencia de una plataforma: +6,09 USDc por 300 USDc
  assert.equal(vaultReward(v, '100').toString(), '2.03');
  assert.equal(vaultReward(v, '250').toString(), '5.07');
  assert.equal(vaultReward({ rate: null, term_days: 90 }, '300'), null);
  assert.equal(vaultReward({ rate: '0.085', term_days: null }, '300'), null);
  assert.equal(vaultReward(v, '0'), null);
});
