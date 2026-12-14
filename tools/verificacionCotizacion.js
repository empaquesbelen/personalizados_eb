// ============================================================
// Verificación de integridad de cotizaciones — SOLO para la auditoría
// ------------------------------------------------------------
// La usa tools/auditarCotizaciones.js (solo lectura) para revisar cotizaciones
// YA guardadas en producción. NO la usa la app: por decisión del negocio
// (2026-12-09) la app no bloquea el guardado con esta verificación; ver
// docs/INCIDENTE_2026-09_VASOS_BC.md (§7 y §10).
//
// Funciones puras (sin Firestore). Con ellas se detectó la edición manual de
// EMA2909-07 (los montos guardados no cuadran con la cantidad).
// ============================================================
import { calcularTotales, MAX_CANTIDAD } from '../app/src/services/calculo.js';

/** ¿a ≈ b? Tolerancia de 1 céntimo + relativa mínima (ruido de punto flotante). */
function casiIgual(a, b, tolerancia = 0.01) {
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return Math.abs(x - y) <= tolerancia + 1e-9 * Math.max(Math.abs(x), Math.abs(y));
}

/**
 * Regla del lote para AUDITAR una línea guardada: entero, >= mínimo, múltiplo
 * del mínimo y <= MAX_CANTIDAD. (El cotizador redondea hacia arriba al
 * múltiplo; una línea fuera de regla delata una escritura por fuera de la app.)
 * @returns {string} '' si cumple; si no, el motivo.
 */
function errorRegla(q, min) {
  if (!Number.isFinite(q) || q <= 0) return 'la cantidad debe ser un número mayor a 0';
  if (!Number.isInteger(q)) return 'la cantidad debe ser un número entero';
  if (q < min) return `la cantidad mínima es ${min}`;
  if (q % min !== 0) return `la cantidad debe ser múltiplo de ${min}`;
  if (q > MAX_CANTIDAD) return `la cantidad supera el máximo permitido (${MAX_CANTIDAD})`;
  return '';
}

/**
 * Verifica UNA línea guardada: regla del lote y coherencia de montos
 * (subtotal + IVA = total; unitario × cantidad = total; IVA = subtotal × tasa;
 * y, si la línea trae `precioLoteSinIVA`, subtotal = lotes × precio del lote).
 * @returns {string[]} errores legibles ([] = línea correcta).
 */
export function verificarProductoCotizacion(p) {
  const errores = [];
  const etq = [p?.producto, p?.tamano].map((v) => String(v || '').trim()).filter(Boolean).join(' ') || 'Línea';
  const q = Number(p?.cantidad);
  const min = Number(p?.minimo);

  if (!Number.isInteger(min) || min < 1) {
    errores.push(`${etq}: mínimo inválido (${p?.minimo}).`);
  } else {
    const e = errorRegla(q, min);
    if (e) errores.push(`${etq}: cantidad ${p?.cantidad} — ${e}.`);
  }

  const sub = Number(p?.precioSinIVA);
  const iva = Number(p?.iva);
  const tot = Number(p?.totalConIVA);
  const unit = Number(p?.precioUnitario);
  if (![sub, iva, tot, unit].every(Number.isFinite)) {
    errores.push(`${etq}: montos no numéricos.`);
    return errores;
  }
  if (!(sub > 0) || !(tot > 0) || !(unit > 0) || iva < 0) {
    errores.push(`${etq}: montos en cero o negativos.`);
  }
  if (!casiIgual(sub + iva, tot)) {
    errores.push(`${etq}: subtotal + IVA (${(sub + iva).toFixed(2)}) no coincide con el total (${tot.toFixed(2)}).`);
  }
  if (Number.isFinite(q) && !casiIgual(unit * q, tot)) {
    errores.push(`${etq}: unitario × cantidad (${(unit * q).toFixed(2)}) no coincide con el total (${tot.toFixed(2)}).`);
  }
  if (p?.ivaTasa !== undefined && p?.ivaTasa !== null && !casiIgual(sub * Number(p.ivaTasa), iva)) {
    errores.push(`${etq}: el IVA (${iva.toFixed(2)}) no corresponde a la tasa ${Number(p.ivaTasa) * 100}%.`);
  }
  const lote = Number(p?.precioLoteSinIVA);
  if (p?.precioLoteSinIVA !== undefined && p?.precioLoteSinIVA !== null && Number.isInteger(min) && min >= 1) {
    if (!(lote > 0) || !casiIgual((lote / min) * q, sub)) {
      errores.push(
        `${etq}: el subtotal (${sub.toFixed(2)}) no corresponde a ${q / min} lote(s) de ${min} a ${lote.toFixed(2)}.`,
      );
    }
  }
  return errores;
}

/**
 * Verifica la cotización COMPLETA guardada: cada línea + totales = suma de las
 * líneas + total en USD con el tipo de cambio de la cotización.
 * @param {{productos:Array, totales:object, tipoCambio:number}} cot
 * @returns {string[]} errores ([] = coherente).
 */
export function verificarCotizacion({ productos, totales, tipoCambio } = {}) {
  const errores = [];
  const lista = Array.isArray(productos) ? productos : [];
  if (!lista.length) errores.push('La cotización no tiene líneas de producto.');
  lista.forEach((p) => errores.push(...verificarProductoCotizacion(p)));

  const tc = Number(tipoCambio);
  if (!(tc > 0)) errores.push('El tipo de cambio de la cotización no es válido.');

  const esperado = calcularTotales(lista, tc);
  const t = totales || {};
  for (const k of ['subtotal', 'iva', 'total']) {
    if (!casiIgual(t[k], esperado[k])) {
      errores.push(`Totales: ${k} (${Number(t[k]).toFixed(2)}) no coincide con la suma de las líneas (${esperado[k].toFixed(2)}).`);
    }
  }
  if (tc > 0 && !casiIgual(t.totalUSD, esperado.totalUSD, 0.001)) {
    errores.push(`Totales: total en USD (${t.totalUSD}) no coincide con total / tipo de cambio (${esperado.totalUSD}).`);
  }
  return errores;
}
