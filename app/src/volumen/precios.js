// ============================================================
// Motor de PRECIOS POR VOLUMEN — PURO (sin Firestore ni React)
// ------------------------------------------------------------
// Reglas del negocio (detalle en docs/MODULO_VOLUMEN.md):
//
//  1. Cada producto tiene ESCALAS [{ min, precio }]: precio por unidad de venta
//     (caja, bulto, kilo, rollo…), en COLONES y SIN IVA.
//  2. Cantidades: SOLO enteros. Lo que el usuario escribe NUNCA se redondea ni
//     se corrige en silencio: si no es válido, la línea queda marcada con error
//     y el pedido no se puede generar (lección del incidente 2026-09).
//  3. Las escalas actúan por RANGOS: una escala rige desde su `min` hasta el
//     `min` de la siguiente − 1; la última no tiene tope.
//       ej. 25 → ₡10, 50 → ₡8, 125 → ₡5   ⇒   25–49: ₡10 · 50–124: ₡8 · 125+: ₡5
//  4. Mínimo de compra = la escala más pequeña registrada.
//  5. Familia con MIX: la escala se decide con la SUMA de las cantidades de
//     todos los productos de esa familia en el carrito, y esa escala se aplica a
//     cada producto (cada uno con SU precio). El mínimo se exige al total de la
//     familia, no a cada producto.
//       ej. 20 vasos 12 + 30 vasos 8 = 50 ⇒ ambos con su precio de la escala 50.
//  6. Familia sin mix: cada producto decide su escala con su propia cantidad y
//     debe alcanzar su propio mínimo.
//  7. Dinero en CÉNTIMOS enteros: sin errores de coma flotante en sumas ni
//     multiplicaciones. IVA por línea, redondeado al céntimo.
// ============================================================

export const IVA_POR_DEFECTO = 13;
// Tope de cordura por línea: evita montos absurdos por un dedo de más.
export const CANTIDAD_MAXIMA = 1000000;

/** Colones → céntimos enteros (tolerante a basura de coma flotante, p. ej. 1.005 × 100). */
export function aCentimos(colones) {
  const n = Number(colones);
  if (!Number.isFinite(n)) return NaN;
  // toFixed(4) absorbe residuos como 100.49999999999999 (1.005 × 100).
  return Math.round(Number((n * 100).toFixed(4)));
}

/** Céntimos enteros → colones. */
export function aColones(centimos) {
  return centimos / 100;
}

/** Redondea un monto en colones al céntimo. */
export function redondearColones(valor) {
  return aColones(aCentimos(valor));
}

/**
 * Interpreta lo que el usuario escribió como cantidad.
 * Acepta SOLO dígitos (sin puntos, comas, signos ni decimales) — así "1.000" o
 * "1,5" se rechazan con un mensaje claro en vez de adivinar qué quisieron decir.
 * @param {string|number} texto
 * @returns {{ok:true, cantidad:number} | {ok:false, error:string}}
 */
export function interpretarCantidad(texto) {
  const s = String(texto ?? '').trim();
  if (s === '') return { ok: false, error: 'Ingresá una cantidad.' };
  if (!/^\d+$/.test(s)) {
    return { ok: false, error: 'Solo números enteros, sin puntos, comas ni decimales.' };
  }
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < 1) return { ok: false, error: 'La cantidad debe ser mayor que 0.' };
  if (n > CANTIDAD_MAXIMA) {
    return { ok: false, error: `La cantidad máxima por línea es ${CANTIDAD_MAXIMA.toLocaleString('es-CR')}.` };
  }
  return { ok: true, cantidad: n };
}

/**
 * Escalas válidas, ordenadas de menor a mayor: `min` entero ≥ 1 y `precio` > 0.
 * Si un `min` se repite, queda el primero (el importador ya lo reporta).
 * @param {Array<{min:number, precio:number}>} escalas
 */
export function normalizarEscalas(escalas) {
  const vistas = new Set();
  return (Array.isArray(escalas) ? escalas : [])
    .map((e) => ({ min: Number(e?.min), precio: Number(e?.precio) }))
    .filter((e) => Number.isSafeInteger(e.min) && e.min >= 1 && Number.isFinite(e.precio) && e.precio > 0)
    .sort((a, b) => a.min - b.min)
    .filter((e) => (vistas.has(e.min) ? false : (vistas.add(e.min), true)));
}

/** Mínimo de compra (la escala más pequeña) o null si no hay escalas. */
export function minimoDeEscalas(escalas) {
  const e = normalizarEscalas(escalas);
  return e.length ? e[0].min : null;
}

/**
 * Escala que rige para `cantidad`: la de mayor `min` que sea ≤ cantidad.
 * @returns {{min:number, precio:number} | null} null si no alcanza el mínimo.
 */
export function escalaAplicable(escalas, cantidad) {
  const lista = normalizarEscalas(escalas);
  let elegida = null;
  for (const e of lista) {
    if (cantidad >= e.min) elegida = e;
    else break;
  }
  return elegida;
}

/**
 * Próxima escala por encima de `cantidad` y cuánto falta para llegar.
 * @returns {{min:number, precio:number, faltan:number} | null}
 */
export function siguienteEscala(escalas, cantidad) {
  const sig = normalizarEscalas(escalas).find((e) => e.min > cantidad);
  return sig ? { ...sig, faltan: sig.min - cantidad } : null;
}

/**
 * Rangos legibles de las escalas: [{ desde, hasta|null, precio }].
 * ej. [25, 50, 100] → 25–49, 50–99, 100+.
 */
export function rangosDeEscalas(escalas) {
  const lista = normalizarEscalas(escalas);
  return lista.map((e, i) => ({
    desde: e.min,
    hasta: i < lista.length - 1 ? lista[i + 1].min - 1 : null,
    precio: e.precio,
  }));
}

/** Tasa de IVA del producto (0–100); si no es válida, la tasa por defecto. */
export function tasaIva(producto) {
  const t = Number(producto?.ivaPct);
  return Number.isFinite(t) && t >= 0 && t <= 100 ? t : IVA_POR_DEFECTO;
}

/**
 * Montos de una línea a partir del precio unitario y la cantidad (céntimos).
 * @returns {{precioCent:number, subtotalCent:number, ivaCent:number, totalCent:number}}
 */
export function montosLinea(precioUnitario, cantidad, ivaPct) {
  const precioCent = aCentimos(precioUnitario);
  const subtotalCent = precioCent * cantidad;
  const ivaCent = Math.round((subtotalCent * ivaPct) / 100);
  return { precioCent, subtotalCent, ivaCent, totalCent: subtotalCent + ivaCent };
}

function indexar(lista) {
  const productos = new Map();
  for (const p of lista?.productos || []) productos.set(p.id, p);
  const familias = new Map();
  for (const f of lista?.familias || []) familias.set(f.id, f);
  return { productos, familias };
}

/** Umbrales de una familia: los de su encabezado o, si no hay, la unión de sus productos. */
function umbralesFamilia(familia, lineasFamilia) {
  const propios = (Array.isArray(familia?.escalas) ? familia.escalas : [])
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n >= 1);
  const base = propios.length ? propios : lineasFamilia.flatMap((l) => l.escalas.map((e) => e.min));
  return [...new Set(base)].sort((a, b) => a - b);
}

/**
 * Calcula el carrito completo contra la lista de precios vigente.
 *
 * @param {Array<{productoId:string, cantidad:string|number}>} items cantidad tal
 *   cual la escribió el usuario (texto): se interpreta, nunca se corrige.
 * @param {{familias:Array, productos:Array}} lista lista vigente.
 * @returns {{
 *   lineas: Array<object>,
 *   grupos: Array<object>,
 *   totales: {subtotal:number, iva:number, total:number, lineas:number},
 *   valido: boolean,
 *   errores: string[],
 * }}
 */
export function calcularCarrito(items, lista) {
  const idx = indexar(lista);
  const vistos = new Set();

  // 1) Interpretar cada línea (producto, familia, cantidad).
  const base = (Array.isArray(items) ? items : []).map((it) => {
    const producto = idx.productos.get(it?.productoId) || null;
    const familia = producto ? idx.familias.get(producto.familiaId) || null : null;
    const q = interpretarCantidad(it?.cantidad);
    const escalas = producto ? normalizarEscalas(producto.escalas) : [];
    let error = '';
    if (!producto) error = 'Este producto ya no está en la lista de precios vigente. Quitalo del carrito.';
    else if (vistos.has(producto.id)) error = 'Producto repetido en el carrito.';
    else if (producto.activo === false) error = 'Este producto no está disponible en la lista vigente. Quitalo del carrito.';
    else if (!familia) error = 'La familia de este producto no existe en la lista vigente.';
    else if (escalas.length === 0) error = 'Este producto no tiene escalas de precio válidas.';
    else if (!q.ok) error = q.error;
    if (producto) vistos.add(producto.id);
    return {
      productoId: it?.productoId ?? '',
      textoCantidad: String(it?.cantidad ?? ''),
      producto,
      familia,
      escalas,
      cantidad: q.ok ? q.cantidad : null,
      error,
    };
  });

  // 2) Total por familia MIX (solo líneas sin error).
  const totalMix = new Map();
  for (const l of base) {
    if (!l.error && l.familia.mix === true) {
      totalMix.set(l.familia.id, (totalMix.get(l.familia.id) || 0) + l.cantidad);
    }
  }

  // 3) Escala y montos por línea.
  const lineas = base.map((l) => {
    const p = l.producto;
    const f = l.familia;
    const vista = {
      productoId: l.productoId,
      codigo: p?.codigo || '',
      descripcion: p?.descripcion || '',
      familiaId: f?.id || p?.familiaId || '',
      familiaNombre: f?.nombre || '',
      unidad: f?.unidad || '',
      mix: f?.mix === true,
      textoCantidad: l.textoCantidad,
      cantidad: l.cantidad,
      escalas: l.escalas,
      ivaPct: tasaIva(p),
    };
    if (l.error) return { ...vista, valida: false, error: l.error };

    const mix = f.mix === true;
    const cantidadEscala = mix ? totalMix.get(f.id) : l.cantidad;
    const escala = escalaAplicable(l.escalas, cantidadEscala);
    if (!escala) {
      const minimo = l.escalas[0].min;
      const u = f.unidad ? ` ${f.unidad}` : '';
      const error = mix
        ? `Mix "${f.nombre}": la familia suma ${cantidadEscala.toLocaleString('es-CR')}${u}; el mínimo es ${minimo.toLocaleString('es-CR')}${u}. Podés combinar productos de esta familia.`
        : `El mínimo de compra es ${minimo.toLocaleString('es-CR')}${u}.`;
      return { ...vista, valida: false, error, cantidadEscala, minimo };
    }

    const m = montosLinea(escala.precio, l.cantidad, vista.ivaPct);
    return {
      ...vista,
      valida: true,
      error: '',
      cantidadEscala,
      minimo: l.escalas[0].min,
      escalaMin: escala.min,
      precioUnitario: aColones(m.precioCent),
      subtotal: aColones(m.subtotalCent),
      iva: aColones(m.ivaCent),
      total: aColones(m.totalCent),
      siguiente: siguienteEscala(l.escalas, cantidadEscala),
      _cent: m,
    };
  });

  // 4) Grupos por familia (para mostrar el total mix y la escala alcanzada).
  const grupos = [];
  const porFamilia = new Map();
  lineas.forEach((ln, i) => {
    const clave = ln.familiaId || `__sin_familia_${i}`;
    if (!porFamilia.has(clave)) {
      const g = {
        familiaId: ln.familiaId,
        familiaNombre: ln.familiaNombre,
        unidad: ln.unidad,
        mix: ln.mix,
        indices: [],
      };
      porFamilia.set(clave, g);
      grupos.push(g);
    }
    porFamilia.get(clave).indices.push(i);
  });
  for (const g of grupos) {
    const delGrupo = g.indices.map((i) => lineas[i]);
    const familia = idx.familias.get(g.familiaId);
    const umbrales = umbralesFamilia(familia, delGrupo);
    const conCantidad = delGrupo.filter((ln) => ln.cantidad != null && ln.escalas.length > 0 && ln.codigo);
    g.totalUnidades = conCantidad.reduce((s, ln) => s + ln.cantidad, 0);
    g.minimo = umbrales.length ? umbrales[0] : null;
    if (g.mix) {
      const total = totalMix.get(g.familiaId) || 0;
      g.totalMix = total;
      g.escalaAlcanzada = umbrales.filter((u) => u <= total).pop() ?? null;
      const sig = umbrales.find((u) => u > total);
      g.siguiente = sig != null ? { min: sig, faltan: sig - total } : null;
    }
  }

  // 5) Totales (solo líneas válidas) y validez global.
  let subtotalCent = 0;
  let ivaCent = 0;
  let totalCent = 0;
  for (const ln of lineas) {
    if (!ln.valida) continue;
    subtotalCent += ln._cent.subtotalCent;
    ivaCent += ln._cent.ivaCent;
    totalCent += ln._cent.totalCent;
  }
  const errores = [...new Set(lineas.filter((ln) => !ln.valida).map((ln) => ln.error))];
  const valido = lineas.length > 0 && errores.length === 0;

  return {
    lineas,
    grupos,
    totales: {
      subtotal: aColones(subtotalCent),
      iva: aColones(ivaCent),
      total: aColones(totalCent),
      lineas: lineas.filter((ln) => ln.valida).length,
    },
    valido,
    errores,
  };
}

/**
 * Líneas listas para guardar en el pedido (objetos planos, sin `undefined`:
 * Firestore los rechaza). Solo se llama con un cálculo VÁLIDO.
 * Cada línea guarda una copia de las escalas del producto (trazabilidad).
 */
export function lineasParaPedido(calculo) {
  if (!calculo?.valido) throw new Error('El carrito tiene líneas con error: no se puede generar el pedido.');
  return calculo.lineas.map((ln) => ({
    productoId: ln.productoId,
    codigo: ln.codigo,
    descripcion: ln.descripcion,
    familiaId: ln.familiaId,
    familiaNombre: ln.familiaNombre,
    unidad: ln.unidad,
    mix: ln.mix,
    cantidad: ln.cantidad,
    cantidadEscala: ln.cantidadEscala,
    escalaMin: ln.escalaMin,
    escalas: ln.escalas.map((e) => ({ min: e.min, precio: e.precio })),
    precioUnitario: ln.precioUnitario,
    subtotal: ln.subtotal,
    ivaPct: ln.ivaPct,
    iva: ln.iva,
    total: ln.total,
  }));
}

/** Totales del pedido (objeto plano para Firestore). */
export function totalesParaPedido(calculo) {
  return {
    subtotal: calculo.totales.subtotal,
    iva: calculo.totales.iva,
    total: calculo.totales.total,
    lineas: calculo.totales.lineas,
  };
}

/**
 * Re-verifica un pedido ANTES de guardarlo: recalcula todo desde la lista y
 * compara, línea por línea y en céntimos, con lo que se va a escribir. Si algo
 * no cuadra (p. ej. la pantalla quedó desfasada), no se guarda.
 * @returns {{ok:boolean, diferencias:string[]}}
 */
export function verificarPedido(lineasPedido, totalesPedido, lista) {
  const diferencias = [];
  const items = (lineasPedido || []).map((l) => ({ productoId: l.productoId, cantidad: String(l.cantidad) }));
  const calc = calcularCarrito(items, lista);
  if (!calc.valido) {
    return { ok: false, diferencias: calc.errores.length ? calc.errores : ['El pedido no tiene líneas.'] };
  }
  const campos = ['precioUnitario', 'subtotal', 'iva', 'total'];
  calc.lineas.forEach((esperada, i) => {
    const real = lineasPedido[i];
    const etiqueta = `${real.codigo || real.productoId}`;
    if (real.cantidad !== esperada.cantidad) diferencias.push(`${etiqueta}: cantidad distinta.`);
    if (real.cantidadEscala !== esperada.cantidadEscala || real.escalaMin !== esperada.escalaMin) {
      diferencias.push(`${etiqueta}: escala distinta a la que corresponde.`);
    }
    for (const c of campos) {
      if (aCentimos(real[c]) !== aCentimos(esperada[c])) diferencias.push(`${etiqueta}: ${c} no cuadra.`);
    }
  });
  for (const c of ['subtotal', 'iva', 'total']) {
    if (aCentimos(totalesPedido?.[c]) !== aCentimos(calc.totales[c])) diferencias.push(`Total (${c}) no cuadra.`);
  }
  const sumaLineas = (lineasPedido || []).reduce((s, l) => s + aCentimos(l.total), 0);
  if (sumaLineas !== aCentimos(totalesPedido?.total)) diferencias.push('El total no es la suma de las líneas.');
  return { ok: diferencias.length === 0, diferencias };
}
