// ============================================================
// Servicios Firestore del módulo PRECIOS POR VOLUMEN
// ------------------------------------------------------------
// SOLO toca colecciones `volumen_*` (ver dominio.js). No lee ni escribe nada
// del cotizador de personalizados: su consecutivo usa `volumen_contadores`.
//
// Garantías de dinero / trazabilidad:
//  - Las listas de precios son INMUTABLES: publicar o editar crea una versión
//    nueva y mueve el puntero `volumen_config/vigente` en la MISMA transacción.
//  - Un pedido se crea en UNA transacción que: (1) confirma que la lista con la
//    que se calculó sigue siendo la vigente, (2) reserva el número PV-…, (3)
//    crea el pedido y (4) su primer evento de historial. Antes, el cálculo se
//    re-verifica completo contra la lista (verificarPedido).
//  - Ningún cambio de estado sin evento en `historial` (Regla Absoluta #2).
// ============================================================
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase.js';
import { prefijoConsecutivo, formatearConsecutivo } from '../services/consecutivo.js';
import {
  COL_CONFIG,
  COL_CONTADORES,
  COL_LISTAS,
  COL_PEDIDOS,
  DOC_VIGENTE,
  ESQUEMA_LISTA,
  ESQUEMA_PEDIDO,
  ESTADOS_PEDIDO,
  PREFIJO_PEDIDO,
  ROLES_GESTION_PEDIDOS,
  SUBCOL_HISTORIAL,
  TRANSICIONES_PEDIDO,
} from './dominio.js';
import { verificarPedido } from './precios.js';
import { listaPlana, validarLista, resumenLista } from './listaPrecios.js';

/** La lista con la que se calculó el pedido ya no es la vigente. */
export class ErrorListaCambiada extends Error {
  constructor() {
    super('La lista de precios cambió mientras cotizabas. Los precios se recalcularon: revisalos y volvé a generar el pedido.');
    this.name = 'ErrorListaCambiada';
  }
}

function autor(usuario) {
  return {
    uid: usuario.id,
    nombre: usuario.nombre || usuario.email || '',
    rol: usuario.rol,
  };
}

// ---------------- Lista de precios ----------------

export function refVigente() {
  return doc(db, COL_CONFIG, DOC_VIGENTE);
}

/** Escucha el puntero a la lista vigente (null si todavía no hay ninguna). */
export function suscribirVigente(onDatos, onError) {
  return onSnapshot(
    refVigente(),
    (snap) => onDatos(snap.exists() ? snap.data() : null),
    (err) => onError?.(err),
  );
}

// Las listas son inmutables: se pueden cachear por id sin vencimiento.
const cacheListas = new Map();

/** Carga una versión de la lista por id. */
export async function cargarLista(listaId) {
  if (cacheListas.has(listaId)) return cacheListas.get(listaId);
  const snap = await getDoc(doc(db, COL_LISTAS, listaId));
  if (!snap.exists()) throw new Error('La lista de precios indicada no existe.');
  const lista = { id: snap.id, ...snap.data() };
  cacheListas.set(listaId, lista);
  return lista;
}

/** Últimas versiones publicadas (para el historial del admin). */
export async function listarVersiones(maximo = 10) {
  const snap = await getDocs(query(collection(db, COL_LISTAS), orderBy('version', 'desc'), limit(maximo)));
  return snap.docs.map((d) => {
    const data = d.data();
    cacheListas.set(d.id, { id: d.id, ...data });
    return { id: d.id, ...data };
  });
}

/** Otro administrador publicó una lista mientras se preparaba esta. */
export class ErrorVigenteCambio extends Error {
  constructor() {
    super('Otro administrador publicó una lista mientras trabajabas. Tus cambios no se guardaron: recargá la página y volvé a empezar sobre la lista nueva.');
    this.name = 'ErrorVigenteCambio';
  }
}

/**
 * Publica una lista como VIGENTE (nueva versión inmutable + puntero, atómico).
 * @param {{lista:object, usuario:object, origen:'edicion'|'restauracion', nota?:string, archivo?:string, esperaVigente?:string|null}} p
 *   `esperaVigente` = id de la lista vigente sobre la que se trabajó (null si no
 *   había ninguna). Si se indica y la vigente ya es otra, NO se publica.
 * @returns {Promise<{id:string, version:number}>}
 */
export async function publicarLista({ lista, usuario, origen, nota = '', archivo = '', esperaVigente }) {
  const plana = listaPlana(lista);
  const errores = validarLista(plana);
  if (errores.length) throw new Error(`La lista no se puede publicar: ${errores[0]}`);

  const vigenteRef = refVigente();
  const nuevaRef = doc(collection(db, COL_LISTAS));
  const resultado = await runTransaction(db, async (tx) => {
    const vig = await tx.get(vigenteRef);
    const anterior = vig.exists() ? vig.data() : null;
    if (esperaVigente !== undefined && (anterior?.listaId || null) !== (esperaVigente || null)) {
      throw new ErrorVigenteCambio();
    }
    const version = (Number(anterior?.version) || 0) + 1;
    const ahora = serverTimestamp();
    const quien = autor(usuario);
    const r = resumenLista(plana);

    tx.set(nuevaRef, {
      esquema: ESQUEMA_LISTA,
      version,
      origen,
      nota: String(nota || '').trim(),
      archivo: String(archivo || ''),
      ...plana,
      resumen: { familias: r.familias, familiasMix: r.familiasMix, productos: r.productos, activos: r.activos },
      basadaEn: anterior?.listaId || null,
      creadoPor: quien,
      creadoEn: ahora,
    });
    tx.set(vigenteRef, {
      listaId: nuevaRef.id,
      version,
      titulo: plana.titulo,
      fechaLista: plana.fechaLista,
      actualizadoPor: quien,
      actualizadoEn: ahora,
    });
    return { id: nuevaRef.id, version };
  });
  return resultado;
}

// ---------------- Pedidos ----------------

/**
 * Crea un pedido (estado GENERADO) con número PV-… reservado atómicamente.
 * @param {{usuario:object, cliente:object, lineas:Array, totales:object, lista:object}} p
 * @returns {Promise<{id:string, numero:string}>}
 */
export async function crearPedido({ usuario, cliente, lineas, totales, lista }) {
  // 1) Re-verificación completa del cálculo contra la lista (no se guarda nada si no cuadra).
  const verif = verificarPedido(lineas, totales, lista);
  if (!verif.ok) {
    throw new Error(`El pedido no cuadra con la lista de precios: ${verif.diferencias[0]} Recargá la página y volvé a intentarlo.`);
  }

  const prefijo = prefijoConsecutivo(usuario.nombre || usuario.email, new Date());
  const contadorRef = doc(db, COL_CONTADORES, prefijo);
  const pedidoRef = doc(collection(db, COL_PEDIDOS));
  const vigenteRef = refVigente();

  const numero = await runTransaction(db, async (tx) => {
    // --- LECTURAS (antes de cualquier escritura) ---
    const vig = await tx.get(vigenteRef);
    if (!vig.exists() || vig.data().listaId !== lista.id) throw new ErrorListaCambiada();
    const cont = await tx.get(contadorRef);
    const siguiente = (cont.exists() ? Number(cont.data().valor) || 0 : 0) + 1;
    const numeroReservado = formatearConsecutivo(`${PREFIJO_PEDIDO}${prefijo}`, siguiente);

    // --- ESCRITURAS ---
    const ahora = serverTimestamp();
    const evento = {
      estadoAnterior: null,
      estadoNuevo: ESTADOS_PEDIDO.GENERADO,
      usuarioId: usuario.id,
      usuarioNombre: usuario.nombre || usuario.email || '',
      rol: usuario.rol,
      nota: '',
      timestamp: ahora,
    };
    if (cont.exists()) tx.update(contadorRef, { valor: siguiente, actualizadoEn: ahora });
    else tx.set(contadorRef, { valor: siguiente, prefijo, creadoEn: ahora, actualizadoEn: ahora });

    tx.set(pedidoRef, {
      esquema: ESQUEMA_PEDIDO,
      numero: numeroReservado,
      // Las Security Rules verifican que `numero` sale de ESTE incremento del contador.
      consecutivo: { prefijo, valor: siguiente },
      estado: ESTADOS_PEDIDO.GENERADO,
      vendedorId: usuario.id,
      vendedorNombre: usuario.nombre || usuario.email || '',
      vendedorEmail: usuario.email || '',
      vendedorWhatsapp: usuario.whatsapp || '',
      vendedorRol: usuario.rol,
      cliente: {
        nombre: String(cliente.nombre || '').trim(),
        identificacion: String(cliente.identificacion || '').trim(),
        contacto: String(cliente.contacto || '').trim(),
        observaciones: String(cliente.observaciones || '').trim(),
      },
      lineas,
      totales,
      lista: {
        id: lista.id,
        version: Number(lista.version) || 0,
        titulo: String(lista.titulo || ''),
        fechaLista: String(lista.fechaLista || ''),
        notas: (lista.notas || []).map(String),
      },
      ultimoEvento: evento,
      createdAt: ahora,
      updatedAt: ahora,
    });
    tx.set(doc(collection(pedidoRef, SUBCOL_HISTORIAL)), { ...evento });
    return numeroReservado;
  });

  return { id: pedidoRef.id, numero };
}

/**
 * Cambia el estado de un pedido + evento de historial (atómico).
 * @param {{pedidoId:string, estadoNuevo:string, usuario:object, nota?:string}} p
 */
export async function transicionarPedido({ pedidoId, estadoNuevo, usuario, nota = '' }) {
  const ref = doc(db, COL_PEDIDOS, pedidoId);
  const notaLimpia = String(nota || '').trim();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('El pedido no existe.');
    const estadoAnterior = snap.data().estado;
    const t = (TRANSICIONES_PEDIDO[estadoAnterior] || []).find((x) => x.a === estadoNuevo);
    if (!t) throw new Error('Ese cambio de estado no está permitido.');
    if (t.requiereNota && !notaLimpia) throw new Error('Escribí el motivo.');
    const ahora = serverTimestamp();
    const evento = {
      estadoAnterior,
      estadoNuevo,
      usuarioId: usuario.id,
      usuarioNombre: usuario.nombre || usuario.email || '',
      rol: usuario.rol,
      nota: notaLimpia,
      timestamp: ahora,
    };
    tx.update(ref, { estado: estadoNuevo, ultimoEvento: evento, updatedAt: ahora });
    tx.set(doc(collection(ref, SUBCOL_HISTORIAL)), { ...evento });
  });
}

/**
 * Query de pedidos según el rol. El asesor solo ve los suyos (sin orderBy para
 * no requerir índice compuesto; se ordena en el cliente).
 */
export function queryPedidos(usuario) {
  const col = collection(db, COL_PEDIDOS);
  if (ROLES_GESTION_PEDIDOS.includes(usuario?.rol)) return query(col, orderBy('createdAt', 'desc'), limit(300));
  return query(col, where('vendedorId', '==', usuario?.id || '__sin_usuario__'));
}

export function refPedido(pedidoId) {
  return doc(db, COL_PEDIDOS, pedidoId);
}

export function queryHistorialPedido(pedidoId) {
  return query(collection(db, COL_PEDIDOS, pedidoId, SUBCOL_HISTORIAL), orderBy('timestamp', 'asc'));
}
