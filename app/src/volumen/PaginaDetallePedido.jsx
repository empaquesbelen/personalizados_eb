// ============================================================
// Detalle de un pedido por volumen: datos, líneas (agrupadas por familia),
// totales, historial y acciones de estado.
// ------------------------------------------------------------
// El pedido es una FOTO: muestra los precios con los que se generó (no se
// recalcula con la lista de hoy). Las acciones se ofrecen según el rol (UX);
// la autorización real la imponen las Security Rules.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { onSnapshot } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext.jsx';
import { useQueryTiempoReal } from '../hooks/useQueryTiempoReal.js';
import { ROL_LABEL } from '../constants/dominio.js';
import { refPedido, queryHistorialPedido, transicionarPedido } from './servicios.js';
import { generarPDFPedido } from './pdfPedido.js';
import { cantidadConUnidad, formatoColones, formatoEntero, formatoFecha, formatoFechaHora, aFecha } from './formato.js';
import { accionesPedido, CONDICION_VOLUMEN, DIAS_VIGENCIA_PEDIDO, ESTADO_PEDIDO_LABEL } from './dominio.js';
import { CajaError, Cargando, EstadoPedido } from './componentes.jsx';
import { ICONO } from './iconos.jsx';

/** Agrupa las líneas por familia conservando el orden en que aparecen. */
function agruparLineas(lineas) {
  const grupos = [];
  const porFamilia = new Map();
  (lineas || []).forEach((l, i) => {
    const clave = l.familiaId || `sin-familia-${i}`;
    if (!porFamilia.has(clave)) {
      const g = { clave, familiaNombre: l.familiaNombre, unidad: l.unidad, mix: l.mix === true, lineas: [] };
      porFamilia.set(clave, g);
      grupos.push(g);
    }
    porFamilia.get(clave).lineas.push(l);
  });
  return grupos;
}

function ModalAccion({ accion, enviando, error, onConfirmar, onCancelar }) {
  const [nota, setNota] = useState('');
  const falta = accion.requiereNota && !nota.trim();
  return (
    <div className="modal-overlay" role="presentation" onClick={() => !enviando && onCancelar()}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="vol-accion-titulo"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && !enviando && onCancelar()}
      >
        <h2 id="vol-accion-titulo">{accion.accion}</h2>
        <p className="texto-suave">
          El pedido pasa a <strong>{ESTADO_PEDIDO_LABEL[accion.a]}</strong>. El cambio queda en el historial con tu
          usuario y la hora.
        </p>
        <label className="campo">
          <span>{accion.requiereNota ? 'Motivo *' : 'Nota (opcional)'}</span>
          <textarea rows={3} value={nota} onChange={(e) => setNota(e.target.value)} autoFocus />
        </label>
        {error && <CajaError>{error}</CajaError>}
        <div className="modal-acciones">
          <button type="button" className="btn btn-ghost" onClick={onCancelar} disabled={enviando}>
            Cancelar
          </button>
          <button
            type="button"
            className={`btn ${accion.tono === 'peligro' ? 'btn-peligro' : 'btn-exito'}`}
            onClick={() => onConfirmar(nota)}
            disabled={enviando || falta}
          >
            {enviando ? 'Guardando…' : accion.accion}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PaginaDetallePedido() {
  const { id } = useParams();
  const { perfil } = useAuth();
  // Lectura asociada al id: al navegar a otro pedido, lo anterior no se muestra.
  const [lectura, setLectura] = useState({ id: null, pedido: undefined, error: '' });
  const [accion, setAccion] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [errorAccion, setErrorAccion] = useState('');
  const [errorPdf, setErrorPdf] = useState('');

  useEffect(
    () =>
      onSnapshot(
        refPedido(id),
        (snap) => setLectura({ id, pedido: snap.exists() ? { id: snap.id, ...snap.data() } : null, error: '' }),
        (e) => {
          console.error('Error leyendo el pedido por volumen:', e);
          setLectura({
            id,
            pedido: undefined,
            error:
              e?.code === 'permission-denied'
                ? 'No tenés acceso a este pedido.'
                : 'No se pudo cargar el pedido. Revisá tu conexión y recargá la página.',
          });
        },
      ),
    [id],
  );
  const pedido = lectura.id === id ? lectura.pedido : undefined; // undefined = cargando; null = no existe
  const errorCarga = lectura.id === id ? lectura.error : '';

  const qHistorial = useMemo(() => queryHistorialPedido(id), [id]);
  const { docs: historial, cargando: cargandoHistorial } = useQueryTiempoReal(qHistorial);

  const grupos = useMemo(() => agruparLineas(pedido?.lineas), [pedido]);

  async function confirmarAccion(nota) {
    setEnviando(true);
    setErrorAccion('');
    try {
      await transicionarPedido({ pedidoId: id, estadoNuevo: accion.a, usuario: perfil, nota });
      setAccion(null);
    } catch (e) {
      console.error('Error cambiando el estado del pedido por volumen:', e);
      setErrorAccion(
        e?.code === 'permission-denied' ? 'No tenés permiso para hacer este cambio.' : e.message || 'No se pudo guardar el cambio.',
      );
    } finally {
      setEnviando(false);
    }
  }

  async function descargarPdf() {
    setErrorPdf('');
    try {
      await generarPDFPedido(pedido);
    } catch (e) {
      console.error('Error generando el PDF del pedido por volumen:', e);
      setErrorPdf('No se pudo generar el PDF.');
    }
  }

  if (errorCarga) {
    return (
      <div className="vol-detalle">
        <CajaError>{errorCarga}</CajaError>
        <Link className="btn btn-ghost" to="/volumen/pedidos" style={{ alignSelf: 'flex-start' }}>
          {ICONO.volver}
          Volver a pedidos
        </Link>
      </div>
    );
  }
  if (pedido === undefined) return <Cargando texto="Cargando pedido…" />;
  if (pedido === null) {
    return (
      <div className="panel vacio">
        <strong>El pedido no existe</strong>
        <Link className="btn btn-ghost" to="/volumen/pedidos">
          {ICONO.volver}
          Volver a pedidos
        </Link>
      </div>
    );
  }

  const acciones = accionesPedido(pedido, perfil);
  const creado = aFecha(pedido.createdAt);
  const vence = creado ? new Date(creado.getTime() + DIAS_VIGENCIA_PEDIDO * 24 * 60 * 60 * 1000) : null;
  const notas = pedido.lista?.notas || [];

  return (
    <div className="vol-detalle">
      <div className="vol-cabecera" style={{ marginBottom: 0 }}>
        <div>
          <Link to="/volumen/pedidos" className="texto-suave">
            ← Pedidos
          </Link>
          <h1>
            <span className="vol-numero">{pedido.numero}</span> <EstadoPedido estado={pedido.estado} />
          </h1>
          <p>
            {pedido.cliente?.nombre || '—'} · {formatoColones(pedido.totales?.total)} con IVA
          </p>
        </div>
        <div className="vol-detalle-acciones">
          <button type="button" className="btn btn-ghost" onClick={descargarPdf}>
            {ICONO.pdf}
            Descargar PDF
          </button>
          {acciones.map((a) => (
            <button
              key={a.a}
              type="button"
              className={`btn ${a.tono === 'peligro' ? 'btn-peligro' : 'btn-exito'}`}
              onClick={() => {
                setErrorAccion('');
                setAccion(a);
              }}
            >
              {a.accion}
            </button>
          ))}
        </div>
      </div>
      {errorPdf && <CajaError>{errorPdf}</CajaError>}

      <section className="panel" aria-label="Datos del pedido">
        <dl className="detalle-datos">
          <div className="dato">
            <dt className="dato-etq">Fecha</dt>
            <dd className="dato-val">{formatoFechaHora(pedido.createdAt)}</dd>
          </div>
          <div className="dato">
            <dt className="dato-etq">Vigente hasta</dt>
            <dd className="dato-val">{vence ? formatoFecha(vence) : '—'}</dd>
          </div>
          <div className="dato">
            <dt className="dato-etq">Cliente</dt>
            <dd className="dato-val">{pedido.cliente?.nombre || '—'}</dd>
          </div>
          <div className="dato">
            <dt className="dato-etq">Identificación</dt>
            <dd className="dato-val">{pedido.cliente?.identificacion || '—'}</dd>
          </div>
          <div className="dato">
            <dt className="dato-etq">Contacto</dt>
            <dd className="dato-val">{pedido.cliente?.contacto || '—'}</dd>
          </div>
          <div className="dato">
            <dt className="dato-etq">Asesor comercial</dt>
            <dd className="dato-val">{pedido.vendedorNombre || '—'}</dd>
          </div>
          <div className="dato">
            <dt className="dato-etq">Lista de precios</dt>
            <dd className="dato-val">
              {pedido.lista?.fechaLista || 'sin fecha'} · versión {pedido.lista?.version ?? '—'}
            </dd>
          </div>
        </dl>
        {pedido.cliente?.observaciones && (
          <p className="timeline-nota" style={{ marginTop: 'var(--e-4)' }}>
            {pedido.cliente.observaciones}
          </p>
        )}
      </section>

      {grupos.map((g) => {
        const totalFamilia = g.lineas.reduce((s, l) => s + (Number(l.cantidad) || 0), 0);
        return (
          <section key={g.clave} className="panel vol-grupo" aria-label={g.familiaNombre || 'Productos'}>
            <header className="vol-grupo-cab">
              <h2>
                {g.familiaNombre || 'Productos'}
                {g.mix && <span className="vol-chip vol-chip--mix">Mix</span>}
              </h2>
              {g.mix && (
                <span className="vol-grupo-mix">
                  Total de la familia: <strong>{cantidadConUnidad(totalFamilia, g.unidad)}</strong>
                </span>
              )}
            </header>
            <div className="vol-tabla-wrap">
              <table className="vol-tabla">
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th className="num">Cantidad</th>
                    <th>Escala</th>
                    <th className="num">Precio unit.</th>
                    <th className="num">Subtotal</th>
                    <th className="num">IVA</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {g.lineas.map((l) => (
                    <tr key={l.productoId}>
                      <td className="vol-col-desc">
                        <span className="vol-linea-desc">{l.descripcion}</span>
                        <span className="vol-linea-cod">{l.codigo}</span>
                      </td>
                      <td className="num">{cantidadConUnidad(l.cantidad, l.unidad)}</td>
                      <td className="vol-escala-txt">
                        {formatoEntero(l.escalaMin)}+
                        {l.mix && <small>por total mix {formatoEntero(l.cantidadEscala)}</small>}
                      </td>
                      <td className="num">{formatoColones(l.precioUnitario)}</td>
                      <td className="num">{formatoColones(l.subtotal)}</td>
                      <td className="num">
                        {formatoColones(l.iva)}
                        <small className="vol-linea-cod">{l.ivaPct} %</small>
                      </td>
                      <td className="num">
                        <strong>{formatoColones(l.total)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      <div className="vol-carrito">
        <section className="panel" aria-label="Historial del pedido">
          <h2 className="seccion-titulo">Historial</h2>
          {cargandoHistorial ? (
            <span className="cargando-inline">
              <span className="spinner" aria-hidden="true" />
              Cargando historial…
            </span>
          ) : (
            <ol className="timeline">
              {historial.map((ev) => (
                <li className="timeline-evento" key={ev.id}>
                  <span className={`timeline-punto vol-tl--${ev.estadoNuevo}`} aria-hidden="true" />
                  <div className="timeline-cuerpo">
                    <div className="timeline-transicion">
                      {ev.estadoAnterior ? (
                        <>
                          <EstadoPedido estado={ev.estadoAnterior} />
                          <span aria-hidden="true">→</span>
                          <EstadoPedido estado={ev.estadoNuevo} />
                        </>
                      ) : (
                        <>
                          <span>Pedido creado</span>
                          <EstadoPedido estado={ev.estadoNuevo} />
                        </>
                      )}
                    </div>
                    <div className="timeline-meta">
                      {ev.rol ? <span className={`badge rol-${ev.rol}`}>{ROL_LABEL[ev.rol] || ev.rol}</span> : null}
                      <span>{ev.usuarioId === perfil?.id ? 'vos' : ev.usuarioNombre || '—'}</span>
                      <span className="timeline-fecha">{formatoFechaHora(ev.timestamp)}</span>
                    </div>
                    {ev.nota ? <p className="timeline-nota">{ev.nota}</p> : null}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <aside className="vol-lateral">
          <section className="panel" aria-label="Totales del pedido">
            <h2 className="seccion-titulo">Totales</h2>
            <dl className="vol-totales">
              <div>
                <dt>Subtotal (sin IVA)</dt>
                <dd>{formatoColones(pedido.totales?.subtotal)}</dd>
              </div>
              <div>
                <dt>IVA</dt>
                <dd>{formatoColones(pedido.totales?.iva)}</dd>
              </div>
              <div className="vol-total-final">
                <dt>Total</dt>
                <dd>{formatoColones(pedido.totales?.total)}</dd>
              </div>
            </dl>
            <ul className="vol-condiciones" style={{ marginTop: 'var(--e-4)' }}>
              <li>{CONDICION_VOLUMEN}</li>
              {notas.map((n) => (
                <li key={n}>{n.charAt(0).toUpperCase() + n.slice(1)}.</li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      {accion && (
        <ModalAccion
          accion={accion}
          enviando={enviando}
          error={errorAccion}
          onConfirmar={confirmarAccion}
          onCancelar={() => setAccion(null)}
        />
      )}
    </div>
  );
}
