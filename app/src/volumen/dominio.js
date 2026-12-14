// ============================================================
// Módulo PRECIOS POR VOLUMEN — constantes de dominio
// ------------------------------------------------------------
// Módulo APARTE del cotizador de personalizados: usa SUS PROPIAS colecciones
// (prefijo `volumen_`) y no lee ni escribe `catalogo`, `cotizaciones`,
// `contadores` ni `config`. Espejo de los `match /volumen_*` de
// firestore.rules y de docs/MODULO_VOLUMEN.md: si cambia uno, cambian los tres.
// ============================================================
import { ROLES } from '../constants/dominio.js';

// ---- Colecciones (todas nuevas; ninguna compartida con personalizados) ----
export const COL_LISTAS = 'volumen_listas'; // versiones INMUTABLES de la lista de precios
export const COL_CONFIG = 'volumen_config'; // puntero a la lista vigente
export const DOC_VIGENTE = 'vigente';
export const COL_PEDIDOS = 'volumen_pedidos';
export const COL_CONTADORES = 'volumen_contadores'; // consecutivo propio (no toca `contadores`)
export const SUBCOL_HISTORIAL = 'historial'; // traza append-only de cada pedido

export const ESQUEMA_LISTA = 1;
export const ESQUEMA_PEDIDO = 1;

// Número visible del pedido: PV-[3 letras vendedor][ddMM]-[secuencia], p. ej.
// PV-EMA0912-01. El prefijo "PV-" lo distingue de las cotizaciones de
// personalizados (EMA0912-01) y el contador vive en su propia colección.
export const PREFIJO_PEDIDO = 'PV-';

// ---- Roles ----
// Quién entra al módulo (cotiza y genera pedidos).
export const ROLES_MODULO = [ROLES.PREVENDEDOR, ROLES.BACKOFFICE, ROLES.ADMIN, ROLES.SUPERADMIN];
// Quién publica / edita la lista de precios por volumen.
export const ROLES_ADMIN_LISTA = [ROLES.ADMIN, ROLES.SUPERADMIN];
// Quién ve TODOS los pedidos y los marca como procesados / anula cualquiera.
export const ROLES_GESTION_PEDIDOS = [ROLES.BACKOFFICE, ROLES.ADMIN, ROLES.SUPERADMIN];

// ---- Estados del pedido (máquina mínima) ----
export const ESTADOS_PEDIDO = {
  GENERADO: 'GENERADO',
  PROCESADO: 'PROCESADO',
  ANULADO: 'ANULADO',
};

export const ESTADO_PEDIDO_LABEL = {
  [ESTADOS_PEDIDO.GENERADO]: 'Generado',
  [ESTADOS_PEDIDO.PROCESADO]: 'Procesado',
  [ESTADOS_PEDIDO.ANULADO]: 'Anulado',
};

// Transiciones válidas. `propietario: true` = además de los roles listados, el
// vendedor que generó el pedido puede ejecutarla (anular su propio pedido).
export const TRANSICIONES_PEDIDO = {
  [ESTADOS_PEDIDO.GENERADO]: [
    {
      a: ESTADOS_PEDIDO.PROCESADO,
      roles: ROLES_GESTION_PEDIDOS,
      propietario: false,
      accion: 'Marcar como procesado',
      tono: 'exito',
      requiereNota: false,
    },
    {
      a: ESTADOS_PEDIDO.ANULADO,
      roles: ROLES_GESTION_PEDIDOS,
      propietario: true,
      accion: 'Anular pedido',
      tono: 'peligro',
      requiereNota: true,
    },
  ],
  [ESTADOS_PEDIDO.PROCESADO]: [],
  [ESTADOS_PEDIDO.ANULADO]: [],
};

/**
 * Acciones de estado que `usuario` puede ejecutar sobre `pedido`.
 * Solo UX: la autorización real la hacen las Security Rules.
 * @param {{estado:string, vendedorId:string}} pedido
 * @param {{id:string, rol:string}} usuario
 */
export function accionesPedido(pedido, usuario) {
  if (!pedido || !usuario) return [];
  return (TRANSICIONES_PEDIDO[pedido.estado] || []).filter(
    (t) => t.roles.includes(usuario.rol) || (t.propietario && pedido.vendedorId === usuario.id),
  );
}

// Tasas de IVA ofrecidas al editar un producto (mismas que personalizados).
export const TASAS_IVA = [13, 4, 2, 1, 0];

// Condición comercial que encabeza la lista de precios por volumen.
export const CONDICION_VOLUMEN =
  'Precios por volumen válidos para una sola entrega y una sola facturación.';

// Vigencia del pedido impreso (misma convención que la proforma de personalizados).
export const DIAS_VIGENCIA_PEDIDO = 15;
