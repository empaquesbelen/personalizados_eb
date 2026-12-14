// ============================================================
// Tests de la lista de precios por volumen editada desde el PANEL
// (app/src/volumen/listaPrecios.js + edicionLista.js). Puros, sin Firestore.
// Datos 100 % sintéticos (repo público: sin precios ni nombres reales).
// ============================================================
import { describe, expect, it } from 'vitest';
import {
  interpretarPrecio,
  listaPlana,
  PRECIO_MAXIMO,
  resumenLista,
  textoPrecio,
  validarLista,
} from '../app/src/volumen/listaPrecios.js';
import {
  agregarEscala,
  agregarFamilia,
  agregarNota,
  agregarProducto,
  borradorDesdeLista,
  borradorVacio,
  cambiarDato,
  cambiarEscala,
  cambiarFamilia,
  cambiarNota,
  cambiarPrecio,
  cambiarProducto,
  compararVersiones,
  idUnico,
  listaDesdeBorrador,
  moverFamilia,
  moverProducto,
  nuevoIdFamilia,
  ordenarEscalas,
  preciosEnEscala,
  quitarEscala,
  quitarFamilia,
  quitarNota,
  quitarProducto,
  totalCambios,
} from '../app/src/volumen/edicionLista.js';
import { aCentimos, calcularCarrito } from '../app/src/volumen/precios.js';

const LISTA = {
  id: 'lista_v1',
  version: 1,
  titulo: 'Lista de prueba',
  fechaLista: '01/12/2026',
  notas: ['precios más IVA'],
  familias: [
    { id: 'f01', nombre: 'Cucharas', unidad: 'cajas', mix: false, escalas: [25, 50, 125], orden: 1, filaEncabezado: 3 },
    { id: 'f02', nombre: 'Vasos', unidad: 'cajas', mix: true, escalas: [50, 100], orden: 2, filaEncabezado: 8 },
  ],
  productos: [
    { id: 'CUCH1', codigo: 'CUCH1', descripcion: 'Cuchara prueba', familiaId: 'f01', escalas: [{ min: 25, precio: 100 }, { min: 50, precio: 80 }, { min: 125, precio: 50.5 }], ivaPct: 13, activo: true, inactivoMotivo: null, fila: 4 },
    { id: 'V12', codigo: 'V12', descripcion: 'Vaso 12 prueba', familiaId: 'f02', escalas: [{ min: 50, precio: 20.5 }, { min: 100, precio: 18.25 }], ivaPct: 13, activo: true, inactivoMotivo: null, fila: 9 },
    { id: 'V8', codigo: 'V8', descripcion: 'Vaso 8 prueba', familiaId: 'f02', escalas: [{ min: 50, precio: 15 }], ivaPct: 13, activo: false, inactivoMotivo: 'manual', fila: 10 },
  ],
};

/** Clave de la columna de una familia con esa cantidad. */
function col(b, familiaId, cantidad) {
  return b.familias.find((f) => f.id === familiaId).escalas.find((e) => e.texto === String(cantidad)).clave;
}
const prod = (lista, id) => lista.productos.find((p) => p.id === id);
const mensajes = (r) => r.errores.map((e) => e.mensaje).join('\n');
const avisos = (r) => r.avisos.map((e) => e.mensaje).join('\n');

// ------------------------------------------------------------
describe('interpretarPrecio / textoPrecio', () => {
  it.each([
    ['1500', 1500],
    ['4,67', 4.67],
    ['4.67', 4.67],
    ['₡ 1500', 1500],
    [' 12,5 ', 12.5],
    ['007', 7],
  ])('acepta "%s" → %s', (texto, precio) => {
    expect(interpretarPrecio(texto)).toEqual({ ok: true, precio });
  });

  it('vacío = sin precio en esa escala (no es error)', () => {
    expect(interpretarPrecio('')).toEqual({ ok: true, vacio: true });
    expect(interpretarPrecio('   ')).toEqual({ ok: true, vacio: true });
  });

  it.each(['1.500', '1 500', '1,500.50', '12,345', '-5', '1e3', 'abc', '5,', ',5', '0', '0,00'])('rechaza "%s" sin adivinar', (texto) => {
    const r = interpretarPrecio(texto);
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });

  it('tope de cordura', () => {
    expect(interpretarPrecio(String(PRECIO_MAXIMO)).ok).toBe(true);
    expect(interpretarPrecio(String(PRECIO_MAXIMO + 1)).ok).toBe(false);
  });

  it('texto editable exacto (céntimos enteros, coma decimal)', () => {
    expect(textoPrecio(1500)).toBe('1500');
    expect(textoPrecio(4.67)).toBe('4,67');
    expect(textoPrecio(12.5)).toBe('12,50');
    expect(textoPrecio(0.1 + 0.2)).toBe('0,30');
    expect(textoPrecio(null)).toBe('');
    expect(textoPrecio(undefined)).toBe('');
  });

  it('ida y vuelta sin perder un céntimo', () => {
    for (const c of [1, 5, 99, 100, 101, 467, 1999, 123456, 1000005]) {
      const r = interpretarPrecio(textoPrecio(c / 100));
      expect(aCentimos(r.precio)).toBe(c);
    }
  });
});

// ------------------------------------------------------------
describe('validarLista', () => {
  it('una lista correcta no tiene errores', () => {
    expect(validarLista(LISTA)).toEqual([]);
  });

  it('detecta datos que no se pueden publicar', () => {
    const errores = validarLista({
      familias: [
        { id: 'f01', nombre: '', unidad: 'cajas', mix: 'si', escalas: [25] },
        { id: 'f02', nombre: 'Sin escalas', unidad: 'cajas', mix: false, escalas: [] },
        { id: 'f03', nombre: 'Escalas malas', unidad: 'cajas', mix: false, escalas: [25, 25] },
      ],
      productos: [
        { id: 'A', codigo: 'A', descripcion: 'x', familiaId: 'f99', escalas: [{ min: 25, precio: 0 }], ivaPct: 13, activo: true },
        { id: 'A', codigo: 'A', descripcion: 'x', familiaId: 'f01', escalas: [{ min: 25, precio: 5 }], ivaPct: 200, activo: true },
        { id: 'B', codigo: ' ', descripcion: '', familiaId: 'f01', escalas: [{ min: 25, precio: 5 }], ivaPct: 13, activo: true },
      ],
    });
    const texto = errores.join('\n');
    expect(texto).toMatch(/no tiene nombre/);
    expect(texto).toMatch(/no indica si es mix/);
    expect(texto).toMatch(/"Sin escalas" no tiene escalas de volumen válidas/);
    expect(texto).toMatch(/"Escalas malas" no tiene escalas de volumen válidas/);
    expect(texto).toMatch(/repetido/);
    expect(texto).toMatch(/familia válida/);
    expect(texto).toMatch(/escalas inválidas/);
    expect(texto).toMatch(/IVA inválido/);
    expect(texto).toMatch(/sin código/);
    expect(texto).toMatch(/no tiene descripción/);
  });

  it('resumenLista cuenta familias, mix y activos', () => {
    expect(resumenLista(LISTA)).toEqual({ familias: 2, familiasMix: 1, productos: 3, activos: 2, inactivos: 1 });
  });
});

describe('listaPlana', () => {
  it('conserva null en fila/filaEncabezado (no los convierte en 0)', () => {
    const plana = listaPlana({
      familias: [{ id: 'f01', nombre: 'A', unidad: 'cajas', mix: false, escalas: [1], orden: 1, filaEncabezado: null }],
      productos: [{ id: 'P', codigo: 'P', descripcion: 'p', familiaId: 'f01', escalas: [{ min: 1, precio: 9 }], ivaPct: 13, activo: true, fila: null }],
    });
    expect(plana.familias[0].filaEncabezado).toBeNull();
    expect(plana.productos[0].fila).toBeNull();
    expect(listaPlana(LISTA).productos[0].fila).toBe(4);
  });
});

// ------------------------------------------------------------
describe('borrador ↔ lista', () => {
  it('ida y vuelta sin cambios = la misma lista, sin errores ni avisos', () => {
    const r = listaDesdeBorrador(borradorDesdeLista(LISTA));
    expect(r.errores).toEqual([]);
    expect(r.avisos).toEqual([]);
    const plana = listaPlana(LISTA);
    expect(r.lista).toEqual({ titulo: plana.titulo, fechaLista: plana.fechaLista, notas: plana.notas, familias: plana.familias, productos: plana.productos });
    expect(totalCambios(compararVersiones(LISTA, r.lista))).toBe(0);
  });

  it('los precios se editan como texto con coma decimal', () => {
    const b = borradorDesdeLista(LISTA);
    const v12 = b.productos.find((p) => p.id === 'V12');
    expect(v12.precios[col(b, 'f02', 50)]).toBe('20,50');
    expect(v12.precios[col(b, 'f02', 100)]).toBe('18,25');
  });

  it('una escala de producto que la familia no tenía se vuelve columna (no se pierde)', () => {
    const rara = structuredClone(LISTA);
    rara.productos[0].escalas.push({ min: 300, precio: 40 });
    const b = borradorDesdeLista(rara);
    expect(b.familias[0].escalas.map((e) => e.texto)).toEqual(['25', '50', '125', '300']);
    const r = listaDesdeBorrador(b);
    expect(prod(r.lista, 'CUCH1').escalas.at(-1)).toEqual({ min: 300, precio: 40 });
    expect(r.lista.familias[0].escalas).toEqual([25, 50, 125, 300]);
  });

  it('sin lista vigente se empieza de cero y pide al menos una familia', () => {
    const r = listaDesdeBorrador(borradorVacio());
    expect(mensajes(r)).toMatch(/no tiene familias/);
  });
});

// ------------------------------------------------------------
describe('editar precios', () => {
  it('cambiar un precio cambia solo esa escala de ese producto', () => {
    let b = borradorDesdeLista(LISTA);
    b = cambiarPrecio(b, 'CUCH1', col(b, 'f01', 50), '75,5');
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([]);
    expect(prod(r.lista, 'CUCH1').escalas).toEqual([{ min: 25, precio: 100 }, { min: 50, precio: 75.5 }, { min: 125, precio: 50.5 }]);
    const d = compararVersiones(LISTA, r.lista);
    expect(d.precios).toEqual([
      expect.objectContaining({ productoId: 'CUCH1', min: 50, antes: 80, despues: 75.5, pct: expect.closeTo(-5.625, 5) }),
    ]);
  });

  it('un precio mal escrito bloquea la publicación y marca la celda', () => {
    let b = borradorDesdeLista(LISTA);
    const c = col(b, 'f01', 50);
    b = cambiarPrecio(b, 'CUCH1', c, '1.500');
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([expect.objectContaining({ productoId: 'CUCH1', familiaId: 'f01', campo: `precio:${c}` })]);
    expect(mensajes(r)).toMatch(/sin separador de miles/);
  });

  it('vaciar el precio de la primera escala sube el mínimo del producto (aviso, no error)', () => {
    let b = borradorDesdeLista(LISTA);
    b = cambiarPrecio(b, 'V12', col(b, 'f02', 50), ''); // V8 sigue teniendo precio en 50
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([]);
    expect(prod(r.lista, 'V12').escalas).toEqual([{ min: 100, precio: 18.25 }]);
    expect(avisos(r)).toMatch(/V12: no tiene precio en la primera escala \(50\); su mínimo de compra será 100 cajas/);
  });

  it('si ningún producto tiene precio en una escala, hay que completarla o quitarla', () => {
    let b = borradorDesdeLista(LISTA);
    const c = col(b, 'f01', 25);
    b = cambiarPrecio(b, 'CUCH1', c, '');
    expect(listaDesdeBorrador(b).errores).toEqual([expect.objectContaining({ familiaId: 'f01', campo: `escala:${c}` })]);
    expect(listaDesdeBorrador(quitarEscala(b, 'f01', c)).errores).toEqual([]);
  });

  it('un producto sin ningún precio no se puede publicar', () => {
    let b = borradorDesdeLista(LISTA);
    for (const m of [25, 50, 125]) b = cambiarPrecio(b, 'CUCH1', col(b, 'f01', m), '');
    expect(listaDesdeBorrador(b).errores).toEqual(expect.arrayContaining([expect.objectContaining({ productoId: 'CUCH1', campo: 'precios' })]));
  });

  it('avisa si una escala mayor es más cara o si un precio activo es muy bajo', () => {
    let b = borradorDesdeLista(LISTA);
    b = cambiarPrecio(b, 'CUCH1', col(b, 'f01', 125), '90');
    b = cambiarPrecio(b, 'V12', col(b, 'f02', 100), '7');
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([]);
    expect(avisos(r)).toMatch(/escala 125 es MÁS CARA que la de 50/);
    expect(avisos(r)).toMatch(/V12: precio de .*7.* Parece muy bajo/);
  });

  it('el motor de precios usa los precios editados', () => {
    let b = borradorDesdeLista(LISTA);
    b = cambiarPrecio(b, 'V12', col(b, 'f02', 100), '17');
    const { lista } = listaDesdeBorrador(b);
    const calc = calcularCarrito([{ productoId: 'V12', cantidad: '100' }], lista);
    expect(calc.valido).toBe(true);
    expect(calc.lineas[0].precioUnitario).toBe(17);
  });
});

// ------------------------------------------------------------
describe('editar escalas (volumen)', () => {
  it('cambiar la cantidad de una escala la cambia en todos los productos de la familia', () => {
    let b = borradorDesdeLista(LISTA);
    b = cambiarEscala(b, 'f02', col(b, 'f02', 100), '120');
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([]);
    expect(r.lista.familias[1].escalas).toEqual([50, 120]);
    expect(prod(r.lista, 'V12').escalas).toEqual([{ min: 50, precio: 20.5 }, { min: 120, precio: 18.25 }]);
    const d = compararVersiones(LISTA, r.lista);
    expect(d.familiasCambios[0].detalles).toContain('Escalas: 50 / 100 → 50 / 120');
    expect(d.precios.filter((x) => x.productoId === 'V12')).toEqual([
      expect.objectContaining({ min: 100, antes: 18.25, despues: null }),
      expect.objectContaining({ min: 120, antes: null, despues: 18.25 }),
    ]);
  });

  it.each([
    ['25', /repetida/],
    ['1.000', /Solo números enteros/],
    ['', /vacía/],
    ['0', /mayor que 0/],
  ])('cantidad "%s" en una escala → error', (texto, patron) => {
    let b = borradorDesdeLista(LISTA);
    const c = col(b, 'f01', 50);
    b = cambiarEscala(b, 'f01', c, texto);
    const r = listaDesdeBorrador(b);
    expect(r.errores.some((e) => e.campo === `escala:${c}` && patron.test(e.mensaje))).toBe(true);
  });

  it('una escala nueva sin precios bloquea; con precio, entra ordenada', () => {
    let b = borradorDesdeLista(LISTA);
    b = agregarEscala(b, 'f01');
    const nueva = b.familias[0].escalas.at(-1).clave;
    b = cambiarEscala(b, 'f01', nueva, '10');
    expect(mensajes(listaDesdeBorrador(b))).toMatch(/la escala 10 no tiene precio en ningún producto/);
    b = cambiarPrecio(b, 'CUCH1', nueva, '120');
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([]);
    expect(r.lista.familias[0].escalas).toEqual([10, 25, 50, 125]);
    expect(prod(r.lista, 'CUCH1').escalas[0]).toEqual({ min: 10, precio: 120 });
  });

  it('ordenarEscalas acomoda las columnas de menor a mayor (y no cambia nada si ya lo están)', () => {
    let b = borradorDesdeLista(LISTA);
    expect(ordenarEscalas(b, 'f01')).toBe(b);
    b = agregarEscala(b, 'f01');
    b = cambiarEscala(b, 'f01', b.familias[0].escalas.at(-1).clave, '10');
    b = ordenarEscalas(b, 'f01');
    expect(b.familias[0].escalas.map((e) => e.texto)).toEqual(['10', '25', '50', '125']);
  });

  it('quitar una escala quita sus precios en toda la familia', () => {
    let b = borradorDesdeLista(LISTA);
    const c = col(b, 'f02', 100);
    expect(preciosEnEscala(b, 'f02', c)).toBe(1);
    b = quitarEscala(b, 'f02', c);
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([]);
    expect(r.lista.familias[1].escalas).toEqual([50]);
    expect(prod(r.lista, 'V12').escalas).toEqual([{ min: 50, precio: 20.5 }]);
  });
});

// ------------------------------------------------------------
describe('productos', () => {
  it('un producto nuevo exige código, descripción y algún precio; su id sale del código', () => {
    let b = borradorDesdeLista(LISTA);
    b = agregarProducto(b, 'f01');
    const nuevo = b.productos.at(-1);
    expect(nuevo.nuevo).toBe(true);
    const r1 = listaDesdeBorrador(b);
    expect(r1.errores.map((e) => e.campo)).toEqual(expect.arrayContaining(['codigo', 'descripcion', 'precios']));

    b = cambiarProducto(b, nuevo.id, { codigo: 'TEN1', descripcion: 'Tenedor prueba' });
    b = cambiarPrecio(b, nuevo.id, col(b, 'f01', 25), '110');
    const r2 = listaDesdeBorrador(b);
    expect(r2.errores).toEqual([]);
    expect(prod(r2.lista, 'TEN1')).toEqual(expect.objectContaining({ codigo: 'TEN1', familiaId: 'f01', ivaPct: 13, activo: true, fila: null }));
    expect(compararVersiones(LISTA, r2.lista).productosNuevos.map((p) => p.id)).toEqual(['TEN1']);
  });

  it('el id de un producto nuevo nunca pisa uno existente ni uno de la vigente', () => {
    expect(idUnico('A', new Set(['A', 'A~2']))).toBe('A~3');
    let b = borradorDesdeLista(LISTA);
    b = quitarProducto(b, 'V8'); // quitado, pero su id queda reservado
    b = agregarProducto(b, 'f02');
    const id = b.productos.at(-1).id;
    b = cambiarProducto(b, id, { codigo: 'V8', descripcion: 'Otro vaso' });
    b = cambiarPrecio(b, id, col(b, 'f02', 50), '16');
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([]);
    expect(r.lista.productos.at(-1).id).toBe('V8~2');
    const d = compararVersiones(LISTA, r.lista);
    expect(d.productosQuitados.map((p) => p.id)).toEqual(['V8']);
    expect(d.productosNuevos.map((p) => p.id)).toEqual(['V8~2']);
  });

  it('código repetido → aviso (no bloquea)', () => {
    let b = borradorDesdeLista(LISTA);
    b = cambiarProducto(b, 'V8', { codigo: 'v12' });
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([]);
    expect(avisos(r)).toMatch(/Código .* repetido en 2 productos/);
  });

  it('editar código, descripción, IVA y activo queda en la comparación', () => {
    let b = borradorDesdeLista(LISTA);
    b = cambiarProducto(b, 'CUCH1', { codigo: 'CUCH-1', descripcion: 'Cuchara blanca', ivaPct: 4 });
    b = cambiarProducto(b, 'V8', { activo: true, inactivoMotivo: null });
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([]);
    expect(prod(r.lista, 'CUCH1').id).toBe('CUCH1'); // el id no cambia al editar el código
    const d = compararVersiones(LISTA, r.lista);
    expect(d.productosCambios.find((c) => c.producto.id === 'CUCH1').detalles).toEqual([
      'Código: CUCH1 → CUCH-1',
      'Descripción: «Cuchara prueba» → «Cuchara blanca»',
      'IVA: 13 % → 4 %',
    ]);
    expect(d.productosCambios.find((c) => c.producto.id === 'V8').detalles).toEqual(['Activado']);
  });

  it('mover un producto conserva los precios de las escalas equivalentes e informa las que se pierden', () => {
    const b = borradorDesdeLista(LISTA);
    const { borrador, descartados } = moverProducto(b, 'V12', 'f01');
    expect(descartados).toEqual([100]);
    // En "Vasos" la escala 100 queda sin precios (solo V12 la tenía): hay que quitarla.
    const c100 = col(borrador, 'f02', 100);
    expect(listaDesdeBorrador(borrador).errores).toEqual([expect.objectContaining({ familiaId: 'f02', campo: `escala:${c100}` })]);
    const r = listaDesdeBorrador(quitarEscala(borrador, 'f02', c100));
    expect(r.errores).toEqual([]);
    expect(prod(r.lista, 'V12')).toEqual(expect.objectContaining({ familiaId: 'f01', escalas: [{ min: 50, precio: 20.5 }] }));
    expect(r.lista.productos.at(-1).id).toBe('V12'); // queda al final de su familia nueva
    expect(avisos(r)).toMatch(/V12: no tiene precio en la primera escala \(25\)/);
    expect(compararVersiones(LISTA, r.lista).productosCambios[0].detalles).toEqual(['Familia: Vasos → Cucharas']);
  });

  it('una lista sin productos activos no se puede publicar', () => {
    let b = borradorDesdeLista(LISTA);
    b = cambiarProducto(b, 'CUCH1', { activo: false, inactivoMotivo: 'manual' });
    b = cambiarProducto(b, 'V12', { activo: false, inactivoMotivo: 'manual' });
    expect(mensajes(listaDesdeBorrador(b))).toMatch(/ningún producto activo/);
  });
});

// ------------------------------------------------------------
describe('familias', () => {
  it('una familia nueva pide nombre, unidad, escala y productos; con todo, se publica al final', () => {
    let b = borradorDesdeLista(LISTA);
    b = agregarFamilia(b);
    const f = b.familias.at(-1);
    expect(f.id).toBe('f03');
    const campos = listaDesdeBorrador(b).errores.filter((e) => e.familiaId === 'f03');
    expect(campos.map((e) => e.campo)).toEqual(expect.arrayContaining(['nombre', 'unidad', `escala:${f.escalas[0].clave}`, undefined]));

    b = cambiarFamilia(b, 'f03', { nombre: 'Pajillas', unidad: 'bultos', mix: true });
    b = cambiarEscala(b, 'f03', f.escalas[0].clave, '10');
    b = agregarProducto(b, 'f03');
    const p = b.productos.at(-1).id;
    b = cambiarProducto(b, p, { codigo: 'PAJ1', descripcion: 'Pajilla prueba' });
    b = cambiarPrecio(b, p, f.escalas[0].clave, '300');
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([]);
    expect(r.lista.familias.at(-1)).toEqual({ id: 'f03', nombre: 'Pajillas', unidad: 'bultos', mix: true, escalas: [10], orden: 3, filaEncabezado: null });
    expect(compararVersiones(LISTA, r.lista).familiasNuevas.map((x) => x.id)).toEqual(['f03']);
  });

  it('no reutiliza el id de una familia de la vigente aunque se haya quitado', () => {
    let b = borradorDesdeLista(LISTA);
    b = quitarFamilia(b, 'f02');
    expect(b.productos.map((p) => p.id)).toEqual(['CUCH1']);
    expect(nuevoIdFamilia(b)).toBe('f03');
  });

  it('nombre, unidad y mix; el orden se puede cambiar', () => {
    let b = borradorDesdeLista(LISTA);
    b = cambiarFamilia(b, 'f01', { nombre: 'Cubiertos', unidad: 'bultos', mix: true });
    b = moverFamilia(b, 'f02', -1);
    expect(moverFamilia(b, 'f02', -1)).toBe(b); // ya es la primera
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([]);
    expect(r.lista.familias.map((f) => [f.id, f.orden])).toEqual([['f02', 1], ['f01', 2]]);
    const d = compararVersiones(LISTA, r.lista);
    expect(d.general).toContain('Cambió el orden de las familias.');
    expect(d.familiasCambios[0].detalles).toEqual(['Nombre: «Cucharas» → «Cubiertos»', 'Unidad: cajas → bultos', 'Ahora es MIX']);
  });

  it('quitar una familia quita sus productos y queda en la comparación', () => {
    const r = listaDesdeBorrador(quitarFamilia(borradorDesdeLista(LISTA), 'f02'));
    expect(r.errores).toEqual([]);
    const d = compararVersiones(LISTA, r.lista);
    expect(d.familiasQuitadas.map((f) => f.id)).toEqual(['f02']);
    expect(d.productosQuitados.map((p) => p.id)).toEqual(['V12', 'V8']);
  });
});

// ------------------------------------------------------------
describe('datos de la lista', () => {
  it('título, fecha y notas (las vacías no se guardan)', () => {
    let b = borradorDesdeLista(LISTA);
    b = cambiarDato(b, 'titulo', '  Lista enero  ');
    b = cambiarDato(b, 'fechaLista', '05/01/2027');
    b = agregarNota(b);
    b = cambiarNota(b, b.notas.at(-1).clave, 'una sola entrega');
    b = agregarNota(b); // vacía: se ignora
    b = quitarNota(b, b.notas[0].clave);
    const r = listaDesdeBorrador(b);
    expect(r.errores).toEqual([]);
    expect(r.lista).toEqual(expect.objectContaining({ titulo: 'Lista enero', fechaLista: '05/01/2027', notas: ['una sola entrega'] }));
    expect(compararVersiones(LISTA, r.lista).general).toEqual([
      'Título: «Lista de prueba» → «Lista enero»',
      'Fecha de la lista: «01/12/2026» → «05/01/2027»',
      'Nota nueva: «una sola entrega»',
      'Nota quitada: «precios más IVA»',
    ]);
  });

  it('primera lista (sin vigente): todo es nuevo', () => {
    const d = compararVersiones(null, listaPlana(LISTA));
    expect(d.familiasNuevas).toHaveLength(2);
    expect(d.productosNuevos).toHaveLength(3);
  });
});
