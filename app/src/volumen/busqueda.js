// ============================================================
// Búsqueda de productos de la lista de precios por volumen — PURO
// ------------------------------------------------------------
// Texto libre, sin tildes ni mayúsculas, todas las palabras deben aparecer
// (en código, descripción o familia). "#12", "# 12" y "12" coinciden igual.
// ============================================================

/** minúsculas, sin tildes, espacios simples. */
export function normalizarTexto(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ /g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Versión compacta (sin espacios ni signos) para comparar "# 12" con "#12". */
export function compactarTexto(texto) {
  return normalizarTexto(texto).replace(/[\s#.,\-_/()"'+]/g, '');
}

function relevancia(producto, terminos) {
  const cod = normalizarTexto(producto.codigo);
  const desc = normalizarTexto(producto.descripcion);
  const t0 = terminos[0] || '';
  if (cod === t0) return 0;
  if (cod.startsWith(t0)) return 1;
  if (desc.startsWith(t0)) return 2;
  return 3;
}

/**
 * Busca productos ACTIVOS de la lista.
 * @param {{familias:Array, productos:Array}} lista
 * @param {string} consulta
 * @param {{familiaId?:string, limite?:number}} [opciones]
 * @returns {{total:number, resultados:Array<{producto:object, familia:object}>}}
 */
export function buscarProductos(lista, consulta, { familiaId = '', limite = 100 } = {}) {
  const familias = new Map((lista?.familias || []).map((f, i) => [f.id, { ...f, _orden: i }]));
  const terminos = normalizarTexto(consulta).split(' ').filter(Boolean);
  const encontrados = [];

  (lista?.productos || []).forEach((producto, i) => {
    if (producto.activo === false) return;
    const familia = familias.get(producto.familiaId);
    if (!familia) return;
    if (familiaId && producto.familiaId !== familiaId) return;
    if (terminos.length) {
      const texto = normalizarTexto(`${producto.codigo} ${producto.descripcion} ${familia.nombre}`);
      const compacto = compactarTexto(`${producto.codigo} ${producto.descripcion} ${familia.nombre}`);
      const coincide = terminos.every((t) => {
        if (texto.includes(t)) return true;
        const tc = compactarTexto(t);
        return tc.length > 0 && compacto.includes(tc);
      });
      if (!coincide) return;
    }
    encontrados.push({ producto, familia, _i: i, _r: terminos.length ? relevancia(producto, terminos) : 3 });
  });

  encontrados.sort((a, b) => a._r - b._r || a.familia._orden - b.familia._orden || a._i - b._i);
  return {
    total: encontrados.length,
    resultados: encontrados.slice(0, Math.max(0, limite)).map(({ producto, familia }) => ({ producto, familia })),
  };
}
