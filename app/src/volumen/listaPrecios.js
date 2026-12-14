// ============================================================
// Lista de precios por volumen: qué es publicable y cómo se guarda — PURO
// ------------------------------------------------------------
// La lista se mantiene SOLO desde el panel del módulo (edicionLista.js +
// EditorLista.jsx); no se importa de ningún Excel. Aquí vive lo que comparten
// la edición, la restauración de versiones y servicios.publicarLista.
// ============================================================
import { aCentimos, normalizarEscalas, redondearColones } from './precios.js';

/** Por debajo de este precio (₡ por unidad de venta) se avisa: casi seguro es un error. */
export const PRECIO_SOSPECHOSO = 10;
/** Tope de cordura de un precio por unidad de venta (₡): evita un dedo de más. */
export const PRECIO_MAXIMO = 10000000;

/**
 * Interpreta un precio escrito a mano (colones, sin IVA).
 * Acepta enteros y hasta 2 decimales con coma o punto ("1500", "4,67", "4.67",
 * "₡ 1500"). NO acepta separador de miles: "1.500" o "1 500" se rechazan con
 * un mensaje claro en vez de adivinar si son mil quinientos o uno con cinco.
 * @returns {{ok:true, vacio:true} | {ok:true, precio:number} | {ok:false, error:string}}
 */
export function interpretarPrecio(texto) {
  const s = String(texto ?? '')
    .trim()
    .replace(/^₡\s*/, '');
  if (s === '') return { ok: true, vacio: true };
  if (!/^\d+([.,]\d{1,2})?$/.test(s)) {
    return {
      ok: false,
      error: 'Precio inválido: solo números, sin separador de miles; decimales con coma (máx. 2). Ej.: 1500 o 4,67.',
    };
  }
  const n = Number(s.replace(',', '.'));
  if (!(n > 0)) return { ok: false, error: 'El precio tiene que ser mayor que 0.' };
  if (n > PRECIO_MAXIMO) return { ok: false, error: 'El precio es demasiado alto: revisalo.' };
  return { ok: true, precio: redondearColones(n) };
}

/** Precio → texto editable ("1500", "4,67", "12,50"), exacto vía céntimos enteros. */
export function textoPrecio(precio) {
  if (precio === null || precio === undefined || precio === '') return '';
  const c = aCentimos(precio);
  if (!Number.isFinite(c) || c < 0) return '';
  const entero = Math.trunc(c / 100);
  const dec = c % 100;
  return dec === 0 ? String(entero) : `${entero},${String(dec).padStart(2, '0')}`;
}

/** Conteos de una lista. */
export function resumenLista(lista) {
  const productos = lista?.productos || [];
  return {
    familias: (lista?.familias || []).length,
    familiasMix: (lista?.familias || []).filter((f) => f.mix).length,
    productos: productos.length,
    activos: productos.filter((p) => p.activo !== false).length,
    inactivos: productos.filter((p) => p.activo === false).length,
  };
}

/**
 * Valida una lista antes de publicarla (editada o restaurada).
 * @returns {string[]} errores que BLOQUEAN la publicación.
 */
export function validarLista(lista) {
  const errores = [];
  const familias = lista?.familias || [];
  const productos = lista?.productos || [];
  if (!familias.length) errores.push('La lista no tiene familias.');
  if (!productos.length) errores.push('La lista no tiene productos.');
  const idsFam = new Set();
  for (const f of familias) {
    if (!f.id || idsFam.has(f.id)) errores.push(`Familia con id inválido o repetido (${f.id || 'sin id'}).`);
    idsFam.add(f.id);
    if (!String(f.nombre || '').trim()) errores.push(`La familia ${f.id} no tiene nombre.`);
    if (!String(f.unidad || '').trim()) errores.push(`La familia "${f.nombre}" no tiene unidad de venta.`);
    if (typeof f.mix !== 'boolean') errores.push(`La familia "${f.nombre}" no indica si es mix.`);
    const escalas = Array.isArray(f.escalas) ? f.escalas : [];
    if (!escalas.length || escalas.some((m) => !Number.isSafeInteger(m) || m < 1) || new Set(escalas).size !== escalas.length) {
      errores.push(`La familia "${f.nombre}" no tiene escalas de volumen válidas.`);
    }
  }
  const idsProd = new Set();
  for (const p of productos) {
    if (!p.id || idsProd.has(p.id)) errores.push(`Producto con id inválido o repetido (${p.id || 'sin id'}).`);
    idsProd.add(p.id);
    if (!String(p.codigo || '').trim()) errores.push(`Hay un producto sin código (${p.descripcion || p.id}).`);
    if (!String(p.descripcion || '').trim()) errores.push(`El producto ${p.codigo} no tiene descripción.`);
    if (!idsFam.has(p.familiaId)) errores.push(`El producto ${p.codigo} no tiene una familia válida.`);
    const escalas = normalizarEscalas(p.escalas);
    if (!escalas.length || escalas.length !== (p.escalas || []).length) {
      errores.push(`El producto ${p.codigo} tiene escalas inválidas (cantidad entera ≥ 1 y precio > 0).`);
    }
    const iva = Number(p.ivaPct);
    if (!Number.isFinite(iva) || iva < 0 || iva > 100) errores.push(`El producto ${p.codigo} tiene un IVA inválido.`);
    if (typeof p.activo !== 'boolean') errores.push(`El producto ${p.codigo} no indica si está activo.`);
  }
  if (productos.length && !productos.some((p) => p.activo)) errores.push('La lista no tiene ningún producto activo.');
  return [...new Set(errores)];
}

/**
 * Solo los campos que se guardan en `volumen_listas` (objetos planos, sin
 * `undefined`). Única fuente del formato: la usa servicios.publicarLista.
 */
export function listaPlana(lista) {
  return {
    titulo: String(lista.titulo || ''),
    fechaLista: String(lista.fechaLista || ''),
    notas: (lista.notas || []).map(String),
    familias: (lista.familias || []).map((f, i) => ({
      id: String(f.id),
      nombre: String(f.nombre || '').trim(),
      unidad: String(f.unidad || '').trim(),
      mix: f.mix === true,
      escalas: (f.escalas || []).map(Number),
      orden: Number.isFinite(Number(f.orden)) ? Number(f.orden) : i + 1,
      filaEncabezado: Number.isFinite(Number(f.filaEncabezado)) && f.filaEncabezado !== null ? Number(f.filaEncabezado) : null,
    })),
    productos: (lista.productos || []).map((p) => ({
      id: String(p.id),
      codigo: String(p.codigo || ''),
      descripcion: String(p.descripcion || ''),
      familiaId: String(p.familiaId || ''),
      escalas: (p.escalas || []).map((e) => ({ min: Number(e.min), precio: Number(e.precio) })),
      ivaPct: Number(p.ivaPct),
      activo: p.activo === true,
      inactivoMotivo: p.activo === true ? null : p.inactivoMotivo || 'manual',
      fila: Number.isFinite(Number(p.fila)) && p.fila !== null ? Number(p.fila) : null,
    })),
  };
}
