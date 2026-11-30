// Pruebas con datos 100 % ficticios (nada de nadie): corren en cualquier copia limpia del repositorio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Service } from '../lib/service.mjs';
import { newState } from '../lib/newstate.mjs';

const NOW = new Date('2026-11-30T15:00:00Z');
const trmRows = [{ valor: '3500.00', unidad: 'COP', vigenciadesde: '2026-11-28T00:00:00.000', vigenciahasta: '2026-12-01T00:00:00.000' }];
const fetchImpl = async (url) => {
  if (String(url).includes('datos.gov.co')) return { ok: true, json: async () => trmRows };
  return { ok: false, status: 503, json: async () => ({}) }; // el mercado no está disponible: todo se valora manual
};
async function mk() {
  const state = await newState({ owner: 'Prueba', fetchImpl, now: () => NOW });
  const store = { sync: true, load: () => state, save() {} };
  return new Service({ store, state, now: () => NOW, fetchImpl });
}

test('Copia nueva: patrimonio vacío, con la TRM de hoy y sin errores', async () => {
  const svc = await mk();
  const v = svc.view();
  assert.equal(v.assets.length, 0);
  assert.equal(v.totals.value_usd, '0');
  assert.equal(v.fx.usd_cop.rate, '3500');
  assert.deepEqual(v.ledger_errors, []);
  assert.equal(v.maturities.rewards.count, 0);
});

test('Efectivo en dólares con saldo inicial: valor en USD y en COP a la TRM', async () => {
  const svc = await mk();
  await svc.createAsset({ name: 'Caja USD', kind: 'cash', currency: 'USD', account_name: 'Banco X', opening: { quantity: '1000', date: '2026-11-20' } });
  const v = svc.view();
  assert.equal(v.totals.value_usd, '1000');
  assert.equal(v.totals.value_cop, '3500000');
  assert.equal(v.assets[0].account, 'Banco X');
});

test('Acción con precio manual: valor, ganancia y cambio de precio', async () => {
  const svc = await mk();
  await svc.createAsset({ name: 'Acme', kind: 'holding', currency: 'USD', account_name: 'Bróker', symbol: '', quote_mode: 'manual', price: '10', opening: { quantity: '5', cost: '40', date: '2026-11-20' } });
  let a = svc.view().assets[0];
  assert.equal(a.value_usd, '50'); assert.equal(a.unrealized_usd, '10'); assert.equal(a.avg_cost, '8');
  svc.setManualPrice(a.id, { price: '12', note: 'prueba' });
  a = svc.view().assets[0];
  assert.equal(a.value_usd, '60'); assert.equal(a.unrealized_usd, '20');
});

test('Compra con efectivo y venta: costo promedio y ganancia realizada exactos', async () => {
  const svc = await mk();
  const cash = await svc.createAsset({ name: 'Caja USD', kind: 'cash', currency: 'USD', account_name: 'Bróker', opening: { quantity: '1000', date: '2026-11-20' } });
  const acme = await svc.createAsset({ name: 'Acme', kind: 'holding', currency: 'USD', account_name: 'Bróker', quote_mode: 'manual', price: '110' });
  svc.addMovement({ type: 'compra', asset_id: acme.id, quantity: '4', price: '100', fee: '0', funding: cash.id, date: '2026-11-25' });
  svc.addMovement({ type: 'venta', asset_id: acme.id, quantity: '1', price: '120', fee: '0', destination: cash.id, date: '2026-11-26' });
  const v = svc.view();
  const a = v.assets.find((x) => x.id === acme.id), c = v.assets.find((x) => x.id === cash.id);
  assert.equal(a.units, '3'); assert.equal(a.cost_native, '300'); assert.equal(a.realized_native, '20');
  assert.equal(c.units, '720');           // 1000 − 400 + 120
  assert.equal(v.totals.value_usd, '1050'); // 720 + 3 × 110
});

test('Bóveda a plazo: vencimiento, recompensa esperada y total', async () => {
  const svc = await mk();
  for (const [n, q] of [['Bóveda A', '300'], ['Bóveda B', '100']]) {
    await svc.createAsset({ name: n, kind: 'vault', currency: 'USDC', account_name: 'Plataforma', vault: { rate_pct: '8.5', term_days: 90, auto_renew: true, opened_on: '2026-11-27' }, opening: { quantity: q, date: '2026-11-27', trm: '3600' } });
  }
  const v = svc.view();
  const a = v.assets.find((x) => x.name === 'Bóveda A');
  assert.equal(a.vault.maturity.date, '2027-02-25'); assert.equal(a.vault.reward_expected, '6.09');
  assert.equal(v.maturities.rewards.usd, '8.12'); // 6.09 + 2.03
  assert.equal(a.cost_cop_hist, '1080000');         // 300 × 3.600: el costo histórico no usa la TRM de hoy
});
