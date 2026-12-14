// ============================================================
// Carrito → Pedido (módulo de volumen)
// ------------------------------------------------------------
// - Líneas agrupadas por familia. En familias MIX se muestra el total de la
//   familia, la escala alcanzada y cuánto falta para la siguiente.
// - La cantidad se escribe (solo enteros). Si algo no es válido, la línea lo
//   dice y el pedido NO se puede generar: nada se corrige en silencio.
// - Generar: confirmación → transacción (lista vigente + número PV-… + pedido
//   + historial) → PDF.
// ============================================================
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useVolumen } from './ContextoVolumen.jsx';
import { interpretarCantidad, lineasParaPedido, totalesParaPedido } from './precios.js';
import { crearPedido, ErrorListaCambiada } from './servicios.js';
import { generarPDFPedido } from './pdfPedido.js';
import { cantidadConUnidad, formatoColones, formatoEntero } from './formato.js';
import { CONDICION_VOLUMEN, ESTADOS_PEDIDO, ROLES_ADMIN_LISTA } from './dominio.js';
import { CajaError, Cargando, SinLista } from './componentes.jsx';
import { ICONO } from './iconos.jsx';

function FilaCarrito({ linea, onCantidad, onQuitar }) {
  const l = linea;
  return (
    <tr className={l.valida ? '' : 'vol-fila-error'}>
      <td className="vol-col-desc">
        <span className="vol-linea-desc">{l.descripcion || l.productoId}</span>
        <span className="vol-linea-cod">{l.codigo}</span>
        {!l.valida && <span className="vol-linea-error">{l.error}</span>}
        {l.valida && l.siguiente && !l.mix && (
          <span className="vol-pista">
            Con {cantidadConUnidad(l.siguiente.faltan, l.unidad)} más ({formatoEntero(l.siguiente.min)}) baja a{' '}
            {formatoColones(l.siguiente.precio)} c/u.
          </span>
        )}
        {l.valida && l.siguiente && l.mix && (
          <span className="vol-pista">
            En la escala {formatoEntero(l.siguiente.min)} de la familia: {formatoColones(l.siguiente.precio)} c/u.
          </span>
        )}
      </td>
      <td>
        <input
          className="vol-cant"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={l.textoCantidad}
          onChange={(e) => onCantidad(l.productoId, e.target.value)}
          onBlur={(e) => {
            // Solo formato ("025" → "25"); un valor inválido se deja tal cual, con su error.
            const q = interpretarCantidad(e.target.value);
            if (q.ok && String(q.cantidad) !== e.target.value) onCantidad(l.productoId, String(q.cantidad));
          }}
          aria-label={`Cantidad de ${l.descripcion} (${l.unidad})`}
          aria-invalid={l.valida ? 'false' : 'true'}
        />
        <span className="vol-linea-cod">{l.unidad}</span>
      </td>
      <td className="vol-escala-txt">
        {l.valida ? (
          <>
            {formatoEntero(l.escalaMin)}+
            {l.mix && <small>por total mix {formatoEntero(l.cantidadEscala)}</small>}
          </>
        ) : (
          '—'
        )}
      </td>
      <td className="num">{l.valida ? formatoColones(l.precioUnitario) : '—'}</td>
      <td className="num">{l.valida ? formatoColones(l.subtotal) : '—'}</td>
      <td className="num">{l.valida ? formatoColones(l.iva) : '—'}</td>
      <td className="num">
        <strong>{l.valida ? formatoColones(l.total) : '—'}</strong>
      </td>
      <td>
        <button type="button" className="vol-quitar" onClick={() => onQuitar(l.productoId)} aria-label={`Quitar ${l.descripcion}`} title="Quitar del carrito">
          {ICONO.basura}
        </button>
      </td>
    </tr>
  );
}

export default function PaginaCarrito() {
  const { perfil, rol } = useAuth();
  const { cargandoLista, hayLista, lista, errorLista, items, cliente, calculo, cambiarCantidad, quitar, vaciar, cambiarCliente } = useVolumen();
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [resultado, setResultado] = useState(null); // { id, numero, pdfOk, pedido }
  const [confirmarVaciar, setConfirmarVaciar] = useState(false);

  async function generar() {
    setAviso('');
    setEnviando(true);
    try {
      const lineas = lineasParaPedido(calculo);
      const totales = totalesParaPedido(calculo);
      const { id, numero } = await crearPedido({ usuario: perfil, cliente, lineas, totales, lista });
      // PDF con EXACTAMENTE lo que se guardó.
      const pedido = {
        numero,
        estado: ESTADOS_PEDIDO.GENERADO,
        vendedorNombre: perfil.nombre || perfil.email || '',
        vendedorEmail: perfil.email || '',
        vendedorWhatsapp: perfil.whatsapp || '',
        cliente: { ...cliente },
        lineas,
        totales,
        lista: { id: lista.id, version: lista.version, titulo: lista.titulo, fechaLista: lista.fechaLista, notas: lista.notas || [] },
        createdAt: new Date(),
      };
      let pdfOk = true;
      try {
        await generarPDFPedido(pedido);
      } catch (e) {
        console.error('Error generando el PDF del pedido:', e);
        pdfOk = false;
      }
      setResultado({ id, numero, pdfOk, pedido });
      vaciar();
    } catch (e) {
      console.error('Error generando el pedido por volumen:', e);
      setAviso(e instanceof ErrorListaCambiada ? e.message : `No se pudo generar el pedido: ${e.message || e}`);
    } finally {
      setEnviando(false);
      setConfirmando(false);
    }
  }

  if (resultado) {
    return (
      <div className="panel vol-exito" role="status">
        <span className="exito-icono" aria-hidden="true">
          {ICONO.check}
        </span>
        <h2>Pedido generado</h2>
        <p className="vol-exito-numero">{resultado.numero}</p>
        <p className="texto-suave">
          Quedó guardado en estado <strong>Generado</strong>.
          {resultado.pdfOk ? ' El PDF se descargó.' : ' El PDF no se pudo generar: descargalo desde el detalle del pedido.'}
        </p>
        <div className="vol-exito-acciones">
          <Link className="btn btn-primario" to={`/volumen/pedidos/${resultado.id}`}>
            Ver pedido
          </Link>
          <button type="button" className="btn btn-ghost" onClick={() => generarPDFPedido(resultado.pedido).catch(() => {})}>
            {ICONO.pdf}
            Descargar PDF
          </button>
          <Link className="btn btn-ghost" to="/volumen">
            {ICONO.mas}
            Nuevo pedido
          </Link>
        </div>
      </div>
    );
  }

  if (cargandoLista) return <Cargando texto="Cargando lista de precios…" />;
  if (errorLista) return <CajaError>{errorLista}</CajaError>;
  if (!hayLista || !lista) return <SinLista esAdmin={ROLES_ADMIN_LISTA.includes(rol)} />;

  if (items.length === 0) {
    return (
      <div className="panel vacio">
        <h2>El carrito está vacío</h2>
        <p>Buscá productos y agregalos para armar el pedido.</p>
        <Link className="btn btn-primario" to="/volumen">
          {ICONO.lupa}
          Buscar productos
        </Link>
      </div>
    );
  }

  const nombreOk = cliente.nombre.trim().length > 0;
  const puedeGenerar = Boolean(calculo?.valido) && nombreOk && !enviando;
  const notas = lista.notas || [];

  return (
    <>
      <div className="vol-cabecera">
        <div>
          <h1>Carrito</h1>
          <p>
            Revisá cantidades y escalas. Precios en colones, sin IVA por unidad de venta.
          </p>
        </div>
        <div>
          {confirmarVaciar ? (
            <span className="vol-acciones-fila" style={{ marginTop: 0 }}>
              <span className="texto-suave">¿Vaciar el carrito?</span>
              <button type="button" className="btn btn-peligro btn-chico" onClick={() => { vaciar(); setConfirmarVaciar(false); }}>
                Sí, vaciar
              </button>
              <button type="button" className="btn btn-ghost btn-chico" onClick={() => setConfirmarVaciar(false)}>
                No
              </button>
            </span>
          ) : (
            <button type="button" className="btn btn-ghost btn-chico" onClick={() => setConfirmarVaciar(true)}>
              {ICONO.basura}
              Vaciar carrito
            </button>
          )}
        </div>
      </div>

      <div className="vol-carrito">
        <div className="vol-grupos">
          {calculo.grupos.map((g) => (
            <section key={g.familiaId || `g${g.indices[0]}`} className="panel vol-grupo" aria-label={g.familiaNombre || 'Productos'}>
              <header className="vol-grupo-cab">
                <h2>
                  {g.familiaNombre || 'Productos que ya no están en la lista'}
                  {g.mix && <span className="vol-chip vol-chip--mix">Mix</span>}
                </h2>
                {g.mix && (
                  <span className="vol-grupo-mix">
                    Total de la familia: <strong>{cantidadConUnidad(g.totalMix, g.unidad)}</strong>
                    {g.escalaAlcanzada != null
                      ? ` → escala ${formatoEntero(g.escalaAlcanzada)}+`
                      : ` (mínimo ${formatoEntero(g.minimo)})`}
                    {g.siguiente ? ` · faltan ${formatoEntero(g.siguiente.faltan)} para la escala ${formatoEntero(g.siguiente.min)}` : ''}
                  </span>
                )}
              </header>
              <div className="vol-tabla-wrap">
                <table className="vol-tabla">
                  <thead>
                    <tr>
                      <th>Producto</th>
                      <th>Cantidad</th>
                      <th>Escala</th>
                      <th className="num">Precio unit.</th>
                      <th className="num">Subtotal</th>
                      <th className="num">IVA</th>
                      <th className="num">Total</th>
                      <th>
                        <span className="sr-only">Quitar</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.indices.map((i) => (
                      <FilaCarrito key={calculo.lineas[i].productoId} linea={calculo.lineas[i]} onCantidad={cambiarCantidad} onQuitar={quitar} />
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
          <Link className="btn btn-ghost" to="/volumen" style={{ alignSelf: 'flex-start' }}>
            {ICONO.mas}
            Agregar más productos
          </Link>
        </div>

        <aside className="vol-lateral">
          <section className="panel">
            <h2 className="seccion-titulo">Cliente</h2>
            <div className="vol-campos">
              <label className="campo">
                <span>Nombre o razón social *</span>
                <input type="text" value={cliente.nombre} onChange={(e) => cambiarCliente('nombre', e.target.value)} autoComplete="off" />
              </label>
              <label className="campo">
                <span>Cédula / identificación</span>
                <input type="text" value={cliente.identificacion} onChange={(e) => cambiarCliente('identificacion', e.target.value)} autoComplete="off" />
              </label>
              <label className="campo">
                <span>Contacto</span>
                <input type="text" value={cliente.contacto} onChange={(e) => cambiarCliente('contacto', e.target.value)} placeholder="Teléfono, correo o persona" autoComplete="off" />
              </label>
              <label className="campo">
                <span>Observaciones</span>
                <textarea rows={2} value={cliente.observaciones} onChange={(e) => cambiarCliente('observaciones', e.target.value)} placeholder="Entrega, dirección, etc." />
              </label>
            </div>
          </section>

          <section className="panel" aria-label="Totales del pedido">
            <h2 className="seccion-titulo">Totales</h2>
            <dl className="vol-totales">
              <div>
                <dt>Subtotal (sin IVA)</dt>
                <dd>{formatoColones(calculo.totales.subtotal)}</dd>
              </div>
              <div>
                <dt>IVA</dt>
                <dd>{formatoColones(calculo.totales.iva)}</dd>
              </div>
              <div className="vol-total-final">
                <dt>Total</dt>
                <dd>{formatoColones(calculo.totales.total)}</dd>
              </div>
            </dl>
            <ul className="vol-condiciones" style={{ marginTop: 'var(--e-4)' }}>
              <li>{CONDICION_VOLUMEN}</li>
              {notas.map((n) => (
                <li key={n}>{n.charAt(0).toUpperCase() + n.slice(1)}.</li>
              ))}
            </ul>

            {(calculo.errores.length > 0 || !nombreOk || aviso) && (
              <div style={{ marginTop: 'var(--e-4)', display: 'flex', flexDirection: 'column', gap: 'var(--e-2)' }}>
                {aviso && <CajaError>{aviso}</CajaError>}
                {calculo.errores.length > 0 && (
                  <ul className="vol-errores">
                    {calculo.errores.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                )}
                {!nombreOk && <p className="vol-ayuda">Falta el nombre del cliente.</p>}
              </div>
            )}

            <button type="button" className="btn btn-primario btn-block" style={{ marginTop: 'var(--e-4)' }} disabled={!puedeGenerar} onClick={() => setConfirmando(true)}>
              Generar pedido
            </button>
            <p className="vol-ayuda" style={{ textAlign: 'center' }}>
              Se guarda con número PV-… y se descarga el PDF.
            </p>
          </section>
        </aside>
      </div>

      {confirmando && (
        <div className="modal-overlay" role="presentation" onClick={() => !enviando && setConfirmando(false)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vol-confirmar-titulo"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === 'Escape' && !enviando && setConfirmando(false)}
          >
            <h2 id="vol-confirmar-titulo">Confirmar pedido</h2>
            <p>
              Cliente: <strong>{cliente.nombre.trim()}</strong>
              <br />
              {calculo.totales.lineas} línea{calculo.totales.lineas === 1 ? '' : 's'} · Total con IVA{' '}
              <strong>{formatoColones(calculo.totales.total)}</strong>
            </p>
            <p className="texto-suave">Lista de precios: {lista.fechaLista || 'vigente'} (versión {lista.version}).</p>
            <div className="modal-acciones">
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmando(false)} disabled={enviando}>
                Cancelar
              </button>
              <button type="button" className="btn btn-primario" onClick={generar} disabled={enviando} autoFocus>
                {enviando ? 'Generando…' : 'Generar pedido'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
