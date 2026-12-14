// ============================================================
// Tests de Security Rules del MÓDULO DE PRECIOS POR VOLUMEN
// (bloques `match /volumen_*` de firestore.rules).
// ------------------------------------------------------------
// REQUIEREN el emulador de Firestore (JDK 11+). Ejecutar con:
//   npx firebase emulators:exec --only firestore --project cotizador-personalizados \
//     "npx vitest run tests/volumen-rules.test.js"
// Sin emulador (no hay FIRESTORE_EMULATOR_HOST) la suite se SALTA.
//
// Dos tipos de prueba:
//  1. El CÓDIGO REAL de app/src/volumen/servicios.js (publicarLista,
//     crearPedido, transicionarPedido) contra las reglas, con cada rol.
//  2. Escrituras "a mano" que imitan a un cliente malicioso.
// Datos 100 % sintéticos (repo público: sin precios ni nombres reales).
// ============================================================
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

// servicios.js importa `db` de lib/firebase.js: se reemplaza por la base del
// usuario de la prueba (getter: cada llamada usa el usuario activo).
const sesion = vi.hoisted(() => ({ db: null }));
vi.mock('../app/src/lib/firebase.js', () => ({
  get db() {
    return sesion.db;
  },
  auth: {},
}));

import { crearPedido, ErrorListaCambiada, ErrorVigenteCambio, publicarLista, transicionarPedido, queryPedidos, listarVersiones } from '../app/src/volumen/servicios.js';
import { calcularCarrito, lineasParaPedido, totalesParaPedido } from '../app/src/volumen/precios.js';
import { prefijoConsecutivo } from '../app/src/services/consecutivo.js';

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const HAY_EMULADOR = Boolean(EMULATOR_HOST);
const __dirname = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(__dirname, '..', 'firestore.rules');
const PROJECT_ID = 'cotizador-personalizados';

const U = {
  prev1: 'prev1',
  prev2: 'prev2',
  back: 'back',
  admin: 'admin',
  dis: 'dis',
  super: 'super',
  inactivo: 'inactivo',
};
const USUARIOS = {
  [U.prev1]: { nombre: 'Prev Uno', email: 'p1@test.local', rol: 'prevendedor', activo: true },
  [U.prev2]: { nombre: 'Otro Prev', email: 'p2@test.local', rol: 'prevendedor', activo: true },
  [U.back]: { nombre: 'Back', email: 'b@test.local', rol: 'backoffice', activo: true },
  [U.admin]: { nombre: 'Admin', email: 'a@test.local', rol: 'admin', activo: true },
  [U.dis]: { nombre: 'Diseno', email: 'd@test.local', rol: 'disenador', activo: true },
  [U.super]: { nombre: 'Super', email: 's@test.local', rol: 'superadmin', activo: true },
  [U.inactivo]: { nombre: 'Inactivo', email: 'i@test.local', rol: 'backoffice', activo: false },
};
/** Perfil como el que entrega AuthContext (`perfil`). */
function perfil(uid) {
  return { id: uid, ...USUARIOS[uid] };
}

// ---- Lista sintética ----
const CONTENIDO = {
  titulo: 'Lista de prueba',
  fechaLista: '01/12/2026',
  notas: ['precios más IVA'],
  familias: [
    { id: 'f01', nombre: 'Cucharas', unidad: 'cajas', mix: false, escalas: [25, 50, 125], orden: 1, filaEncabezado: 3 },
    { id: 'f02', nombre: 'Vasos', unidad: 'cajas', mix: true, escalas: [50, 100], orden: 2, filaEncabezado: 8 },
  ],
  productos: [
    { id: 'CUCH1', codigo: 'CUCH1', descripcion: 'Cuchara prueba', familiaId: 'f01', escalas: [{ min: 25, precio: 10 }, { min: 50, precio: 8 }, { min: 125, precio: 5 }], ivaPct: 13, activo: true, inactivoMotivo: null, fila: 4 },
    { id: 'V12', codigo: 'V12', descripcion: 'Vaso 12 prueba', familiaId: 'f02', escalas: [{ min: 50, precio: 20 }, { min: 100, precio: 18 }], ivaPct: 13, activo: true, inactivoMotivo: null, fila: 9 },
    { id: 'V8', codigo: 'V8', descripcion: 'Vaso 8 prueba', familiaId: 'f02', escalas: [{ min: 50, precio: 15 }, { min: 100, precio: 13 }], ivaPct: 13, activo: true, inactivoMotivo: null, fila: 10 },
  ],
};
const LISTA_ID = 'lista_v1';
const LISTA = { id: LISTA_ID, version: 1, ...CONTENIDO };

const CLIENTE = { nombre: 'Cliente Prueba', identificacion: '', contacto: '', observaciones: '' };
const PREFIJO_SEED = 'SEM0101'; // letras que no coinciden con ningún usuario de prueba

let testEnv;

function dbDe(uid) {
  return testEnv.authenticatedContext(uid).firestore();
}
function como(uid) {
  sesion.db = dbDe(uid);
  return sesion.db;
}

function pedidoBase(estado, vendedorId, extra = {}) {
  return {
    esquema: 1,
    numero: `PV-${PREFIJO_SEED}-01`,
    consecutivo: { prefijo: PREFIJO_SEED, valor: 1 },
    estado,
    vendedorId,
    vendedorNombre: USUARIOS[vendedorId].nombre,
    vendedorEmail: USUARIOS[vendedorId].email,
    vendedorWhatsapp: '',
    vendedorRol: USUARIOS[vendedorId].rol,
    cliente: { ...CLIENTE },
    lineas: [{ productoId: 'CUCH1', cantidad: 30 }],
    totales: { subtotal: 300, iva: 39, total: 339, lineas: 1 },
    lista: { id: LISTA_ID, version: 1, titulo: '', fechaLista: '', notas: [] },
    ultimoEvento: { estadoAnterior: null, estadoNuevo: estado, usuarioId: vendedorId, rol: USUARIOS[vendedorId].rol, nota: '', timestamp: new Date() },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  };
}

async function seed() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [uid, data] of Object.entries(USUARIOS)) await setDoc(doc(db, 'usuarios', uid), data);
    await setDoc(doc(db, 'volumen_listas', LISTA_ID), {
      esquema: 1, version: 1, origen: 'excel', nota: '', archivo: 'prueba.xlsx', ...CONTENIDO,
      resumen: { familias: 2, familiasMix: 1, productos: 3, activos: 3 }, basadaEn: null,
      creadoPor: { uid: U.admin, nombre: 'Admin', rol: 'admin' }, creadoEn: new Date(),
    });
    await setDoc(doc(db, 'volumen_config', 'vigente'), {
      listaId: LISTA_ID, version: 1, titulo: CONTENIDO.titulo, fechaLista: CONTENIDO.fechaLista,
      actualizadoPor: { uid: U.admin, nombre: 'Admin', rol: 'admin' }, actualizadoEn: new Date(),
    });
    await setDoc(doc(db, 'volumen_contadores', PREFIJO_SEED), { valor: 1, prefijo: PREFIJO_SEED });
    await setDoc(doc(db, 'volumen_pedidos', 'ped_gen'), pedidoBase('GENERADO', U.prev1));
    await setDoc(doc(db, 'volumen_pedidos', 'ped_proc'), pedidoBase('PROCESADO', U.prev1));
    await setDoc(doc(db, 'volumen_pedidos', 'ped_anul'), pedidoBase('ANULADO', U.prev1));
    await setDoc(doc(db, 'volumen_pedidos', 'ped_prev2'), pedidoBase('GENERADO', U.prev2));
    await setDoc(doc(db, 'volumen_pedidos', 'ped_gen', 'historial', 'ev1'), {
      estadoAnterior: null, estadoNuevo: 'GENERADO', usuarioId: U.prev1, usuarioNombre: 'Prev Uno', rol: 'prevendedor', nota: '', timestamp: new Date(),
    });
  });
}

/** Pedido calculado con el motor real de precios. */
function pedidoCalculado(items, lista = LISTA) {
  const calculo = calcularCarrito(items, lista);
  expect(calculo.valido).toBe(true);
  return { lineas: lineasParaPedido(calculo), totales: totalesParaPedido(calculo) };
}

/** Escritura "a mano" de un pedido + contador + historial, como lo haría un cliente. */
function batchPedido(uid, { pedidoId = 'nuevo', prefijo = 'ZZZ0101', valor = 1, contador = 'set', datos = {} } = {}) {
  const db = dbDe(uid);
  const b = writeBatch(db);
  const ref = doc(db, 'volumen_pedidos', pedidoId);
  const evento = { estadoAnterior: null, estadoNuevo: 'GENERADO', usuarioId: uid, usuarioNombre: USUARIOS[uid].nombre, rol: USUARIOS[uid].rol, nota: '', timestamp: serverTimestamp() };
  if (contador === 'set') b.set(doc(db, 'volumen_contadores', prefijo), { valor, prefijo, creadoEn: serverTimestamp(), actualizadoEn: serverTimestamp() });
  if (contador === 'update') b.update(doc(db, 'volumen_contadores', prefijo), { valor, actualizadoEn: serverTimestamp() });
  b.set(ref, {
    ...pedidoBase('GENERADO', uid),
    numero: `PV-${prefijo}-${String(valor).padStart(2, '0')}`,
    consecutivo: { prefijo, valor },
    ultimoEvento: evento,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...datos,
  });
  b.set(doc(collection(ref, 'historial')), { ...evento });
  return b;
}

describe.skipIf(!HAY_EMULADOR)('Security Rules · módulo de precios por volumen', () => {
  beforeAll(async () => {
    const firestore = { rules: readFileSync(RULES_PATH, 'utf8') };
    if (EMULATOR_HOST) {
      const [host, port] = EMULATOR_HOST.split(':');
      firestore.host = host;
      firestore.port = Number(port);
    }
    testEnv = await initializeTestEnvironment({ projectId: PROJECT_ID, firestore });
  });
  afterAll(async () => {
    if (testEnv) await testEnv.cleanup();
  });
  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seed();
  });

  // ==========================================================
  describe('Lista de precios: lectura', () => {
    test.each([U.prev1, U.back, U.admin, U.super])('%s lee el puntero vigente y la lista', async (uid) => {
      await assertSucceeds(getDoc(doc(dbDe(uid), 'volumen_config', 'vigente')));
      await assertSucceeds(getDoc(doc(dbDe(uid), 'volumen_listas', LISTA_ID)));
    });
    test.each([U.dis, U.inactivo])('%s NO lee la lista (fuera del módulo)', async (uid) => {
      await assertFails(getDoc(doc(dbDe(uid), 'volumen_config', 'vigente')));
      await assertFails(getDoc(doc(dbDe(uid), 'volumen_listas', LISTA_ID)));
    });
    test('sin sesión no lee nada', async () => {
      await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'volumen_listas', LISTA_ID)));
    });
  });

  // ==========================================================
  describe('Lista de precios: publicar (código real de servicios.js)', () => {
    test.each([U.admin, U.super])('%s publica una versión nueva y mueve el puntero', async (uid) => {
      como(uid);
      const r = await publicarLista({ lista: CONTENIDO, usuario: perfil(uid), origen: 'excel', archivo: 'x.xlsx', esperaVigente: LISTA_ID });
      expect(r.version).toBe(2);
      const vig = await getDoc(doc(dbDe(uid), 'volumen_config', 'vigente'));
      expect(vig.data().listaId).toBe(r.id);
      expect(vig.data().version).toBe(2);
      const versiones = await listarVersiones(5);
      expect(versiones.map((v) => v.version)).toEqual([2, 1]);
    });

    test.each([U.back, U.prev1, U.dis])('%s NO puede publicar', async (uid) => {
      como(uid);
      await expect(publicarLista({ lista: CONTENIDO, usuario: perfil(uid), origen: 'excel' })).rejects.toThrow();
    });

    test('si otro admin publicó antes, no se pisa su versión (esperaVigente)', async () => {
      como(U.admin);
      await publicarLista({ lista: CONTENIDO, usuario: perfil(U.admin), origen: 'excel', esperaVigente: LISTA_ID });
      como(U.super);
      await expect(
        publicarLista({ lista: CONTENIDO, usuario: perfil(U.super), origen: 'edicion', nota: 'x', esperaVigente: LISTA_ID }),
      ).rejects.toBeInstanceOf(ErrorVigenteCambio);
    });

    test('las versiones son inmutables: no se editan ni se borran (ni superadmin)', async () => {
      await assertFails(updateDoc(doc(dbDe(U.super), 'volumen_listas', LISTA_ID), { titulo: 'otro' }));
      await assertFails(deleteDoc(doc(dbDe(U.super), 'volumen_listas', LISTA_ID)));
      await assertFails(deleteDoc(doc(dbDe(U.super), 'volumen_config', 'vigente')));
    });

    test('no se puede crear una lista sin mover el puntero en la misma escritura', async () => {
      const db = dbDe(U.admin);
      await assertFails(
        setDoc(doc(db, 'volumen_listas', 'suelta'), {
          esquema: 1, version: 2, origen: 'excel', ...CONTENIDO,
          creadoPor: { uid: U.admin, nombre: 'Admin', rol: 'admin' }, creadoEn: serverTimestamp(),
        }),
      );
    });

    test('el puntero no puede apuntar a una lista ya existente ni saltar versiones', async () => {
      const db = dbDe(U.admin);
      const base = { titulo: '', fechaLista: '', actualizadoPor: { uid: U.admin, nombre: 'Admin', rol: 'admin' }, actualizadoEn: serverTimestamp() };
      // Volver a apuntar a la v1 existente (sin crear versión nueva).
      await assertFails(setDoc(doc(db, 'volumen_config', 'vigente'), { ...base, listaId: LISTA_ID, version: 2 }));
      // Lista nueva pero versión salteada (3 en vez de 2).
      const b = writeBatch(db);
      b.set(doc(db, 'volumen_listas', 'nueva'), {
        esquema: 1, version: 3, origen: 'excel', ...CONTENIDO,
        creadoPor: { uid: U.admin, nombre: 'Admin', rol: 'admin' }, creadoEn: serverTimestamp(),
      });
      b.set(doc(db, 'volumen_config', 'vigente'), { ...base, listaId: 'nueva', version: 3 });
      await assertFails(b.commit());
    });
  });

  // ==========================================================
  describe('Pedidos: crear (código real de servicios.js)', () => {
    test.each([U.prev1, U.back, U.admin, U.super])('%s genera un pedido con número PV-… consecutivo', async (uid) => {
      como(uid);
      const { lineas, totales } = pedidoCalculado([{ productoId: 'CUCH1', cantidad: '30' }]);
      const r1 = await crearPedido({ usuario: perfil(uid), cliente: CLIENTE, lineas, totales, lista: LISTA });
      const r2 = await crearPedido({ usuario: perfil(uid), cliente: CLIENTE, lineas, totales, lista: LISTA });
      const prefijo = prefijoConsecutivo(USUARIOS[uid].nombre, new Date());
      expect(r1.numero).toBe(`PV-${prefijo}-01`);
      expect(r2.numero).toBe(`PV-${prefijo}-02`);
      const snap = await getDoc(doc(dbDe(uid), 'volumen_pedidos', r1.id));
      expect(snap.data().estado).toBe('GENERADO');
      expect(snap.data().totales.total).toBe(totales.total);
      const hist = await getDocs(collection(dbDe(uid), 'volumen_pedidos', r1.id, 'historial'));
      expect(hist.size).toBe(1);
    });

    test('mix: 20 + 30 vasos → ambos al precio de 50 (y lo aceptan las reglas)', async () => {
      como(U.prev1);
      const { lineas, totales } = pedidoCalculado([
        { productoId: 'V12', cantidad: '20' },
        { productoId: 'V8', cantidad: '30' },
      ]);
      expect(lineas.map((l) => l.precioUnitario)).toEqual([20, 15]);
      await crearPedido({ usuario: perfil(U.prev1), cliente: CLIENTE, lineas, totales, lista: LISTA });
    });

    test.each([U.dis, U.inactivo])('%s NO puede generar pedidos', async (uid) => {
      como(uid);
      const { lineas, totales } = pedidoCalculado([{ productoId: 'CUCH1', cantidad: '30' }]);
      await expect(crearPedido({ usuario: perfil(uid), cliente: CLIENTE, lineas, totales, lista: LISTA })).rejects.toThrow();
    });

    test('si la lista cambió, el pedido NO se crea (ErrorListaCambiada)', async () => {
      como(U.admin);
      await publicarLista({ lista: CONTENIDO, usuario: perfil(U.admin), origen: 'excel', esperaVigente: LISTA_ID });
      como(U.prev1);
      const { lineas, totales } = pedidoCalculado([{ productoId: 'CUCH1', cantidad: '30' }]);
      await expect(crearPedido({ usuario: perfil(U.prev1), cliente: CLIENTE, lineas, totales, lista: LISTA })).rejects.toBeInstanceOf(ErrorListaCambiada);
    });

    test('un total manipulado no pasa la verificación previa', async () => {
      como(U.prev1);
      const { lineas, totales } = pedidoCalculado([{ productoId: 'CUCH1', cantidad: '30' }]);
      await expect(
        crearPedido({ usuario: perfil(U.prev1), cliente: CLIENTE, lineas, totales: { ...totales, total: 1 }, lista: LISTA }),
      ).rejects.toThrow(/no cuadra/);
    });
  });

  // ==========================================================
  describe('Pedidos: crear a mano (cliente malicioso)', () => {
    test('control: el batch correcto pasa', async () => {
      await assertSucceeds(batchPedido(U.prev1).commit());
    });
    test('número repetido sin incrementar el contador → falla', async () => {
      await assertFails(batchPedido(U.prev1, { prefijo: PREFIJO_SEED, valor: 1, contador: 'ninguno' }).commit());
    });
    test('contador que salta (+2) → falla', async () => {
      await assertFails(batchPedido(U.prev1, { prefijo: PREFIJO_SEED, valor: 3, contador: 'update' }).commit());
    });
    test('número que no corresponde al consecutivo → falla', async () => {
      await assertFails(batchPedido(U.prev1, { datos: { numero: 'PV-ZZZ0101-99' } }).commit());
    });
    test('pedido a nombre de otro asesor → falla', async () => {
      await assertFails(batchPedido(U.prev1, { datos: { vendedorId: U.prev2 } }).commit());
    });
    test('pedido con una lista que no es la vigente → falla', async () => {
      await assertFails(batchPedido(U.prev1, { datos: { lista: { id: 'otra', version: 9, titulo: '', fechaLista: '', notas: [] } } }).commit());
    });
    test('pedido creado ya PROCESADO → falla', async () => {
      await assertFails(batchPedido(U.prev1, { datos: { estado: 'PROCESADO' } }).commit());
    });
    test('pedido sin cliente o sin líneas → falla', async () => {
      await assertFails(batchPedido(U.prev1, { datos: { cliente: { ...CLIENTE, nombre: '' } } }).commit());
      await assertFails(batchPedido(U.prev1, { datos: { lineas: [] } }).commit());
    });
    test('campos extra no previstos → falla', async () => {
      await assertFails(batchPedido(U.prev1, { datos: { descuento: 50 } }).commit());
    });
  });

  // ==========================================================
  describe('Pedidos: lectura', () => {
    test('el asesor lee los suyos y no los de otro', async () => {
      await assertSucceeds(getDoc(doc(dbDe(U.prev1), 'volumen_pedidos', 'ped_gen')));
      await assertFails(getDoc(doc(dbDe(U.prev1), 'volumen_pedidos', 'ped_prev2')));
      await assertSucceeds(getDocs(collection(dbDe(U.prev1), 'volumen_pedidos', 'ped_gen', 'historial')));
      await assertFails(getDocs(collection(dbDe(U.prev2), 'volumen_pedidos', 'ped_gen', 'historial')));
    });
    test('la query del asesor (solo los suyos) pasa; la de todos, no', async () => {
      como(U.prev1);
      await assertSucceeds(getDocs(queryPedidos(perfil(U.prev1))));
      await assertFails(getDocs(collection(dbDe(U.prev1), 'volumen_pedidos')));
      await assertFails(getDocs(query(collection(dbDe(U.prev1), 'volumen_pedidos'), where('vendedorId', '==', U.prev2))));
    });
    test.each([U.back, U.admin, U.super])('%s ve todos los pedidos', async (uid) => {
      como(uid);
      const snap = await assertSucceeds(getDocs(queryPedidos(perfil(uid))));
      expect(snap.size).toBe(4);
    });
    test.each([U.dis, U.inactivo])('%s no ve pedidos', async (uid) => {
      await assertFails(getDoc(doc(dbDe(uid), 'volumen_pedidos', 'ped_gen')));
    });
  });

  // ==========================================================
  describe('Pedidos: cambios de estado', () => {
    test.each([U.back, U.admin, U.super])('%s marca como procesado (código real)', async (uid) => {
      como(uid);
      await transicionarPedido({ pedidoId: 'ped_gen', estadoNuevo: 'PROCESADO', usuario: perfil(uid) });
      const snap = await getDoc(doc(dbDe(uid), 'volumen_pedidos', 'ped_gen'));
      expect(snap.data().estado).toBe('PROCESADO');
      expect(snap.data().ultimoEvento.usuarioId).toBe(uid);
    });
    test('el asesor NO puede marcar como procesado', async () => {
      como(U.prev1);
      await expect(transicionarPedido({ pedidoId: 'ped_gen', estadoNuevo: 'PROCESADO', usuario: perfil(U.prev1) })).rejects.toThrow();
    });
    test('el asesor anula SU pedido con motivo (código real)', async () => {
      como(U.prev1);
      await transicionarPedido({ pedidoId: 'ped_gen', estadoNuevo: 'ANULADO', usuario: perfil(U.prev1), nota: 'El cliente desistió' });
      const hist = await getDocs(collection(dbDe(U.prev1), 'volumen_pedidos', 'ped_gen', 'historial'));
      expect(hist.size).toBe(2);
    });
    test('el asesor NO anula el pedido de otro', async () => {
      como(U.prev1);
      await expect(transicionarPedido({ pedidoId: 'ped_prev2', estadoNuevo: 'ANULADO', usuario: perfil(U.prev1), nota: 'x' })).rejects.toThrow();
    });

    function batchTransicion(uid, pedidoId, estadoAnterior, estadoNuevo, { nota = '', extra = {}, conHistorial = true } = {}) {
      const db = dbDe(uid);
      const ref = doc(db, 'volumen_pedidos', pedidoId);
      const evento = { estadoAnterior, estadoNuevo, usuarioId: uid, usuarioNombre: USUARIOS[uid].nombre, rol: USUARIOS[uid].rol, nota, timestamp: serverTimestamp() };
      const b = writeBatch(db);
      b.update(ref, { estado: estadoNuevo, ultimoEvento: evento, updatedAt: serverTimestamp(), ...extra });
      if (conHistorial) b.set(doc(collection(ref, 'historial')), { ...evento });
      return b;
    }

    test('anular sin motivo → falla (aun siendo backoffice)', async () => {
      await assertFails(batchTransicion(U.back, 'ped_gen', 'GENERADO', 'ANULADO').commit());
    });
    test('PROCESADO y ANULADO son finales', async () => {
      await assertFails(batchTransicion(U.super, 'ped_proc', 'PROCESADO', 'ANULADO', { nota: 'x' }).commit());
      await assertFails(batchTransicion(U.super, 'ped_anul', 'ANULADO', 'GENERADO', { nota: 'x' }).commit());
    });
    test('cambiar el contenido (totales, líneas) → falla, junto o sin cambio de estado', async () => {
      await assertFails(updateDoc(doc(dbDe(U.super), 'volumen_pedidos', 'ped_gen'), { 'totales.total': 1 }));
      await assertFails(batchTransicion(U.back, 'ped_gen', 'GENERADO', 'PROCESADO', { extra: { 'totales.total': 1 } }).commit());
    });
    test('evento espejo falso (otro usuario o rol) → falla', async () => {
      const db = dbDe(U.back);
      await assertFails(
        updateDoc(doc(db, 'volumen_pedidos', 'ped_gen'), {
          estado: 'PROCESADO',
          ultimoEvento: { estadoAnterior: 'GENERADO', estadoNuevo: 'PROCESADO', usuarioId: U.admin, rol: 'admin', nota: '', timestamp: serverTimestamp() },
          updatedAt: serverTimestamp(),
        }),
      );
    });
    test('nunca se borra un pedido', async () => {
      await assertFails(deleteDoc(doc(dbDe(U.super), 'volumen_pedidos', 'ped_gen')));
    });
  });

  // ==========================================================
  describe('Historial (append-only)', () => {
    test('no se puede agregar un evento suelto (sin cambiar el pedido)', async () => {
      await assertFails(
        setDoc(doc(dbDe(U.back), 'volumen_pedidos', 'ped_gen', 'historial', 'falso'), {
          estadoAnterior: 'GENERADO', estadoNuevo: 'PROCESADO', usuarioId: U.back, rol: 'backoffice', nota: '', timestamp: serverTimestamp(),
        }),
      );
    });
    test('no se edita ni se borra', async () => {
      await assertFails(updateDoc(doc(dbDe(U.super), 'volumen_pedidos', 'ped_gen', 'historial', 'ev1'), { nota: 'x' }));
      await assertFails(deleteDoc(doc(dbDe(U.super), 'volumen_pedidos', 'ped_gen', 'historial', 'ev1')));
    });
  });

  // ==========================================================
  describe('Contador PV-… (integridad)', () => {
    test('arranca en 1, sube de a 1, no se borra', async () => {
      const db = dbDe(U.prev1);
      await assertFails(setDoc(doc(db, 'volumen_contadores', 'NUE0101'), { valor: 2, prefijo: 'NUE0101' }));
      await assertSucceeds(setDoc(doc(db, 'volumen_contadores', 'NUE0101'), { valor: 1, prefijo: 'NUE0101' }));
      await assertFails(updateDoc(doc(db, 'volumen_contadores', PREFIJO_SEED), { valor: 5 }));
      await assertFails(updateDoc(doc(db, 'volumen_contadores', PREFIJO_SEED), { valor: 0 }));
      await assertFails(deleteDoc(doc(dbDe(U.super), 'volumen_contadores', PREFIJO_SEED)));
    });
    test('el diseñador no lo toca', async () => {
      await assertFails(updateDoc(doc(dbDe(U.dis), 'volumen_contadores', PREFIJO_SEED), { valor: 2 }));
    });
  });

  // ==========================================================
  describe('Aislamiento respecto a personalizados', () => {
    test('el módulo no escribe en colecciones de personalizados (contadores)', async () => {
      // El contador de volumen es otra colección: el de personalizados sigue con sus reglas.
      await assertFails(setDoc(doc(dbDe(U.back), 'contadores', 'BAC0101'), { valor: 1, prefijo: 'BAC0101' }));
    });
  });
});
