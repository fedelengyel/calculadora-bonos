# Calculadora de bonos

Herramienta web para valuar bonos a partir de su flujo de fondos: precio limpio y sucio, TIR, intereses corridos, valor técnico, paridad, duration, convexidad y sensibilidad del precio a la tasa. Soporta amortizaciones parciales, cupones step-up y tres convenciones de días.

**Demo:** https://fedelengyel.github.io/calculadora-bonos/  
También publicada en [desvioestandar.com](https://desvioestandar.com/herramientas/calculadora-bonos/).

![Resultados de la calculadora](docs/resultados.png)

## Qué calcula

| Métrica | Cómo se obtiene |
|---|---|
| Precio sucio | Valor presente de los flujos futuros: Σ CFₜ / (1 + y)ᵗ, con `y` TIR efectiva anual y `t` en años |
| TIR | Si se ingresa un precio, se resuelve la tasa que iguala el precio sucio (bisección, tolerancia 1e-10) |
| Intereses corridos | Cupón del período en curso × fracción del período transcurrida a la fecha de liquidación |
| Precio limpio | Precio sucio − intereses corridos |
| Valor técnico | Valor residual + intereses corridos |
| Paridad | Precio sucio / valor técnico |
| Duration de Macaulay | Σ t · VP(CFₜ) / P |
| Duration modificada | Macaulay / (1 + y) |
| Convexidad | Σ t(t + 1) · VP(CFₜ) / [P · (1 + y)²] |
| Sensibilidad | Precio exacto ante shocks de ±1 y ±2 pp, comparado con la aproximación −D·Δy + ½·C·Δy² |
| Liquidez | Spread bid/ask relativo al punto medio |

**Flujo de fondos.** Cada fila tiene fecha, residual (proporción del nominal vigente durante el período, sobre la que se calcula el cupón), amortización (proporción del nominal original que se paga en esa fecha) y, opcionalmente, una tasa de cupón propia para bonos step-up. Cupón del período = nominal × residual × tasa / pagos por año.

**Convenciones de días:** ACT/365, ACT/360 y 30/360 (US). Se aplican tanto al plazo de descuento como al devengamiento de intereses corridos.

## Estructura

```
index.html              Interfaz
css/styles.css          Estilos
js/bond-math.js         Funciones de valuación puras (sin DOM), usadas en el navegador y en los tests
js/bond-calculator.js   Lectura del formulario y armado de resultados
test/bond-math.test.js  Tests unitarios
```

## Uso local

No requiere dependencias ni build. Abrí `index.html` en el navegador.

Tests (Node.js 18 o superior):

```bash
npm test
```

Los tests verifican casos con solución conocida: bono cupón cero (precio y duration = plazo), bono a la par (cupón = TIR da precio 100 y paridad 100%), intereses corridos a mitad de período, amortizaciones, cupones step-up, recuperación de la TIR desde precio limpio y sucio, y la aproximación por duration + convexidad.

## Supuestos y límites

- La TIR es efectiva anual: cada flujo se descuenta con `(1 + y)ᵗ`, con `t` fraccionario. No es la TIR nominal con capitalización semestral que usan algunos mercados.
- Si la liquidación cae antes del primer pago cargado, el inicio del período se estima restando 12 / (pagos por año) meses a esa fecha.
- No contempla bonos ajustables por CER, dólar linked ni tasa variable: los flujos se cargan en valores nominales.
- Es una herramienta educativa; no reemplaza el prospecto del bono ni es una recomendación de inversión.

## Autor

Federico Lengyel · [GitHub](https://github.com/fedelengyel)

Licencia MIT.
