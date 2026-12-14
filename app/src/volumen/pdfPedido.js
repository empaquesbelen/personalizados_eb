// ============================================================
// PDF del PEDIDO POR VOLUMEN (proforma)
// ------------------------------------------------------------
// Propio del módulo (NO usa ni modifica services/pdf.js de personalizados).
// Mismo lenguaje visual: A4 horizontal, índigo/naranja, logo y página de
// cuentas desde /logo. Se genera SIEMPRE desde el pedido guardado, así el PDF
// coincide con lo que quedó registrado.
// ============================================================
import { jsPDF } from 'jspdf';
import { DIAS_VIGENCIA_PEDIDO } from './dominio.js';
import { aFecha, textoParaPdf } from './formato.js';

const INDIGO = [63, 81, 163];
const NEGRO = [40, 40, 40];
const GRIS = [110, 115, 125];

// La fuente estándar de jsPDF no tiene el glifo ₡: se usa "CRC".
function crc(monto) {
  const n = Number(monto);
  if (!Number.isFinite(n)) return 'CRC 0,00';
  return `CRC ${n.toLocaleString('es-CR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function entero(n) {
  return Number(n || 0).toLocaleString('es-CR', { maximumFractionDigits: 0 });
}

function fechaCorta(d) {
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/**
 * Genera y descarga el PDF del pedido.
 * @param {object} pedido documento de `volumen_pedidos` (con `numero`, `lineas`, `totales`…).
 * @returns {Promise<string>} nombre del archivo.
 */
export async function generarPDFPedido(pedido) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  // Todo texto pasa por textoParaPdf: un carácter que la fuente estándar no
  // tiene (→, ≥, emojis…) haría que la línea entera salga con letras separadas.
  const escribirTexto = doc.text.bind(doc);
  doc.text = (texto, ...resto) =>
    escribirTexto(Array.isArray(texto) ? texto.map(textoParaPdf) : textoParaPdf(texto), ...resto);
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;
  let y = M;

  const cliente = pedido.cliente || {};
  const totales = pedido.totales || {};
  const emitido = aFecha(pedido.createdAt) || new Date();
  const vigencia = new Date(emitido);
  vigencia.setDate(vigencia.getDate() + DIAS_VIGENCIA_PEDIDO);

  // ===== Encabezado =====
  const logo = await cargarImagenComoPng('/logo/logo.webp');
  if (logo) {
    const t = await ajustarImagen(logo, 32, 12);
    doc.addImage(logo, 'PNG', M, y, t.width, t.height);
  }

  const bx = W - M - 58;
  doc.setTextColor(...NEGRO);
  doc.setFont(undefined, 'bold');
  doc.setFontSize(11);
  doc.text(`Pedido #: ${pedido.numero || 'S/N'}`, bx, y + 4);
  doc.setFont(undefined, 'normal');
  doc.setFontSize(9);
  doc.text(`Fecha: ${fechaCorta(emitido)}`, bx, y + 10);
  doc.text(`Vigente hasta: ${fechaCorta(vigencia)}`, bx, y + 15);
  if (pedido.estado === 'ANULADO') {
    doc.setTextColor(176, 42, 46);
    doc.setFont(undefined, 'bold');
    doc.text('ANULADO', bx, y + 20);
  }
  y += 26;

  // ===== Empresa / Vendedor =====
  const col2 = W - M - 90;
  doc.setFontSize(10);
  doc.setFont(undefined, 'bold');
  doc.setTextColor(...INDIGO);
  doc.text('EMPRESA', M, y);
  doc.text('VENDEDOR', col2, y);
  doc.setFont(undefined, 'normal');
  doc.setTextColor(...NEGRO);
  doc.setFontSize(9);
  doc.text('Empaques Belén S.A', M, y + 5);
  doc.text('Tel: (506) 2438-5119', M, y + 10);
  doc.text('Dir: San Rafael, Alajuela', M, y + 15);
  doc.text('Cédula: 3-101-135332', M, y + 20);
  // Datos del asesor sin huecos: cada dato presente ocupa la línea siguiente.
  const datosVendedor = [
    String(pedido.vendedorNombre || 'N/D'),
    pedido.vendedorWhatsapp ? `WhatsApp: ${pedido.vendedorWhatsapp}` : '',
    pedido.vendedorEmail ? `Email: ${pedido.vendedorEmail}` : '',
  ].filter(Boolean);
  datosVendedor.forEach((t, i) => doc.text(t, col2, y + 5 + i * 5));
  y += 28;

  // ===== Cliente =====
  doc.setFontSize(10);
  doc.setFont(undefined, 'bold');
  doc.setTextColor(...INDIGO);
  doc.text('CLIENTE', M, y);
  doc.setFont(undefined, 'normal');
  doc.setTextColor(...NEGRO);
  doc.text(String(cliente.nombre || 'N/D'), M, y + 6);
  doc.setFontSize(9);
  let yc = y + 11;
  if (cliente.identificacion) {
    doc.text(`Identificación: ${cliente.identificacion}`, M, yc);
    yc += 5;
  }
  if (cliente.contacto) {
    doc.text(`Contacto: ${cliente.contacto}`, M, yc);
    yc += 5;
  }
  y = yc + 4;

  // ===== Tabla =====
  const columnas = ['Código', 'Descripción', 'Cantidad', 'Escala aplicada', 'Precio unit.', 'Subtotal', 'IVA', 'Total'];
  const anchos = [22, 86, 26, 39, 26, 26, 22, 26]; // suma 273 = ancho útil A4 horizontal
  const derecha = (i) => i >= 4;
  const centro = (i) => i === 2;
  const filas = (pedido.lineas || []).map((l) => {
    const escala = l.mix
      ? `${entero(l.escalaMin)}+ (mix: ${entero(l.cantidadEscala)})`
      : `${entero(l.escalaMin)}+`;
    return [
      l.codigo,
      l.descripcion,
      `${entero(l.cantidad)} ${l.unidad || ''}`.trim(),
      escala,
      crc(l.precioUnitario),
      crc(l.subtotal),
      `${crc(l.iva)}`,
      crc(l.total),
    ];
  });
  y = dibujarTabla(doc, columnas, anchos, filas, { M, W, H, derecha, centro }, y) + 6;

  // Familias mix incluidas (explica por qué una línea chica tiene precio de volumen).
  const mixes = new Map();
  for (const l of pedido.lineas || []) {
    if (l.mix && !mixes.has(l.familiaId)) {
      mixes.set(l.familiaId, `${l.familiaNombre}: ${entero(l.cantidadEscala)} ${l.unidad || ''} en total entre sus productos`);
    }
  }
  if (mixes.size) {
    if (y + 6 + mixes.size * 4.5 > H - 40) {
      doc.addPage();
      y = M;
    }
    doc.setFontSize(8.5);
    doc.setFont(undefined, 'bold');
    doc.setTextColor(...INDIGO);
    doc.text('Precio mix (el volumen se suma entre productos de la misma familia):', M, y);
    doc.setFont(undefined, 'normal');
    doc.setTextColor(...GRIS);
    y += 4.5;
    for (const t of mixes.values()) {
      doc.text(`• ${t}`, M + 2, y);
      y += 4.5;
    }
    y += 2;
  }

  // ===== Totales =====
  if (y + 26 > H - M) {
    doc.addPage();
    y = M;
  }
  const tx = W - M - 90;
  doc.setFontSize(10);
  doc.setFont(undefined, 'normal');
  doc.setTextColor(...NEGRO);
  doc.text('Subtotal (sin IVA):', tx, y);
  doc.text('IVA:', tx, y + 7);
  doc.setFont(undefined, 'bold');
  doc.text(crc(totales.subtotal), W - M, y, { align: 'right' });
  doc.text(crc(totales.iva), W - M, y + 7, { align: 'right' });
  doc.setFontSize(12);
  doc.setTextColor(...INDIGO);
  doc.text('TOTAL (con IVA):', tx, y + 15);
  doc.text(crc(totales.total), W - M, y + 15, { align: 'right' });
  y += 24;

  // ===== Observaciones (solo si el pedido las tiene) =====
  const observaciones = String(cliente.observaciones || '').trim();
  if (observaciones) {
    doc.setFontSize(8.5);
    const lineasObs = doc.splitTextToSize(observaciones, W - 2 * M);
    if (y + 6 + lineasObs.length * 4 > H - M) {
      doc.addPage();
      y = M;
    }
    doc.setFont(undefined, 'bold');
    doc.setTextColor(...INDIGO);
    doc.text('OBSERVACIONES', M, y);
    doc.setFont(undefined, 'normal');
    doc.setTextColor(...NEGRO);
    y += 5;
    for (const linea of lineasObs) {
      doc.text(String(linea), M, y);
      y += 4;
    }
  }

  // ===== Información de pagos (página nueva, como la proforma de personalizados) =====
  const cuentas = await cargarImagenComoPng('/logo/cuentas.jpg');
  if (cuentas) {
    doc.addPage();
    doc.setFontSize(11);
    doc.setFont(undefined, 'bold');
    doc.setTextColor(...INDIGO);
    doc.text('Información de pagos', M, M);
    const maxW = W - 2 * M;
    const maxH = H - 2 * M - 8;
    const t = await ajustarImagen(cuentas, maxW, maxH);
    doc.addImage(cuentas, 'PNG', M + (maxW - t.width) / 2, M + 8, t.width, t.height);
  }

  const nombreCliente = String(cliente.nombre || 'cliente').replace(/[^\w\s-]/g, '').trim() || 'cliente';
  const archivo = `Pedido_volumen_${nombreCliente}_${pedido.numero || fechaCorta(emitido)}.pdf`;
  doc.save(archivo);
  return archivo;
}

function dibujarTabla(doc, columnas, anchos, filas, layout, inicioY) {
  const { M, W, H, derecha, centro } = layout;
  const ancho = W - 2 * M;
  const altoEnc = 7;
  const altoFila = 6.6;
  const pad = 1.4;
  let y = inicioY;

  const truncar = (texto, max) => {
    const v = String(texto ?? '');
    if (doc.getTextWidth(v) <= max) return v;
    let t = v;
    while (t.length && doc.getTextWidth(`${t}…`) > max) t = t.slice(0, -1);
    return t ? `${t}…` : '';
  };

  const celda = (texto, i, x, yTexto) => {
    const w = anchos[i];
    const t = truncar(texto, w - pad * 2);
    if (derecha(i)) doc.text(t, x + w - pad, yTexto, { align: 'right' });
    else if (centro(i)) doc.text(t, x + w / 2, yTexto, { align: 'center' });
    else doc.text(t, x + pad, yTexto);
  };

  const encabezado = () => {
    doc.setFillColor(...INDIGO);
    doc.setDrawColor(...INDIGO);
    doc.rect(M, y, ancho, altoEnc, 'FD');
    doc.setFont(undefined, 'bold');
    doc.setFontSize(7);
    doc.setTextColor(255, 255, 255);
    let x = M;
    columnas.forEach((c, i) => {
      celda(c, i, x, y + 4.6);
      x += anchos[i];
    });
    y += altoEnc;
  };

  encabezado();
  filas.forEach((fila, idx) => {
    if (y + altoFila > H - 30) {
      doc.addPage();
      y = M;
      encabezado();
    }
    const g = idx % 2 === 0 ? 255 : 244;
    doc.setFillColor(g, g, g);
    doc.setDrawColor(220, 220, 220);
    doc.rect(M, y, ancho, altoFila, 'FD');
    doc.setFont(undefined, 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...NEGRO);
    let x = M;
    fila.forEach((v, i) => {
      celda(v, i, x, y + 4.4);
      x += anchos[i];
    });
    y += altoFila;
  });
  return y;
}

// ---- Imágenes: fetch → canvas → PNG (jsPDF no acepta WebP) ----
async function cargarImagenComoPng(ruta) {
  try {
    const res = await fetch(ruta, { cache: 'force-cache' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 1;
        canvas.height = img.naturalHeight || 1;
        const ctx = canvas.getContext('2d');
        let dataUrl = null;
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          try {
            dataUrl = canvas.toDataURL('image/png');
          } catch {
            dataUrl = null;
          }
        }
        URL.revokeObjectURL(url);
        resolve(dataUrl);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  } catch {
    return null;
  }
}

function ajustarImagen(dataUrl, maxW, maxH) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ratio = (img.naturalWidth || maxW) / (img.naturalHeight || maxH);
      let width = maxW;
      let height = width / ratio;
      if (height > maxH) {
        height = maxH;
        width = height * ratio;
      }
      resolve({ width, height });
    };
    img.onerror = () => resolve({ width: maxW, height: maxH });
    img.src = dataUrl;
  });
}
