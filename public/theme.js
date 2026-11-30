// Aplica el tema antes del primer pintado (archivo externo: la CSP de producción no admite scripts en línea).
(function () {
  try {
    var t = localStorage.getItem('pat.theme');
    if (!t) t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
  } catch (e) { /* sin almacenamiento: tema por defecto */ }
})();
