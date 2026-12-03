// Integración del motor de niveles con el servicio real y datos 100 % ficticios: el registro de niveles ocurre al guardar los cortes diarios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Service } from '../lib/service.mjs';
import { newState } from '../lib/newstate.mjs';

let clock = new Date('2026-11-30T15:00:00Z');
const now = () => clock;
const day = (n) => { clock = new Date(Date.UTC(2026, 10, 30 + n, 15, 0, 0)); };
const trmRows = [{ valor: '4000.00', unidad: 'COP', vigenciadesde: '2026-11-28T00:00:00.000', vigenciahasta: '2027-02-01T00:00:00.000' }];
const fetchImpl = async (url) => (String(url).includes('datos.gov.co') ? { ok: true, json: async () => trmRows } : { ok: false, status: 503, json: async () => ({}) });

async function mk() {
  day(0);
  const state = await newState({ owner: 'Prueba', fetchImpl, now });
  const store = { sync: true, load: () => state, save() {} };
  return { svc: new Service({ store, state, now, fetchImpl }) };
}

test('Un nivel se confirma al guardar el segundo corte diario y queda registrado con su fecha', async () => {
  const { svc } = await mk();
  await svc.createAsset({ name: 'Caja USD', kind: 'cash', currency: 'USD', account_name: 'Banco', opening: { quantity: '2500', date: '2026-11-30' } });
  let j = svc.view().journey;
  assert.equal(j.current.name, 'Genesis'); assert.equal(j.pending.name, 'First Capital');     // alcanzado, pero con un solo corte
  assert.equal(svc.state.wealth.unlocked['level:first-capital'], undefined);

  day(1);
  svc.setCopCost(true);   // cualquier guardado del día siguiente toma el segundo corte
  j = svc.view().journey;
  assert.equal(j.current.name, 'First Capital'); assert.equal(j.current.unlocked_at, '2026-11-30');
  assert.equal(svc.state.wealth.unlocked['level:first-capital'].at, '2026-11-30');
  assert.equal(svc.state.wealth.unlocked['ach:first-1k'].at, '2026-11-30');
  assert.equal(j.net_worth_usd, 2500);
});

test('Un depósito que entra y sale el mismo día no desbloquea; lo desbloqueado no se pierde al retirar', async () => {
  const { svc } = await mk();
  const cash = await svc.createAsset({ name: 'Caja USD', kind: 'cash', currency: 'USD', account_name: 'Banco', opening: { quantity: '1000', date: '2026-11-30' } });
  svc.addMovement({ type: 'ingreso', asset_id: cash.id, amount: '6000', currency: 'USD', date: '2026-11-30' });
  svc.addMovement({ type: 'retiro', asset_id: cash.id, amount: '6000', currency: 'USD', date: '2026-11-30' });
  day(1); svc.setCopCost(true);
  day(2); svc.setCopCost(true);
  const j = svc.view().journey;
  assert.equal(j.current.name, 'Genesis');
  assert.equal(svc.state.wealth.unlocked['level:capital-builder'], undefined);

  svc.addMovement({ type: 'ingreso', asset_id: cash.id, amount: '1500', currency: 'USD', date: '2026-12-02' });
  day(3); svc.setCopCost(true);
  day(4); svc.setCopCost(true);
  assert.equal(svc.view().journey.current.name, 'First Capital');
  svc.addMovement({ type: 'retiro', asset_id: cash.id, amount: '1800', currency: 'USD', date: '2026-12-04' });
  day(5); svc.setCopCost(true);
  const after = svc.view();
  assert.equal(after.journey.current.name, 'First Capital');       // el nivel conquistado se conserva
  assert.equal(after.journey.progress, 0);                         // y el progreso hacia el siguiente nunca es negativo
  assert.equal(after.totals.value_usd, '700');                     // los datos financieros no los toca el sistema de niveles
});

test('Los traslados entre cuentas no cuentan dos veces el patrimonio', async () => {
  const { svc } = await mk();
  const a = await svc.createAsset({ name: 'Caja A', kind: 'cash', currency: 'USD', account_name: 'Banco A', opening: { quantity: '1501', date: '2026-11-30' } });
  const b = await svc.createAsset({ name: 'Caja B', kind: 'cash', currency: 'USD', account_name: 'Banco B', opening: { quantity: '1', date: '2026-11-30' } });
  svc.addMovement({ type: 'traslado', asset_id: a.id, to_asset_id: b.id, amount: '1501', currency: 'USD', date: '2026-11-30' });
  day(1); svc.setCopCost(true);
  day(2); svc.setCopCost(true);
  const j = svc.view().journey;
  assert.equal(j.net_worth_usd, 1502);
  assert.equal(j.current.name, 'Genesis');   // el traslado de 1.501 contado dos veces habría pasado de 3.000 y subido de nivel
});
