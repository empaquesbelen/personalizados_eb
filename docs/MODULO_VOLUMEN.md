# Módulo aparte · Precios por volumen

> Cotizador de productos con **precio por escala de volumen** → carrito → **pedido** (número `PV-…` + PDF).
> Es un módulo **separado** del cotizador de personalizados: se entra desde la misma plataforma (botón **Precios por volumen** en la barra superior, ruta `/volumen`), pero tiene **sus propias colecciones, contador, estilos, PDF y estados**. No lee ni escribe nada de personalizados.

---

## 1. Aislamiento (qué NO toca)

| Personalizados | Volumen |
|---|---|
| `catalogo`, `config`, `condiciones` | `volumen_listas` + `volumen_config/vigente` |
| `cotizaciones` (+ `historial_estados`) | `volumen_pedidos` (+ `historial`) |
| `contadores` (`EMA0912-01`) | `volumen_contadores` (`PV-EMA0912-01`) |
| `services/pdf.js` | `volumen/pdfPedido.js` |
| `index.css` | `volumen/volumen.css` (todas las clases con prefijo `vol-`) |

- El código vive entero en `app/src/volumen/` y se carga **diferido** (`React.lazy` en `App.jsx`): quien no entra a `/volumen` no descarga el módulo.
- Cambios fuera de esa carpeta: la ruta en `App.jsx`, el botón en `components/Layout.jsx` (+ 1 regla CSS para ocultar su texto en móvil) y los bloques `match /volumen_*` de `firestore.rules`. Sin dependencias nuevas.
- Lo único compartido: la sesión/rol (`AuthContext`), el sistema de diseño base y el helper puro del prefijo del consecutivo (`services/consecutivo.js`, solo lectura).

## 2. Roles

| Acción | prevendedor | backoffice | admin | superadmin | disenador |
|---|:-:|:-:|:-:|:-:|:-:|
| Entrar, cotizar, generar pedidos | ✅ | ✅ | ✅ | ✅ | — |
| Ver pedidos | solo los suyos | todos | todos | todos | — |
| Marcar pedido como **procesado** | — | ✅ | ✅ | ✅ | — |
| **Anular** pedido (con motivo) | solo los suyos | ✅ | ✅ | ✅ | — |
| Editar (precios, escalas, productos, familias), publicar y restaurar la **lista de precios** | — | — | ✅ | ✅ | — |

Espejo: `volumen/dominio.js` (`ROLES_MODULO`, `ROLES_ADMIN_LISTA`, `ROLES_GESTION_PEDIDOS`, `TRANSICIONES_PEDIDO`) ↔ `firestore.rules` ↔ este documento.

## 3. Reglas de precio (motor: `volumen/precios.js`, puro y testeado)

1. Cada producto tiene **escalas** `[{ min, precio }]`: precio **en colones, sin IVA, por unidad de venta** (caja, bulto, kilo, rollo…). Se definen en el panel (§5).
2. **Rangos:** una escala rige desde su `min` hasta el `min` de la siguiente − 1; la última no tiene tope.
   Ej.: escalas 25 / 50 / 125 → 25–49 usa el precio de 25 · 50–124 el de 50 · 125+ el de 125.
3. **Mínimo de compra** = la escala más pequeña. Por debajo, la línea queda en error y el pedido no se puede generar.
4. **Solo enteros.** Lo escrito nunca se redondea ni se corrige en silencio (`"1.000"`, `"1,5"`, `"-3"` → error visible). Tope de cordura: 1 000 000 por línea.
5. **Familias MIX:** la escala se decide con la **suma** de todos los productos de la familia en el carrito y se aplica a **cada** producto (cada uno con **su** precio de esa escala). El mínimo se exige al total de la familia. Ej.: 20 vasos 12 + 30 vasos 8 = 50 → ambos con su precio de 50.
   Si un producto no tiene precio en la escala alcanzada, usa su escala más alta disponible ≤ total.
6. **Familias sin mix:** cada producto decide su escala con su propia cantidad y debe alcanzar su propio mínimo.
7. **Dinero en céntimos enteros** (sin errores de coma flotante). IVA **por línea** (`ivaPct` del producto, 13 % por defecto; los precios son "más IVA"), redondeado al céntimo. Totales = suma de líneas.
8. **Verificación antes de guardar:** `crearPedido` recalcula el pedido completo contra la lista (`verificarPedido`) y, dentro de la transacción, confirma que la lista usada **sigue siendo la vigente**; si cambió, no guarda y avisa (los precios del carrito ya se recalcularon con la nueva).

El pedido guarda una **foto**: precio, escala aplicada, IVA y totales de cada línea + id/versión de la lista. Publicar una lista nueva **no cambia** pedidos ya generados.

## 4. Flujo

```mermaid
flowchart LR
    B["Cotizar<br/>(búsqueda + escalas)"] --> C["Carrito<br/>(por familia, total mix,<br/>cuánto falta p/ la siguiente)"]
    C -->|confirmar| T["Transacción:<br/>lista vigente + número PV-…<br/>+ pedido + historial"]
    T --> P["PDF del pedido"]
    T --> G((GENERADO))
    G -->|backoffice/admin/superadmin| PR((PROCESADO))
    G -->|gestión o el asesor dueño · motivo obligatorio| AN((ANULADO))
```

- El carrito se guarda en `localStorage` **por usuario** (`eb.volumen.carrito.v1.{uid}`) con lo que la persona escribió; se recalcula en vivo con la lista vigente (si el admin publica otra, aparece un aviso).
- `PROCESADO` y `ANULADO` son finales. Un pedido **no se edita**: se anula (con motivo) y se genera otro.
- Cada cambio de estado queda en `volumen_pedidos/{id}/historial` (quién, rol, cuándo, estado anterior/nuevo, nota) — Regla Absoluta #2.
- Número: `PV-` + [3 letras del asesor][ddMM] + `-` + secuencia (mín. 2 dígitos), con contador propio por prefijo.
- El PDF sale de lo **guardado** (A4 horizontal, "CRC" porque la fuente del PDF no tiene ₡), con vigencia de 15 días. No lleva título de módulo, ni el bloque "Lista de precios", ni "Condiciones": después de los totales solo aparecen las **observaciones** del pedido, si las hay. La condición "una sola entrega y una sola facturación" y las notas de la lista se muestran en la app (carrito y detalle), no en el PDF.

## 5. Lista de precios (admin / superadmin) — `PaginaListaPrecios.jsx` + `EditorLista.jsx`

La lista se mantiene **solo desde el panel**: no se importa de Excel y no hay scripts de migración. La versión 1 se cargó una única vez desde el Excel de la empresa; en el historial figura como "Carga inicial (Excel)".

**Editar precios y productos** (o **Crear la lista de precios** si todavía no hay ninguna) abre un **borrador** sobre la vigente. Para los asesores no cambia nada hasta publicar.

| Qué | Cómo se edita |
|---|---|
| Datos de la lista | Título, fecha y notas (las notas salen en el carrito; no van en el PDF del pedido) |
| Familias | Nombre, unidad de venta (cajas, bultos, kilos…), **mix** y orden (↑/↓). Se agregan y se quitan; quitar una familia quita sus productos |
| Escalas de volumen | Son las **columnas** de la familia: cada una es la cantidad mínima de su rango (25 · 50 · 125 → 25–49, 50–124, 125+). Se agregan, se cambia la cantidad (se reordenan solas al salir de la celda) y se quitan (con confirmación si tienen precios) |
| Productos | Código, descripción, **un precio por escala** (celda vacía = el producto no tiene esa escala), IVA y activo. Se agregan, se mueven a otra familia (los precios pasan por cantidad mínima; si el destino no tiene alguna escala, avisa qué precio se pierde) y se quitan |

**Precios:** en colones, sin IVA, por unidad de venta; coma decimal (máx. 2) y **sin separador de miles** (`1500`, `4,67`). Lo escrito no se adivina: `1.500` es un error, no "mil quinientos". El borrador guarda el texto tal cual se escribió y cada error se marca en su celda.

- **Errores** (bloquean la publicación; se listan con enlace a la familia): familia sin nombre, sin unidad, sin escalas o sin productos; escala vacía, no entera o repetida; precio inválido; producto sin código, sin descripción o sin ningún precio; escala sin precio en ningún producto; lista sin familias.
- **Avisos** (no bloquean): producto sin precio en la primera escala (su mínimo de compra sube), escala más cara que la anterior, producto activo con precio < ₡10, códigos repetidos.

**Revisar y publicar:** muestra los cambios contra la vigente: datos de la lista; familias nuevas, quitadas y modificadas (escalas incluidas); productos nuevos, quitados y modificados; y la tabla de precios antes → ahora con %, con los cambios de 50 % o más resaltados. También muestra los avisos y pide **motivo** y confirmación. Publica la versión N+1 con `origen: 'edicion'`.

- **Identificadores:** productos y familias existentes conservan su `id` (las diferencias se calculan por `id`). Un producto nuevo toma su código como `id` (`CODIGO~2` si ya existe) y una familia nueva `fNN`; nunca se reutiliza un `id` del borrador ni de la vigente.
- Si otro admin publica mientras se edita, el editor lo avisa y no deja publicar encima (además, `publicarLista` lo rechaza con `ErrorVigenteCambio`).
- Cerrar o recargar la pestaña con cambios sin publicar pide confirmación.

Lógica pura y testeada: `volumen/edicionLista.js` (borrador, operaciones de edición, conversión a lista con errores/avisos y comparación contra la vigente) y `volumen/listaPrecios.js` (qué es una lista publicable: `interpretarPrecio`, `validarLista`, `listaPlana`, `resumenLista`).

**Versiones:** cada publicación crea una versión **inmutable** y mueve el puntero `volumen_config/vigente` en la misma transacción. "Restaurar" publica una copia de una versión anterior como versión nueva (no borra nada). Si otro admin publicó mientras tanto, la publicación se rechaza (`ErrorVigenteCambio`) en vez de pisarla.

**Descargar Excel** (botón en "Lista vigente" y en cada versión del historial; `volumen/exportarExcel.js`): genera un `.xlsx` con el **mismo formato del Excel de precios del negocio**, para comparar celda por celda. Es solo exportación: la lista no se importa desde Excel.
- Hoja `Hoja1`: fila 2 con la fecha (B) y el título (E:H combinadas, franja negra); fila 3 con "escala # 1..3"; desde la fila 5, por familia (en su `orden`): fila de encabezado (Costo · L. 002 · L.003 · "P. Volumen por N unidad"…, relleno lila), sus productos (código en A, descripción en B, precios desde F en el orden de las escalas de la familia), "Mix entre los codigos" si es mix, y una fila en blanco. Las notas de la lista van al final en F ("* …"). Arial 9, formato contable y anchos de columna del Excel del negocio.
- **Costo, L. 002 y L.003 salen vacías:** la plataforma no las guarda (solo precios por escala). Se mantienen para que los precios caigan en las mismas columnas.
- Un producto sin precio en una escala deja esa celda vacía. Los productos inactivos salen en gris.
- No se reproducen columnas que la plataforma no guarda (p. ej. "P.unidad" u "Oferta"): si en el Excel del negocio una familia tiene una de esas columnas en medio, las escalas siguientes quedan corridas una columna; hay que comparar por el encabezado de la escala.
- ExcelJS se carga con `import()` solo al descargar (chunk aparte). Tests: `tests/volumen-excel.test.js`.

## 6. Modelo de datos

### `volumen_config/vigente` (puntero)
`listaId`, `version` (int), `titulo`, `fechaLista`, `actualizadoPor {uid,nombre,rol}`, `actualizadoEn`.

### `volumen_listas/{listaId}` (inmutable)
`esquema: 1`, `version`, `origen` (`edicion` | `restauracion`; `excel` solo en la carga inicial v1), `nota`, `archivo` (vacío salvo en esa carga inicial), `titulo`, `fechaLista`, `notas[]`,
`familias[] {id, nombre, unidad, mix, escalas[min], orden, filaEncabezado}`,
`productos[] {id, codigo, descripcion, familiaId, escalas[{min, precio}], ivaPct, activo, inactivoMotivo, fila}`
(`filaEncabezado` y `fila`: fila del Excel de la carga inicial; `null` en lo creado desde el panel. `inactivoMotivo`: `manual` o, en la v1, `precio_sospechoso`),
`resumen {familias, familiasMix, productos, activos}`, `basadaEn`, `creadoPor`, `creadoEn`.
Todo en un solo documento (una lista de ~250 productos pesa decenas de KB; el límite es 1 MiB).

### `volumen_pedidos/{pedidoId}`
`esquema: 1`, `numero`, `consecutivo {prefijo, valor}`, `estado` (`GENERADO` | `PROCESADO` | `ANULADO`), `vendedorId/Nombre/Email/Whatsapp/Rol`,
`cliente {nombre, identificacion, contacto, observaciones}`,
`lineas[] {productoId, codigo, descripcion, familiaId, familiaNombre, unidad, mix, cantidad, cantidadEscala, escalaMin, escalas, precioUnitario, subtotal, ivaPct, iva, total}`,
`totales {subtotal, iva, total, lineas}`, `lista {id, version, titulo, fechaLista, notas}`, `ultimoEvento`, `createdAt`, `updatedAt`.

### `volumen_pedidos/{id}/historial/{eventoId}` (append-only)
`estadoAnterior`, `estadoNuevo`, `usuarioId`, `usuarioNombre`, `rol`, `nota`, `timestamp`.

### `volumen_contadores/{prefijo}`
`valor` (int), `prefijo`, `creadoEn`, `actualizadoEn`.

Índices: ninguno compuesto (las consultas usan un solo campo).

## 7. Security Rules (`firestore.rules`, bloques `match /volumen_*`)

- Todo exige usuario **activo** con rol del módulo; el diseñador y los inactivos no ven nada.
- **Listas:** solo admin/superadmin crean, y solo junto con el puntero `vigente` apuntando a ellas con versión +1 en la **misma escritura**; nunca se editan ni se borran.
- **Contador:** arranca en 1, sube de a 1, no se borra.
- **Pedido (create):** a nombre propio, en `GENERADO`, con la lista **vigente**, campos cerrados (`hasOnly`), cliente y líneas presentes, evento espejo `ultimoEvento` coherente y **número = el incremento del contador hecho en esa misma escritura** (sin números repetidos ni inventados).
- **Pedido (update):** solo cambia `estado`/`ultimoEvento`/`updatedAt`, según la matriz de §2, con evento espejo del usuario y rol reales; anular exige motivo. El contenido es inmutable. Sin `delete`.
- **Historial:** solo se agrega junto con la escritura del pedido que lo origina (mismo `ultimoEvento`, misma hora del servidor); sin update/delete.
- **Límite conocido:** las Rules no pueden recalcular precios ni totales (no hay bucles). Esa garantía la dan el motor + `verificarPedido` en el cliente; las Rules garantizan autoría, lista vigente, numeración, estados e inmutabilidad.

Tests: `tests/volumen-rules.test.js` (emulador; ejecuta el **código real** de `servicios.js` con cada rol + escrituras maliciosas a mano).

## 8. Archivos

| Archivo | Qué hace |
|---|---|
| `volumen/ModuloVolumen.jsx` | Entrada: layout propio, navegación y rutas internas |
| `volumen/ContextoVolumen.jsx` | Lista vigente en tiempo real + carrito por usuario |
| `volumen/PaginaCotizar.jsx` | Búsqueda, escalas por producto, agregar |
| `volumen/PaginaCarrito.jsx` | Carrito por familia, cliente, totales, generar pedido |
| `volumen/PaginaPedidos.jsx` / `PaginaDetallePedido.jsx` | Lista y detalle (historial, PDF, acciones de estado) |
| `volumen/PaginaListaPrecios.jsx` | Lista vigente, editar/crear, revisar y publicar, versiones y restaurar |
| `volumen/EditorLista.jsx` | Editor del borrador: datos, familias, escalas (columnas) y precios por producto |
| `volumen/edicionLista.js` | Borrador: operaciones, conversión a lista con errores/avisos, comparación contra la vigente (puro) |
| `volumen/listaPrecios.js` | Lista publicable: interpretar precios, validar, formato de guardado, resumen (puro) |
| `volumen/precios.js` | Motor de precios (puro) |
| `volumen/busqueda.js` | Búsqueda sin tildes por código/descripción (puro) |
| `volumen/servicios.js` | Firestore: publicar lista, crear pedido, transiciones, queries |
| `volumen/pdfPedido.js` | PDF del pedido |
| `volumen/dominio.js` | Colecciones, roles, estados, transiciones |

## 9. Tests

- `npm test` (raíz): `tests/volumen-precios.test.js` (rangos, mix, mínimos, enteros, céntimos, verificación) y `tests/volumen-lista.test.js` (interpretación de precios, borrador ↔ lista sin pérdida, operaciones de edición, errores y avisos, ids de lo nuevo, diferencias contra la vigente, validación).
- `npm run test:rules` (emulador, JDK 11+): reglas de personalizados + `tests/volumen-rules.test.js`, en secuencia (`--no-file-parallelism`: ambos archivos limpian la misma base del emulador).

## 10. Despliegue

1. **Reglas primero:** `npm run deploy:rules`. Solo **agregan** bloques `volumen_*`; las reglas de personalizados quedan idénticas.
2. **App:** push a la rama de Netlify (build normal de `app/`).
3. **Lista de precios:** en producción ya está publicada la versión 1 (carga inicial única desde el Excel de la empresa). Todo cambio se hace en **Precios por volumen → Lista de precios → Editar precios y productos → Revisar y publicar**. En una base sin lista, un admin/superadmin la crea en el mismo lugar con **Crear la lista de precios**. No hay importación de Excel ni script de migración: el de la carga inicial se retiró.

## 11. Supuestos a confirmar con el negocio

- Rangos de escala según §3.2 (la escala rige hasta el mínimo de la siguiente − 1) y mínimo = escala más pequeña.
- Precios **sin IVA** ("más IVA") con IVA 13 % salvo que se cambie por producto.
- Vigencia del pedido impreso: 15 días (igual que la proforma de personalizados).
- Los nombres de familia de la versión 1 se sugirieron automáticamente en la carga inicial (el Excel no los traía): revisarlos y corregirlos en el panel.
- Un producto activo con precio < ₡10 por unidad de venta genera un aviso al publicar (no bloquea).
