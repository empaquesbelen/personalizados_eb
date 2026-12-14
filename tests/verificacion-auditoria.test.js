// ============================================
// Verificación de integridad que usa la AUDITORÍA de solo lectura
// (tools/verificacionCotizacion.js ← tools/auditarCotizaciones.js).
// La app NO corre esta verificación al guardar (decisión 2026-12-09); acá se
// prueba que la auditoría detecte lo que debe, con los datos del incidente
// (docs/INCIDENTE_2026-09_VASOS_BC.md). Funciones puras: sin emulador.
// ============================================
import { describe, it, expect } from 'vitest';
import { verificarProductoCotizacion, verificarCotizacion } from '../tools/verificacionCotizacion.js';
import { calcularLinea, calcularTotales, construirProductoCotizacion } from '../app/src/services/calculo.js';

// Montos FICTICIOS (el repo es público): reproducen la forma del incidente
// (lote de 2 500, línea de 10 000 u reducida a 5 000 en la consola), no sus precios.
const TC = 454.75;
const item = { id: 'cat-231', cod: '231', producto: 'Vasos BC', tamano: '12 oz', minimo: 2500, precioSinIVA: 200, precioEnUsd: true, iva: 0.13 };
const linea = (q = 5000, it = item) => construirProductoCotizacion(it, calcularLinea(it, q, TC));

describe('verificarProductoCotizacion / verificarCotizacion (auditoría)', () => {
  it('una cotización armada por la app pasa la verificación (sin errores)', () => {
    const productos = [linea(5000), linea(7000, { ...item, id: 'b', minimo: 1000, precioSinIVA: 99.99, precioEnUsd: false, iva: 0.01 })];
    const totales = calcularTotales(productos, TC);
    expect(verificarCotizacion({ productos, totales, tipoCambio: TC })).toEqual([]);
  });

  it('EMA2909-07 tras la edición manual en la consola (cantidad 5000 / mínimo 2500 con los montos de 10000) → DETECTADA', () => {
    const editada = {
      producto: 'Vasos BC', tamano: '12 oz', cantidad: 5000, minimo: 2500,
      precioSinIVA: 200000, iva: 26000, ivaTasa: 0.13, totalConIVA: 226000, precioUnitario: 22.6,
    };
    const errores = verificarProductoCotizacion(editada);
    expect(errores.join(' ')).toMatch(/unitario × cantidad \(113000\.00\) no coincide con el total \(226000\.00\)/);
  });

  it('la línea ORIGINAL de EMA2909-07 era coherente consigo misma: el error estaba en el CATÁLOGO', () => {
    const original = {
      producto: 'Vasos BC', tamano: '12 oz', cantidad: 10000, minimo: 5000,
      precioSinIVA: 200000, iva: 26000, ivaTasa: 0.13, totalConIVA: 226000, precioUnitario: 22.6,
    };
    expect(verificarProductoCotizacion(original)).toEqual([]);
  });

  it('detecta cantidad fuera de la regla del lote, montos en cero, no numéricos y mínimo inválido', () => {
    expect(verificarProductoCotizacion({ ...linea(5000), cantidad: 6000 }).join(' ')).toMatch(/múltiplo de 2500/);
    expect(verificarProductoCotizacion({ ...linea(5000), cantidad: 5000.5 }).join(' ')).toMatch(/entero/);
    expect(verificarProductoCotizacion({ ...linea(5000), minimo: 0 }).join(' ')).toMatch(/mínimo inválido/);
    const cero = { ...linea(5000), precioSinIVA: 0, iva: 0, totalConIVA: 0, precioUnitario: 0 };
    expect(verificarProductoCotizacion(cero).join(' ')).toMatch(/cero o negativos/);
    expect(verificarProductoCotizacion({ ...linea(5000), totalConIVA: 'x' }).join(' ')).toMatch(/no numéricos/);
  });

  it('detecta subtotal + IVA ≠ total, IVA ≠ tasa y (si la línea lo trae) subtotal ≠ lotes × precio del lote', () => {
    const p = linea(5000);
    expect(verificarProductoCotizacion({ ...p, iva: p.iva + 1 }).join(' ')).toMatch(/subtotal \+ IVA/);
    expect(verificarProductoCotizacion({ ...p, ivaTasa: 0.04 }).join(' ')).toMatch(/no corresponde a la tasa 4%/);
    const lote = 200 * TC; // precio del lote en colones
    expect(verificarProductoCotizacion({ ...p, precioLoteSinIVA: lote })).toEqual([]);
    expect(verificarProductoCotizacion({ ...p, precioLoteSinIVA: lote * 2 }).join(' ')).toMatch(
      /no corresponde a 2 lote\(s\) de 2500/,
    );
  });

  it('tolera el ruido de punto flotante (1 céntimo) pero no más', () => {
    const p = linea(5000);
    expect(verificarProductoCotizacion({ ...p, totalConIVA: p.totalConIVA + 0.004, iva: p.iva + 0.004 })).toEqual([]);
    expect(verificarProductoCotizacion({ ...p, totalConIVA: p.totalConIVA + 0.5, iva: p.iva + 0.5 }).length).toBeGreaterThan(0);
  });

  it('detecta totales que no suman las líneas, USD incoherente, tc inválido y cotización vacía', () => {
    const productos = [linea(5000)];
    const totales = calcularTotales(productos, TC);
    expect(verificarCotizacion({ productos, totales: { ...totales, total: totales.total / 2 }, tipoCambio: TC }).join(' ')).toMatch(
      /Totales: total/,
    );
    expect(verificarCotizacion({ productos, totales: { ...totales, totalUSD: totales.totalUSD + 1 }, tipoCambio: TC }).join(' ')).toMatch(
      /total en USD/,
    );
    expect(verificarCotizacion({ productos, totales, tipoCambio: 0 }).join(' ')).toMatch(/tipo de cambio/);
    expect(verificarCotizacion({ productos: [], totales: calcularTotales([], TC), tipoCambio: TC }).join(' ')).toMatch(
      /no tiene líneas/,
    );
    expect(verificarCotizacion().length).toBeGreaterThan(0);
  });
});
