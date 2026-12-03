# My Wealth Journey

Progresión por niveles sobre el patrimonio neto real, con logros verificables. El cálculo vive en `lib/wealth.mjs` (módulo puro, sin E/S); la interfaz solo dibuja lo que ese módulo devuelve.

## Qué mide

El nivel se calcula sobre el **patrimonio neto en USD** que ya produce la app: activos valorados a precio de mercado y TRM, menos deudas. Nada de esto se recalcula aparte, así que el nivel nunca puede contradecir el tablero.

| Nivel | Nombre | Umbral (US$) |
|---|---|---|
| 1 | Genesis | 0 |
| 2 | First Capital | 2.000 |
| 3 | Capital Builder | 5.000 |
| 4 | Five Figures | 10.000 |
| 5 | Wealth Architect | 15.000 |
| 6 | Twenty Thousand Club | 20.000 |
| 7 | Emerging Investor | 25.000 |
| 8 | Capital Strategist | 50.000 |
| 9 | Wealth Accelerator | 75.000 |
| 10 | Six Figures Club | 100.000 |
| 11 | Wealth Operator | 250.000 |
| 12 | Half Million | 500.000 |
| 13 | Millionaire | 1.000.000 |

## Reglas financieras

- **Un ingreso no es ganancia**, pero sí aumenta el patrimonio. Para que un depósito pasajero no regale un nivel, **un nivel se confirma cuando el patrimonio se mantiene en o sobre el umbral en dos cortes diarios consecutivos** (la app guarda un corte por día). Mientras tanto la pantalla dice «alcanzado, se confirma con el próximo corte».
- **Sin doble conteo.** Los traslados entre cuentas son neutros en el libro (salen de una y entran en otra); el nivel usa el total ya consolidado.
- **Deudas restan**, y los cortes incompletos (falta un precio) se ignoran.
- **Lo conquistado no se pierde.** Al confirmarse, el nivel (y cada logro) se registra con su fecha en `state.wealth.unlocked`. Si el mercado baja después, el nivel se conserva y el progreso hacia el siguiente es en vivo (nunca negativo).
- **El sistema no modifica datos financieros**: solo lee y escribe `state.wealth`.
- **Fecha estimada** del siguiente nivel: regresión lineal de los últimos 30 días del patrimonio; solo aparece con al menos 4 puntos, 6 días de historial y ritmo positivo. Mezcla aportes y rendimientos, y se presenta como estimación orientativa.

## Logros (solo con datos reales)

| Logro | Condición |
|---|---|
| First $100 / $500 / $1,000 / $10K | Patrimonio neto ≥ umbral en dos cortes consecutivos |
| First Investment | Primer movimiento de apertura, compra, ingreso o traslado hacia una bóveda o una posición con precio |
| First $100 in Investment Returns | Ganancia (no realizada + realizada) de las posiciones con precio ≥ US$ 100, confirmada en dos cortes |
| First $1K in Returns | Ganancia total acumulada ≥ US$ 1.000, confirmada en dos cortes |
| Consistent Investor | Compras o depósitos en bóveda en 3 meses calendario consecutivos (los movimientos anulados no cuentan) |
| Diversification Master | Al menos 4 clases de activos distintas, cada una con 5 % o más de los activos |
| Passive Income Builder | Intereses proyectados de bóvedas + cupones de bonos + arriendos ≥ US$ 100 al año |

## Cómo añadir un nivel o un logro

- **Nivel:** agregar un objeto a `LEVELS` en `lib/wealth.mjs` (en orden de umbral) con `name`, `threshold`, `colors` (3), `emblem` (`sides`, `rays`, `rings`, `star`) y `message`. La escalera, el emblema, la celebración y los hitos se dibujan solos.
- **Logro:** agregarlo a `ACHIEVEMENTS` y su condición a `evalAchievements`; el glifo de su insignia va en `public/ui/wealth.js`.

## Interfaz

- `public/ui/wealth.js`: emblemas SVG generados desde la configuración del nivel, insignias de logro y escalera.
- `public/ui/celebrate.js`: celebración de desbloqueo (destello, emblema que se arma por capas, partículas en canvas, contador, mensaje y transición a la siguiente meta). La intensidad crece con el nivel. Si se confirman varios niveles a la vez, se celebra el más alto y se nombran los demás. El aviso se muestra una sola vez por dispositivo (`localStorage: pat.seen`); desde el historial se puede revivir.
- `public/ui/journey.js`: pestaña Journey (nivel actual, patrimonio, distancia exacta, barra, fecha estimada, escalera, próximos tres hitos, trayectoria, logros, historial) y tarjeta del tablero.
- GSAP + ScrollTrigger (`public/vendor/`), sin recursos externos. Con `prefers-reduced-motion` no hay secuencias ni partículas: el estado final aparece directo.

## Pruebas

`test/wealth.test.mjs` (motor) y `test/wealth-service.test.mjs` (integración con el servicio): umbrales y datos de los 13 niveles, confirmación en dos cortes, depósito pasajero, cortes incompletos, nivel conquistado que se conserva, estimación de fecha, cada logro, traslados sin doble conteo y que los datos financieros no cambian.
