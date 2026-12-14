// ============================================================
// Auditoría de SOLO LECTURA de cotizaciones y catálogo (Regla #10)
// ------------------------------------------------------------
// Nace del incidente sep-2026 (docs/INCIDENTE_2026-09_VASOS_BC.md): un producto
// se cargó con el mínimo equivocado y varias cotizaciones salieron a mitad de
// precio; además una cotización se editó a mano en la consola de Firebase sin
// dejar rastro. Esta herramienta revisa producción SIN ESCRIBIR NADA (solo get):
//
//  Catálogo
//   - GRAVE   producto ACTIVO con precio <= 0 o mínimo inválido.
//   - GRAVE   escala invertida: misma combinación, el lote más grande sale más
//             caro por unidad.
//   - GRAVE   el lote más grande cuesta EN TOTAL lo mismo o menos que uno más
//             chico (el patrón del incidente: precio de 2500 cargado con 5000).
//   - REVISAR misma combinación y mismo mínimo con códigos distintos.
//  Cotizaciones
//   - GRAVE   integridad: regla del lote, montos incoherentes, totales ≠ suma
//             de líneas, total en USD (tools/verificacionCotizacion.js; la app
//             NO corre esta verificación al guardar — decisión 2026-12-09).
//   - REVISAR documento modificado FUERA de la app (consola/Admin SDK): la hora
//             real de su última escritura no coincide con `updatedAt`.
//   - REVISAR línea cotizada con un mínimo distinto del que hoy tiene el
//             catálogo (así se habrían encontrado las cotizaciones del incidente).
//   - INFO    línea con precio unitario distinto del catálogo de hoy (los precios
//             cambian con el tiempo; detalle solo en el JSON).
//
// Uso:
//   npm run auditar
//   npm run auditar -- --desde 2026-09-01          (cotizaciones creadas desde esa fecha)
//   npm run auditar -- --json informe.json         (detalle completo en un archivo)
// Código de salida: 2 si hay hallazgos GRAVES (sirve para programarla), 0 si no.
// Requiere secrets/serviceAccountKey.json (NO se versiona).
// ============================================================
import { readFileSync, writeFileSync } from 'node:fs';
import { initializeApp, cert, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { verificarCotizacion } from './verificacionCotizacion.js';

// ---- Argumentos ----
const args = process.argv.slice(2);
const arg = (nombre) => {
  const i = args.indexOf(nombre);
  return i >= 0 ? args[i + 1] : undefined;
};
const desdeTxt = arg('--desde');
const desde = desdeTxt ? new Date(`${desdeTxt}T00:00:00-06:00`) : null; // hora de Costa Rica
if (desde && Number.isNaN(desde.getTime())) {
  console.error('Fecha --desde inválida (formato AAAA-MM-DD).');
  process.exit(1);
}
const rutaJson = arg('--json');

// ---- Utilidades ----
const txt = (v) => String(v ?? '').trim();
const norm = (v) =>
  String(v || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
const CAMPOS_COMBINACION = ['producto', 'tamano', 'impresion1', 'impresion2', 'material'];
const combinacion = (it) => CAMPOS_COMBINACION.map((k) => norm(it?.[k])).join('|');
const etiqueta = (it) => `${txt(it?.producto)} ${txt(it?.tamano)}`.trim() + (txt(it?.cod) ? ` (cod ${txt(it.cod)})` : '');
const iso = (ts) => (ts?.toDate ? `${ts.toDate().toISOString().replace('T', ' ').slice(0, 19)} UTC` : '—');
const fmt = (n, d = 2) => Number(n).toLocaleString('es-CR', { minimumFractionDigits: d, maximumFractionDigits: d });

const GRAVE = 'GRAVE';
const REVISAR = 'REVISAR';
const INFO = 'INFO';
const hallazgos = []; // { nivel, tipo, ref, detalle }
const agregar = (nivel, tipo, ref, detalle) => hallazgos.push({ nivel, tipo, ref, detalle });

// ---- Conexión (solo lectura: este script únicamente hace get()) ----
const key = JSON.parse(readFileSync(new URL('../secrets/serviceAccountKey.json', import.meta.url)));
const app = initializeApp({ credential: cert(key) });
const db = getFirestore(app);

try {
  // ======================= CATÁLOGO =======================
  const catSnap = await db.collection('catalogo').get();
  const catalogo = catSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const activos = catalogo.filter((it) => it.activo !== false);

  for (const it of activos) {
    if (!(Number(it.precioSinIVA) > 0)) {
      agregar(GRAVE, 'catalogo-precio', etiqueta(it), `producto ACTIVO con precio ${it.precioSinIVA}: no se puede cotizar (corregir el precio o desactivarlo) [id ${it.id}]`);
    }
    const min = Number(it.minimo);
    if (!Number.isInteger(min) || min < 1) {
      agregar(GRAVE, 'catalogo-minimo', etiqueta(it), `mínimo inválido (${it.minimo}) [id ${it.id}]`);
    }
  }

  // Escalas: misma combinación (5 campos) y misma moneda, ordenadas por mínimo.
  const grupos = new Map();
  for (const it of activos) {
    if (!(Number(it.precioSinIVA) > 0) || !(Number(it.minimo) >= 1)) continue;
    const k = `${combinacion(it)}|${it.precioEnUsd ? 'USD' : 'CRC'}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(it);
  }
  for (const lista of grupos.values()) {
    if (lista.length < 2) continue;
    const orden = [...lista].sort((a, b) => Number(a.minimo) - Number(b.minimo));
    for (let i = 0; i < orden.length; i += 1) {
      for (let j = i + 1; j < orden.length; j += 1) {
        const chico = orden[i];
        const grande = orden[j];
        const mc = Number(chico.minimo);
        const mg = Number(grande.minimo);
        const pc = Number(chico.precioSinIVA);
        const pg = Number(grande.precioSinIVA);
        const ref = `${etiqueta(chico)} ↔ ${etiqueta(grande)}`;
        if (mc === mg) {
          agregar(REVISAR, 'catalogo-escala-duplicada', ref, `misma combinación y mismo mínimo (${mc}) con códigos distintos`);
        } else if (pg / mg > (pc / mc) * (1 + 1e-9)) {
          agregar(GRAVE, 'catalogo-escala-invertida', ref, `el lote de ${mg} sale MÁS CARO por unidad (${fmt(pg / mg, 4)}) que el de ${mc} (${fmt(pc / mc, 4)})`);
        } else if (pg <= pc) {
          agregar(GRAVE, 'catalogo-escala-total', ref, `el lote de ${mg} cuesta en total ${fmt(pg)}, lo mismo o menos que el de ${mc} (${fmt(pc)}): ¿el precio corresponde al lote chico?`);
        }
      }
    }
  }
  // Índices para ubicar el item vigente de una línea (sin ambigüedad).
  const porId = new Map(catalogo.map((it) => [it.id, it]));
  const porComb = new Map();
  for (const it of catalogo) {
    const k = combinacion(it);
    if (!porComb.has(k)) porComb.set(k, []);
    porComb.get(k).push(it);
  }
  const itemVigente = (p) => {
    if (p?.catalogoId && porId.has(p.catalogoId)) return porId.get(p.catalogoId);
    const cands = porComb.get(combinacion(p)) || [];
    const exactos = cands.filter((it) => norm(it.cod) === norm(p?.cod));
    if (exactos.length === 1) return exactos[0];
    return cands.length === 1 ? cands[0] : null;
  };

  // ======================= COTIZACIONES =======================
  const cotSnap = await db.collection('cotizaciones').get();
  let revisadas = 0;
  let lineas = 0;
  for (const d of cotSnap.docs) {
    const c = d.data();
    const creada = c.createdAt?.toDate?.() ?? d.createTime.toDate();
    if (desde && creada < desde) continue;
    revisadas += 1;
    const ref = `${c.consecutivo || d.id} [${c.estado || '—'}]${c.prevendedorNombre ? ` ${c.prevendedorNombre}` : ''}`;
    const productos = Array.isArray(c.productos) ? c.productos : [];
    lineas += productos.length;

    // (1) Integridad de lo guardado (regla del lote + coherencia de montos).
    const errores = verificarCotizacion({ productos, totales: c.totales, tipoCambio: c.tipoCambio });
    if (errores.length) agregar(GRAVE, 'cotizacion-integridad', ref, errores.join(' | '));

    // (2) Escrituras FUERA de la app: toda escritura de la app pone `updatedAt`
    //     = hora del servidor del commit. Si el doc cambió después de creado y
    //     su última escritura no coincide con `updatedAt`, alguien lo tocó por
    //     la consola o un script (sin pasar por historial_estados).
    const upd = d.updateTime.toMillis();
    const cre = d.createTime.toMillis();
    const campo = c.updatedAt?.toMillis?.();
    if (upd - cre > 2000 && (campo === undefined || Math.abs(upd - campo) > 2000)) {
      agregar(
        REVISAR,
        'cotizacion-escritura-externa',
        ref,
        `modificada el ${iso(d.updateTime)} FUERA de la app (consola/Admin SDK); el último cambio hecho por la app es del ${iso(c.updatedAt)}. Ese cambio no quedó en historial_estados.`,
      );
    }

    // (3) Contra el catálogo VIGENTE.
    const tc = Number(c.tipoCambio) || 0;
    productos.forEach((p, i) => {
      const it = itemVigente(p);
      if (!it) return;
      const minHoy = Number(it.minimo);
      const unitHoy = minHoy > 0 ? (Number(it.precioSinIVA) * (it.precioEnUsd ? tc : 1)) / minHoy : NaN;
      const unitLinea = Number(p.precioSinIVA) / Number(p.cantidad);
      const comparacion =
        unitHoy > 0 && Number.isFinite(unitLinea)
          ? `unitario sin IVA cotizado ${fmt(unitLinea, 4)} vs catálogo de hoy ${fmt(unitHoy, 4)} (${fmt((unitLinea / unitHoy) * 100, 1)}%)`
          : '';
      if (minHoy !== Number(p.minimo)) {
        agregar(
          REVISAR,
          'linea-minimo-distinto',
          ref,
          `línea ${i + 1} ${etiqueta(p)}: ${p.cantidad} u cotizadas con mínimo ${p.minimo}; hoy el catálogo dice mínimo ${it.minimo}${comparacion ? ` · ${comparacion}` : ''}`,
        );
        return;
      }
      if (comparacion && Math.abs(unitLinea / unitHoy - 1) > 0.005) {
        agregar(INFO, 'linea-precio-distinto', ref, `línea ${i + 1} ${etiqueta(p)}: ${comparacion}`);
      }
    });
  }

  // ======================= INFORME =======================
  const porNivel = (n) => hallazgos.filter((h) => h.nivel === n);
  const graves = porNivel(GRAVE);
  const revisar = porNivel(REVISAR);
  const info = porNivel(INFO);

  console.log(`\n=== Auditoría de cotizaciones y catálogo (SOLO LECTURA) — ${new Date().toISOString()} ===`);
  console.log(`Catálogo: ${catalogo.length} productos (${activos.length} activos)`);
  console.log(`Cotizaciones revisadas: ${revisadas}${desde ? ` (creadas desde ${desdeTxt})` : ''} · líneas: ${lineas}\n`);

  const imprimir = (titulo, lista) => {
    console.log(`${titulo} (${lista.length})`);
    for (const h of lista) console.log(`  [${h.tipo}] ${h.ref}: ${h.detalle}`);
    console.log('');
  };
  imprimir('GRAVE', graves);
  imprimir('REVISAR', revisar);
  console.log(`INFO (${info.length}): líneas con precio distinto al catálogo de hoy${info.length ? ' — detalle con --json' : ''}\n`);

  if (rutaJson) {
    writeFileSync(
      rutaJson,
      JSON.stringify(
        { generado: new Date().toISOString(), desde: desdeTxt || null, catalogo: { total: catalogo.length, activos: activos.length }, cotizaciones: { revisadas, lineas }, hallazgos },
        null,
        2,
      ),
    );
    console.log(`Detalle completo en ${rutaJson}`);
  }
  process.exitCode = graves.length ? 2 : 0;
} finally {
  await deleteApp(app);
}
