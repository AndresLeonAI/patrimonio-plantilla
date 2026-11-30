# Despliegue

```
Navegador ──HTTPS──▶ Vercel (public/ estático + api/index.mjs)
                         │  cookies HttpOnly → JWT del usuario
                         ▼
                    Supabase (Auth + Postgres con RLS) — datos cifrados AES-256-GCM
Mercado: Yahoo Finance (precios) · datos.gov.co (TRM) → consultados desde la función
```

- **Variables de entorno (solo nombres):** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATA_ENCRYPTION_KEY` (+ `DATA_ENCRYPTION_KEY_PREV` al rotar), `ADMIN_EMAIL`, `ADMIN_USER_ID`, `CRON_SECRET`.
- **Cron:** diario (22:00 UTC): actualiza precios y TRM y guarda el corte del día aunque nadie abra la app.
- **Cada consulta** de `/api/portfolio` refresca precios si tienen más de 45–90 s.
- **Primer uso:** la primera vez que entras, la app crea tu patrimonio vacío en la base (cifrado) con la TRM de ese día.
- Paso a paso: [CREAR-TU-COPIA.md](CREAR-TU-COPIA.md). Comprobación: `node scripts/verificar-despliegue.mjs <url>`.

## Desarrollo local
`node server.mjs` usa archivos locales (`data/`) y no tiene login (solo `127.0.0.1`). `node --test test/` ejecuta las pruebas.
