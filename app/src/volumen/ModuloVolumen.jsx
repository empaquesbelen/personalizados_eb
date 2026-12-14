// ============================================================
// Módulo PRECIOS POR VOLUMEN — punto de entrada (ruta /volumen/*)
// ------------------------------------------------------------
// Se carga DIFERIDO desde App.jsx (React.lazy): no suma peso ni lógica a la
// plataforma de personalizados. Tiene su propio layout, su propio router
// interno, su propio contexto (lista + carrito) y sus propias colecciones.
// Lo único compartido es la sesión/rol (AuthContext) y el sistema de diseño.
// ============================================================
import { Link, Navigate, NavLink, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import RutaProtegida from '../components/RutaProtegida.jsx';
import { ROL_LABEL } from '../constants/dominio.js';
import { ProveedorVolumen, useVolumen } from './ContextoVolumen.jsx';
import { ROLES_ADMIN_LISTA } from './dominio.js';
import { ICONO } from './iconos.jsx';
import PaginaCotizar from './PaginaCotizar.jsx';
import PaginaCarrito from './PaginaCarrito.jsx';
import PaginaPedidos from './PaginaPedidos.jsx';
import PaginaDetallePedido from './PaginaDetallePedido.jsx';
import PaginaListaPrecios from './PaginaListaPrecios.jsx';
import './volumen.css';

function LayoutVolumen() {
  const { perfil, rol, logout } = useAuth();
  const { items, vigente, listaCambio, aceptarCambioLista } = useVolumen();
  const esAdmin = ROLES_ADMIN_LISTA.includes(rol);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="marca">
          <svg className="marca-logo" viewBox="0 0 24 24" fill="none" role="img" aria-label="Empaques Belén">
            <path d="M12 2.5 21 7 12 11.5 3 7Z" fill="currentColor" opacity="0.16" />
            <path d="M12 2.5 21 7v10l-9 4.5L3 17V7z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M3 7l9 4.5L21 7M12 11.5v10" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
          <span className="marca-texto">
            <span className="marca-nombre">Empaques Belén</span>
            <span className="marca-sub">Precios por volumen</span>
          </span>
        </div>
        <div className="userbox">
          <Link className="btn btn-ghost btn-chico" to="/" title="Volver a la plataforma de personalizados" aria-label="Volver a Personalizados">
            {ICONO.volver}
            <span className="vol-volver-texto">Personalizados</span>
          </Link>
          <span className="user-nombre">{perfil?.nombre || perfil?.email}</span>
          <span className={`badge rol-${rol}`}>{ROL_LABEL[rol] || rol}</span>
          <button className="btn btn-ghost btn-chico" onClick={logout}>
            {ICONO.salir}
            Salir
          </button>
        </div>
      </header>

      <nav className="vol-nav" aria-label="Precios por volumen">
        <NavLink to="/volumen" end>
          {ICONO.lupa}
          Cotizar
        </NavLink>
        <NavLink to="/volumen/carrito">
          {ICONO.carrito}
          Carrito
          {items.length > 0 && <span className="vol-nav-conteo">{items.length}</span>}
        </NavLink>
        <NavLink to="/volumen/pedidos">
          {ICONO.pedidos}
          Pedidos
        </NavLink>
        {esAdmin && (
          <NavLink to="/volumen/lista">
            {ICONO.lista}
            Lista de precios
          </NavLink>
        )}
        <span className="vol-nav-separador" />
        {vigente && (
          <span className="vol-nav-lista" title="Lista de precios por volumen vigente">
            Lista: {vigente.fechaLista || 'sin fecha'} · versión {vigente.version}
          </span>
        )}
      </nav>

      <main className="contenido vol-contenido">
        {listaCambio && (
          <div className="vol-aviso" role="status">
            {ICONO.alerta}
            <span>
              Se publicó una nueva lista de precios
              {vigente?.version ? ` (versión ${vigente.version})` : ''}. Los precios del carrito ya se
              recalcularon con ella: revisalos antes de generar el pedido.
            </span>
            <button type="button" className="btn btn-ghost btn-chico" onClick={aceptarCambioLista}>
              Entendido
            </button>
          </div>
        )}
        <Outlet />
      </main>
    </div>
  );
}

export default function ModuloVolumen() {
  return (
    <ProveedorVolumen>
      <Routes>
        <Route element={<LayoutVolumen />}>
          <Route index element={<PaginaCotizar />} />
          <Route path="carrito" element={<PaginaCarrito />} />
          <Route path="pedidos" element={<PaginaPedidos />} />
          <Route path="pedidos/:id" element={<PaginaDetallePedido />} />
          <Route
            path="lista"
            element={
              <RutaProtegida roles={ROLES_ADMIN_LISTA}>
                <PaginaListaPrecios />
              </RutaProtegida>
            }
          />
          <Route path="*" element={<Navigate to="/volumen" replace />} />
        </Route>
      </Routes>
    </ProveedorVolumen>
  );
}
