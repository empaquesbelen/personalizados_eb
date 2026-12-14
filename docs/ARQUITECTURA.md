# Arquitectura — Sistema de Control Interno EB

> Modelo de datos, roles, máquina de estados y matriz de permisos. Es la **fuente de verdad** del flujo. Si algo del comportamiento cambia, se edita este documento en el mismo cambio (Regla Absoluta #4).

---

## 1. Roles

| Rol (id) | Qué hace |
|----------|----------|
| `prevendedor` | Crea cotizaciones. **Al generar el PDF, la cotización ya se crea y se guarda** (no hay paso de "enviar"). Ve **solo las suyas**. |
| `backoffice` | Ve las cotizaciones de todos los prevendedores; puede **descartarlas** (anular) o **revisarlas/editarlas**; solicita aprobación al admin; da el visto bueno final al diseño. |
| `admin` | Aprueba o devuelve cotizaciones a backoffice (con nota). Ve todo. |
| `disenador` | Recibe cotizaciones aprobadas, las pasa a "en diseño", crea los planos (externo) y las reenvía a backoffice. |
| `superadmin` | **Dueño del sistema.** Gestiona **usuarios y roles**. Acceso total; puede actuar como admin. |

> **Gestión de usuarios:** la hace el `superadmin` (crear usuarios, asignar/cambiar roles, activar/desactivar). El **primer superadmin (bootstrap)** se crea con un script local usando Admin SDK o dando de alta el usuario en la consola de Firebase y marcando su rol en Firestore a mano una sola vez.

---

## 2. Máquina de estados de una cotización

```mermaid
stateDiagram-v2
    [*] --> GENERADA: prevendedor genera PDF (se crea y guarda)
    GENERADA --> ANULADA: backoffice descarta (soft-delete)
    GENERADA --> EN_REVISION_BACKOFFICE: backoffice revisa/edita
    EN_REVISION_BACKOFFICE --> PENDIENTE_ADMIN: backoffice solicita aprobación
    PENDIENTE_ADMIN --> EN_REVISION_BACKOFFICE: admin DEVUELVE (nota de rechazo)
    PENDIENTE_ADMIN --> PENDIENTE_DISENO: admin APRUEBA (nota de aprobación)
    PENDIENTE_DISENO --> EN_DISENO: diseñador pasa a diseño
    EN_DISENO --> REVISION_FINAL_BACKOFFICE: diseñador termina (+ correo externo manual)
    REVISION_FINAL_BACKOFFICE --> EN_DISENO: backoffice RECHAZA (motivo → diseñador)
    REVISION_FINAL_BACKOFFICE --> COMPLETADA: backoffice APRUEBA
    COMPLETADA --> [*]
    ANULADA --> [*]
```

### Estados (constantes)
`GENERADA` · `EN_REVISION_BACKOFFICE` · `PENDIENTE_ADMIN` · `PENDIENTE_DISENO` · `EN_DISENO` · `REVISION_FINAL_BACKOFFICE` · `COMPLETADA` · `ANULADA`

> **`GENERADA`** es el estado de entrada: se crea automáticamente cuando el prevendedor genera el PDF. **`ANULADA`** es un *soft-delete* (Regla Absoluta #7): el backoffice la descarta de las bandejas activas, pero el registro y su historial se conservan para trazabilidad — no se borra físicamente.

---

## 3. Matriz de permisos (quién puede hacer cada transición)

| Transición | Rol autorizado | Requiere nota |
|-----------|----------------|:---:|
| crear/generar → `GENERADA` | prevendedor | – |
| `GENERADA` → `ANULADA` (descartar) | backoffice | opcional |
| `GENERADA` → `EN_REVISION_BACKOFFICE` (revisar) | backoffice | – |
| editar contenido | backoffice | – |
| `EN_REVISION_BACKOFFICE` → `PENDIENTE_ADMIN` | backoffice | nota opcional · **datos de pago obligatorios** ⁽¹⁾ |
| `PENDIENTE_ADMIN` → `PENDIENTE_DISENO` (aprueba) | admin | ✅ nota aprobación |
| `PENDIENTE_ADMIN` → `EN_REVISION_BACKOFFICE` (devuelve) | admin | ✅ nota rechazo |
| `PENDIENTE_DISENO` → `EN_DISENO` | disenador | – |
| `EN_DISENO` → `REVISION_FINAL_BACKOFFICE` | disenador | – |
| `REVISION_FINAL_BACKOFFICE` → `COMPLETADA` (aprueba) | backoffice | opcional |
| `REVISION_FINAL_BACKOFFICE` → `EN_DISENO` (rechaza) | backoffice | ✅ motivo |
| gestionar `usuarios` (crear/editar/roles) | superadmin | – |
| crear/editar/activar/desactivar productos del `catalogo` | superadmin (UI) · reglas: admin/backoffice/superadmin | – |

> El `superadmin` puede además realizar cualquier transición de `admin` y ver todo.

> ⁽¹⁾ **Datos de pago obligatorios al solicitar aprobación.** Antes de enviar la
> cotización al admin, el backoffice debe completar el método de pago y su dato
> requerido: **Contado** → N° de comprobante de pago; **Crédito** → casilla
> «Cotización aprobada». La casilla «Muestra enviada por correo» es la misma
> (opcional) en ambos métodos. Lo hace cumplir el frontend (`validarPago`, que
> deshabilita el botón «Confirmar») y el pago viaja en el **mismo `writeBatch`**
> que el cambio de estado (atómico). Las Security Rules autorizan por la rama
> `transicionValida() && eventoEspejoUpdate()`, que no restringe el campo `pago`.

### Visibilidad (lectura)
- `prevendedor`: solo sus propias cotizaciones.
- `backoffice`: todas (excepto `ANULADA` fuera de la vista de descartadas).
- `admin`: todas.
- `disenador`: las que están en `PENDIENTE_DISENO`, `EN_DISENO`, o que él trabajó.
- `superadmin`: todo.

---

## 4. Modelo de datos (Firestore)

### `usuarios/{uid}`
```
{
  nombre: string,
  email: string,
  rol: 'prevendedor' | 'backoffice' | 'admin' | 'disenador' | 'superadmin',
  activo: boolean,
  whatsapp?: string,
  creadoPor: uid,
  createdAt: timestamp
}
```
> El `rol` se lee en las Security Rules vía `get(/usuarios/$(uid))`. Mejora futura: replicar el rol en **custom claims** de Auth (requiere Admin SDK / script) para reglas más rápidas.

### `cotizaciones/{cotizacionId}`
```
{
  consecutivo: string,           // ej. STE2307-01 (ver reglas del legacy)
  estado: <ESTADO>,
  prevendedorId: uid,
  prevendedorNombre, prevendedorWhatsapp, prevendedorEmail,   // snapshot para el PDF
  backofficeId?: uid,
  disenadorId?: uid,
  cliente: { nombre, contacto?, ... },
  productos: [ {
    cod, producto, tamano, impresion1, impresion2, material,
    cantidad,          // múltiplo de `minimo` (el cotizador redondea hacia arriba al múltiplo)
    minimo,            // tamaño del lote con que se cotizó
    precioSinIVA,      // subtotal de la LÍNEA sin IVA = precio del lote / minimo × cantidad
    iva, ivaTasa,      // monto de IVA de la línea + tasa aplicada (fracción)
    totalConIVA,       // total de la línea
    precioUnitario,    // unitario CON IVA
    condicion          // snapshot {articulo, texto} | null (al crear)
  } ],
  totales: { subtotal, iva, total, totalUSD },
  tipoCambio: number,            // fijo desde la creación (las ediciones recalculan con ESTE valor)
  pago: { metodo, comprobante, muestraEnviada, cotizacionAprobada },
  notaActual?: string,           // última nota de aprobación/rechazo
  ultimoEvento: {                // ESPEJO del último evento (Regla Absoluta #2)
    estadoAnterior, estadoNuevo, usuarioId, rol, nota, timestamp
  },                             // las Security Rules lo EXIGEN en cada transición y en el create
  createdAt: timestamp,
  updatedAt: timestamp           // toda escritura de la app lo actualiza (sirve para detectar
                                 // cambios hechos FUERA de la app: ver `npm run auditar`)
}
```

#### Cantidad y precio de una línea (Regla #10 — ver [INCIDENTE_2026-09_VASOS_BC.md](INCIDENTE_2026-09_VASOS_BC.md))
- **Precio por lote.** En el catálogo, `precioSinIVA` es el precio de **todo el lote mínimo** (`minimo` unidades), no por unidad. Línea: `precioSinIVA = precioLote / minimo × cantidad`. El módulo Catálogo muestra el precio por unidad resultante (solo informativo).
- **Cantidad.** Se escribe en el campo o se mueve con − / + (de a un mínimo); `ajustarCantidad` la lleva al múltiplo del mínimo hacia arriba (2500 → 2500, 5000, 7500…), con tope `MAX_CANTIDAD`.
- **Nunca gratis.** Un producto con precio ≤ 0 no se puede cotizar: `calcularLinea` devuelve la línea inválida con el motivo, que la tabla muestra, y no se puede generar ni guardar. El formulario del catálogo exige precio > 0 y un mínimo entero ≥ 1.
- **Edición del backoffice (límites conocidos, sin cambios):** al editar, las líneas se reconstruyen con el producto **vigente** del catálogo, buscado por combinación (si hay varias escalas con la misma combinación toma la primera), la cantidad se re-ajusta al mínimo vigente y el precio se recalcula con el catálogo de hoy; el evento de la edición en `historial_estados` resume los cambios de cantidad y de **precio unitario**. Las salvaguardas propuestas para esto no se aplicaron (decisión del negocio, 2026-12-09): ver el post-mortem §7.

### `cotizaciones/{id}/historial_estados/{eventoId}`  (subcolección — trazabilidad)
```
{
  estadoAnterior: <ESTADO> | null,
  estadoNuevo: <ESTADO>,
  usuarioId: uid,
  rol: string,
  nota?: string,
  timestamp: timestamp
}
```

> Las **ediciones de contenido/pago** también se registran aquí, con `estadoAnterior == estadoNuevo` y la nota con el resumen del cambio (líneas agregadas/quitadas, cambios de cantidad y de precio unitario, datos del cliente).

### `catalogo/{productoId}`  (importado del Sheets `BaseDatos`; se administra en el módulo Catálogo)
```
{ cod, producto, tamano, impresion1, impresion2, material,
  minimo,                 // tamaño del LOTE mínimo (entero >= 1); se cotiza en múltiplos
  precioSinIVA,           // precio SIN IVA de TODO el lote mínimo (no por unidad)
  precioEnUsd: boolean,   // true → precioSinIVA en dólares (× tipo de cambio al cotizar)
  iva,                    // tasa del producto (fracción; default 0.13)
  condicionId,            // condición asignada ('' = ninguna)
  activo: boolean }       // soft-delete (nunca se borra)
```

### `config/general`  (singleton — importado de `Configuracion`)
```
{ tipoCambioManual, iva, nombreEmpresa, telefono, direccion, cedulaJuridica,
  tipoCambio?, tipoCambioFuente?, tipoCambioFecha?,   // último valor BCCR guardado (respaldo)
  tipoCambioEndpoint? }                                // OBSOLETO (Apps Script): ya no se usa
```
> **Tipo de cambio para cotizar** (`services/catalogo.getConfig`): se consulta en
> vivo a la Netlify Function `/.netlify/functions/tipo-cambio` (§6). Si falla, se
> usa `tipoCambio` de este doc (o `tipoCambioManual`) y se registra el motivo en
> consola. Si el valor es manual o tiene 2+ días hábiles, el cotizador exige una
> **confirmación explícita** antes de generar (`services/tipoCambio.evaluarTipoCambio`).

### `condiciones/{articulo}`  (importado de `Condiciones`)
```
{ articulo, texto }
```

### `contadores/{prefijo}`  (contador atómico del consecutivo)
```
{ valor: int, prefijo?: string, creadoEn?: timestamp, actualizadoEn?: timestamp }
```
> **Consecutivo a prueba de concurrencia (sin Cloud Functions).** La clave del
> documento es el **prefijo** del consecutivo `[3 letras vendedor]+[ddMM]` (ej.
> `STE2307`), y `valor` es la última secuencia usada ese día para ese vendedor.
> La reserva del número y la creación de la cotización ocurren en **una misma
> `runTransaction`** (`services/cotizaciones.crearCotizacion`): se lee el
> contador, se calcula `valor+1`, se **incrementa el contador** y se **crea la
> cotización** con el consecutivo `PREFIJO-NN` — todo atómico. Firestore
> serializa/reintenta los intentos concurrentes, así que **nunca** se emite el
> mismo consecutivo dos veces, aunque varios prevendedores generen a la vez.
>
> **Semántica:** contador **por-día-por-prefijo** (reinicia en `01` cada día por
> vendedor, idéntico al legacy) — no global monótono. Se eligió porque (a)
> reproduce exacto la numeración que ve el cliente en el PDF, (b) al llavear el
> contador con el **mismo prefijo visible**, la cadena consecutivo resultante es
> **globalmente única** (elimina la colisión del viejo esquema por-tiempo), y (c)
> reparte las escrituras entre muchos docs contador en vez de uno "caliente".
> El formato visible es `STE2307-01`, `STE2307-02`, … (mín. 2 dígitos).

---

## 5. Modelo de seguridad (resumen)

- **Autenticación obligatoria** para todo (no hay acceso anónimo, a diferencia del sistema viejo).
- Cada regla valida: (a) que el usuario esté autenticado y `activo`, (b) su `rol` (leído de `usuarios/{uid}`), (c) que la transición de estado sea válida para ese rol (comparando `estado` anterior vs nuevo).
- **Rastro obligatorio (Regla Absoluta #2):** toda escritura de `cotizaciones` que cambia `estado` (y el `create`) debe traer un mapa `ultimoEvento` coherente (estadoAnterior/estadoNuevo/usuarioId/rol/nota/timestamp), y la nota es obligatoria en las transiciones que la matriz marca. Las reglas lo EXIGEN. El servicio además escribe el evento en la subcolección `historial_estados` en el mismo `writeBatch`.
- **Limitación conocida:** Firestore Rules no puede exigir escritura CRUZADA (doc + subcolección) atómicamente; por eso el rastro obligatorio en reglas es el espejo `ultimoEvento` en el propio doc. La traza histórica completa (subcolección) la garantiza el servicio (`writeBatch`). Migrable a Cloud Functions si se requiere garantía servidor.
- `usuarios` solo lo escribe el `superadmin`. `historial_estados` es append-only (create con `usuarioId`+`rol` propios; sin update/delete).
- `catalogo`/`config`/`condiciones`: lectura para usuarios activos; escritura solo `admin`/`backoffice`/`superadmin`.
- **Fuera del alcance de las Rules:** la consola de Firebase y el Admin SDK (service account) **no pasan por las reglas**. Una edición hecha ahí no deja rastro (así se editó EMA2909-07 el 03/12/2026; ver el post-mortem). Mitigación: restringir quién tiene acceso al proyecto en IAM, corregir datos solo desde la app y correr `npm run auditar` (detecta cotizaciones escritas por fuera comparando la hora real de la última escritura con `updatedAt`).
- `contadores/{prefijo}` (consecutivo): lectura para usuarios activos (la transacción necesita leerlo). Escritura **solo** `prevendedor`/`superadmin` (los que crean cotizaciones) y **solo incrementos válidos**: en `create` el valor arranca **exactamente en 1**; en `update` el valor sube **exactamente +1** (`is int`, nunca baja ni salta ni se fija arbitrariamente). `delete` prohibido. Así el número es estrictamente creciente y a prueba de manipulación. *Limitación conocida (mismo espíritu que el espejo `ultimoEvento`):* las reglas no pueden atar la **clave** del contador al vendedor real ni verificar en cross-doc que el `consecutivo` escrito en la cotización coincida con el reservado; eso lo garantiza el **servicio** dentro de la transacción. Un prevendedor autenticado podría, a lo sumo, incrementar el contador de otro prefijo (genera un hueco, no un duplicado). No hay colisiones en la ruta honesta.

*(Reglas implementadas y desplegadas: `firestore.rules` (raíz). Tests: `tests/firestore-rules.test.js` (emulador) + `tests/dominio.test.js` + `tests/consecutivo.test.js` + `tests/mejoras-backoffice.test.js` + `tests/calculo.test.js` + `tests/catalogo.test.js` + `tests/tabla-productos.test.js` + `tests/verificacion-auditoria.test.js`. Deploy: `node tools/deployRules.js`.)*

### Módulo aparte · Precios por volumen

Módulo separado (ruta `/volumen`, colecciones `volumen_*`) con su **propia** máquina de estados mínima para pedidos: `GENERADO → PROCESADO` (backoffice/admin/superadmin) y `GENERADO → ANULADO` (backoffice/admin/superadmin o el asesor dueño, **nota obligatoria**); ambos finales. Mismas garantías que las cotizaciones: evento espejo `ultimoEvento` exigido por las reglas + subcolección `historial` append-only (que además solo se puede escribir junto con el cambio del pedido), sin borrado físico, número `PV-…` atado por reglas al incremento de `volumen_contadores` hecho en la misma escritura. Las listas de precios se editan solo desde el panel (borrador → revisar → publicar) y cada publicación es una versión inmutable (`volumen_listas`) con un puntero `volumen_config/vigente`. Detalle completo: [MODULO_VOLUMEN.md](MODULO_VOLUMEN.md). Tests: `tests/volumen-precios.test.js`, `tests/volumen-lista.test.js`, `tests/volumen-rules.test.js` (emulador).

---

## 6. Pendientes técnicos abiertos

- ~~**Tipo de cambio BCCR:** sin Cloud Functions (plan Spark), el navegador no puede llamar al BCCR (requiere token secreto).~~ **RESUELTO (oct 2026):** Netlify Function `app/netlify/functions/tipo-cambio.mjs` (mismo sitio, `/.netlify/functions/tipo-cambio`) consulta la API SDDE del BCCR (indicador 318, venta) con el token en la variable de entorno `BCCR_TOKEN` de Netlify; respuesta cacheada 10 min en el CDN. Reemplaza al Web App de Apps Script (`apps-script-tipo-cambio/`), que el 05/10/2026 tardaba ~18 s de mediana y fallaba >6 s en el 76% de las consultas (AbortError en el navegador). `config/general.tipoCambio` queda como respaldo; `tools/actualizarTipoCambio.js` lo actualiza (no está programado).
- ~~**Numeración consecutiva:** portar la lógica del legacy (`[3 letras vendedor]+[ddMM]+[secuencia]`) usando una transacción de Firestore o un contador.~~ **RESUELTO:** colección `contadores/{prefijo}` + reserva atómica en la misma `runTransaction` que crea la cotización (`services/cotizaciones.crearCotizacion`, helpers en `services/consecutivo.js`). Contador por-día-por-prefijo; secuencia del contador (no del tiempo). Reglas: solo `prevendedor`/`superadmin`, solo incrementos +1. Ver §4/§5.
- **Auditoría periódica (desde dic-2026):** `npm run auditar` (`tools/auditarCotizaciones.js` + `tools/verificacionCotizacion.js`, solo lectura) revisa integridad de cotizaciones guardadas, escrituras externas, mínimos/precios vs catálogo vigente y escalas/precios del catálogo. Sale con código 2 si hay hallazgos graves. No está programada (plan Spark sin Cloud Functions): correrla a mano.
- **Primer superadmin (bootstrap):** definir cómo se crea el primer usuario superadmin (script local con Admin SDK vs. alta manual en consola Firebase + marcar su rol en `usuarios` una vez).
