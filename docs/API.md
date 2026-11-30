# Contrato de la API (fase 2)

Todas las rutas devuelven JSON. Las que cambian datos exigen la cabecera `X-Requested-With: patrimonio`.
En producción la sesión viaja en cookies `HttpOnly; Secure; SameSite=Strict` (el navegador nunca ve los tokens).
En desarrollo local (`node server.mjs`, sin autenticación) `GET /api/auth/session` devuelve `{authenticated:true, mode:'local'}`.

## Sesión (solo producción; en local es un simulacro que siempre dice «autenticado»)
| Ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/auth/session` | — | `{authenticated, mode:'prod'\|'local', email, aal:'aal1'\|'aal2'\|null, needs:'login'\|'mfa_enroll'\|'mfa_verify'\|null, factor_id}` |
| `POST /api/auth/login` | `{email,password}` | igual que session (`needs` indica el siguiente paso) · 401 `{error}` |
| `POST /api/auth/mfa/enroll` | — | `{factor_id, qr_svg, secret, uri}` (solo si `needs:'mfa_enroll'`) |
| `POST /api/auth/mfa/verify` | `{factor_id, code}` | session (queda `aal2`) · 400 `{error}` |
| `POST /api/auth/password` | `{password}` (≥ 12) | `{ok:true}` |
| `POST /api/auth/logout` | — | `{ok:true}` |

Los datos (`/api/portfolio`, movimientos, activos…) devuelven **401** `{error, needs}` si la sesión no es `aal2`.

## Datos (sin cambios de forma respecto a la fase 1)
`GET /api/portfolio` → vista completa (`totals`, `assets`, `allocation`, `platforms`, `maturities`, `snapshots`, `movements`, `audit`, `fx`, `meta`, `refresh`…).
`POST /api/refresh`, `POST /api/movements`, `POST /api/movements/preview`, `POST /api/movements/:id/void`, `PATCH /api/movements/:id`,
`POST /api/assets`, `PATCH /api/assets/:id`, `POST /api/assets/:id/price`, `PUT /api/settings/display-currency`, `GET /api/export`.

## Historial de precios (nuevo)
`GET /api/history?symbol=NVDA&range=3M` — rangos `1D 1S 1M 3M 6M 1A TODO`; solo símbolos seguidos por algún activo.
```json
{ "symbol":"NVDA", "currency":"USD", "range":"3M", "points":[[1796062434000, 151.36], ...],
  "first_trade":917015400000, "as_of":1796062434000, "source":"Yahoo Finance", "fetched_at":"2026-11-30T18:00:00.000Z" }
```
`points` = `[epoch_ms, cierre]` ordenados. Errores: 400 símbolo/rango inválido · 502 `{error}` si la fuente falla (la UI debe decirlo, nunca inventar).
