# Patrimonio · tu centro de mando financiero

Aplicación web privada (también instalable en PC y móvil) para llevar **todo tu patrimonio en un solo lugar**: cuánto tienes, dónde está, en qué activos, cuánto has ganado o perdido y qué vence pronto. Precios y dólar **en tiempo real**, datos **cifrados**, acceso solo para ti con contraseña **y segundo factor**.

> Esta es una copia limpia: no trae ningún dato de nadie. Empiezas con un patrimonio vacío y lo llenas tú.

## Qué hace

| Pantalla | Contenido |
|---|---|
| Resumen | Patrimonio neto en COP/USD, capital invertido, ganancia o pérdida, variación del día, evolución, **liquidez (líquido vs. no líquido)**, distribución, acciones en vivo, dónde está tu dinero, próximos vencimientos y recompensas esperadas |
| Activos | Acciones y ETF con precio en vivo, **fondos, bonos/TES, inmuebles y otros activos** con valoración manual y fecha, bóvedas o CDT (tasa E.A., plazo, vencimiento, recompensa esperada), efectivo y saldos, y **deudas** (hipotecas, préstamos) que restan del patrimonio |
| Movimientos | Ingresos, retiros, rendimientos, traslados, compras y ventas; anular con motivo; historial de cambios completo |

- **Dólar en vivo + TRM oficial** de Colombia; el costo histórico en pesos usa la TRM de cada compra y nunca cambia con la de hoy.
- **Exactitud:** aritmética decimal exacta. Nada se inventa: lo que no sabes queda «pendiente».
- **Costo en pesos opcional:** si tus ingresos son en dólares, apaga «Costo en pesos (TRM de compra)» en el menú de cuenta y la app deja de pedirte la TRM de cada compra.
- **Instalable** como app en el computador y el celular; se actualiza sola al abrirla.

## Empezar

- **Probarla en tu computador (sin cuentas ni nube):** necesitas [Node.js 22](https://nodejs.org). Luego `node server.mjs` y abre http://localhost:4317 (modo local, sin contraseña, solo en tu equipo).
- **Publicarla para usarla desde cualquier dispositivo (Vercel + Supabase, gratis):** sigue [docs/CREAR-TU-COPIA.md](docs/CREAR-TU-COPIA.md). Son unos 20 minutos, o se la pides a Claude Code con el texto que está al final de esa guía.

## Documentación

[Crear tu copia](docs/CREAR-TU-COPIA.md) · [Seguridad](docs/SEGURIDAD.md) · [Despliegue](docs/DESPLIEGUE.md) · [API](docs/API.md) · [Interfaz](docs/UI.md)

## Fuentes de datos

- Precios: Yahoo Finance (API no oficial; puede tener retraso o límites). Se muestra la hora del dato y, si falla, se conserva el último dato y se avisa.
- TRM: serie oficial de la Superfinanciera en datos.gov.co.
- Dólar en vivo: USD/COP de mercado (Yahoo `COP=X`).

## Desarrollo

```bash
node --test test/     # pruebas
node server.mjs       # modo local sin login (solo 127.0.0.1), datos en data/
```

Sin dependencias de ejecución y sin paso de compilación. Licencia MIT.

> Esta herramienta organiza y muestra tu información; no es asesoría financiera ni reemplaza los extractos oficiales de tus plataformas.
