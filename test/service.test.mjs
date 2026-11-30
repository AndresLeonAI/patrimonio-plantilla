import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Service } from '../lib/service.mjs';
import { parseYahoo, parseTrm, parseErApi, parseSpotFx } from '../lib/market.mjs';
import { createApp } from '../server.mjs';

const SEED = new URL('../seed/seed.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'patrimonio-test-'));
const NOW = new Date('2026-11-30T15:00:00Z'); // 10:00 en Bogotá

const yahoo = (symbol, price, prev) => ({
  chart: { result: [{ meta: { currency: 'USD', symbol, fullExchangeName: 'NasdaqGS', longName: symbol === 'ACME' ? 'Acme Corp.' : 'Globex Corporation', regularMarketPrice: price, chartPreviousClose: prev, regularMarketTime: 1796062434,
    currentTradingPeriod: { regular: { start: 1796049000, end: 1796072400 } } } }], error: null },
});
function mockFetch({ fail = [] } = {}) {
  const calls = [];
  const f = async (url) => {
    calls.push(String(url));
    const u = String(url);
    if (fail.some((x) => u.includes(x))) return { ok: false, status: 503, json: async () => ({}) };
    if (u.includes('/chart/GLOBX')) return { ok: true, json: async () => yahoo('GLOBX', 151.36, 150.49) };
    if (u.includes('/chart/ACME')) return { ok: true, json: async () => yahoo('ACME', 101.815, 91.88) };
    if (u.includes('/chart/ZZZZ')) return { ok: true, json: async () => ({ chart: { result: null, error: { description: 'No data found' } } }) };
    if (u.includes('COP%3DX')) return { ok: true, json: async () => ({ chart: { result: [{ meta: { symbol: 'COP=X', currency: 'COP', regularMarketPrice: 3500.25, chartPreviousClose: 3473.49, regularMarketTime: 1796067007 } }] } }) };
    if (u.includes('datos.gov.co')) return { ok: true, json: async () => ([
      { valor: '3498.46', unidad: 'COP', vigenciadesde: '2026-11-28T00:00:00.000', vigenciahasta: '2026-11-30T00:00:00.000' },
      { valor: '3630.89', unidad: 'COP', vigenciadesde: '2026-11-26T00:00:00.000', vigenciahasta: '2026-11-27T00:00:00.000' }]) };
    if (u.includes('er-api')) return { ok: true, json: async () => ({ result: 'success', rates: { COP: 3500.1 }, time_last_update_unix: 1795996952 }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  f.calls = calls;
  return f;
}
const mk = (opts = {}) => {
  const dir = tmp();
  return { dir, svc: new Service({ dataDir: dir, seedPath: SEED, now: () => NOW, fetchImpl: opts.fetchImpl ?? mockFetch() }) };
};

test('Parsers de fuentes', () => {
  const q = parseYahoo(yahoo('GLOBX', 151.36, 150.49), 'GLOBX', 1796060000);
  assert.equal(q.price, '151.36');
  assert.equal(q.prev_close, '150.49');
  assert.equal(q.market_open, true);
  assert.throws(() => parseYahoo(yahoo('GLOBX', 0, 1), 'GLOBX'), /inválido/);
  assert.throws(() => parseYahoo(yahoo('AAPL', 100, 99), 'GLOBX'), /distinto/);
  const t = parseTrm([{ valor: '3498.46', vigenciadesde: '2026-11-28T00:00:00.000', vigenciahasta: '2026-11-30T00:00:00.000' }, { valor: '3630.89', vigenciadesde: '2026-11-26T00:00:00.000', vigenciahasta: '2026-11-27T00:00:00.000' }], '2026-11-30');
  assert.equal(t.rate, '3498.46');
  assert.equal(t.vigente_desde, '2026-11-28');
  assert.throws(() => parseTrm([]), /Sin datos/);
  assert.equal(parseErApi({ result: 'success', rates: { COP: 3500.1 } }).kind, 'referencia');
});

test('parseSpotFx valida instrumento y rango', () => {
  const ok = { chart: { result: [{ meta: { symbol: 'COP=X', currency: 'COP', regularMarketPrice: 3497.49, chartPreviousClose: 3473.49, regularMarketTime: 1796067007 } }] } };
  assert.equal(parseSpotFx(ok, 1796067100).rate, '3497.49');
  assert.throws(() => parseSpotFx({ chart: { result: [{ meta: { symbol: 'EUR=X', currency: 'COP', regularMarketPrice: 3000 } }] } }), /inesperado/);
  assert.throws(() => parseSpotFx({ chart: { result: [{ meta: { symbol: 'COP=X', currency: 'COP', regularMarketPrice: 3.5 } }] } }), /rango/);
});
