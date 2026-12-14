// ============================================================
// Cotizar por volumen: barra de búsqueda → agregar al carrito.
// ------------------------------------------------------------
// La cantidad se escribe (solo enteros). Para productos SIN mix debe alcanzar
// su mínimo; en familias MIX cada producto puede ir por debajo del mínimo
// porque cuenta el total de la familia (se valida en el carrito).
// ============================================================
import { useDeferredValue, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useVolumen } from './ContextoVolumen.jsx';
import { buscarProductos } from './busqueda.js';
import { interpretarCantidad, minimoDeEscalas } from './precios.js';
import { cantidadConUnidad, formatoColones } from './formato.js';
import { ROLES_ADMIN_LISTA } from './dominio.js';
import { CajaError, Cargando, EscalasProducto, SinLista } from './componentes.jsx';
import { ICONO } from './iconos.jsx';

const LIMITE = 60;

function TarjetaProducto({ producto, familia, enCarrito, lineaCalculada, onAgregar }) {
  const minimo = minimoDeEscalas(producto.escalas);
  const [texto, setTexto] = useState(String(minimo ?? ''));
  const [error, setError] = useState('');

  function agregar() {
    const q = interpretarCantidad(texto);
    if (!q.ok) {
      setError(q.error);
      return;
    }
    if (!familia.mix && q.cantidad < minimo) {
      setError(`El mínimo es ${cantidadConUnidad(minimo, familia.unidad)}.`);
      return;
    }
    setError('');
    onAgregar(producto.id, String(q.cantidad));
  }

  return (
    <article className={`vol-producto${enCarrito != null ? ' vol-producto--en-carrito' : ''}`}>
      <div className="vol-producto-info">
        <span className="vol-producto-cod">{producto.codigo}</span>
        <h3 className="vol-producto-desc">{producto.descripcion}</h3>
        <div className="vol-producto-chips">
          <span className="vol-chip vol-chip--familia">{familia.nombre}</span>
          {familia.mix && (
            <span className="vol-chip vol-chip--mix" title="El volumen se suma con los demás productos de esta familia que estén en el carrito">
              Mix
            </span>
          )}
          {Number(producto.ivaPct) !== 13 && <span className="vol-chip">IVA {producto.ivaPct} %</span>}
        </div>
        <EscalasProducto escalas={producto.escalas} unidad={familia.unidad} activa={lineaCalculada?.valida ? lineaCalculada.escalaMin : null} />
      </div>

      <div className="vol-agregar">
        {enCarrito != null ? (
          <>
            <span className="vol-en-carrito">
              {ICONO.check}
              En el carrito: {cantidadConUnidad(enCarrito, familia.unidad)}
            </span>
            {lineaCalculada?.valida && (
              <small>
                {formatoColones(lineaCalculada.precioUnitario)} c/u · total {formatoColones(lineaCalculada.total)}
              </small>
            )}
            <Link className="btn btn-ghost btn-chico" to="/volumen/carrito">
              Cambiar en el carrito
            </Link>
          </>
        ) : (
          <>
            <div className="vol-agregar-fila">
              <input
                className="vol-cant"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={texto}
                onChange={(e) => {
                  setTexto(e.target.value);
                  setError('');
                }}
                onKeyDown={(e) => e.key === 'Enter' && agregar()}
                aria-label={`Cantidad de ${producto.descripcion} (${familia.unidad})`}
                aria-invalid={error ? 'true' : 'false'}
              />
              <button type="button" className="btn btn-primario btn-chico" onClick={agregar}>
                {ICONO.mas}
                Agregar
              </button>
            </div>
            {error ? (
              <small className="vol-linea-error" role="alert">
                {error}
              </small>
            ) : (
              <small>
                {familia.mix
                  ? `Mix: mínimo ${cantidadConUnidad(minimo, familia.unidad)} sumando la familia`
                  : `Mínimo ${cantidadConUnidad(minimo, familia.unidad)}`}
              </small>
            )}
          </>
        )}
      </div>
    </article>
  );
}

export default function PaginaCotizar() {
  const { rol } = useAuth();
  const { cargandoLista, hayLista, lista, errorLista, items, calculo, agregar } = useVolumen();
  const navigate = useNavigate();
  const [consulta, setConsulta] = useState('');
  const [familiaId, setFamiliaId] = useState('');
  const consultaDiferida = useDeferredValue(consulta);

  const busqueda = useMemo(
    () => (lista ? buscarProductos(lista, consultaDiferida, { familiaId, limite: LIMITE }) : { total: 0, resultados: [] }),
    [lista, consultaDiferida, familiaId],
  );
  const enCarrito = useMemo(() => new Map(items.map((it) => [it.productoId, it.cantidad])), [items]);
  const lineaPorProducto = useMemo(
    () => new Map((calculo?.lineas || []).map((l) => [l.productoId, l])),
    [calculo],
  );
  const familiasConProductos = useMemo(() => {
    if (!lista) return [];
    const activos = new Set(lista.productos.filter((p) => p.activo !== false).map((p) => p.familiaId));
    return lista.familias.filter((f) => activos.has(f.id));
  }, [lista]);

  if (cargandoLista) return <Cargando texto="Cargando lista de precios…" />;
  if (errorLista) return <CajaError>{errorLista}</CajaError>;
  if (!hayLista || !lista) return <SinLista esAdmin={ROLES_ADMIN_LISTA.includes(rol)} />;

  const lineasInvalidas = (calculo?.lineas || []).filter((l) => !l.valida).length;

  return (
    <>
      <div className="vol-cabecera">
        <div>
          <h1>Cotizar por volumen</h1>
          <p>Buscá el producto, escribí la cantidad y agregalo al carrito. Los precios bajan por escala.</p>
        </div>
      </div>

      <div className="vol-cotizar">
        <section aria-label="Búsqueda de productos">
          <div className="vol-busqueda">
            <div className="vol-busqueda-input">
              {ICONO.lupa}
              <input
                type="search"
                value={consulta}
                onChange={(e) => setConsulta(e.target.value)}
                placeholder="Buscar por producto o código (ej: vaso 12 cartón, DCP0104)"
                aria-label="Buscar productos"
                autoComplete="off"
                autoFocus
              />
            </div>
            <select value={familiaId} onChange={(e) => setFamiliaId(e.target.value)} aria-label="Filtrar por familia">
              <option value="">Todas las familias</option>
              {familiasConProductos.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nombre}
                  {f.mix ? ' (mix)' : ''}
                </option>
              ))}
            </select>
          </div>
          <p className="vol-conteo" aria-live="polite">
            {busqueda.total === 0
              ? 'Sin coincidencias.'
              : busqueda.total > LIMITE
                ? `Mostrando ${LIMITE} de ${busqueda.total} productos: afiná la búsqueda.`
                : `${busqueda.total} producto${busqueda.total === 1 ? '' : 's'}.`}
          </p>
          <div className="vol-resultados">
            {busqueda.resultados.map(({ producto, familia }) => (
              <TarjetaProducto
                key={producto.id}
                producto={producto}
                familia={familia}
                enCarrito={enCarrito.has(producto.id) ? enCarrito.get(producto.id) : null}
                lineaCalculada={lineaPorProducto.get(producto.id)}
                onAgregar={agregar}
              />
            ))}
          </div>
        </section>

        <aside className="panel vol-resumen" aria-label="Resumen del carrito">
          <h2>Carrito</h2>
          {items.length === 0 ? (
            <p className="texto-suave">Todavía no agregaste productos.</p>
          ) : (
            <>
              <ul className="vol-resumen-lista">
                {(calculo?.lineas || []).map((l) => (
                  <li key={l.productoId}>
                    <span title={l.descripcion}>
                      {l.textoCantidad} × {l.descripcion || l.productoId}
                    </span>
                    <span>{l.valida ? formatoColones(l.total) : 'Revisar'}</span>
                  </li>
                ))}
              </ul>
              <div className="vol-resumen-total">
                <span>Total con IVA</span>
                <strong>{formatoColones(calculo?.totales.total || 0)}</strong>
              </div>
              {lineasInvalidas > 0 && (
                <p className="vol-linea-error">
                  {lineasInvalidas} línea{lineasInvalidas === 1 ? '' : 's'} para revisar en el carrito.
                </p>
              )}
            </>
          )}
          <button
            type="button"
            className="btn btn-primario btn-block"
            disabled={items.length === 0}
            onClick={() => navigate('/volumen/carrito')}
          >
            {ICONO.carrito}
            Ver carrito y generar pedido
          </button>
        </aside>
      </div>
    </>
  );
}
