// Importa el estado del patrimonio (archivo JSON local) a Supabase, cifrado con DATA_ENCRYPTION_KEY.
// Uso: node --env-file=<archivo .env> scripts/importar-datos.mjs --from data/patrimonio.json [--force]
import fs from 'node:fs';
import { SupabaseStore } from '../lib/supa.mjs';
import { parseKey } from '../lib/crypto.mjs';
import { computeView } from '../lib/ledger.mjs';
import { migrate } from '../lib/filestore.mjs';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DATA_ENCRYPTION_KEY, ADMIN_USER_ID } = process.env;
const i = process.argv.indexOf('--from');
const from = i > 0 ? process.argv[i + 1] : null;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !DATA_ENCRYPTION_KEY || !ADMIN_USER_ID || !from) { console.error('Faltan variables de entorno o --from'); process.exit(2); }

const state = migrate(JSON.parse(fs.readFileSync(from, 'utf8')), null);
const v = computeView(state);
if (v.ledger_errors.length) { console.error('El libro tiene inconsistencias; no se importa.'); process.exit(1); }
state.audit.push({ ts: new Date().toISOString(), action: 'sistema.migrar', entity: 'base', id: 'supabase', detail: { desde: 'archivo local', movimientos: state.movements.length, nota: 'Estado local importado a Supabase cifrado (AES-256-GCM).' } });

const store = new SupabaseStore({ url: SUPABASE_URL, apikey: SUPABASE_SERVICE_ROLE_KEY, token: SUPABASE_SERVICE_ROLE_KEY, userId: ADMIN_USER_ID, keys: [parseKey(DATA_ENCRYPTION_KEY)] });
const cur = await store.load();
if (cur && !process.argv.includes('--force')) { console.error('Ya hay datos en la base. Use --force para sobrescribir (se conserva copia automática).'); process.exit(1); }
await store.save(state, { kind: 'user' });
const check = await new SupabaseStore({ url: SUPABASE_URL, apikey: SUPABASE_SERVICE_ROLE_KEY, token: SUPABASE_SERVICE_ROLE_KEY, userId: ADMIN_USER_ID, keys: [parseKey(DATA_ENCRYPTION_KEY)] }).load();
console.log(JSON.stringify({ ok: true, movimientos: check.movements.length, activos: check.assets.length, total_usd: v.totals.value_usd }));
