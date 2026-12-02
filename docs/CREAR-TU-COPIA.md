# Crear tu propia copia (≈ 20 minutos)

Al terminar tendrás tu app en una dirección web propia, con **tu** base de datos, **tus** claves y **tu** acceso. Nadie más —ni quien te pasó esta plantilla— ve tus datos.

**Necesitas:** cuenta de GitHub, de [Supabase](https://supabase.com) y de [Vercel](https://vercel.com) (los planes gratuitos alcanzan), un correo, una app de autenticación en el celular (Google Authenticator, Authy, 1Password…) y [Node.js 22](https://nodejs.org) en tu computador para unos pocos comandos.

## 1. Tu repositorio
En GitHub pulsa **Use this template → Create a new repository** y déjalo **privado**. Clónalo en tu computador.

## 2. Supabase (la base de datos)
1. Crea un proyecto nuevo (región cercana; guarda la contraseña de la base).
2. **Authentication → Providers → Email:** desactiva *Allow new users to sign up*, y sube la longitud mínima de contraseña a 12. En **Authentication → MFA** deja activo TOTP.
3. **SQL Editor:** genera el SQL con tu correo y pégalo:
   ```bash
   node scripts/preparar-sql.mjs tu_correo@ejemplo.com
   ```
   Copia lo que imprime, pégalo en el editor de Supabase y ejecútalo.
4. **Project Settings → API:** anota `Project URL`, la clave `anon` y la clave `service_role` (esta última es secreta).

## 3. Tus claves propias
```bash
node scripts/generar-claves.mjs
```
Imprime `DATA_ENCRYPTION_KEY` (cifra tus datos) y `CRON_SECRET`. **Guárdalas en tu gestor de contraseñas.** Si pierdes la clave de cifrado, los datos no se pueden recuperar; por eso `scripts/respaldo.mjs` guarda una copia tuya.

## 4. Vercel (la web)
1. **Add New → Project**, importa tu repositorio. Framework: *Other*; no cambies nada más.
2. Antes de desplegar, en **Environment Variables** crea (marca como *Sensitive* las claves):

   | Nombre | Valor |
   |---|---|
   | `SUPABASE_URL` | Project URL |
   | `SUPABASE_ANON_KEY` | clave `anon` |
   | `SUPABASE_SERVICE_ROLE_KEY` | clave `service_role` |
   | `DATA_ENCRYPTION_KEY` | la del paso 3 |
   | `CRON_SECRET` | la del paso 3 |
   | `ADMIN_EMAIL` | tu correo (el mismo del SQL) |
   | `ADMIN_USER_ID` | se completa en el paso 5 |
3. Despliega. Cada `git push` a `main` actualiza la app.

## 5. Tu usuario
Crea un archivo `.env` (nunca se sube a Git) con `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `ADMIN_EMAIL`, y ejecuta:
```bash
node --env-file=.env scripts/crear-admin.mjs --password-file clave-inicial.txt
```
Imprime tu `user_id`: ponlo en Vercel como `ADMIN_USER_ID` y vuelve a desplegar. Tu contraseña inicial quedó en `clave-inicial.txt` (bórralo después de usarla).

## 6. Primer ingreso
Abre tu dirección de Vercel → correo + contraseña inicial → escanea el **QR** con tu app de autenticación y **guarda también el secreto de texto** → cambia la contraseña en el menú de cuenta. Desde ahí puedes **instalar la app** (menú de cuenta → «Instalar la app»).

## 7. Comprobar
```bash
node scripts/verificar-despliegue.mjs https://tu-app.vercel.app
```
Debe terminar en «Todo en orden». Si añades `CRON_SECRET=<tu secreto>` delante del comando, comprueba también el cron diario.

Comprueba además que nadie con solo la contraseña puede registrar su propio autenticador en tu Supabase: `node --env-file=.env scripts/verificar-mfa.mjs` (usa un usuario temporal que borra al terminar). **Activa tu segundo factor el mismo día** que recibes la contraseña inicial.

## 8. Llenar tu patrimonio
En **Activos → Nuevo activo** crea cada cosa que tienes (efectivo, bóvedas o CDT, acciones, fondos, bonos, inmuebles, deudas…) con su saldo inicial y, si lo sabes, la TRM a la que compraste los dólares. Después registra cada movimiento. Lo que no sepas, déjalo «pendiente»: la app nunca inventa cifras.

## 9. Apps de PC y móvil (opcional)
La app ya se instala desde el navegador (menú de cuenta → «Instalar la app»). Si prefieres un instalador de Windows y un APK de Android propios, el repositorio trae todo para construirlos con un clic en GitHub Actions: [apps/README.md](../apps/README.md).

## Hazlo con Claude Code
Abre Claude Code en la carpeta de tu repositorio y pega:

> Quiero publicar mi copia de esta app siguiendo `docs/CREAR-TU-COPIA.md`. Mi correo es `…`. Guíame paso a paso, ejecuta lo que puedas y no imprimas ninguna clave en pantalla: las claves van solo a las variables de Vercel y a mi `.env` local.

## Copias de seguridad y mantenimiento
- `node --env-file=.env scripts/respaldo.mjs` (con tu `.env` completo, incluida `ADMIN_USER_ID`) descarga y descifra tu estado a la carpeta privada `~/.patrimonio` de tu computador (hazlo de vez en cuando).
- Supabase gratis pausa proyectos inactivos tras 7 días; el cron diario de Vercel evita que se pause.
- Seguridad completa y procedimientos (perdí el teléfono, olvidé la contraseña, rotar claves): [SEGURIDAD.md](SEGURIDAD.md).
