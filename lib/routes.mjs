// Rutas de datos, compartidas por el servidor local y la función de producción.
// `service` ya está cargado; las mutaciones se guardan con `service.flush()` antes de responder.
import { json, readBody } from './http.mjs';
import { fetchHistory, HISTORY_RANGES } from './market.mjs';

/** Devuelve true si atendió la ruta. */
export async function handleData({ service, req, res, url, doRefresh, extra = () => ({}) }) {
  const m = req.method;
  const p = url.pathname;
  const portfolio = () => ({ ...service.view(), refresh: service.lastRefresh ?? null, refreshing: false, ...extra() });
  const done = async (status, body = portfolio) => { await service.flush(); return json(res, status, typeof body === 'function' ? body() : body); };

  if (m === 'GET' && p === '/api/portfolio') { json(res, 200, portfolio()); return true; }
  if ((m === 'GET' || m === 'POST') && p === '/api/export') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="patrimonio-${new Date().toISOString().slice(0, 10)}.json"` });
    res.end(service.exportJson());
    return true;
  }
  if (m === 'GET' && p === '/api/history') {
    const symbol = String(url.searchParams.get('symbol') || '').toUpperCase();
    const range = String(url.searchParams.get('range') || '3M').toUpperCase();
    if (!service.trackedSymbols().includes(symbol)) { json(res, 400, { error: 'Símbolo no seguido.' }); return true; }
    if (!HISTORY_RANGES[range]) { json(res, 400, { error: 'Rango inválido.' }); return true; }
    try { json(res, 200, await fetchHistory(symbol, range, { fetchImpl: service.fetchImpl })); }
    catch (e) { json(res, 502, { error: `Sin historial de precios: ${e.message}` }); }
    return true;
  }
  if (m === 'POST' && p === '/api/refresh') { await doRefresh(service); await done(200); return true; }
  if (m === 'POST' && p === '/api/movements/preview') { json(res, 200, service.preview(await readBody(req))); return true; }
  if (m === 'POST' && p === '/api/movements') { service.addMovement(await readBody(req)); await done(201); return true; }
  let mm;
  if ((mm = /^\/api\/movements\/(M\d+)\/void$/.exec(p)) && m === 'POST') { service.voidMovement(mm[1], (await readBody(req)).reason); await done(200); return true; }
  if ((mm = /^\/api\/movements\/(M\d+)$/.exec(p)) && m === 'PATCH') { service.patchMovement(mm[1], await readBody(req)); await done(200); return true; }
  if (m === 'POST' && p === '/api/assets') { await service.createAsset(await readBody(req)); await done(201); return true; }
  if ((mm = /^\/api\/assets\/([A-Za-z0-9_]+)$/.exec(p)) && m === 'PATCH') { await service.patchAsset(mm[1], await readBody(req)); await done(200); return true; }
  if ((mm = /^\/api\/assets\/([A-Za-z0-9_]+)\/price$/.exec(p)) && m === 'POST') { service.setManualPrice(mm[1], await readBody(req)); await done(200); return true; }
  if (m === 'PUT' && p === '/api/settings/cop-cost') { service.setCopCost((await readBody(req)).enabled); await done(200); return true; }
  if (m === 'PUT' && p === '/api/settings/display-currency') { service.setDisplayCurrency((await readBody(req)).currency); await done(200); return true; }
  return false;
}
