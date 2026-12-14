// ============================================================
// Módulo PRECIOS POR VOLUMEN — motor de precios y búsqueda.
// Datos SINTÉTICOS (el repo es público: aquí no van precios reales).
// Reglas probadas: docs/MODULO_VOLUMEN.md §2.
// ============================================================
import { describe, it, expect } from 'vitest';
import {
  aCentimos,
  interpretarCantidad,
  normalizarEscalas,
  escalaAplicable,
  siguienteEscala,
  rangosDeEscalas,
  minimoDeEscalas,
  calcularCarrito,
  lineasParaPedido,
  totalesParaPedido,
  verificarPedido,
  CANTIDAD_MAXIMA,
} from '../app/src/volumen/precios.js';
import { buscarProductos, normalizarTexto } from '../app/src/volumen/busqueda.js';
import { accionesPedido, ESTADOS_PEDIDO } from '../app/src/volumen/dominio.js';
import { textoParaPdf } from '../app/src/volumen/formato.js';

const esc = (...pares) => pares.map(([min, precio]) => ({ min, precio }));

// Ejemplo del negocio: Cuchara 1oz — 25 cajas ₡10, 50 cajas ₡8, 125 cajas ₡5.
const LISTA = {
  familias: [
    { id: 'f01', nombre: 'Cucharas', unidad: 'cajas', mix: false, escalas: [25, 50, 125] },
    { id: 'f02', nombre: 'Vasos', unidad: 'cajas', mix: true, escalas: [25, 50, 100] },
    { id: 'f03', nombre: 'Servilletas', unidad: 'bultos', mix: true, escalas: [30, 55, 110, 500] },
  ],
  productos: [
    { id: 'CUCH1', codigo: 'CUCH1', descripcion: 'Cuchara 1oz', familiaId: 'f01', escalas: esc([25, 10], [50, 8], [125, 5]), ivaPct: 13, activo: true },
    { id: 'CUCH2', codigo: 'CUCH2', descripcion: 'Cuchara 2oz', familiaId: 'f01', escalas: esc([25, 12], [50, 11], [125, 9]), ivaPct: 13, activo: true },
    { id: 'V12', codigo: 'V12', descripcion: 'Vasos #12 Cartón', familiaId: 'f02', escalas: esc([25, 100], [50, 90], [100, 80]), ivaPct: 13, activo: true },
    { id: 'V8', codigo: 'V8', descripcion: 'Vasos #8 Cartón', familiaId: 'f02', escalas: esc([25, 70], [50, 60], [100, 50]), ivaPct: 13, activo: true },
    { id: 'SA', codigo: 'SA', descripcion: 'Servilleta A', familiaId: 'f03', escalas: esc([30, 40], [55, 39], [110, 38], [500, 37]), ivaPct: 13, activo: true },
    { id: 'SB', codigo: 'SB', descripcion: 'Servilleta B', familiaId: 'f03', escalas: esc([30, 20], [55, 19], [110, 18]), ivaPct: 13, activo: true },
    { id: 'OFF', codigo: 'OFF', descripcion: 'Producto inactivo', familiaId: 'f01', escalas: esc([25, 10]), ivaPct: 13, activo: false },
  ],
};

function linea(calc, productoId) {
  return calc.lineas.find((l) => l.productoId === productoId);
}

describe('interpretarCantidad — solo enteros, nunca se corrige en silencio', () => {
  it.each([
    ['25', 25],
    [' 30 ', 30],
    ['025', 25],
    [125, 125],
  ])('acepta %j → %d', (entrada, esperado) => {
    expect(interpretarCantidad(entrada)).toEqual({ ok: true, cantidad: esperado });
  });

  it.each(['', '   ', '25.5', '1.000', '1,000', '-5', '0', 'abc', '1e3', '+5', '12 5'])('rechaza %j', (entrada) => {
    const r = interpretarCantidad(entrada);
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });

  it('rechaza por encima del tope por línea', () => {
    expect(interpretarCantidad(String(CANTIDAD_MAXIMA)).ok).toBe(true);
    expect(interpretarCantidad(String(CANTIDAD_MAXIMA + 1)).ok).toBe(false);
  });
});

describe('escalas por rangos', () => {
  const escalas = esc([125, 5], [25, 10], [50, 8]); // desordenadas a propósito

  it('normaliza (ordena) y el mínimo es la escala más pequeña', () => {
    expect(normalizarEscalas(escalas).map((e) => e.min)).toEqual([25, 50, 125]);
    expect(minimoDeEscalas(escalas)).toBe(25);
  });

  it.each([
    [24, null],
    [25, 10],
    [49, 10],
    [50, 8],
    [124, 8],
    [125, 5],
    [10000, 5],
  ])('cantidad %d → precio %s', (cantidad, precio) => {
    const e = escalaAplicable(escalas, cantidad);
    expect(e ? e.precio : null).toBe(precio);
  });

  it('rangos legibles: 25–49, 50–124, 125+', () => {
    expect(rangosDeEscalas(escalas)).toEqual([
      { desde: 25, hasta: 49, precio: 10 },
      { desde: 50, hasta: 124, precio: 8 },
      { desde: 125, hasta: null, precio: 5 },
    ]);
  });

  it('siguiente escala y cuánto falta', () => {
    expect(siguienteEscala(escalas, 30)).toEqual({ min: 50, precio: 8, faltan: 20 });
    expect(siguienteEscala(escalas, 125)).toBeNull();
  });

  it('descarta escalas inválidas (precio ≤ 0, min no entero)', () => {
    expect(normalizarEscalas([{ min: 25, precio: 0 }, { min: 2.5, precio: 3 }, { min: 50, precio: 8 }])).toEqual([
      { min: 50, precio: 8 },
    ]);
  });
});

describe('calcularCarrito — producto SIN mix', () => {
  it('cada producto decide su escala con su propia cantidad', () => {
    const calc = calcularCarrito(
      [
        { productoId: 'CUCH1', cantidad: '30' },
        { productoId: 'CUCH2', cantidad: '125' },
      ],
      LISTA,
    );
    expect(calc.valido).toBe(true);
    expect(linea(calc, 'CUCH1')).toMatchObject({ escalaMin: 25, precioUnitario: 10, subtotal: 300 });
    expect(linea(calc, 'CUCH2')).toMatchObject({ escalaMin: 125, precioUnitario: 9, subtotal: 1125 });
  });

  it('por debajo del mínimo la línea queda inválida (no se sube sola a 25)', () => {
    const calc = calcularCarrito([{ productoId: 'CUCH1', cantidad: '24' }], LISTA);
    expect(calc.valido).toBe(false);
    const l = linea(calc, 'CUCH1');
    expect(l.valida).toBe(false);
    expect(l.cantidad).toBe(24);
    expect(l.error).toMatch(/mínimo de compra es 25/);
    expect(calc.totales.total).toBe(0);
  });

  it('cantidad con decimales: inválida, con mensaje claro', () => {
    const calc = calcularCarrito([{ productoId: 'CUCH1', cantidad: '30.5' }], LISTA);
    expect(calc.valido).toBe(false);
    expect(linea(calc, 'CUCH1').error).toMatch(/enteros/);
  });
});

describe('calcularCarrito — familia MIX', () => {
  it('ejemplo del negocio: 20 vasos 12 + 30 vasos 8 = 50 → ambos con SU precio de la escala 50', () => {
    const calc = calcularCarrito(
      [
        { productoId: 'V12', cantidad: '20' },
        { productoId: 'V8', cantidad: '30' },
      ],
      LISTA,
    );
    expect(calc.valido).toBe(true);
    expect(linea(calc, 'V12')).toMatchObject({ cantidad: 20, cantidadEscala: 50, escalaMin: 50, precioUnitario: 90, subtotal: 1800 });
    expect(linea(calc, 'V8')).toMatchObject({ cantidad: 30, cantidadEscala: 50, escalaMin: 50, precioUnitario: 60, subtotal: 1800 });
    const g = calc.grupos.find((x) => x.familiaId === 'f02');
    expect(g).toMatchObject({ mix: true, totalMix: 50, escalaAlcanzada: 50, siguiente: { min: 100, faltan: 50 } });
  });

  it('un producto solo, por debajo del mínimo, es válido si la familia llega al mínimo', () => {
    const calc = calcularCarrito(
      [
        { productoId: 'V12', cantidad: '5' },
        { productoId: 'V8', cantidad: '20' },
      ],
      LISTA,
    );
    expect(calc.valido).toBe(true);
    expect(linea(calc, 'V12')).toMatchObject({ escalaMin: 25, precioUnitario: 100 });
  });

  it('si la familia no llega al mínimo, todas sus líneas quedan inválidas', () => {
    const calc = calcularCarrito(
      [
        { productoId: 'V12', cantidad: '10' },
        { productoId: 'V8', cantidad: '10' },
      ],
      LISTA,
    );
    expect(calc.valido).toBe(false);
    expect(linea(calc, 'V12').error).toMatch(/Mix "Vasos": la familia suma 20/);
    expect(linea(calc, 'V8').valida).toBe(false);
  });

  it('el mix NO cruza familias: vasos y cucharas no se suman entre sí', () => {
    const calc = calcularCarrito(
      [
        { productoId: 'V12', cantidad: '20' },
        { productoId: 'CUCH1', cantidad: '30' },
      ],
      LISTA,
    );
    expect(linea(calc, 'V12').valida).toBe(false); // 20 < 25 en su familia
    expect(linea(calc, 'CUCH1')).toMatchObject({ valida: true, escalaMin: 25 });
  });

  it('producto con menos escalas que su familia: usa su escala más alta disponible', () => {
    const calc = calcularCarrito(
      [
        { productoId: 'SA', cantidad: '300' },
        { productoId: 'SB', cantidad: '300' },
      ],
      LISTA,
    );
    expect(calc.valido).toBe(true);
    expect(linea(calc, 'SA')).toMatchObject({ cantidadEscala: 600, escalaMin: 500, precioUnitario: 37 });
    expect(linea(calc, 'SB')).toMatchObject({ cantidadEscala: 600, escalaMin: 110, precioUnitario: 18 });
  });

  it('una línea inválida dentro del mix no suma al total de la familia', () => {
    const calc = calcularCarrito(
      [
        { productoId: 'V12', cantidad: '25' },
        { productoId: 'V8', cantidad: '30.5' },
      ],
      LISTA,
    );
    expect(linea(calc, 'V12')).toMatchObject({ valida: true, cantidadEscala: 25 });
    expect(linea(calc, 'V8').valida).toBe(false);
    expect(calc.valido).toBe(false);
  });
});

describe('calcularCarrito — productos que ya no aplican', () => {
  it('producto inactivo, inexistente o repetido → línea inválida', () => {
    const calc = calcularCarrito(
      [
        { productoId: 'OFF', cantidad: '30' },
        { productoId: 'NOEXISTE', cantidad: '30' },
        { productoId: 'CUCH1', cantidad: '30' },
        { productoId: 'CUCH1', cantidad: '30' },
      ],
      LISTA,
    );
    expect(calc.valido).toBe(false);
    expect(calc.lineas[0].error).toMatch(/no está disponible/);
    expect(calc.lineas[1].error).toMatch(/ya no está en la lista/);
    expect(calc.lineas[2].valida).toBe(true);
    expect(calc.lineas[3].error).toMatch(/repetido/);
  });

  it('carrito vacío no es válido', () => {
    expect(calcularCarrito([], LISTA).valido).toBe(false);
  });
});

describe('dinero en céntimos (sin errores de coma flotante)', () => {
  it('aCentimos absorbe basura de coma flotante del Excel', () => {
    expect(aCentimos(3802.4999999420643)).toBe(380250);
    expect(aCentimos(1.005)).toBe(101);
    expect(aCentimos(0.1 + 0.2)).toBe(30);
  });

  it('IVA por línea redondeado al céntimo y totales = suma exacta de líneas', () => {
    const lista = {
      familias: [{ id: 'f', nombre: 'F', unidad: 'cajas', mix: false, escalas: [1] }],
      productos: [
        { id: 'A', codigo: 'A', descripcion: 'A', familiaId: 'f', escalas: esc([1, 3802.5]), ivaPct: 13, activo: true },
        { id: 'B', codigo: 'B', descripcion: 'B', familiaId: 'f', escalas: esc([1, 1.1]), ivaPct: 13, activo: true },
        { id: 'C', codigo: 'C', descripcion: 'C', familiaId: 'f', escalas: esc([1, 1000]), ivaPct: 0, activo: true },
      ],
    };
    const calc = calcularCarrito(
      [
        { productoId: 'A', cantidad: '33' },
        { productoId: 'B', cantidad: '3' },
        { productoId: 'C', cantidad: '2' },
      ],
      lista,
    );
    // A: 3802,50 × 33 = 125 482,50; IVA 13 % = 16 312,725 → 16 312,73
    expect(calc.lineas[0]).toMatchObject({ subtotal: 125482.5, iva: 16312.73, total: 141795.23 });
    // B: 1,10 × 3 = 3,30 exacto (en float sería 3,3000000000000003)
    expect(calc.lineas[1]).toMatchObject({ subtotal: 3.3, iva: 0.43, total: 3.73 });
    // C: IVA 0 %
    expect(calc.lineas[2]).toMatchObject({ subtotal: 2000, iva: 0, total: 2000 });
    expect(calc.totales).toEqual({ subtotal: 127485.8, iva: 16313.16, total: 143798.96, lineas: 3 });
  });
});

describe('pedido: líneas para guardar y re-verificación', () => {
  const items = [
    { productoId: 'V12', cantidad: '20' },
    { productoId: 'V8', cantidad: '30' },
    { productoId: 'CUCH1', cantidad: '125' },
  ];

  it('lineasParaPedido no deja `undefined` (Firestore los rechaza) y copia las escalas', () => {
    const calc = calcularCarrito(items, LISTA);
    const lineas = lineasParaPedido(calc);
    for (const l of lineas) {
      for (const [k, v] of Object.entries(l)) expect(v, k).not.toBeUndefined();
    }
    expect(lineas[2].escalas).toEqual(esc([25, 10], [50, 8], [125, 5]));
  });

  it('lineasParaPedido se niega con un carrito inválido', () => {
    const calc = calcularCarrito([{ productoId: 'CUCH1', cantidad: '3' }], LISTA);
    expect(() => lineasParaPedido(calc)).toThrow(/error/);
  });

  it('verificarPedido acepta un pedido coherente', () => {
    const calc = calcularCarrito(items, LISTA);
    expect(verificarPedido(lineasParaPedido(calc), totalesParaPedido(calc), LISTA)).toEqual({ ok: true, diferencias: [] });
  });

  it('verificarPedido detecta precio, total o escala alterados', () => {
    const calc = calcularCarrito(items, LISTA);
    const lineas = lineasParaPedido(calc);
    const totales = totalesParaPedido(calc);

    const precioMal = lineas.map((l, i) => (i === 0 ? { ...l, precioUnitario: 45 } : l));
    expect(verificarPedido(precioMal, totales, LISTA).ok).toBe(false);

    const escalaMal = lineas.map((l, i) => (i === 1 ? { ...l, escalaMin: 25 } : l));
    expect(verificarPedido(escalaMal, totales, LISTA).ok).toBe(false);

    expect(verificarPedido(lineas, { ...totales, total: totales.total + 1 }, LISTA).ok).toBe(false);
  });

  it('verificarPedido detecta que la lista cambió desde que se calculó', () => {
    const calc = calcularCarrito(items, LISTA);
    const listaNueva = {
      ...LISTA,
      productos: LISTA.productos.map((p) => (p.id === 'V12' ? { ...p, escalas: esc([25, 100], [50, 95], [100, 80]) } : p)),
    };
    const r = verificarPedido(lineasParaPedido(calc), totalesParaPedido(calc), listaNueva);
    expect(r.ok).toBe(false);
    expect(r.diferencias.join(' ')).toMatch(/V12/);
  });
});

describe('búsqueda de productos', () => {
  it('sin tildes ni mayúsculas, todas las palabras', () => {
    const r = buscarProductos(LISTA, 'VASOS carton 12');
    expect(r.resultados.map((x) => x.producto.id)).toEqual(['V12']);
  });

  it('"# 12" y "#12" coinciden', () => {
    expect(buscarProductos(LISTA, '# 12').resultados.map((x) => x.producto.id)).toContain('V12');
  });

  it('busca también por familia y por código; el código exacto va primero', () => {
    expect(buscarProductos(LISTA, 'servilletas').total).toBe(2);
    expect(buscarProductos(LISTA, 'cuch2').resultados[0].producto.id).toBe('CUCH2');
  });

  it('no muestra inactivos y respeta el filtro de familia', () => {
    expect(buscarProductos(LISTA, 'inactivo').total).toBe(0);
    expect(buscarProductos(LISTA, '', { familiaId: 'f03' }).total).toBe(2);
  });

  it('limita resultados pero informa el total', () => {
    const r = buscarProductos(LISTA, '', { limite: 2 });
    expect(r.total).toBe(6);
    expect(r.resultados).toHaveLength(2);
  });

  it('normalizarTexto', () => {
    expect(normalizarTexto('  Cartón Bandeja  ')).toBe('carton bandeja');
  });
});

describe('acciones del pedido (UX; la autorización real es de las Rules)', () => {
  const pedido = { estado: ESTADOS_PEDIDO.GENERADO, vendedorId: 'v1' };
  it('el vendedor dueño solo puede anular', () => {
    expect(accionesPedido(pedido, { id: 'v1', rol: 'prevendedor' }).map((a) => a.a)).toEqual(['ANULADO']);
  });
  it('otro asesor no puede nada', () => {
    expect(accionesPedido(pedido, { id: 'v2', rol: 'prevendedor' })).toEqual([]);
  });
  it('backoffice procesa o anula; un pedido final no tiene acciones', () => {
    expect(accionesPedido(pedido, { id: 'b', rol: 'backoffice' }).map((a) => a.a)).toEqual(['PROCESADO', 'ANULADO']);
    expect(accionesPedido({ ...pedido, estado: 'PROCESADO' }, { id: 'b', rol: 'backoffice' })).toEqual([]);
  });
});

describe('textoParaPdf (fuente estándar del PDF = WinAnsi)', () => {
  it('deja intactos Latin-1 y los signos de WinAnsi', () => {
    const t = 'Ñandú “cajas” – 50% · ½ € … Cédula 3-101';
    expect(textoParaPdf(t)).toBe(t);
  });
  it('reemplaza lo que la fuente no tiene (si no, jsPDF separa toda la línea)', () => {
    expect(textoParaPdf('A → B ≥ 3 😀 ₡5')).toBe('A -> B >= 3 ? CRC 5');
  });
  it('tolera null/números y conserva saltos de línea', () => {
    expect(textoParaPdf(null)).toBe('');
    expect(textoParaPdf(25)).toBe('25');
    expect(textoParaPdf('a\nb')).toBe('a\nb');
  });
});
