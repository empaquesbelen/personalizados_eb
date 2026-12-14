// ============================================================
// Formato de montos, cantidades y fechas del módulo de volumen.
// PURO. Mismo estilo que personalizados (toLocaleString es-CR), pero propio
// del módulo para no depender de archivos del cotizador de personalizados.
// ============================================================

/** ₡1 234,50 — siempre en colones. */
export function formatoColones(monto, decimales = 2) {
  const n = Number(monto);
  if (!Number.isFinite(n)) return '₡0,00';
  return (
    '₡' +
    n.toLocaleString('es-CR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })
  );
}

/** Número entero con separador de miles (es-CR). */
export function formatoEntero(valor) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-CR', { maximumFractionDigits: 0 });
}

/** Porcentaje con 1 decimal como máximo (p. ej. "12,5 %"). */
export function formatoPorcentaje(valor) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return '0 %';
  return `${n.toLocaleString('es-CR', { maximumFractionDigits: 1 })} %`;
}

/** Convierte Timestamp de Firestore | Date | número a Date (o null). */
export function aFecha(valor) {
  if (!valor) return null;
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor;
  if (typeof valor.toDate === 'function') return valor.toDate();
  if (typeof valor === 'number') return new Date(valor);
  if (typeof valor.seconds === 'number') return new Date(valor.seconds * 1000);
  return null;
}

/** dd/mm/aaaa hh:mm (hora local). */
export function formatoFechaHora(valor) {
  const d = aFecha(valor);
  if (!d) return '—';
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** dd/mm/aaaa (hora local). */
export function formatoFecha(valor) {
  const d = aFecha(valor);
  if (!d) return '—';
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

// La fuente estándar de jsPDF solo cubre WinAnsi (Latin-1 + algunos signos).
const EXTRA_WINANSI = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const EQUIVALENTES_PDF = { '→': '->', '←': '<-', '≥': '>=', '≤': '<=', '₡': 'CRC ', '\u2009': ' ', '\u202F': ' ' };

/**
 * Texto seguro para el PDF: deja Latin-1 + los signos de WinAnsi y reemplaza
 * el resto (flechas, emojis…) por un equivalente o "?". Sin esto, UN carácter
 * fuera de la fuente hace que jsPDF dibuje toda la línea con letras separadas.
 */
export function textoParaPdf(texto) {
  return Array.from(String(texto ?? '').normalize('NFC'), (ch) => {
    const c = ch.codePointAt(0);
    if (c === 10 || (c >= 32 && c <= 126) || (c >= 160 && c <= 255) || EXTRA_WINANSI.includes(ch)) return ch;
    return EQUIVALENTES_PDF[ch] ?? '?';
  }).join('');
}

/** "25 cajas" / "1 caja" (singular simple para las unidades conocidas). */
export function cantidadConUnidad(cantidad, unidad) {
  const u = String(unidad || '').trim();
  const n = formatoEntero(cantidad);
  if (!u) return n;
  if (Number(cantidad) === 1) {
    const singular = { cajas: 'caja', bultos: 'bulto', kilos: 'kilo', rollos: 'rollo', paquetes: 'paquete', unidades: 'unidad' }[u];
    return `${n} ${singular || u}`;
  }
  return `${n} ${u}`;
}
