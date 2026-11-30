# Apps de escritorio y móvil

La app ya se **instala desde el navegador** (menú de cuenta → «Instalar la app») en PC, Android y iPhone, y se actualiza sola. Esta carpeta añade dos programas descargables que abren **tu propia instancia** en una ventana o app propia, para quien prefiere un instalador:

| Plataforma | Qué es | Cómo se obtiene |
|---|---|---|
| Windows | Instalador `Patrimonio-Setup-x.y.z.exe` (Electron) | `apps/escritorio` |
| Android | `Patrimonio.apk` (Capacitor) | `apps/android` |
| iPhone / iPad | No hay instalador (Apple exige cuenta de desarrollador de pago). Se instala como app desde Safari: **Compartir → Añadir a pantalla de inicio**. | — |

Ninguna de las dos guarda datos: son un marco alrededor de tu web. Todo sigue en tu base cifrada, con tu contraseña y tu segundo factor. Como cargan la web en vivo, **siempre muestran la última versión**, sin reinstalar.

## Construirlas en la nube (recomendado, sin instalar nada)
1. En tu repositorio de GitHub: **Actions → «Apps (Android y Windows)» → Run workflow**.
2. Escribe la dirección de tu app (`https://tu-app.vercel.app`).
3. Al terminar (≈10 min), descarga de **Artifacts** el `Patrimonio-Android` (zip con el `.apk`) y el `Patrimonio-Windows` (zip con el `.exe`).

## Instalar
- **Windows:** abre el `.exe`. Windows puede mostrar «Windows protegió tu PC» porque el instalador no está firmado con certificado de pago: **Más información → Ejecutar de todos modos**.
- **Android:** pasa el `.apk` al teléfono, ábrelo y permite «instalar apps de esta fuente». Google Play Protect puede avisar por no venir de la tienda; es normal en una app propia.

## Construirlas en tu computador
- Windows: `cd apps/escritorio`, escribe tu dirección en `config.json`, `npm install` y `npm run dist` (queda en `apps/escritorio/dist`).
- Android: necesitas JDK 17, Android SDK y Python con Pillow; luego `APP_URL=https://tu-app.vercel.app node apps/android/construir.mjs`.
