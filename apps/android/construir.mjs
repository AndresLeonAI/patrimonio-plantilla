// Construye el APK de Android (envoltorio de tu instancia web con Capacitor). Necesita: Node 22, JDK 17, Android SDK y Python con Pillow.
// Uso: APP_URL=https://tu-app.vercel.app node apps/android/construir.mjs
// Resultado: apps/android/Patrimonio.apk (firmado con la clave de depuración: se instala directo en el teléfono).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const url = String(process.env.APP_URL || '').replace(/\/+$/, '');
if (!/^https:\/\/[^\s/]+(\/.*)?$/.test(url)) { console.error('Falta APP_URL (https://…)'); process.exit(2); }
const run = (cmd, cwd = here) => { console.log('> ' + cmd); execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, APP_URL: url } }); };

fs.writeFileSync(path.join(here, 'capacitor.config.json'), JSON.stringify({
  appId: 'app.patrimonio.movil', appName: 'Patrimonio', webDir: 'www',
  server: { url, cleartext: false, androidScheme: 'https', errorPath: 'offline.html' },
  android: { allowMixedContent: false, backgroundColor: '#06070a' },
}, null, 2));
run('npm install --no-audit --no-fund');
if (!fs.existsSync(path.join(here, 'android'))) run('npx cap add android');
run('npx cap sync android');
run(`${process.platform === 'win32' ? 'python' : 'python3'} preparar.py`);
const gradle = path.join(here, 'android', process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
const release = !!(process.env.ANDROID_KEYSTORE && process.env.ANDROID_KEYSTORE_PASS);
run(`"${gradle}" ${release ? 'assembleRelease' : 'assembleDebug'}`, path.join(here, 'android'));
const apk = path.join(here, 'android', 'app', 'build', 'outputs', 'apk', release ? 'release' : 'debug', release ? 'app-release.apk' : 'app-debug.apk');
fs.copyFileSync(apk, path.join(here, 'Patrimonio.apk'));
console.log('Listo: apps/android/Patrimonio.apk');
