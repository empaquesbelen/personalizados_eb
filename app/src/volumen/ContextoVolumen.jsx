// ============================================================
// Contexto del módulo PRECIOS POR VOLUMEN
// ------------------------------------------------------------
// - Lista vigente en TIEMPO REAL: si el admin publica una lista nueva, el
//   carrito se recalcula solo y se avisa al usuario.
// - Carrito persistido en localStorage POR USUARIO (no se mezcla si dos
//   personas usan la misma computadora). Guarda lo que el usuario escribió en
//   cada cantidad, tal cual: el cálculo lo interpreta, nunca lo corrige.
// ============================================================
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { suscribirVigente, cargarLista } from './servicios.js';
import { calcularCarrito } from './precios.js';

const Contexto = createContext(null);

// eslint-disable-next-line react-refresh/only-export-components
export function useVolumen() {
  return useContext(Contexto);
}

const CLIENTE_VACIO = { nombre: '', identificacion: '', contacto: '', observaciones: '' };

function claveStorage(uid) {
  return `eb.volumen.carrito.v1.${uid || 'anonimo'}`;
}

function leerGuardado(uid) {
  try {
    const crudo = window.localStorage.getItem(claveStorage(uid));
    if (!crudo) return null;
    const datos = JSON.parse(crudo);
    const items = Array.isArray(datos?.items)
      ? datos.items
          .filter((it) => it && typeof it.productoId === 'string')
          .map((it) => ({ productoId: it.productoId, cantidad: String(it.cantidad ?? '') }))
      : [];
    return {
      items,
      cliente: { ...CLIENTE_VACIO, ...(datos?.cliente || {}) },
      listaId: typeof datos?.listaId === 'string' ? datos.listaId : null,
    };
  } catch {
    return null;
  }
}

export function ProveedorVolumen({ children }) {
  const { perfil } = useAuth();
  const uid = perfil?.id;

  // ---- Lista vigente ----
  const [vigente, setVigente] = useState(undefined); // undefined = cargando; null = no hay
  const [lista, setLista] = useState(null);
  const [errorLista, setErrorLista] = useState('');

  useEffect(
    () =>
      suscribirVigente(
        (v) => {
          setErrorLista('');
          setVigente(v);
        },
        (e) => {
          console.error('Error leyendo la lista vigente (volumen):', e);
          setErrorLista('No se pudo leer la lista de precios por volumen. Revisá tu conexión y recargá.');
          setVigente(null);
        },
      ),
    [],
  );

  const listaIdVigente = vigente?.listaId || null;
  useEffect(() => {
    if (!listaIdVigente) {
      setLista(null);
      return undefined;
    }
    let vivo = true;
    cargarLista(listaIdVigente)
      .then((l) => vivo && setLista(l))
      .catch((e) => {
        console.error('Error cargando la lista de precios (volumen):', e);
        if (vivo) setErrorLista('No se pudo cargar la lista de precios por volumen.');
      });
    return () => {
      vivo = false;
    };
  }, [listaIdVigente]);

  // ---- Carrito (por usuario) ----
  const [estado, setEstado] = useState(() => ({ uid, ...(leerGuardado(uid) || { items: [], cliente: CLIENTE_VACIO, listaId: null }) }));
  // Si cambia el usuario (logout/login en la misma pestaña), se carga SU carrito.
  if (estado.uid !== uid) {
    setEstado({ uid, ...(leerGuardado(uid) || { items: [], cliente: CLIENTE_VACIO, listaId: null }) });
  }

  useEffect(() => {
    if (!estado.uid) return;
    try {
      window.localStorage.setItem(
        claveStorage(estado.uid),
        JSON.stringify({ items: estado.items, cliente: estado.cliente, listaId: estado.listaId, guardado: Date.now() }),
      );
    } catch {
      // Almacenamiento lleno o bloqueado: el carrito sigue en memoria.
    }
  }, [estado]);

  // Aviso cuando la lista cambió con productos ya en el carrito.
  const listaCambio = Boolean(lista && estado.items.length > 0 && estado.listaId && estado.listaId !== lista.id);
  const aceptarCambioLista = useCallback(() => {
    setEstado((s) => ({ ...s, listaId: lista?.id || s.listaId }));
  }, [lista]);

  const agregar = useCallback(
    (productoId, cantidad) => {
      setEstado((s) => {
        if (s.items.some((it) => it.productoId === productoId)) return s;
        return {
          ...s,
          listaId: s.items.length === 0 ? lista?.id || null : s.listaId,
          items: [...s.items, { productoId, cantidad: String(cantidad ?? '') }],
        };
      });
    },
    [lista],
  );

  const cambiarCantidad = useCallback((productoId, cantidad) => {
    setEstado((s) => ({
      ...s,
      items: s.items.map((it) => (it.productoId === productoId ? { ...it, cantidad: String(cantidad ?? '') } : it)),
    }));
  }, []);

  const quitar = useCallback((productoId) => {
    setEstado((s) => ({ ...s, items: s.items.filter((it) => it.productoId !== productoId) }));
  }, []);

  const vaciar = useCallback(() => {
    setEstado((s) => ({ ...s, items: [], cliente: CLIENTE_VACIO, listaId: null }));
  }, []);

  const cambiarCliente = useCallback((campo, valor) => {
    setEstado((s) => ({ ...s, cliente: { ...s.cliente, [campo]: valor } }));
  }, []);

  const calculo = useMemo(() => (lista ? calcularCarrito(estado.items, lista) : null), [estado.items, lista]);

  const valor = useMemo(
    () => ({
      cargandoLista: vigente === undefined || (Boolean(listaIdVigente) && !lista && !errorLista),
      hayLista: Boolean(listaIdVigente),
      vigente,
      lista,
      errorLista,
      items: estado.items,
      cliente: estado.cliente,
      calculo,
      listaCambio,
      aceptarCambioLista,
      agregar,
      cambiarCantidad,
      quitar,
      vaciar,
      cambiarCliente,
    }),
    [vigente, listaIdVigente, lista, errorLista, estado.items, estado.cliente, calculo, listaCambio, aceptarCambioLista, agregar, cambiarCantidad, quitar, vaciar, cambiarCliente],
  );

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}
