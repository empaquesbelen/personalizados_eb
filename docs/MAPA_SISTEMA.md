# Mapa del Sistema (grafo) — Control Interno EB

> Vista rápida de módulos, colecciones, roles y estados para orientarse **sin leer todo el código**. Mantener actualizado (Regla Absoluta #8).

---

## 1. Grafo general del sistema

```mermaid
flowchart TB
    subgraph Cliente["Frontend (React + Vite en Netlify)"]
        Auth["Login (Firebase Auth)"]
        Router["Router por rol"]
        MPrev["Módulo Prevendedor<br/>(crear/ver cotizaciones)"]
        MBack["Módulo Backoffice<br/>(bandeja, editar, descartar, aprobar)"]
        MAdmin["Módulo Admin<br/>(aprobar/devolver)"]
        MDis["Módulo Diseñador<br/>(bandeja, en diseño)"]
        MSuper["Módulo Superadmin<br/>(usuarios y roles)"]
        MCat["Módulo Catálogo<br/>(CRUD; precio del lote y por unidad)"]
        MCotiz["Módulo Cotizador<br/>(formulario + cálculo + PDF)"]
        MVol["Módulo APARTE: Precios por volumen<br/>(/volumen · carga diferida · colecciones volumen_*)"]
    end

    subgraph Tools["Herramientas locales (Admin SDK, NO pasan por las Rules)"]
        TAud["auditarCotizaciones.js<br/>(npm run auditar · SOLO LECTURA)"]
    end

    subgraph Firebase["Firebase (proyecto cotizador-personalizados)"]
        FAuth["Auth: correo+contraseña"]
        FS[("Firestore")]
        Rules["Security Rules<br/>(permisos por rol + estados)"]
    end

    subgraph NetlifyFn["Netlify Functions (mismo sitio)"]
        FnTC["tipo-cambio<br/>/.netlify/functions/tipo-cambio<br/>(token en env BCCR_TOKEN, caché CDN 10 min)"]
    end

    BCCR["API SDDE del BCCR<br/>(indicador 318, venta)"]
    Ext["Outlook (correos manuales,<br/>FUERA del sistema)"]

    Auth --> FAuth
    Router --> MPrev & MBack & MAdmin & MDis & MSuper
    MSuper --> MCat
    MCat <--> FS
    TAud -. lee .-> FS
    MPrev --> MCotiz
    MBack --> MCotiz
    MPrev & MBack & MAdmin & MDis & MSuper <--> FS
    FS --- Rules
    MCotiz -- tipo de cambio en vivo --> FnTC
    FnTC -- Bearer token --> BCCR
    MDis -.correo manual.-> Ext
    Router -->|botón Precios por volumen| MVol
    MVol <-->|solo sus colecciones propias| FS
```

---

## 2. Colecciones Firestore

```mermaid
erDiagram
    usuarios ||--o{ cotizaciones : "crea (prevendedorId)"
    cotizaciones ||--o{ historial_estados : "registra (transiciones + ediciones)"
    catalogo }o--o{ cotizaciones : "productos"
    config ||--|| sistema : "singleton"
    condiciones }o--o{ cotizaciones : "términos"
    contadores ||--o{ cotizaciones : "reserva consecutivo (atómico)"

    usuarios { string uid string rol bool activo }
    cotizaciones { string consecutivo string estado uid prevendedorId }
    historial_estados { string estadoAnterior string estadoNuevo uid usuarioId }
    catalogo { string cod string producto int minimo number precioSinIVA }
    config { number tipoCambioManual number iva }
    condiciones { string articulo string texto }
    contadores { string prefijo int valor }
```

| Colección | Dueño de escritura | Lectura |
|-----------|--------------------|---------|
| `usuarios` | superadmin | superadmin (y cada quien su propio doc) |
| `cotizaciones` | según rol + estado (ver ARQUITECTURA) | según rol |
| `cotizaciones/{id}/historial_estados` | quien hace la transición o la edición (append-only) | roles con acceso a la cotización |
| `catalogo` | admin / backoffice / superadmin (la UI es solo del superadmin) | autenticados |
| `config/general` | admin / superadmin | autenticados |
| `condiciones` | admin / backoffice / superadmin | autenticados |
| `contadores/{prefijo}` | prevendedor / superadmin (solo incrementos +1; sin delete) | autenticados activos |

### Módulo aparte · Precios por volumen (colecciones propias, ver [MODULO_VOLUMEN.md](MODULO_VOLUMEN.md))

```mermaid
erDiagram
    volumen_config ||--|| volumen_listas : "vigente → listaId"
    volumen_listas ||--o{ volumen_pedidos : "precios (foto en cada pedido)"
    volumen_pedidos ||--o{ historial : "registra transiciones"
    volumen_contadores ||--o{ volumen_pedidos : "reserva número PV- (atómico)"
    usuarios ||--o{ volumen_pedidos : "crea (vendedorId)"

    volumen_listas { int version string origen list familias list productos }
    volumen_pedidos { string numero string estado uid vendedorId map totales }
    volumen_contadores { string prefijo int valor }
```

| Colección | Dueño de escritura | Lectura |
|-----------|--------------------|---------|
| `volumen_config/vigente` | admin / superadmin (solo junto con una lista nueva, versión +1) | roles del módulo¹ |
| `volumen_listas` | admin / superadmin (solo create; inmutables) | roles del módulo¹ |
| `volumen_pedidos` | create: roles del módulo¹ (a nombre propio) · estado: backoffice/admin/superadmin, o el asesor dueño para anular | backoffice/admin/superadmin todos; el asesor los suyos |
| `volumen_pedidos/{id}/historial` | junto con el cambio del pedido (append-only) | igual que el pedido |
| `volumen_contadores/{prefijo}` | roles del módulo¹ (solo +1; sin delete) | roles del módulo¹ |

¹ prevendedor, backoffice, admin, superadmin (activos). El diseñador no entra al módulo.

---

## 3. Estados (referencia rápida)

`GENERADA → EN_REVISION_BACKOFFICE → PENDIENTE_ADMIN → PENDIENTE_DISENO → EN_DISENO → REVISION_FINAL_BACKOFFICE → COMPLETADA`

Entrada: `GENERADA` (al generar el PDF). Descartar: `GENERADA → ANULADA` (soft-delete, backoffice).
Ciclos de retorno: `PENDIENTE_ADMIN → EN_REVISION_BACKOFFICE` (admin devuelve) · `REVISION_FINAL_BACKOFFICE → EN_DISENO` (backoffice rechaza).

Detalle y matriz de permisos: [ARQUITECTURA.md](ARQUITECTURA.md).

**Pedidos por volumen (módulo aparte):** `GENERADO → PROCESADO` (backoffice/admin/superadmin) · `GENERADO → ANULADO` (los mismos o el asesor dueño; motivo obligatorio). Ambos finales. Ver [MODULO_VOLUMEN.md](MODULO_VOLUMEN.md).

---

## 4. Índice de navegación (dónde está cada cosa)

| Necesito… | Ir a |
|-----------|------|
| Reglas absolutas y visión general | [../CLAUDE.md](../CLAUDE.md) |
| Modelo de datos y máquina de estados | [ARQUITECTURA.md](ARQUITECTURA.md) |
| Cómo funcionaba el cotizador viejo | [CONTEXTO_SISTEMA.md](CONTEXTO_SISTEMA.md) |
| Código del sistema nuevo | `app/` *(desde Fase 1)* |
| Reglas de seguridad | `firestore.rules` (raíz) · tests: `tests/firestore-rules.test.js` (emulador) |
| Reglas de cantidad y precio de una línea | [ARQUITECTURA.md §4](ARQUITECTURA.md) · `app/src/services/calculo.js` (`ajustarCantidad`, `validarCantidad`, `calcularLinea`) |
| Auditoría de datos en producción (solo lectura) | `npm run auditar` → `tools/auditarCotizaciones.js` (+ `tools/verificacionCotizacion.js`) |
| Incidente de precios sep-2026 (post-mortem) | [INCIDENTE_2026-09_VASOS_BC.md](INCIDENTE_2026-09_VASOS_BC.md) |
| Datos a importar | Google Sheets de la empresa + `legacy-cotizador/` |
| Módulo Precios por volumen (reglas de precio, edición de la lista en el panel, datos, deploy) | [MODULO_VOLUMEN.md](MODULO_VOLUMEN.md) · código: `app/src/volumen/` · tests: `tests/volumen-*.test.js` |
| Tipo de cambio BCCR (proxy servidor) | `app/netlify/functions/tipo-cambio.mjs` · cliente: `app/src/services/catalogo.js` (`getConfig`) · antigüedad/confirmación: `app/src/services/tipoCambio.js` |
