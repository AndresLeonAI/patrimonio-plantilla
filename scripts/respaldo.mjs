// Respaldo de recuperación: descarga el estado desde Supabase, lo descifra y lo guarda en claro en una carpeta privada del PC
// (por omisión ~/.patrimonio, solo legible por el usuario). Si Vercel o la clave se perdieran, este archivo
// permite reconstruir todo con scripts/importar-datos.mjs. Conserva los 10 más recientes.
// Uso: node scripts/respaldo.mjs        (lee las variables de ~/.patrimonio/.env)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SupabaseStore } from '../lib/supa.mjs';
import { parseKey } from '../lib/crypto.mjs';

const dir = process.env.PAT_SECRETS_DIR || path.join(os.homedir(), '.patrimonio');
const env = { ...process.env };
const f = path.join(dir, '.env');
if (fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(l); if (m && !env[m[1]]) env[m[1]] = m[2]; }
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DATA_ENCRYPTION_KEY, ADMIN_USER_ID } = env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !DATA_ENCRYPTION_KEY || !ADMIN_USER_ID) { console.error('Faltan variables de entorno.'); process.exit(2); }

fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const store = new SupabaseStore({ url: SUPABASE_URL, apikey: SUPABASE_SERVICE_ROLE_KEY, token: SUPABASE_SERVICE_ROLE_KEY, userId: ADMIN_USER_ID, keys: [parseKey(DATA_ENCRYPTION_KEY)] });
const state = await store.load();
if (!state) { console.error('No hay datos en la base.'); process.exit(1); }
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const out = path.join(dir, `respaldo-${stamp}.json`);
fs.writeFileSync(out, JSON.stringify(state, null, 1), { mode: 0o600 });
const all = fs.readdirSync(dir).filter((x) => /^respaldo-\d+\.json$/.test(x)).sort();
for (const x of all.slice(0, Math.max(0, all.length - 10))) fs.unlinkSync(path.join(dir, x));
console.log(JSON.stringify({ ok: true, archivo: out, version: store.version, movimientos: state.movements.length, activos: state.assets.length }));
