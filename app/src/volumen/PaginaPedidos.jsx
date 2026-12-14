// ============================================================
// Pedidos por volumen — lista en tiempo real.
// ------------------------------------------------------------
// El asesor ve SUS pedidos; backoffice/admin/superadmin ven todos (los 300
// más recientes). La visibilidad real la imponen las Security Rules: la query
// del asesor filtra por vendedorId == uid.
// ============================================================
import { useDeferredValue, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useQueryTiempoReal } from '../hooks/useQueryTiempoReal.js';
import { queryPedidos } from './servicios.js';
import { normalizarTexto } from './busqueda.js';
import { aFecha, formatoColones, formatoFechaHora } from './formato.js';
import { ESTADOS_PEDIDO, ESTADO_PEDIDO_LABEL, ROLES_GESTION_PEDIDOS } from './dominio.js';
import { CajaError, Cargando, EstadoPedido } from './componentes.jsx';
import { ICONO } from './iconos.jsx';

const LIMITE_GESTION = 300;
const TODOS = 'TODOS';

function marcaTiempo(pedido) {
  // Un pedido recién creado puede tener createdAt pendiente (null): va primero.
  const d = aFecha(pedido.createdAt);
  return d ? d.getTime() : Number.MAX_SAFE_INTEGER;
}

export default function PaginaPedidos() {
  const { perfil, rol } = useAuth();
  const navigate = useNavigate();
  const esGestion = ROLES_GESTION_PEDIDOS.includes(rol);
  const uid = perfil?.id;

  const q = useMemo(() => (uid ? queryPedidos({ id: uid, rol }) : null), [uid, rol]);
  const { docs, cargando, error } = useQueryTiempoReal(q);

  // Backoffice trabaja la cola de "Generados"; el asesor ve todo lo suyo.
  const [vista, setVista] = useState(esGestion ? ESTADOS_PEDIDO.GENERADO : TODOS);
  const [texto, setTexto] = useState('');
  const textoDiferido = useDeferredValue(texto);

  const ordenados = useMemo(() => [...docs].sort((a, b) => marcaTiempo(b) - marcaTiempo(a)), [docs]);

  const conteos = useMemo(() => {
    const c = { [TODOS]: ordenados.length };
    for (const e of Object.values(ESTADOS_PEDIDO)) c[e] = 0;
    for (const p of ordenados) c[p.estado] = (c[p.estado] || 0) + 1;
    return c;
  }, [ordenados]);

  const visibles = useMemo(() => {
    const terminos = normalizarTexto(textoDiferido).split(' ').filter(Boolean);
    return ordenados.filter((p) => {
      if (vista !== TODOS && p.estado !== vista) return false;
      if (!terminos.length) return true;
      const pajar = normalizarTexto(
        [p.numero, p.cliente?.nombre, p.cliente?.identificacion, p.cliente?.contacto, p.vendedorNombre].join(' '),
      );
      return terminos.every((t) => pajar.includes(t));
    });
  }, [ordenados, vista, textoDiferido]);

  const pestanas = [
    { key: TODOS, label: 'Todos' },
    ...Object.values(ESTADOS_PEDIDO).map((e) => ({ key: e, label: `${ESTADO_PEDIDO_LABEL[e]}s` })),
  ];

  return (
    <>
      <div className="vol-cabecera">
        <div>
          <h1>Pedidos por volumen</h1>
          <p>{esGestion ? 'Todos los pedidos generados en el módulo.' : 'Tus pedidos generados en el módulo.'}</p>
        </div>
        <Link className="btn btn-primario" to="/volumen">
          {ICONO.mas}
          Nuevo pedido
        </Link>
      </div>

      <div className="panel">
        <div className="bandeja-tabs" role="tablist" aria-label="Estados de los pedidos">
          {pestanas.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={vista === t.key}
              className={`bandeja-tab${vista === t.key ? ' activa' : ''}`}
              onClick={() => setVista(t.key)}
            >
              {t.label}
              <span className="bandeja-tab-conteo">{conteos[t.key] ?? 0}</span>
            </button>
          ))}
        </div>

        <div className="vol-filtros">
          <input
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Buscar por número, cliente, cédula o asesor…"
            aria-label="Buscar pedidos"
          />
        </div>

        {error && <CajaError>No se pudieron cargar los pedidos. Revisá tu conexión y recargá la página.</CajaError>}
        {cargando && !error && <Cargando texto="Cargando pedidos…" />}

        {!cargando && !error && visibles.length === 0 && (
          <div className="vacio">
            <span className="vacio-icono" aria-hidden="true">
              {ICONO.pedidos}
            </span>
            <strong>{ordenados.length === 0 ? 'Todavía no hay pedidos' : 'No hay pedidos con ese filtro'}</strong>
            {ordenados.length === 0 && <span>Los pedidos que generes desde el carrito aparecen aquí.</span>}
          </div>
        )}

        {!cargando && !error && visibles.length > 0 && (
          <div className="vol-tabla-wrap">
            <table className="vol-tabla">
              <thead>
                <tr>
                  <th>Número</th>
                  <th>Fecha</th>
                  <th>Cliente</th>
                  {esGestion && <th>Asesor</th>}
                  <th className="num">Líneas</th>
                  <th className="num">Total</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((p) => (
                  <tr key={p.id} className="vol-fila-link" onClick={() => navigate(`/volumen/pedidos/${p.id}`)}>
                    <td className="vol-numero">
                      <Link to={`/volumen/pedidos/${p.id}`} onClick={(e) => e.stopPropagation()}>
                        {p.numero}
                      </Link>
                    </td>
                    <td>{formatoFechaHora(p.createdAt)}</td>
                    <td className="vol-col-desc">
                      <span className="vol-linea-desc">{p.cliente?.nombre || '—'}</span>
                      {p.cliente?.identificacion && <span className="vol-linea-cod">{p.cliente.identificacion}</span>}
                    </td>
                    {esGestion && <td>{p.vendedorNombre || '—'}</td>}
                    <td className="num">{p.lineas?.length ?? 0}</td>
                    <td className="num">
                      <strong>{formatoColones(p.totales?.total)}</strong>
                    </td>
                    <td>
                      <EstadoPedido estado={p.estado} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {esGestion && docs.length >= LIMITE_GESTION && (
          <p className="vol-ayuda">Se muestran los {LIMITE_GESTION} pedidos más recientes.</p>
        )}
      </div>
    </>
  );
}
