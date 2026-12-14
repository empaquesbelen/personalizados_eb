// ============================================
// Router principal del Sistema de Control Interno EB
// ============================================
import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import RutaProtegida from './components/RutaProtegida';
import Layout from './components/Layout';
import Login from './pages/Login';
import Bandeja from './pages/Bandeja';
import Cotizador from './pages/Cotizador';
import DetalleCotizacion from './pages/DetalleCotizacion';
import Usuarios from './pages/Usuarios';
import Catalogo from './pages/Catalogo';
import { ROLES } from './constants/dominio';
import { ROLES_MODULO as ROLES_MODULO_VOLUMEN } from './volumen/dominio.js';

// Módulo APARTE "Precios por volumen" (/volumen/*): se descarga solo al
// entrar, con su propio layout, colecciones y estilos (ver docs/MODULO_VOLUMEN.md).
// Si el archivo del módulo no carga (p. ej. justo después de un deploy), se
// recarga la página UNA vez; si vuelve a fallar, se muestra un aviso.
const CLAVE_RECARGA_VOLUMEN = 'eb.volumen.recarga';
const ModuloVolumen = lazy(() =>
  import('./volumen/ModuloVolumen.jsx')
    .then((modulo) => {
      sessionStorage.removeItem(CLAVE_RECARGA_VOLUMEN);
      return modulo;
    })
    .catch((e) => {
      console.error('No se pudo cargar el módulo de precios por volumen:', e);
      if (!sessionStorage.getItem(CLAVE_RECARGA_VOLUMEN)) {
        sessionStorage.setItem(CLAVE_RECARGA_VOLUMEN, '1');
        window.location.reload();
        return new Promise(() => {});
      }
      return {
        default: () => (
          <div className="estado-centrado">
            <div className="panel panel-aviso">
              <h2>No se pudo abrir Precios por volumen</h2>
              <p>Revisá tu conexión y recargá la página.</p>
            </div>
          </div>
        ),
      };
    }),
);

const cargandoModulo = (
  <div className="estado-centrado">
    <span className="spinner" aria-hidden="true" />
    <span>Cargando…</span>
  </div>
);

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      {/* Área autenticada */}
      <Route
        path="/"
        element={
          <RutaProtegida>
            <Layout />
          </RutaProtegida>
        }
      >
        <Route index element={<Bandeja />} />
        {/* Fase 4: Módulo Cotizador — crear cotización (prevendedor + superadmin). */}
        <Route
          path="cotizador"
          element={
            <RutaProtegida roles={[ROLES.PREVENDEDOR, ROLES.SUPERADMIN]}>
              <Cotizador />
            </RutaProtegida>
          }
        />
        {/* Detalle de cotización — todos los roles; la visibilidad real la
            imponen las Security Rules y las queries del onSnapshot. */}
        <Route path="cotizacion/:id" element={<DetalleCotizacion />} />
        {/* Gestión de usuarios — SOLO superadmin (además de las Security Rules). */}
        <Route
          path="usuarios"
          element={
            <RutaProtegida roles={[ROLES.SUPERADMIN]}>
              <Usuarios />
            </RutaProtegida>
          }
        />
        {/* Módulo de catálogo — SOLO superadmin (las Rules permiten write a
            admin/backoffice/superadmin; el módulo es superadmin). */}
        <Route
          path="catalogo"
          element={
            <RutaProtegida roles={[ROLES.SUPERADMIN]}>
              <Catalogo />
            </RutaProtegida>
          }
        />
      </Route>

      {/* Módulo APARTE: Precios por volumen (layout, router y colecciones
          propios). Roles: prevendedor, backoffice, admin, superadmin. */}
      <Route
        path="/volumen/*"
        element={
          <RutaProtegida roles={ROLES_MODULO_VOLUMEN}>
            <Suspense fallback={cargandoModulo}>
              <ModuloVolumen />
            </Suspense>
          </RutaProtegida>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
