// ============================================
// Tabla de productos de la cotización — corrección mínima del incidente 2026-09
// (docs/INCIDENTE_2026-09_VASOS_BC.md):
//   - una línea inválida (p. ej. producto con precio 0 en el catálogo) MUESTRA
//     su motivo en la fila; antes el botón Generar/Guardar quedaba deshabilitado
//     sin explicación visible;
//   - la forma de cargar la cantidad NO cambió (campo + botones − / +): la
//     propuesta de cantidad de solo lectura no se aplicó (decisión 2026-12-09).
// ------------------------------------------------------------
// Se renderiza el componente REAL (TablaProductosCotizacion.jsx) con
// react-dom/server (sin navegador) y se inspecciona el HTML resultante.
// ============================================
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { calcularLinea } from '../app/src/services/calculo.js';

// React vive en app/node_modules (la raíz no lo tiene como dependencia).
const req = createRequire(new URL('../app/package.json', import.meta.url));
const React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');

let Tabla;
beforeAll(async () => {
  // La config de tests de la raíz no usa @vitejs/plugin-react: si el JSX se
  // transforma con el runtime clásico, necesita `React` en el ámbito global.
  globalThis.React = React;
  Tabla = (await import('../app/src/components/TablaProductosCotizacion.jsx')).default;
});

const MIN = 2500;

function linea(over = {}) {
  return {
    id: 'l1',
    item: { producto: 'Bandejas', tamano: '5 lb', impresion1: '', impresion2: '', material: 'Carton', minimo: MIN },
    cantidad: MIN,
    calc: null,
    error: '',
    ...over,
  };
}

function render(lineas) {
  return renderToStaticMarkup(
    React.createElement(Tabla, { lineas, onCantidad() {}, onNudge() {}, onQuitar() {} }),
  );
}

describe('TablaProductosCotizacion — error visible por línea', () => {
  it('producto con precio 0: la fila muestra el motivo devuelto por calcularLinea', () => {
    const calc = calcularLinea({ minimo: MIN, precioSinIVA: 0, precioEnUsd: false }, MIN, 500);
    expect(calc.valido).toBe(false);
    const html = render([linea({ error: calc.error })]);
    expect(html).toContain('fila-con-error');
    expect(html).toContain('El producto no tiene un precio válido en el catálogo');
  });

  it('línea válida: sin mensaje ni marca de error', () => {
    const html = render([linea()]);
    expect(html).not.toContain('fila-con-error');
    expect(html).not.toContain('linea-mensaje');
  });

  it('la cantidad se sigue cargando igual que antes (campo numérico con paso = mínimo)', () => {
    const html = render([linea({ cantidad: 2 * MIN })]);
    const input = html.match(/<input[^>]*class="cantidad-campo"[^>]*>/);
    expect(input).not.toBeNull();
    expect(input[0]).toContain(`step="${MIN}"`);
    expect(input[0]).toContain(`value="${2 * MIN}"`);
  });
});
