# Apps de escritorio y móvil

La app ya se **instala desde el navegador** (menú de cuenta → «Instalar la app») en PC, Android y iPhone, y se actualiza sola. Esta carpeta añade dos instaladores descargables que abren **tu propia instancia** como una app propia:

| Plataforma | Qué es | Carpeta |
|---|---|---|
| Windows | `Patrimonio-Windows.exe` (≈ 100 KB): accesos directos que abren tu app en su propia ventana con el Microsoft Edge o Chrome que ya tiene el equipo | `apps/windows` |
| Android | `Patrimonio.apk` (≈ 3 MB, Android 8+), firmado con tu propia clave | `apps/android` |
| iPhone / iPad | No hay instalador (Apple exige cuenta de desarrollador de pago). Se instala desde Safari: **Compartir → Añadir a pantalla de inicio**. | — |

**Por qué así:** ninguno incluye un navegador propio, así que no hay un motor viejo que mantener: la ventana de Windows usa Edge/Chrome (que se actualizan solos) y la de Android usa el WebView del sistema. Tampoco guardan datos: todo sigue en tu base cifrada, con tu contraseña y tu segundo factor, y siempre muestran la última versión de tu web, sin reinstalar. En Windows la app usa un perfil propio (`%LOCALAPPDATA%\Patrimonio\perfil`), separado de tu navegador diario.

## Construirlas en la nube (sin instalar nada)
1. En tu repositorio de GitHub: **Actions → «Apps (Android y Windows)» → Run workflow**.
2. Escribe la dirección de tu app (`https://tu-app.vercel.app`).
3. Al terminar (≈ 10 min), descarga de **Artifacts** el `Patrimonio-Android` (zip con el `.apk`) y el `Patrimonio-Windows` (zip con el `.exe`). El APK de la nube va firmado con la clave de depuración; para una clave propia estable, constrúyelo en tu computador con las variables de abajo.

## Construirlas en tu computador
- **Windows:** necesitas [NSIS](https://nsis.sourceforge.io): `APP_URL=https://tu-app.vercel.app node apps/windows/construir.mjs`.
- **Android:** JDK 17, Android SDK y Python con Pillow. Crea una clave una sola vez (`keytool -genkeypair -v -keystore patrimonio.jks -alias patrimonio -keyalg RSA -keysize 4096 -validity 9125`), guárdala fuera del repositorio y construye con `ANDROID_KEYSTORE=<ruta .jks> ANDROID_KEYSTORE_PASS=<clave> APP_URL=https://tu-app.vercel.app node apps/android/construir.mjs`. **Conserva siempre la misma clave:** sin ella, no se puede actualizar una app ya instalada.
- Para ofrecerlas en la web de tu app: `node scripts/publicar-descargas.mjs --apk <Patrimonio.apk> --exe <Patrimonio-Windows.exe>` y sube los cambios.

## Al instalar
- **Windows:** puede aparecer «Windows protegió tu PC» (el instalador no lleva firma de pago): **Más información → Ejecutar de todos modos**.
- **Android:** permite «instalar apps de esta fuente». Si Play Protect avisa, es normal en una app propia.
