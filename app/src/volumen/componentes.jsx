// ============================================================
// Componentes pequeños compartidos por las pantallas del módulo de volumen.
// ============================================================
import { Link } from 'react-router-dom';
import { rangosDeEscalas } from './precios.js';
import { formatoColones, formatoEntero } from './formato.js';
import { ESTADO_PEDIDO_LABEL } from './dominio.js';
import { ICONO } from './iconos.jsx';

export function Cargando({ texto = 'Cargando…' }) {
  return (
    <div className="panel">
      <span className="cargando-inline">
        <span className="spinner" aria-hidden="true" />
        {texto}
      </span>
    </div>
  );
}

export function CajaError({ children }) {
  return (
    <div className="alerta-error" role="alert">
      {ICONO.alerta}
      <span>{children}</span>
    </div>
  );
}

/** Estado vacío cuando todavía no hay una lista de precios publicada. */
export function SinLista({ esAdmin }) {
  return (
    <div className="panel vacio">
      <h2>Todavía no hay una lista de precios por volumen publicada</h2>
      {esAdmin ? (
        <>
          <p>Creá la lista de precios (familias, escalas de volumen y precios) para empezar a cotizar.</p>
          <Link className="btn btn-primario" to="/volumen/lista">
            {ICONO.lista}
            Ir a Lista de precios
          </Link>
        </>
      ) : (
        <p>Pedile a un administrador que publique la lista de precios por volumen.</p>
      )}
    </div>
  );
}

/** Escalas de un producto como rangos: 25–49 cajas · 50–99 · 100+. */
export function EscalasProducto({ escalas, unidad, activa = null }) {
  const rangos = rangosDeEscalas(escalas);
  return (
    <ul className="vol-escalas" aria-label="Precios por escala (sin IVA)">
      {rangos.map((r) => (
        <li key={r.desde} className={`vol-escala${activa === r.desde ? ' vol-escala--activa' : ''}`}>
          <span className="vol-escala-rango">
            {r.hasta == null ? `${formatoEntero(r.desde)}+` : `${formatoEntero(r.desde)}–${formatoEntero(r.hasta)}`} {unidad}
          </span>
          <span className="vol-escala-precio">{formatoColones(r.precio)}</span>
        </li>
      ))}
    </ul>
  );
}

export function EstadoPedido({ estado }) {
  return <span className={`vol-estado vol-estado--${estado}`}>{ESTADO_PEDIDO_LABEL[estado] || estado}</span>;
}
