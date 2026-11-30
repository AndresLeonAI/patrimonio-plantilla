// App de escritorio: una ventana propia que abre TU instancia de Patrimonio (la web). No guarda datos: todo vive en tu base
// cifrada; aquí solo hay una ventana, su sesión (cookies HttpOnly) y nada más. La dirección sale de config.json.
const { app, BrowserWindow, shell, session, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const URL_APP = new URL(cfg.url);
const PARTITION = 'persist:patrimonio';

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
function crear() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 380, minHeight: 600,
    title: cfg.name || 'Patrimonio', backgroundColor: '#06070a', show: false, autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => win.show());
  win.loadURL(URL_APP.href);
  // Solo la propia app navega dentro de la ventana; todo lo demás (enlaces externos) se abre en el navegador.
  const interno = (u) => { try { return new URL(u).origin === URL_APP.origin; } catch { return false; } };
  win.webContents.setWindowOpenHandler(({ url }) => { if (!interno(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!interno(url) && !url.startsWith('file:')) { e.preventDefault(); shell.openExternal(url); } });
  win.webContents.on('did-fail-load', (_e, code, _d, url, main) => {
    if (main && code !== -3 && interno(url)) win.loadFile(path.join(__dirname, 'offline.html'), { query: { url: URL_APP.href } });
  });
  win.on('closed', () => { win = null; });
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  const ses = session.fromPartition(PARTITION);
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false)); // la app no necesita cámara, micrófono ni ubicación
  crear();
  app.on('activate', () => { if (!win) crear(); });
});
app.on('window-all-closed', () => app.quit());
