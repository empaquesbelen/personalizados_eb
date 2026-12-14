// ============================================================
// Edición de la lista de precios desde el panel — PURO (sin React ni Firestore)
// ------------------------------------------------------------
// El editor trabaja sobre un BORRADOR con los TEXTOS que escribe el admin:
// un precio o una cantidad mal escritos nunca se adivinan ni se corrigen en
// silencio; quedan marcados con error y la lista no se publica hasta
// corregirlos.
//
// Borrador:
//   { titulo, fechaLista, notas: [{clave, texto}],
//     familias: [{ id, nombre, unidad, mix, filaEncabezado, escalas: [{clave, texto}] }],
//     productos: [{ id, nuevo, codigo, descripcion, familiaId, ivaPct, activo,
//                   inactivoMotivo, fila, precios: { [claveEscala]: texto } }],
//     reservados: { familias: [ids], productos: [ids] },  // ids de la vigente
//     sec }                                                 // contador de claves
//
// - Las ESCALAS son columnas de la familia (cantidad mínima de cada rango).
//   Cada producto tiene un precio por columna; vacío = no tiene esa escala.
//   Cambiar la cantidad de una columna cambia esa escala en todos sus productos.
// - El orden del arreglo `familias` es el orden en que se muestran.
// - `listaDesdeBorrador` arma la lista publicable + errores (bloquean) +
//   avisos (no bloquean). `compararVersiones` describe los cambios contra la
//   vigente para revisarlos antes de publicar.
// ============================================================
import { normalizarTexto } from './busqueda.js';
import { aCentimos, interpretarCantidad, IVA_POR_DEFECTO } from './precios.js';
import { interpretarPrecio, PRECIO_SOSPECHOSO, textoPrecio, validarLista } from './listaPrecios.js';
import { formatoColones } from './formato.js';

/** Unidades de venta sugeridas en el editor (se puede escribir otra). */
export const UNIDADES_SUGERIDAS = ['cajas', 'bultos', 'kilos', 'rollos', 'paquetes', 'unidades'];
/** Un cambio de precio de este % o más se resalta al revisar. */
export const CAMBIO_GRANDE_PCT = 50;

// ---------------- Borrador ----------------

function claveNueva(b, prefijo) {
  const sec = (Number(b.sec) || 0) + 1;
  return { clave: `${prefijo}${sec}`, sec };
}

/** Borrador vacío (cuando todavía no hay ninguna lista publicada). */
export function borradorVacio() {
  return { titulo: '', fechaLista: '', notas: [], familias: [], productos: [], reservados: { familias: [], productos: [] }, sec: 0 };
}

/** Borrador editable a partir de una lista publicada (no pierde datos). */
export function borradorDesdeLista(lista) {
  let sec = 0;
  const clave = (prefijo) => `${prefijo}${++sec}`;
  const familiasOrdenadas = (lista?.familias || [])
    .map((f, i) => ({ f, i }))
    .sort((a, b) => (Number(a.f.orden) || a.i + 1) - (Number(b.f.orden) || b.i + 1) || a.i - b.i)
    .map(({ f }) => f);

  const clavesPorFamilia = new Map();
  const familias = familiasOrdenadas.map((f) => {
    // Columnas = escalas de la familia ∪ escalas de sus productos (sin perder ninguna).
    const mins = new Set((f.escalas || []).map(Number).filter((m) => Number.isSafeInteger(m) && m >= 1));
    for (const p of lista.productos || []) {
      if (p.familiaId !== f.id) continue;
      for (const e of p.escalas || []) if (Number.isSafeInteger(Number(e.min)) && Number(e.min) >= 1) mins.add(Number(e.min));
    }
    const escalas = [...mins].sort((a, b) => a - b).map((m) => ({ clave: clave('e'), texto: String(m) }));
    clavesPorFamilia.set(f.id, new Map(escalas.map((e) => [Number(e.texto), e.clave])));
    return {
      id: String(f.id),
      nombre: String(f.nombre || ''),
      unidad: String(f.unidad || ''),
      mix: f.mix === true,
      filaEncabezado: f.filaEncabezado ?? null,
      escalas,
    };
  });

  const productos = (lista?.productos || []).map((p) => {
    const claves = clavesPorFamilia.get(p.familiaId) || new Map();
    const precios = {};
    for (const e of p.escalas || []) {
      const c = claves.get(Number(e.min));
      if (c) precios[c] = textoPrecio(e.precio);
    }
    return {
      id: String(p.id),
      nuevo: false,
      codigo: String(p.codigo || ''),
      descripcion: String(p.descripcion || ''),
      familiaId: String(p.familiaId || ''),
      ivaPct: Number.isFinite(Number(p.ivaPct)) ? Number(p.ivaPct) : IVA_POR_DEFECTO,
      activo: p.activo !== false,
      inactivoMotivo: p.activo === false ? p.inactivoMotivo || 'manual' : null,
      fila: p.fila ?? null,
      precios,
    };
  });

  return {
    titulo: String(lista?.titulo || ''),
    fechaLista: String(lista?.fechaLista || ''),
    notas: (lista?.notas || []).map((t) => ({ clave: clave('n'), texto: String(t) })),
    familias,
    productos,
    reservados: {
      familias: (lista?.familias || []).map((f) => String(f.id)),
      productos: (lista?.productos || []).map((p) => String(p.id)),
    },
    sec,
  };
}

// ---------------- Operaciones (cada una devuelve un borrador NUEVO) ----------------

export function cambiarDato(b, campo, valor) {
  return { ...b, [campo]: valor };
}

export function agregarNota(b) {
  const { clave, sec } = claveNueva(b, 'n');
  return { ...b, sec, notas: [...b.notas, { clave, texto: '' }] };
}
export function cambiarNota(b, clave, texto) {
  return { ...b, notas: b.notas.map((n) => (n.clave === clave ? { ...n, texto } : n)) };
}
export function quitarNota(b, clave) {
  return { ...b, notas: b.notas.filter((n) => n.clave !== clave) };
}

/** Id libre para una familia nueva (`fNN`), sin reutilizar ids de la vigente. */
export function nuevoIdFamilia(b) {
  const usados = new Set([...b.familias.map((f) => f.id), ...(b.reservados?.familias || [])]);
  let n = 0;
  for (const id of usados) {
    const m = /^f(\d+)$/.exec(id);
    if (m) n = Math.max(n, Number(m[1]));
  }
  let id;
  do {
    n += 1;
    id = `f${String(n).padStart(2, '0')}`;
  } while (usados.has(id));
  return id;
}

/** Agrega una familia vacía al final (con una escala por completar). */
export function agregarFamilia(b) {
  const id = nuevoIdFamilia(b);
  const { clave, sec } = claveNueva(b, 'e');
  const familia = { id, nombre: '', unidad: '', mix: false, filaEncabezado: null, escalas: [{ clave, texto: '' }] };
  return { ...b, sec, familias: [...b.familias, familia] };
}

export function cambiarFamilia(b, familiaId, cambios) {
  return { ...b, familias: b.familias.map((f) => (f.id === familiaId ? { ...f, ...cambios } : f)) };
}

/** Sube (delta −1) o baja (+1) una familia en el orden. */
export function moverFamilia(b, familiaId, delta) {
  const i = b.familias.findIndex((f) => f.id === familiaId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= b.familias.length) return b;
  const familias = [...b.familias];
  [familias[i], familias[j]] = [familias[j], familias[i]];
  return { ...b, familias };
}

/** Quita la familia y sus productos. */
export function quitarFamilia(b, familiaId) {
  return {
    ...b,
    familias: b.familias.filter((f) => f.id !== familiaId),
    productos: b.productos.filter((p) => p.familiaId !== familiaId),
  };
}

/** Agrega una columna de escala (cantidad por completar) al final de la familia. */
export function agregarEscala(b, familiaId) {
  const { clave, sec } = claveNueva(b, 'e');
  return {
    ...b,
    sec,
    familias: b.familias.map((f) => (f.id === familiaId ? { ...f, escalas: [...f.escalas, { clave, texto: '' }] } : f)),
  };
}

export function cambiarEscala(b, familiaId, clave, texto) {
  return {
    ...b,
    familias: b.familias.map((f) =>
      f.id === familiaId ? { ...f, escalas: f.escalas.map((e) => (e.clave === clave ? { ...e, texto } : e)) } : f,
    ),
  };
}

/** Ordena las columnas de menor a mayor (las inválidas quedan al final). */
export function ordenarEscalas(b, familiaId) {
  const f = b.familias.find((x) => x.id === familiaId);
  if (!f) return b;
  const valor = (e) => {
    const r = interpretarCantidad(e.texto);
    return r.ok ? r.cantidad : Infinity;
  };
  const ordenadas = f.escalas.map((e, i) => ({ e, i })).sort((x, y) => valor(x.e) - valor(y.e) || x.i - y.i).map(({ e }) => e);
  if (ordenadas.every((e, i) => e === f.escalas[i])) return b;
  return cambiarFamilia(b, familiaId, { escalas: ordenadas });
}

/** Cuántos productos de la familia tienen precio en esa columna. */
export function preciosEnEscala(b, familiaId, clave) {
  return b.productos.filter((p) => p.familiaId === familiaId && String(p.precios?.[clave] ?? '').trim() !== '').length;
}

/** Quita la columna y los precios de esa escala en todos los productos de la familia. */
export function quitarEscala(b, familiaId, clave) {
  return {
    ...b,
    familias: b.familias.map((f) => (f.id === familiaId ? { ...f, escalas: f.escalas.filter((e) => e.clave !== clave) } : f)),
    productos: b.productos.map((p) => {
      if (p.familiaId !== familiaId || !(clave in (p.precios || {}))) return p;
      const precios = { ...p.precios };
      delete precios[clave];
      return { ...p, precios };
    }),
  };
}

/** Agrega un producto vacío al final de la familia. Su id definitivo sale del código al publicar. */
export function agregarProducto(b, familiaId) {
  const { clave, sec } = claveNueva(b, 'nuevo-');
  const producto = {
    id: clave,
    nuevo: true,
    codigo: '',
    descripcion: '',
    familiaId,
    ivaPct: IVA_POR_DEFECTO,
    activo: true,
    inactivoMotivo: null,
    fila: null,
    precios: {},
  };
  return { ...b, sec, productos: [...b.productos, producto] };
}

export function cambiarProducto(b, productoId, cambios) {
  return { ...b, productos: b.productos.map((p) => (p.id === productoId ? { ...p, ...cambios } : p)) };
}

export function cambiarPrecio(b, productoId, clave, texto) {
  return {
    ...b,
    productos: b.productos.map((p) => (p.id === productoId ? { ...p, precios: { ...p.precios, [clave]: texto } } : p)),
  };
}

export function quitarProducto(b, productoId) {
  return { ...b, productos: b.productos.filter((p) => p.id !== productoId) };
}

function minsPorClave(familia) {
  const m = new Map();
  for (const e of familia?.escalas || []) {
    const r = interpretarCantidad(e.texto);
    if (r.ok) m.set(e.clave, r.cantidad);
  }
  return m;
}

/**
 * Mueve un producto a otra familia (queda al final). Sus precios pasan a las
 * columnas de la familia nueva con la MISMA cantidad; los que no tienen
 * columna equivalente se descartan y se informan.
 * @returns {{borrador:object, descartados:number[]}}
 */
export function moverProducto(b, productoId, destinoId) {
  const p = b.productos.find((x) => x.id === productoId);
  const destino = b.familias.find((f) => f.id === destinoId);
  if (!p || !destino || p.familiaId === destinoId) return { borrador: b, descartados: [] };
  const origenMins = minsPorClave(b.familias.find((f) => f.id === p.familiaId));
  const destinoClaves = new Map([...minsPorClave(destino)].map(([clave, min]) => [min, clave]));
  const precios = {};
  const descartados = [];
  for (const [clave, texto] of Object.entries(p.precios || {})) {
    if (String(texto ?? '').trim() === '') continue;
    const min = origenMins.get(clave);
    const nueva = min !== undefined ? destinoClaves.get(min) : undefined;
    if (nueva) precios[nueva] = texto;
    else descartados.push(min ?? NaN);
  }
  const movido = { ...p, familiaId: destinoId, precios };
  return {
    borrador: { ...b, productos: [...b.productos.filter((x) => x.id !== productoId), movido] },
    descartados: descartados.sort((x, y) => x - y),
  };
}

/** Id único a partir del código (`COD`, `COD~2`, …). */
export function idUnico(base, usados) {
  const raiz = String(base || '').trim() || 'producto';
  if (!usados.has(raiz)) return raiz;
  let n = 2;
  while (usados.has(`${raiz}~${n}`)) n += 1;
  return `${raiz}~${n}`;
}

// ---------------- Borrador → lista publicable ----------------

/**
 * Convierte el borrador en la lista que se publica.
 * @returns {{
 *   lista: {titulo, fechaLista, notas, familias, productos},
 *   errores: Array<{mensaje:string, familiaId?:string, productoId?:string, campo?:string}>,
 *   avisos: Array<{mensaje:string, familiaId?:string, productoId?:string}>,
 * }} `campo`: nombre | unidad | escalas | escala:<clave> | codigo | descripcion | precio:<clave> | precios
 */
export function listaDesdeBorrador(b) {
  const errores = [];
  const avisos = [];
  const error = (mensaje, ref = {}) => errores.push({ mensaje, ...ref });
  const aviso = (mensaje, ref = {}) => avisos.push({ mensaje, ...ref });

  const familias = [];
  // familiaId → { etiqueta, unidad, mins: Map(clave→min), conPrecio: Set(clave con algún texto), productos }
  const info = new Map();
  if (!b.familias.length) error('La lista no tiene familias: agregá al menos una.');

  b.familias.forEach((f, i) => {
    const nombre = String(f.nombre || '').trim();
    const unidad = String(f.unidad || '').trim();
    const etiqueta = nombre || `Familia ${i + 1} (sin nombre)`;
    const ref = { familiaId: f.id };
    if (!nombre) error(`Familia ${i + 1}: falta el nombre.`, { ...ref, campo: 'nombre' });
    if (!unidad) error(`${etiqueta}: falta la unidad de venta (cajas, bultos…).`, { ...ref, campo: 'unidad' });
    if (!f.escalas.length) error(`${etiqueta}: tiene que tener al menos una escala de volumen.`, { ...ref, campo: 'escalas' });
    const mins = new Map();
    const vistos = new Set();
    for (const e of f.escalas) {
      const r = interpretarCantidad(e.texto);
      if (!r.ok) {
        error(`${etiqueta}: escala "${String(e.texto).trim() || 'vacía'}" — ${r.error}`, { ...ref, campo: `escala:${e.clave}` });
        continue;
      }
      if (vistos.has(r.cantidad)) {
        error(`${etiqueta}: la escala ${r.cantidad} está repetida.`, { ...ref, campo: `escala:${e.clave}` });
        continue;
      }
      vistos.add(r.cantidad);
      mins.set(e.clave, r.cantidad);
    }
    familias.push({
      id: f.id,
      nombre,
      unidad,
      mix: f.mix === true,
      escalas: [...mins.values()].sort((x, y) => x - y),
      orden: i + 1,
      filaEncabezado: f.filaEncabezado ?? null,
    });
    info.set(f.id, { etiqueta, unidad, mins, conPrecio: new Set(), productos: 0 });
  });

  const usados = new Set([...b.productos.filter((p) => !p.nuevo).map((p) => p.id), ...(b.reservados?.productos || [])]);
  const porCodigo = new Map();
  const productos = [];

  for (const p of b.productos) {
    const fam = info.get(p.familiaId);
    const codigo = String(p.codigo || '').trim();
    const descripcion = String(p.descripcion || '').trim();
    const nombreProd = codigo || descripcion || 'producto nuevo';
    const ref = { familiaId: p.familiaId, productoId: p.id };
    if (!fam) {
      error(`${nombreProd}: no tiene una familia válida.`, ref);
      continue;
    }
    const donde = `${fam.etiqueta} · ${nombreProd}`;
    if (!codigo) error(`${fam.etiqueta}: hay un producto sin código.`, { ...ref, campo: 'codigo' });
    if (!descripcion) error(`${donde}: falta la descripción.`, { ...ref, campo: 'descripcion' });

    const escalas = [];
    let preciosConError = 0;
    for (const e of b.familias.find((f) => f.id === p.familiaId).escalas) {
      const texto = p.precios?.[e.clave];
      if (texto === undefined || String(texto).trim() === '') continue;
      fam.conPrecio.add(e.clave); // aunque esté mal escrito: ese error ya se informa en la celda
      const r = interpretarPrecio(texto);
      const min = fam.mins.get(e.clave);
      if (!r.ok) {
        preciosConError += 1;
        error(`${donde}, escala ${min ?? `"${e.texto}"`}: ${r.error}`, { ...ref, campo: `precio:${e.clave}` });
        continue;
      }
      if (min === undefined) continue; // la columna tiene una cantidad inválida: ya se informó
      escalas.push({ min, precio: r.precio });
    }
    escalas.sort((x, y) => x.min - y.min);
    if (!escalas.length && !preciosConError) error(`${donde}: no tiene ningún precio.`, { ...ref, campo: 'precios' });

    const activo = p.activo === true;
    if (escalas.length) {
      const minFamilia = Math.min(...fam.mins.values());
      if (escalas[0].min !== minFamilia) {
        aviso(`${donde}: no tiene precio en la primera escala (${minFamilia}); su mínimo de compra será ${escalas[0].min} ${fam.unidad}.`, ref);
      }
      const sube = escalas.findIndex((e, i) => i > 0 && aCentimos(e.precio) > aCentimos(escalas[i - 1].precio));
      if (sube > 0) {
        aviso(`${donde}: la escala ${escalas[sube].min} es MÁS CARA que la de ${escalas[sube - 1].min}. ¿Es correcto?`, ref);
      }
      const minimoPrecio = Math.min(...escalas.map((e) => e.precio));
      if (activo && minimoPrecio < PRECIO_SOSPECHOSO) {
        aviso(`${donde}: precio de ${formatoColones(minimoPrecio)} por ${fam.unidad || 'unidad de venta'}. Parece muy bajo: revisalo.`, ref);
      }
    }

    let id = p.id;
    if (p.nuevo) {
      id = idUnico(codigo, usados);
      usados.add(id);
    }
    const iva = Number(p.ivaPct);
    productos.push({
      id,
      codigo,
      descripcion,
      familiaId: p.familiaId,
      escalas,
      ivaPct: Number.isFinite(iva) ? iva : IVA_POR_DEFECTO,
      activo,
      inactivoMotivo: activo ? null : p.inactivoMotivo || 'manual',
      fila: p.fila ?? null,
    });
    fam.productos += 1;
    if (codigo) {
      const c = normalizarTexto(codigo);
      porCodigo.set(c, [...(porCodigo.get(c) || []), { codigo, descripcion, familiaId: p.familiaId, productoId: p.id }]);
    }
  }

  for (const f of b.familias) {
    const fam = info.get(f.id);
    if (!fam.productos) {
      error(`${fam.etiqueta}: no tiene productos. Agregale productos o quitá la familia.`, { familiaId: f.id });
      continue;
    }
    for (const [clave, min] of fam.mins) {
      if (!fam.conPrecio.has(clave)) {
        error(`${fam.etiqueta}: la escala ${min} no tiene precio en ningún producto. Completala o quitala.`, {
          familiaId: f.id,
          campo: `escala:${clave}`,
        });
      }
    }
  }

  for (const [, repetidos] of porCodigo) {
    if (repetidos.length < 2) continue;
    for (const r of repetidos) {
      aviso(
        `Código ${r.codigo} repetido en ${repetidos.length} productos (${repetidos.map((x) => `"${x.descripcion}"`).join(' / ')}). Corregí el código del que corresponda.`,
        { familiaId: r.familiaId, productoId: r.productoId },
      );
    }
  }

  const lista = {
    titulo: String(b.titulo || '').trim(),
    fechaLista: String(b.fechaLista || '').trim(),
    notas: b.notas.map((n) => String(n.texto || '').trim()).filter(Boolean),
    familias,
    productos,
  };
  // Red de seguridad: lo mismo que exige publicarLista.
  const yaInformados = new Set(errores.map((e) => e.mensaje));
  if (!errores.length) for (const m of validarLista(lista)) if (!yaInformados.has(m)) error(m);
  return { lista, errores, avisos };
}

// ---------------- Comparación contra la vigente ----------------

function textoEscalas(escalas) {
  return (escalas || []).join(' / ') || '—';
}

/**
 * Cambios entre la lista vigente y la nueva, emparejando por id (estable).
 * `base` null = primera lista (todo es nuevo).
 */
export function compararVersiones(base, nueva) {
  const d = {
    general: [],
    familiasNuevas: [],
    familiasQuitadas: [],
    familiasCambios: [],
    productosNuevos: [],
    productosQuitados: [],
    productosCambios: [],
    precios: [],
  };
  const b = base || { titulo: '', fechaLista: '', notas: [], familias: [], productos: [] };

  if ((b.titulo || '') !== (nueva.titulo || '')) d.general.push(`Título: «${b.titulo || ''}» → «${nueva.titulo || ''}»`);
  if ((b.fechaLista || '') !== (nueva.fechaLista || '')) d.general.push(`Fecha de la lista: «${b.fechaLista || ''}» → «${nueva.fechaLista || ''}»`);
  for (const n of nueva.notas || []) if (!(b.notas || []).includes(n)) d.general.push(`Nota nueva: «${n}»`);
  for (const n of b.notas || []) if (!(nueva.notas || []).includes(n)) d.general.push(`Nota quitada: «${n}»`);

  const famB = new Map((b.familias || []).map((f) => [f.id, f]));
  const famN = new Map((nueva.familias || []).map((f) => [f.id, f]));
  const ordenB = (b.familias || []).map((f) => f.id).filter((id) => famN.has(id));
  const ordenN = (nueva.familias || []).map((f) => f.id).filter((id) => famB.has(id));
  if (ordenB.join('|') !== ordenN.join('|')) d.general.push('Cambió el orden de las familias.');

  for (const f of nueva.familias || []) {
    const a = famB.get(f.id);
    if (!a) {
      d.familiasNuevas.push(f);
      continue;
    }
    const det = [];
    if (a.nombre !== f.nombre) det.push(`Nombre: «${a.nombre}» → «${f.nombre}»`);
    if (a.unidad !== f.unidad) det.push(`Unidad: ${a.unidad} → ${f.unidad}`);
    if (a.mix !== f.mix) det.push(f.mix ? 'Ahora es MIX' : 'Ya no es mix');
    if (textoEscalas(a.escalas) !== textoEscalas(f.escalas)) det.push(`Escalas: ${textoEscalas(a.escalas)} → ${textoEscalas(f.escalas)}`);
    if (det.length) d.familiasCambios.push({ familia: f, detalles: det });
  }
  for (const a of b.familias || []) if (!famN.has(a.id)) d.familiasQuitadas.push(a);

  const nombreFamilia = (lista, id) => (lista.familias || []).find((f) => f.id === id)?.nombre || id;
  const prodB = new Map((b.productos || []).map((p) => [p.id, p]));
  const prodN = new Set((nueva.productos || []).map((p) => p.id));
  for (const p of nueva.productos || []) {
    const a = prodB.get(p.id);
    if (!a) {
      d.productosNuevos.push(p);
      continue;
    }
    const det = [];
    if (a.codigo !== p.codigo) det.push(`Código: ${a.codigo} → ${p.codigo}`);
    if (a.descripcion !== p.descripcion) det.push(`Descripción: «${a.descripcion}» → «${p.descripcion}»`);
    if (a.familiaId !== p.familiaId) det.push(`Familia: ${nombreFamilia(b, a.familiaId)} → ${nombreFamilia(nueva, p.familiaId)}`);
    if (Number(a.ivaPct) !== Number(p.ivaPct)) det.push(`IVA: ${a.ivaPct} % → ${p.ivaPct} %`);
    if (a.activo !== p.activo) det.push(p.activo ? 'Activado' : 'Desactivado');
    if (det.length) d.productosCambios.push({ producto: p, detalles: det });

    const antes = new Map((a.escalas || []).map((e) => [e.min, e.precio]));
    const despues = new Map((p.escalas || []).map((e) => [e.min, e.precio]));
    const mins = [...new Set([...antes.keys(), ...despues.keys()])].sort((x, y) => x - y);
    for (const min of mins) {
      const va = antes.has(min) ? antes.get(min) : null;
      const vd = despues.has(min) ? despues.get(min) : null;
      if (va !== null && vd !== null && aCentimos(va) === aCentimos(vd)) continue;
      d.precios.push({
        productoId: p.id,
        codigo: p.codigo,
        descripcion: p.descripcion,
        familiaNombre: nombreFamilia(nueva, p.familiaId),
        min,
        antes: va,
        despues: vd,
        pct: va && vd ? ((vd - va) / va) * 100 : null,
      });
    }
  }
  for (const a of b.productos || []) if (!prodN.has(a.id)) d.productosQuitados.push(a);
  return d;
}

/** Cantidad total de cambios de una comparación. */
export function totalCambios(d) {
  return (
    d.general.length +
    d.familiasNuevas.length +
    d.familiasQuitadas.length +
    d.familiasCambios.length +
    d.productosNuevos.length +
    d.productosQuitados.length +
    d.productosCambios.length +
    d.precios.length
  );
}
