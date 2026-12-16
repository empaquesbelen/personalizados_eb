// ============================================================
// Exportar la lista de precios por volumen a Excel, con el MISMO formato de la
// lista que maneja el negocio (hoja "Hoja1"): fecha y título arriba, y por
// cada familia su fila de encabezado (Costo · L. 002 · L.003 · P. Volumen…),
// sus productos, la fila "Mix entre los codigos" si es mix y una fila en
// blanco. Sirve para comparar celda por celda contra el Excel del negocio.
//
// - Costo, L. 002 y L.003 NO existen en la plataforma (solo se guardan los
//   precios por escala): esas columnas salen vacías, pero se mantienen para
//   que las columnas de precios caigan en el mismo lugar (F, G, H…).
// - Los productos inactivos salen igual, en gris.
// - ExcelJS se carga SOLO al descargar (import dinámico): no pesa en la app.
// ============================================================

const COLUMNA_PRIMERA_ESCALA = 6; // F
const FUENTE = 'Arial';
const TAM = 9;
const FORMATO_CONTABLE = '_-* #,##0.00_-;\\-* #,##0.00_-;_-* "-"??_-;_-@_-';
const FORMATO_COLONES = '"₡"#,##0.00'; // el que trae la columna B del Excel del negocio
const NEGRO = 'FF000000';
const BLANCO = 'FFFFFFFF';
const ROJO = 'FFFF0000';
const AZUL = 'FF0070C0';
const GRIS = 'FF808080';
const LILA = 'FFF2CFEE'; // relleno de las filas de encabezado
const NARANJA_CLARO = 'FFFBE3D6'; // relleno de la columna Costo
const ANCHOS = [13.5, 51.2, 11.8, 13.2, 13.2, 22.2, 23.3, 19, 15.2, 13.7, 13];

export const TEXTO_MIX = 'Mix entre los codigos';

/** Texto del encabezado de una escala: "P. Volumen por 25 cajas", "P. Volumen 50 cajas"… */
export function encabezadoEscala(min, unidad, indice) {
  const u = String(unidad || '').trim();
  return `${indice === 0 ? 'P. Volumen por' : 'P. Volumen'} ${min}${u ? ` ${u}` : ''}`;
}

function familiasOrdenadas(lista) {
  return (lista?.familias || [])
    .map((f, i) => ({ f, i }))
    .sort((a, b) => (Number(a.f.orden) || a.i + 1) - (Number(b.f.orden) || b.i + 1) || a.i - b.i)
    .map(({ f }) => f);
}

/**
 * Filas de la hoja, sin estilos (función pura, se prueba sin Excel).
 * Cada fila: { tipo, celdas: { [numeroColumna]: valor }, activo? }.
 * tipos: vacia | titulo | escalas | encabezado | producto | mix | nota.
 */
export function filasListaExcel(lista) {
  const filas = [];
  const vacia = () => filas.push({ tipo: 'vacia', celdas: {} });

  vacia();
  filas.push({ tipo: 'titulo', celdas: { 2: String(lista?.fechaLista || ''), 5: String(lista?.titulo || '') } });
  filas.push({ tipo: 'escalas', celdas: { 6: 'escala # 1', 7: 'Escala # 2', 8: 'Escala # 3' } });
  vacia();

  const productos = lista?.productos || [];
  for (const familia of familiasOrdenadas(lista)) {
    const escalas = (familia.escalas || []).map(Number).filter((n) => Number.isFinite(n));
    const encabezado = { 3: 'Costo', 4: 'L. 002', 5: 'L.003' };
    escalas.forEach((min, i) => {
      encabezado[COLUMNA_PRIMERA_ESCALA + i] = encabezadoEscala(min, familia.unidad, i);
    });
    filas.push({ tipo: 'encabezado', celdas: encabezado, columnas: COLUMNA_PRIMERA_ESCALA - 1 + escalas.length });

    for (const p of productos.filter((x) => x.familiaId === familia.id)) {
      const precioPorMin = new Map((p.escalas || []).map((e) => [Number(e.min), Number(e.precio)]));
      const celdas = { 1: String(p.codigo || ''), 2: String(p.descripcion || '') };
      escalas.forEach((min, i) => {
        const precio = precioPorMin.get(min);
        if (Number.isFinite(precio)) celdas[COLUMNA_PRIMERA_ESCALA + i] = precio;
      });
      filas.push({ tipo: 'producto', celdas, activo: p.activo !== false, columnas: COLUMNA_PRIMERA_ESCALA - 1 + escalas.length });
    }
    if (familia.mix) filas.push({ tipo: 'mix', celdas: { 2: TEXTO_MIX } });
    vacia();
  }

  for (const nota of lista?.notas || []) {
    const texto = String(nota || '').trim();
    if (texto) filas.push({ tipo: 'nota', celdas: { 6: `* ${texto}` } });
  }
  return filas;
}

const relleno = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

/** Arma el libro de Excel con ExcelJS (recibe el módulo para poder probarlo en Node). */
export function construirLibroLista(ExcelJS, lista) {
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet('Hoja1');
  ANCHOS.forEach((ancho, i) => {
    hoja.getColumn(i + 1).width = ancho;
  });

  filasListaExcel(lista).forEach((fila, i) => {
    const n = i + 1;
    const row = hoja.getRow(n);
    for (const [col, valor] of Object.entries(fila.celdas)) {
      const celda = row.getCell(Number(col));
      celda.value = valor;
      celda.font = { name: FUENTE, size: TAM };
    }

    if (fila.tipo === 'titulo') {
      row.height = 14.5;
      row.getCell(2).alignment = { horizontal: 'right' };
      row.getCell(2).numFmt = FORMATO_COLONES;
      hoja.mergeCells(n, 5, n, 8);
      row.getCell(5).numFmt = FORMATO_CONTABLE;
      const t = row.getCell(5);
      t.font = { name: FUENTE, size: TAM, bold: true, color: { argb: BLANCO } };
      t.fill = relleno(NEGRO);
      t.alignment = { wrapText: true };
    } else if (fila.tipo === 'escalas') {
      for (let c = 6; c <= 8; c++) {
        const celda = row.getCell(c);
        celda.font = { name: FUENTE, size: TAM, bold: true, color: { argb: BLANCO } };
        celda.fill = relleno(NEGRO);
        celda.numFmt = FORMATO_CONTABLE;
      }
    } else if (fila.tipo === 'encabezado') {
      for (let c = 3; c <= fila.columnas; c++) {
        const celda = row.getCell(c);
        celda.font = { name: FUENTE, size: TAM, bold: true, ...(c === 3 ? { color: { argb: ROJO } } : {}) };
        celda.fill = relleno(LILA);
        celda.alignment = { horizontal: 'center' };
        celda.numFmt = FORMATO_CONTABLE;
      }
    } else if (fila.tipo === 'producto') {
      const color = fila.activo ? undefined : { argb: GRIS };
      for (let c = 1; c <= Math.max(fila.columnas, 5); c++) {
        const celda = row.getCell(c);
        celda.font = { name: FUENTE, size: TAM, ...(color ? { color } : {}) };
        if (c >= 3) celda.numFmt = FORMATO_CONTABLE;
      }
      row.getCell(2).alignment = { horizontal: 'left' };
      row.getCell(2).numFmt = FORMATO_COLONES;
      const costo = row.getCell(3);
      costo.fill = relleno(NARANJA_CLARO);
      costo.font = { name: FUENTE, size: TAM, color: { argb: ROJO } };
    } else if (fila.tipo === 'mix') {
      const celda = row.getCell(2);
      celda.font = { name: FUENTE, size: TAM, bold: true, color: { argb: AZUL } };
      celda.alignment = { horizontal: 'center' };
      celda.numFmt = FORMATO_COLONES;
    } else if (fila.tipo === 'nota') {
      row.getCell(6).font = { name: FUENTE, size: TAM, color: { argb: ROJO } };
      row.getCell(6).numFmt = FORMATO_CONTABLE;
    }
  });
  return libro;
}

export function nombreArchivoLista(lista, hoy = new Date()) {
  const p = (x) => String(x).padStart(2, '0');
  return `Lista_precios_volumen_v${lista?.version ?? 'sin-version'}_${hoy.getFullYear()}-${p(hoy.getMonth() + 1)}-${p(hoy.getDate())}.xlsx`;
}

/** Genera el .xlsx de la lista y lo descarga en el navegador. */
export async function descargarListaExcel(lista) {
  const modulo = await import('exceljs');
  const ExcelJS = modulo.default ?? modulo;
  const libro = construirLibroLista(ExcelJS, lista);
  const buffer = await libro.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombreArchivoLista(lista);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
