// Construye el instalador de Windows liviano (≈ 150 KB): accesos directos que abren tu app en una ventana propia con Edge/Chrome.
// Necesita NSIS (makensis). Uso: APP_URL=https://tu-app.vercel.app node apps/windows/construir.mjs
// Resultado: apps/windows/Patrimonio-Windows.exe
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const url = String(process.env.APP_URL || '').replace(/\/+$/, '');
if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~\/-]*)?$/.test(url)) { console.error('Falta APP_URL (https://tu-app.vercel.app), sin espacios ni comillas'); process.exit(2); }

const candidates = [
  process.env.MAKENSIS,
  'C:\\Program Files (x86)\\NSIS\\makensis.exe', 'C:\\Program Files\\NSIS\\makensis.exe',
  path.join(os.homedir(), 'AppData', 'Local', 'electron-builder', 'Cache', 'nsis', 'nsis-3.0.4.1', 'Bin', 'makensis.exe'),
  '/usr/bin/makensis',
].filter(Boolean);
const makensis = candidates.find((c) => fs.existsSync(c));
if (!makensis) { console.error('No encuentro NSIS (makensis). Instálalo (https://nsis.sourceforge.io) o define MAKENSIS.'); process.exit(2); }

execFileSync(makensis, [`/DAPP_URL=${url}`, path.join(here, 'instalador.nsi')], { cwd: here, stdio: 'inherit' });
console.log('Listo: apps/windows/Patrimonio-Windows.exe');
