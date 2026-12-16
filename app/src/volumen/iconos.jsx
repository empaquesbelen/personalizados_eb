// ============================================================
// Íconos SVG del módulo de volumen (mismo trazo que la plataforma).
// ============================================================
const trazo = { stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' };

export const ICONO = {
  lupa: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="7" {...trazo} />
      <path d="M20 20l-3.2-3.2" {...trazo} />
    </svg>
  ),
  carrito: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <path d="M3 4h2l2.2 10.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L20.5 8H6.2" {...trazo} />
      <circle cx="9.5" cy="19.5" r="1.3" fill="currentColor" />
      <circle cx="17" cy="19.5" r="1.3" fill="currentColor" />
    </svg>
  ),
  pedidos: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <rect x="5" y="3.5" width="14" height="17" rx="2" {...trazo} />
      <path d="M8.5 8h7M8.5 12h7M8.5 16h4" {...trazo} />
    </svg>
  ),
  lista: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <path d="M4 6.5h16M4 12h16M4 17.5h10" {...trazo} />
      <circle cx="18.5" cy="17.5" r="2" {...trazo} />
    </svg>
  ),
  volver: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <path d="M15 6l-6 6 6 6" {...trazo} />
    </svg>
  ),
  mas: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <path d="M12 5v14M5 12h14" {...trazo} />
    </svg>
  ),
  check: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <path d="M5 12.5l4 4 10-10" {...trazo} />
    </svg>
  ),
  basura: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <path d="M4.5 7h15M9.5 7V5.2c0-.7.5-1.2 1.2-1.2h2.6c.7 0 1.2.5 1.2 1.2V7M6.5 7l.8 11.6c.1 1 .9 1.9 2 1.9h5.4c1 0 1.9-.8 2-1.9L17.5 7" {...trazo} />
    </svg>
  ),
  pdf: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19.5h14" {...trazo} />
    </svg>
  ),
  alerta: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" {...trazo} />
      <path d="M12 7.5v5" {...trazo} />
      <circle cx="12" cy="16" r="1" fill="currentColor" />
    </svg>
  ),
  salir: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <path d="M15 12H4m0 0 3.5-3.5M4 12l3.5 3.5" {...trazo} />
      <path d="M10 7V5.5A1.5 1.5 0 0 1 11.5 4h6A1.5 1.5 0 0 1 19 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-6A1.5 1.5 0 0 1 10 18.5V17" {...trazo} />
    </svg>
  ),
};
