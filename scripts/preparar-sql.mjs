// Imprime el SQL de la base (todas las migraciones, en orden) con TU correo de administrador ya puesto, listo para pegar en el editor SQL de Supabase.
// Uso: node scripts/preparar-sql.mjs tu_correo@ejemplo.com
import fs from 'node:fs';

const email = String(process.argv[2] || '').trim().toLowerCase();
if (!/^[^\s@'";]+@[^\s@'";]+\.[^\s@'";]+$/.test(email)) { console.error('Uso: node scripts/preparar-sql.mjs tu_correo@ejemplo.com'); process.exit(2); }
const dir = new URL('../supabase/migrations/', import.meta.url);
const sql = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => fs.readFileSync(new URL(f, dir), 'utf8')).join('\n');
if (!sql.includes('__ADMIN_EMAIL__')) { console.error('La migración no trae el marcador __ADMIN_EMAIL__.'); process.exit(1); }
process.stdout.write(sql.replaceAll('__ADMIN_EMAIL__', () => email));
