// Instalación como app (PC y móvil) + service worker. Expone window.PWA para el menú de cuenta.
(() => {
  let deferred = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; });
  window.addEventListener('appinstalled', () => { deferred = null; });
  const ua = navigator.userAgent || '';
  window.PWA = {
    standalone: () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    canPrompt: () => !!deferred,
    help() {
      if (/iPhone|iPad|iPod/.test(ua)) return 'En iPhone: botón Compartir de Safari → «Añadir a pantalla de inicio».';
      if (/Android/.test(ua)) return 'En Android: menú ⋮ del navegador → «Instalar app» o «Añadir a pantalla de inicio».';
      return 'En el navegador: icono de instalar en la barra de direcciones, o menú → «Instalar Patrimonio».';
    },
    async prompt() {
      if (!deferred) return 'manual';
      deferred.prompt();
      const r = await deferred.userChoice.catch(() => null);
      deferred = null;
      return r && r.outcome === 'accepted' ? 'accepted' : 'dismissed';
    },
  };
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {}); });
  }
})();
