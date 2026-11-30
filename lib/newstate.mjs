// Estado inicial VACÍO para una copia nueva de la app (sin ningún dato personal).
// La única cifra que trae es la TRM oficial de hoy, consultada en vivo; si no se puede consultar, falla en vez de inventar una.
import { fetchTrm, fetchErApi } from './market.mjs';

export async function newState({ owner = 'Propietario', fetchImpl = fetch, now = () => new Date() } = {}) {
  let got;
  try { got = await fetchTrm({ fetchImpl, timeoutMs: 10000 }); }
  catch { got = await fetchErApi({ fetchImpl }); }
  const iso = now().toISOString();
  return {
    schema: 1,
    meta: { owner, source_document: null, created_at: iso, reconciliation: [] },
    settings: { display_currency: 'COP' },
    accounts: [],
    assets: [],
    movements: [],
    quotes: {},
    quote_history: [],
    fx: {
      usd_cop: {
        rate: got.rate, kind: got.kind, vigente_desde: got.vigente_desde, vigente_hasta: got.vigente_hasta,
        source: got.kind === 'TRM' ? 'TRM oficial · Superintendencia Financiera (datos.gov.co)' : 'Tasa de referencia de mercado (open.er-api.com), no es la TRM oficial',
        fetched_at: iso, fetch_error: null,
      },
      usdc_usd: { rate: '1', assumption: true, note: 'Supuesto explícito de agregación: 1 USDC = 1 USD.' },
      history: [{ rate: got.rate, kind: got.kind, vigente_desde: got.vigente_desde, vigente_hasta: got.vigente_hasta, source: 'Primera consulta' }],
    },
    snapshots: [],
    audit: [{ ts: iso, action: 'sistema.inicializar', entity: 'base', id: 'nueva', detail: { nota: 'Copia nueva de la app, sin datos.' } }],
  };
}
