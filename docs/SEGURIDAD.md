# Seguridad

Una sola persona (el propietario) accede. Cada capa asume que la anterior puede fallar.

| Capa | Qué hay |
|---|---|
| Acceso | Un único correo autorizado (`ADMIN_EMAIL`). **Registro público cerrado** en Supabase Auth. Contraseña aleatoria de 20 caracteres, generada y entregada por un canal privado, que el propietario cambia en su primer ingreso. **Segundo factor TOTP obligatorio** (app de autenticación). |
| Sesión | Tokens en cookies `HttpOnly; Secure; SameSite=Strict` (prefijo `__Host-`): el JavaScript del navegador nunca los ve. **Caduca en el servidor** por inactividad (8 h) y a los 7 días aunque haya uso, con un sello firmado (HMAC con clave derivada) que no se puede falsificar ni omitir (sin sello válido no hay sesión); además la app se bloquea sola tras 30 min sin usarla. El token de acceso dura 15 min y se renueva con rotación del token de refresco. Cerrar sesión cierra todas. |
| Intentos | Límite propio por IP (5 fallos / 10 min) y global (120 / 10 min) que cuenta el intento *antes* de cualquier espera, así una ráfaga en paralelo no se cuela dentro de una misma instancia; los contadores viven en memoria de cada instancia de la función (no son un límite global exacto), IPv6 se agrupa por prefijo /64, y Supabase aplica además el suyo (que es el freno principal). La defensa real contra la fuerza bruta es la contraseña aleatoria de 20 caracteres más el código de un solo uso. Un correo que no es el del administrador no llega ni a Supabase. |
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
- **Cambiar la contraseña exige la actual y cierra las demás sesiones.** Un token de acceso ya emitido sigue valiendo hasta su caducidad (15 min).
- **Exportar la copia en claro** (`Descargar copia`) exige un código TOTP actual: una sesión abierta y desatendida no basta para llevarse un archivo con todo. Ojo: quien tenga una sesión viva sí puede *ver* los datos en pantalla; por eso la sesión caduca sola (8 h sin uso, 7 días máximo, 30 min en la app) y se puede cerrar desde cualquier dispositivo.
- **Primer ingreso:** hasta que actives tu segundo factor, quien conozca la contraseña inicial podría registrar su propio autenticador. Entra y actívalo el mismo día que recibes la contraseña (se entrega por un canal privado y es aleatoria de 20 caracteres).
- **Respaldos:** la base guarda las últimas 300 versiones y la última de cada día durante 400 días (migración `002`); además `scripts/respaldo.mjs` baja una copia descifrada a tu computador (en el de su dueño corre a diario con una tarea programada).
- Yahoo Finance es una fuente no oficial; sin cuenta ni clave, con posibles retrasos y límites de uso.
- El plan gratuito de Supabase pausa proyectos tras 7 días sin actividad; el cron diario lo evita.
