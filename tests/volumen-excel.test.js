// ============================================
// Exportar la lista por volumen a Excel (formato del Excel del negocio).
// Datos FICTICIOS: el repo es público.
// ============================================
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  construirLibroLista,
  encabezadoEscala,
  filasListaExcel,
  nombreArchivoLista,
  TEXTO_MIX,
} from '../app/src/volumen/exportarExcel.js';

const ExcelJS = createRequire(new URL('../app/package.json', import.meta.url))('exceljs');

const esc = (...pares) => pares.map(([min, precio]) => ({ min, precio }));
const LISTA = {
  version: 7,
  titulo: 'TITULO DE PRUEBA',
  fechaLista: '1 de Enero 2026',
  notas: ['precios mas iva', '  '],
  familias: [
    // `orden` manda sobre la posición en el arreglo.
    { id: 'f2', nombre: 'Servilletas', unidad: 'bultos', mix: false, escalas: [30, 55, 110, 500], orden: 2 },
    { id: 'f1', nombre: 'Cubiertos', unidad: 'cajas', mix: true, escalas: [25, 50, 100], orden: 1 },
  ],
  productos: [
    { id: 'a', codigo: 'AAA001', descripcion: 'Cuchara prueba', familiaId: 'f1', escalas: esc([25, 10.5], [50, 9], [100, 8.25]), activo: true },
    { id: 'b', codigo: 'AAA002', descripcion: 'Tenedor prueba', familiaId: 'f1', escalas: esc([50, 7], [100, 6]), activo: false },
    { id: 'c', codigo: 'SSS001', descripcion: 'Servilleta prueba', familiaId: 'f2', escalas: esc([30, 40], [55, 39], [110, 38], [500, 37]), activo: true },
  ],
};

describe('filasListaExcel — mismo esquema de filas que el Excel del negocio', () => {
  const filas = filasListaExcel(LISTA);

  it('arriba: fila 2 con fecha (B) y título (E), fila 3 con las etiquetas de escala (F..H), fila 4 vacía', () => {
    expect(filas[0].tipo).toBe('vacia');
    expect(filas[1]).toMatchObject({ tipo: 'titulo', celdas: { 2: '1 de Enero 2026', 5: 'TITULO DE PRUEBA' } });
    expect(filas[2].celdas).toEqual({ 6: 'escala # 1', 7: 'Escala # 2', 8: 'Escala # 3' });
    expect(filas[3].tipo).toBe('vacia');
  });

  it('cada familia (por `orden`): encabezado, productos, "Mix" si es mix, y una fila en blanco', () => {
    expect(filas.slice(4).map((f) => f.tipo)).toEqual([
      'encabezado', 'producto', 'producto', 'mix', 'vacia', // Cubiertos (orden 1, mix)
      'encabezado', 'producto', 'vacia', // Servilletas (orden 2)
      'nota', // la nota vacía no sale
    ]);
    expect(filas[4].celdas).toEqual({
      3: 'Costo', 4: 'L. 002', 5: 'L.003',
      6: 'P. Volumen por 25 cajas', 7: 'P. Volumen 50 cajas', 8: 'P. Volumen 100 cajas',
    });
    expect(filas[7].celdas).toEqual({ 2: TEXTO_MIX });
    expect(filas[9].celdas[9]).toBe('P. Volumen 500 bultos');
    expect(filas[12].celdas).toEqual({ 6: '* precios mas iva' });
  });

  it('productos: código (A), descripción (B), Costo/L.002/L.003 vacíos y cada precio bajo SU escala', () => {
    expect(filas[5].celdas).toEqual({ 1: 'AAA001', 2: 'Cuchara prueba', 6: 10.5, 7: 9, 8: 8.25 });
    // Sin precio en la escala de 25 → F queda vacía; 50 y 100 caen en G y H.
    expect(filas[6].celdas).toEqual({ 1: 'AAA002', 2: 'Tenedor prueba', 7: 7, 8: 6 });
    expect(filas[6].activo).toBe(false);
    expect(filas[10].celdas).toEqual({ 1: 'SSS001', 2: 'Servilleta prueba', 6: 40, 7: 39, 8: 38, 9: 37 });
  });

  it('lista vacía o sin datos no rompe', () => {
    expect(filasListaExcel(null).map((f) => f.tipo)).toEqual(['vacia', 'titulo', 'escalas', 'vacia']);
    expect(encabezadoEscala(20, '', 0)).toBe('P. Volumen por 20');
  });
});

describe('construirLibroLista — el .xlsx real (ExcelJS)', () => {
  it('genera "Hoja1" con estilos del Excel del negocio y se puede leer de vuelta', async () => {
    const buffer = await construirLibroLista(ExcelJS, LISTA).xlsx.writeBuffer();
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(buffer);
    const hoja = libro.getWorksheet('Hoja1');
    expect(hoja).toBeTruthy();

    expect(hoja.getCell('B2').value).toBe('1 de Enero 2026');
    expect(hoja.getCell('E2').value).toBe('TITULO DE PRUEBA');
    expect(hoja.getCell('E2').isMerged && hoja.getCell('H2').isMerged).toBe(true);
    expect(hoja.getCell('E2').fill.fgColor.argb).toBe('FF000000');

    expect(hoja.getCell('C5').value).toBe('Costo');
    expect(hoja.getCell('C5').font.color.argb).toBe('FFFF0000');
    expect(hoja.getCell('F5').fill.fgColor.argb).toBe('FFF2CFEE');

    expect(hoja.getCell('A6').value).toBe('AAA001');
    expect(hoja.getCell('F6').value).toBe(10.5);
    expect(hoja.getCell('F6').numFmt).toContain('#,##0.00');
    expect(hoja.getCell('F6').font).toMatchObject({ name: 'Arial', size: 9 });
    expect(hoja.getCell('C6').value).toBeNull();
    expect(hoja.getCell('A7').font.color.argb).toBe('FF808080'); // inactivo en gris
    expect(hoja.getCell('B8').value).toBe(TEXTO_MIX);
    expect(hoja.getCell('I11').value).toBe(37);
    expect(hoja.getColumn(2).width).toBeCloseTo(51.2, 1);
  });

  it('nombre del archivo con versión y fecha', () => {
    expect(nombreArchivoLista({ version: 5 }, new Date(2026, 11, 3))).toBe('Lista_precios_volumen_v5_2026-12-03.xlsx');
  });
});
