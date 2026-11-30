# Seguridad

Una sola persona (el propietario) accede. Cada capa asume que la anterior puede fallar.

| Capa | Qué hay |
|---|---|
| Acceso | Un único correo autorizado (`ADMIN_EMAIL`). **Registro público cerrado** en Supabase Auth. Contraseña aleatoria de 20 caracteres, generada y entregada por un canal privado, que el propietario cambia en su primer ingreso. **Segundo factor TOTP obligatorio** (app de autenticación). |
| Sesión | Tokens en cookies `HttpOnly; Secure; SameSite=Strict` (prefijo `__Host-`): el JavaScript del navegador nunca los ve. Renovación automática con rotación del token de refresco. Cierre de sesión global. |
| Intentos | Límite propio (5 fallos / 10 min por IP) además del de Supabase. Un correo que no es el del administrador no llega ni a Supabase. |
| Base de datos | RLS **forzada** en `portfolio_state` y `portfolio_backups`: solo se lee o escribe la fila propia si el JWT trae el correo del administrador **y** nivel `aal2` (contraseña + TOTP). Sin política de borrado. El rol anónimo no tiene ningún permiso. Una contraseña robada, sin el segundo factor, no abre nada. |
| Cifrado | Los datos se cifran **en la aplicación** con AES-256-GCM antes de llegar a la base. La clave vive solo en las variables de entorno de Vercel (tipo *sensitive*). El ID del usuario va como dato autenticado: una fila copiada a otro usuario no se descifra. Quien administre la base solo ve texto cifrado. |
| Concurrencia | Control de versiones: si dos dispositivos escriben a la vez, el segundo recibe un aviso en lugar de pisar los datos. Copia automática de la versión anterior (trigger en la base, hasta 300 por usuario). |
| Transporte y navegador | HTTPS + HSTS, CSP estricta (`script-src 'self'`, sin `unsafe-eval`), `X-Frame-Options: DENY`, sin *referrer*, `noindex`. Cabecera propia `X-Requested-With` + verificación de `Origin` contra CSRF. |
| Secretos | Solo en variables de entorno (Vercel) y en un archivo `.env` **fuera del repositorio**. Mantén tu repositorio privado: excluye `data/`, `.env*` y `*.pw`. Los registros del servidor no incluyen cuerpos, cabeceras ni tokens. |
| Cron | `/api/cron/daily` solo responde con `Authorization: Bearer CRON_SECRET`. Es el único lugar que usa la clave de servicio de Supabase. |

## Verificación automática
`node scripts/verificar-despliegue.mjs <url>` comprueba tu despliegue sin necesitar contraseña: cabeceras de seguridad, 401 sin sesión, cron protegido y que no se expone ningún archivo sensible.

## Procedimientos
- **Perdió el teléfono con el TOTP:** en el panel de Supabase → Authentication → Users → usuario → eliminar el factor; al entrar de nuevo activa uno nuevo. (Se necesita acceso a esa cuenta de Supabase.)
- **Olvidó la contraseña:** `node --env-file=<.env> scripts/crear-admin.mjs --password-file <ruta> --reset` genera otra y la escribe solo en ese archivo.
- **Rotar la clave de cifrado:** poner la nueva en `DATA_ENCRYPTION_KEY` y la vieja en `DATA_ENCRYPTION_KEY_PREV`; al primer guardado los datos se re-cifran con la nueva. Después se puede borrar la anterior.
- **Sospecha de filtración:** rotar `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Settings → API) y `CRON_SECRET`, actualizar Vercel y volver a desplegar; cerrar todas las sesiones con «Cerrar sesión».

## Respaldo y recuperación
- La base guarda copia automática de cada versión anterior (hasta 300), pero **cifrada con la misma clave**. Si se perdiera esa clave, los datos cifrados serían irrecuperables.
- Por eso existe `node scripts/respaldo.mjs`: descarga y descifra el estado y lo guarda (en claro) en `~/.patrimonio/` (archivos solo legibles por tu usuario; se conservan los 10 últimos). Con ese archivo y `scripts/importar-datos.mjs --force` se reconstruye todo.
- La clave de cifrado vive en dos sitios: variables de Vercel (*sensitive*) y `~/.patrimonio/.env`. No se guarda en ningún repositorio.
- Segundo factor: al activarlo se muestra el secreto de texto; guárdelo en un gestor de contraseñas o active el TOTP también en un segundo dispositivo (Supabase admite hasta 3 factores).


## Límites que conviene conocer
- La clave de servicio y la de cifrado están en Vercel: quien tenga acceso de administrador a ese proyecto podría leer los datos. Proteja esa cuenta de Vercel con segundo factor.
- Cambiar la contraseña no revoca otras sesiones abiertas ni exige la anterior (el acceso a la app ya exige el segundo factor); un token robado sigue valiendo hasta su caducidad (1 h).
- Yahoo Finance es una fuente no oficial; sin cuenta ni clave, con posibles retrasos y límites de uso.
- El plan gratuito de Supabase pausa proyectos tras 7 días sin actividad; el cron diario lo evita.
