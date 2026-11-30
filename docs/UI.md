# Interfaz (fase 2)

Dirección visual: **obsidiana y champán**. Fondo casi negro con una «aurora» que deriva despacio, tarjetas de vidrio con borde de luz, dorado champán como único acento y verde/rojo solo para ganar/perder. Modo claro marfil. Tipografías autoalojadas: **Geist** (interfaz y cifras tabulares) e **Instrument Serif** (cifra del patrimonio y títulos).

## Estructura (`public/`)
| Archivo | Qué hace |
|---|---|
| `index.html` | Esqueleto; solo scripts externos (CSP estricta): `theme.js`, `vendor/gsap.min.js`, `app.js` (módulo) |
| `app.css` | Sistema de diseño (tokens, modo claro/oscuro, responsive, `prefers-reduced-motion`) |
| `app.js` | Vistas (Resumen, Activos, Movimientos), paneles, formularios, historial de precios, sesión |
| `ui/format.js` · `ui/icons.js` | Formato es-CO, entrada numérica tolerante, iconos SVG propios |
| `ui/motion.js` | Envoltorio de GSAP: entradas escalonadas, conteo de cifras con destello, indicadores deslizantes, paneles, botones magnéticos, aurora. Sin GSAP todo funciona sin animar |
| `ui/charts.js` | Gráficas SVG propias: línea con relleno, referencia, lectura al deslizar (el héroe muestra el valor de la fecha tocada), sparkline, anillo |
| `ui/auth.js` | Puerta de entrada: correo + contraseña → MFA (alta con QR o código) según `docs/API.md` |
| `vendor/` | GSAP 3.15 y fuentes woff2 (GSAP bajo la «GSAP Standard License» de GreenSock/Webflow, https://gsap.com/standard-license; fuentes Geist e Instrument Serif bajo SIL OFL). Nada se carga de Internet |

## Mock de las pantallas de acceso
Para ver o probar el acceso sin backend: abrir `/?mock=auth` (opcional `&step=login|mfa_enroll|mfa_verify|authed`).
`public/mock-auth.js` solo se importa dinámicamente con ese parámetro: intercepta `fetch` a `/api/auth/*` (los demás `/api/*` pasan al servidor real). En el mock: contraseña ≥ 8 caracteres, código TOTP `123456`, contraseña `lock` simula bloqueo por intentos (429), 5 códigos erróneos también. No hay secretos ni seguridad real en ese archivo.

## Comportamientos a conocer
- Un **401** de cualquier llamada de datos devuelve a la pantalla de acceso que indique `needs`; un **409** muestra «Los datos cambiaron desde otra sesión» y recarga `/api/portfolio`.
- `GET /api/history` falla con 502 → la gráfica dice «Sin historial: <motivo>» y ofrece reintentar; nunca se dibujan datos de relleno.
- Sondeo cada 30 s (pausado con la pestaña oculta y con el acceso pendiente); las actualizaciones no reinician la animación, solo animan lo que cambió.

## Verificación
`node scripts/verificar-ui.mjs` (determinista, sin navegador): archivos y vendor, cero referencias externas, cero scripts o manejadores en línea, sintaxis de módulos, uso de GSAP, `prefers-reduced-motion`, y que el servidor sirva todo con 200.
