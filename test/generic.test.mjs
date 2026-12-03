// Pruebas con datos 100 % ficticios (nada de nadie): corren en cualquier copia limpia del repositorio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Service } from '../lib/service.mjs';
import { newState } from '../lib/newstate.mjs';
import { parseYahoo } from '../lib/market.mjs';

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

test('Inmueble: valor manual en COP, no líquido, agrupado en «Inmuebles»; la valoración queda con su fecha', async () => {
  const svc = await mk();
  const apto = await svc.createAsset({ name: 'Apartamento A', kind: 'holding', subtype: 'property', currency: 'COP', account_name: 'Inmuebles', quote_mode: 'manual', price: '400000000',
    detail: { city: 'Bogotá', zone: 'Zona X', area_m2: '60', property_type: 'Apartamento', rent_monthly: '1800000' }, opening: { quantity: '1', cost: '300000000', date: '2024-01-10' } });
  let v = svc.view();
  const a = v.assets[0];
  assert.equal(a.subtype, 'property'); assert.equal(a.liquidity, 'illiquid'); assert.equal(a.detail.city, 'Bogotá'); assert.equal(a.detail.area_m2, '60');
  assert.equal(a.value_cop, '400000000'); assert.equal(a.unrealized_native, '100000000');
  assert.equal(v.totals.illiquid_usd, a.value_usd); assert.equal(v.totals.liquid_usd, '0');
  assert.deepEqual(v.allocation.map((g) => g.label), ['Inmuebles']);
  svc.setManualPrice(apto.id, { price: '420000000', note: 'Avalúo comercial', date: '2026-11-01' });
  v = svc.view();
  assert.equal(v.assets[0].detail.valued_on, '2026-11-01'); assert.equal(v.assets[0].value_cop, '420000000');
  assert.throws(() => svc.setManualPrice(apto.id, { price: '1', date: '2099-01-01' }), /inválida/);
});

test('Liquidez: efectivo y bóvedas son líquidos, un inmueble no; se puede cambiar por activo', async () => {
  const svc = await mk();
  await svc.createAsset({ name: 'Caja USD', kind: 'cash', currency: 'USD', account_name: 'Banco', opening: { quantity: '1000', date: '2026-11-20' } });
  const apto = await svc.createAsset({ name: 'Apto', kind: 'holding', subtype: 'property', currency: 'COP', account_name: 'Inmuebles', quote_mode: 'manual', price: '3500000', opening: { quantity: '1', cost: '3000000', date: '2025-01-01' } });
  let t = svc.view().totals;
  assert.equal(t.liquid_usd, '1000'); assert.equal(t.illiquid_usd, '1000'); assert.equal(t.liquid_pct, '0.5');
  await svc.patchAsset(apto.id, { liquidity: 'liquid' });
  t = svc.view().totals;
  assert.equal(t.liquid_usd, '2000'); assert.equal(t.illiquid_usd, '0');
  await assert.rejects(() => svc.patchAsset(apto.id, { liquidity: 'x' }), /Liquidez/);
});

test('Bono: vencimiento en la lista de próximos vencimientos y datos del cupón', async () => {
  const svc = await mk();
  await svc.createAsset({ name: 'TES 2027', kind: 'holding', subtype: 'bond', currency: 'COP', account_name: 'Corredor', quote_mode: 'manual', price: '1000000',
    detail: { issuer: 'Gobierno', coupon_rate: '6.25', coupon_freq: 'anual', matures_on: '2027-07-24' }, opening: { quantity: '10', cost: '9800000', date: '2026-06-01' } });
  const v = svc.view();
  const b = v.maturities.upcoming.find((x) => x.kind === 'bond');
  assert.equal(b.matures_on, '2027-07-24'); assert.equal(b.days_left, 236);
  assert.equal(v.assets[0].detail.coupon_rate, '6.25');
  assert.equal(v.maturities.undated, 0);
  assert.deepEqual(v.allocation.map((g) => g.label), ['Renta fija']);
});

test('Deuda: resta del patrimonio, no cuenta como ganancia ni en la distribución; el pago sale de una cuenta', async () => {
  const svc = await mk();
  const cash = await svc.createAsset({ name: 'Cuenta COP', kind: 'cash', currency: 'COP', account_name: 'Banco', opening: { quantity: '50000000', date: '2026-11-20' } });
  const debt = await svc.createAsset({ name: 'Hipoteca', kind: 'debt', currency: 'COP', account_name: 'Banco', detail: { lender: 'Banco', rate: '12.5' }, opening: { quantity: '100000000', date: '2026-11-20' } });
  let v = svc.view();
  const d = v.assets.find((x) => x.id === debt.id);
  assert.equal(d.value_cop, '-100000000'); assert.equal(d.unrealized_usd, '0'); assert.equal(d.cost_native, '0'); assert.equal(d.liquidity, null);
  assert.equal(Math.round(Number(v.totals.value_cop)), -50000000);          // 50 M de efectivo − 100 M de deuda (neto)
  assert.equal(v.totals.has_debts, true);
  assert.equal(Number(v.totals.debts_usd) > 0, true);
  assert.equal(v.totals.gain_usd, '0');
  assert.deepEqual(v.allocation.map((g) => g.label), ['Efectivo y saldos']);
  svc.addMovement({ type: 'traslado', asset_id: cash.id, to_asset_id: debt.id, amount: '20000000', currency: 'COP', date: '2026-11-25' }); // pago de deuda
  v = svc.view();
  assert.equal(v.assets.find((x) => x.id === debt.id).units, '80000000');
  assert.equal(v.assets.find((x) => x.id === cash.id).units, '30000000');
  assert.throws(() => svc.addMovement({ type: 'rendimiento', asset_id: debt.id, amount: '1', currency: 'COP' }), /deuda/);
  assert.throws(() => svc.addMovement({ type: 'traslado', asset_id: debt.id, to_asset_id: cash.id, amount: '1', currency: 'COP' }), /origen/);
  await assert.rejects(() => svc.createAsset({ name: 'Deuda USDC', kind: 'debt', currency: 'USDC', account_name: 'X' }), /COP o USD/);
});

test('Ingresos en dólares: no exigen TRM; el costo en pesos queda como no aplicable y la opción se puede apagar', async () => {
  const svc = await mk();
  const cash = await svc.createAsset({ name: 'Cuenta USD', kind: 'cash', currency: 'USD', account_name: 'Banco' });
  svc.addMovement({ type: 'ingreso', asset_id: cash.id, amount: '2500', currency: 'USD', date: '2026-11-25', note: 'Salario' });
  let v = svc.view();
  assert.equal(v.totals.value_usd, '2500'); assert.equal(v.totals.cop_hist_complete, false);
  assert.equal(v.settings?.cop_cost ?? true, true);
  svc.setCopCost(false);
  assert.equal(svc.view().settings.cop_cost, false);
});

test('Compra pagada con una bóveda de costo en pesos conocido: la compra hereda ese costo (no queda «pendiente»)', async () => {
  const svc = await mk();
  const v = await svc.createAsset({ name: 'Bóveda X', kind: 'vault', currency: 'USDC', account_name: 'Plataforma', vault: { rate_pct: '8.5', term_days: 90, opened_on: '2026-11-27' }, opening: { quantity: '300', date: '2026-11-27', trm: '3600' } });
  const btc = await svc.createAsset({ name: 'Cripto', kind: 'holding', subtype: 'other', currency: 'USD', account_name: 'Plataforma', quote_mode: 'manual', price: '1000' });
  svc.addMovement({ type: 'compra', asset_id: btc.id, quantity: '0.297', price: '1000', fee: '2.97', funding: v.id, date: '2026-11-30' });
  const w = svc.view();
  const a = w.assets.find((x) => x.id === btc.id), b = w.assets.find((x) => x.id === v.id);
  assert.equal(a.cost_native, '299.97');
  assert.equal(a.cop_hist_complete, true);
  assert.equal(Number(a.cost_cop_hist).toFixed(2), (299.97 * 3600).toFixed(2));   // 299,97 × 3.600 de la bóveda
  assert.equal(b.units, '0.03');
  assert.equal(Number(b.cost_cop_hist).toFixed(2), (0.03 * 3600).toFixed(2));      // el resto conserva su costo
  // con una TRM explícita en la compra manda la TRM del movimiento, como siempre
  const c2 = await svc.createAsset({ name: 'Cripto 2', kind: 'holding', subtype: 'other', currency: 'USD', account_name: 'Plataforma', quote_mode: 'manual', price: '10' });
  svc.addMovement({ type: 'compra', asset_id: c2.id, quantity: '0.00001', price: '1000', funding: v.id, trm: '3700', date: '2026-11-30' });
  assert.equal(Number(svc.view().assets.find((x) => x.id === c2.id).cost_cop_hist).toFixed(2), (0.01 * 3700).toFixed(2));
});

test('Criptoactivo: cotiza 24/7 (mercado siempre abierto), se agrupa como «Criptoactivos» y se puede renombrar la plataforma', async () => {
  const j = { chart: { result: [{ meta: { symbol: 'BTC-USD', currency: 'USD', regularMarketPrice: 54000.5, chartPreviousClose: 55000, instrumentType: 'CRYPTOCURRENCY', fullExchangeName: 'CCC',
    currentTradingPeriod: { regular: { start: 1, end: 2 } }, regularMarketTime: 1796000000 } }] } };
  assert.equal(parseYahoo(j, 'BTC-USD', 1796000100).market_open, true);                // aunque el «horario» del instrumento diga otra cosa
  const svc = await mk();
  const x = await svc.createAsset({ name: 'Bitcoin', kind: 'holding', subtype: 'other', currency: 'USD', account_name: 'Plataforma', symbol: 'BTC-USD', quote_mode: 'manual', price: '54000', opening: { quantity: '0.00555987', cost: '299.97', date: '2026-11-30' } });
  await svc.patchAsset(x.id, { subtype: 'crypto' });
  const v = svc.view();
  assert.equal(v.assets[0].subtype, 'crypto'); assert.equal(v.assets[0].units, '0.00555987');
  assert.deepEqual(v.allocation.map((g) => g.label), ['Criptoactivos']);
  assert.equal(Number(v.assets[0].value_usd).toFixed(2), (0.00555987 * 54000).toFixed(2));
  await assert.rejects(() => svc.patchAsset(x.id, { subtype: 'nada' }), /inválido/);
  svc.renameAccount(v.assets[0].account_id, 'Plataforma Z');
  assert.equal(svc.view().assets[0].account, 'Plataforma Z');
  assert.throws(() => svc.renameAccount('NO_EXISTE', 'Plataforma Z'), /no existe/);
});

test('Retirar un activo que no era del dueño: exige anular sus movimientos, no cuenta y deja rastro', async () => {
  const svc = await mk();
  const x = await svc.createAsset({ name: 'Ajeno', kind: 'holding', subtype: 'other', currency: 'USDC', account_name: 'Otra', quote_mode: 'manual', price: '100', opening: { quantity: '1', cost: '99', date: '2026-11-30' } });
  assert.equal(svc.view().totals.value_usd, '100');
  assert.throws(() => svc.archiveAsset(x.id, 'corta'), /Explica/);
  assert.throws(() => svc.archiveAsset(x.id, 'No es del dueño, es de un amigo'), /sigue vigente/);
  const apertura = svc.state.movements.find((m) => m.asset_id === x.id);
  svc.voidMovement(apertura.id, 'No es del dueño: la captura era de un amigo.');
  svc.archiveAsset(x.id, 'No es del dueño: la captura era de un amigo.');
  const v = svc.view();
  assert.equal(v.totals.value_usd, '0'); assert.equal(v.assets.length, 0);
  assert.deepEqual(v.archived.map((a) => a.name), ['Ajeno']);
  assert.ok(v.audit.some((a) => a.action === 'activo.retirar'));
  assert.throws(() => svc.addMovement({ type: 'compra', asset_id: x.id, quantity: '1', price: '1', date: '2026-11-30' }), /no cuenta/);
  assert.throws(() => svc.archiveAsset(x.id, 'Intento repetido de retirar'), /ya está retirado/);
});

test('Bóveda o cuenta sin saldo: queda marcada como cerrada y no ensucia la distribución ni las plataformas', async () => {
  const svc = await mk();
  const a = await svc.createAsset({ name: 'Bóveda A', kind: 'vault', currency: 'USDC', account_name: 'Plataforma', vault: { rate_pct: '8.5', term_days: 90, opened_on: '2026-11-27' }, opening: { quantity: '100', date: '2026-11-27', trm: '3600' } });
  await svc.createAsset({ name: 'Bóveda B', kind: 'vault', currency: 'USDC', account_name: 'Plataforma', vault: { rate_pct: '8.5', term_days: 90, opened_on: '2026-11-27' }, opening: { quantity: '50', date: '2026-11-27', trm: '3600' } });
  svc.addMovement({ type: 'retiro', asset_id: a.id, amount: '100', currency: 'USDC', date: '2026-11-30' });
  const v = svc.view();
  assert.equal(v.assets.find((x) => x.id === a.id).closed, true);
  assert.equal(v.assets.filter((x) => x.closed).length, 1);
  assert.equal(v.allocation[0].count, 1);                                   // «1 bóveda», no 2
  assert.equal(v.platforms.length, 1); assert.equal(v.maturities.upcoming.length, 1);
});
