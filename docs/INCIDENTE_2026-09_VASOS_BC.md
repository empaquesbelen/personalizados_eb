# Incidente 2026-09 — Vasos BC 12 cotizados a mitad de precio

> **Estado (2026-12-14):** el negocio decidió (2026-12-09) aplicar **solo correcciones 100 % seguras**, porque el sistema calculó bien con un dato de catálogo equivocado (fue un error de cantidades/datos, no del sistema). Esas correcciones están aplicadas, probadas y **desplegadas en producción el 2026-12-14** (§7.1, §11). Las salvaguardas grandes que se habían preparado el 2026-12-07 quedan **propuestas, no aplicadas** (§7.2); su código completo se guardó en un respaldo fuera del repositorio. Siguen pendientes las decisiones de la §10.
> **Alcance:** 5 cotizaciones de "Vasos BC 12 Digital · Cartón Doble Capa" (cod 231) cotizadas al **50 %** del precio correcto, más otros hallazgos de datos que salieron en la auditoría (§6).
> **Nota:** este repositorio es **público**. Este documento NO incluye montos, precios de catálogo ni nombres de personas; el impacto económico se obtiene con `npm run auditar` (§12) y se maneja internamente.

Horas en **UTC** (Costa Rica = UTC−6).

---

## 1. Resumen

Un producto del catálogo se cargó con el **mínimo equivocado**: el precio correspondía a un lote de **2 500** unidades, pero el producto quedó con mínimo **5 000** (deducido de las cotizaciones guardadas; ver §3, "De dónde sale cada dato"). El sistema calcula `precio de la línea = precio del lote ÷ mínimo × cantidad`, así que **toda cantidad salió a mitad de precio** durante un mes. La cotización EMA2909-07 (10 000 unidades) es la que se detectó, pero hay otras cuatro.

El sistema calculó bien con un dato malo. El problema de fondo es que **nada ayudaba a ver el error ni dejaba rastro**:
- el catálogo no mostraba el precio por unidad;
- no comparaba con las otras escalas;
- no pedía confirmación;
- no registraba quién cambió qué.

La corrección del producto (un mes después) tampoco dejó rastro, y nadie revisó las cotizaciones ya hechas.

Además se encontró que:
- la **cantidad se puede escribir libremente** en las líneas, y la app la ajusta al múltiplo del mínimo sin avisar (§9);
- EMA2909-07 fue **modificada a mano en la consola de Firebase** el 2026-12-03, sin dejar registro y dejando la línea incoherente.

---

## 2. Cómo se calcula una línea (para entender el error)

- En el catálogo, `precioSinIVA` es el precio de **todo el lote mínimo** (`minimo` unidades), en colones o USD.
- El precio por unidad es `precioSinIVA ÷ minimo`.
- La línea vale `precio por unidad × cantidad`, y la cantidad debe ser **múltiplo del mínimo**.

Si el precio de 2 500 unidades se guarda con `minimo = 5 000`, el precio por unidad queda a la mitad. El sistema lo multiplica fielmente por cualquier cantidad, así que nada "se ve raro" en la cotización. Detalle completo: [ARQUITECTURA.md §4 — Cantidad y precio de una línea](ARQUITECTURA.md).

---

## 3. Cronología

| Fecha (UTC) | Qué pasó |
|---|---|
| 2026-07-23 | Importación del catálogo desde el Google Sheets (224 productos). Entran **cod 30** y **cod 48** con precio 0: en el Sheet no tienen precio (ver §6). |
| 2026-09-14 18:03:44 | Se crea el **cod 231** (Vasos BC 12 Digital · Cartón Doble Capa) directamente en el sistema nuevo (no viene del Sheet). Las cotizaciones de las semanas siguientes lo copiaron con **mínimo 5 000** y el mismo precio en USD que hoy tiene el lote de **2 500**. |
| 2026-09-23 | **EMA2309-05** y **EMA2309-06**: 5 000 u cada una, al 50 %. |
| 2026-09-29 20:33:24 | **EMA2909-07**: 10 000 u (dos "lotes" de 5 000), al 50 %. |
| 2026-10-02 | **EMA0210-02**: 5 000 u, al 50 %. |
| 2026-10-06 | **EMA0610-01**: 5 000 u, al 50 %. |
| 2026-10-14 23:10:21 | Última escritura del documento del cod 231. Desde la cotización siguiente (23:11:00) todas usan **mínimo 2 500** con el mismo precio en USD. El cambio de mínimo ocurrió entre el 06-10 22:21 y esta hora, casi seguro en esta escritura. No queda registro de quién ni de qué cambió, y no se revisaron las cotizaciones anteriores. |
| 2026-11-16 21:30:12 | **EMA1611-05** incluye 2 000 "Bandejas 5 lb" (cod 48) a **₡0**: el producto está activo con precio 0 y el sistema lo permitía. |
| 2026-12-03 17:28:38 | **EMA2909-07 se modifica fuera de la app** (consola de Firebase / Admin SDK): cantidad 10 000 → 5 000 y mínimo 5 000 → 2 500, **sin tocar los montos ni el precio unitario**. No queda evento en `historial_estados` y `updatedAt` sigue en 2026-09-29. |
| 2026-12-07 | Análisis y auditoría de solo lectura de producción. Se preparan salvaguardas en todas las capas (§7). |
| 2026-12-09 | El negocio decide aplicar solo las correcciones 100 % seguras (§7.1). Las salvaguardas grandes quedan propuestas, sin aplicar (§7.2). |

**Cómo se sabe lo de EMA2909-07.** Los montos guardados no cuadran con la cantidad actual:
- El total guardado es exactamente `precio unitario × 10 000`.
- El precio unitario guardado es `total del lote ÷ 5 000`.

O sea, la línea original era 10 000 u con mínimo 5 000. La auditoría detecta la escritura externa comparando la hora real de la última escritura del documento (`updateTime`, metadato de Firestore) con el campo `updatedAt` que escribe la app.

**De dónde sale cada dato.** No había registro de cambios del catálogo. Todo sale de leer Firestore (solo lectura, Admin SDK) y cruzar tres fuentes:
- **Observado:**
  - las fechas: metadatos `createTime`/`updateTime` del documento, que Firestore guarda solo; no guarda versiones anteriores ni quién escribió;
  - los valores actuales del producto;
  - la copia del producto que guarda cada línea de cotización (código, mínimo, cantidad, montos) y el tipo de cambio de cada cotización;
  - el cod 231 no existe en el Google Sheet (BaseDatos).
- **Deducido con evidencia fuerte:** que el catálogo tuvo mínimo 5 000 entre el 14-09 y el 14-10. Cuatro cotizaciones de fechas distintas lo copiaron así, y su precio de lote dividido entre su tipo de cambio da el mismo valor en USD que el catálogo actual.
- **Deducido, pendiente de confirmar con la lista de precios del proveedor:** que ese precio era el del lote de 2 500 (o sea, que el error fue el mínimo y no el precio). Se apoya en tres cosas:
  - la corrección del 14-10 dejó mínimo 2 500 con el mismo precio, y así se ha cotizado desde entonces;
  - coincide con lo reportado por el negocio;
  - con mínimo 5 000, el vaso de doble capa salía más barato por unidad que el de pared sencilla del mismo tamaño (cod 229).
- **Sin dato:** quién creó el producto y quién lo corrigió.

---

## 4. Causa raíz

1. **Error de carga en el catálogo:** el precio del lote de 2 500 quedó con mínimo 5 000 (falta confirmar el precio con la lista del proveedor; ver §3).
2. **Sin salvaguardas en el catálogo:** la pantalla no mostraba el precio por unidad, no comparaba con productos parecidos, no pedía confirmación al cambiar precio o mínimo, y no guardaba historial. Hoy muestra el precio por unidad (§7.1); lo demás sigue igual (§7.2).
   - Con el dato malo, el vaso de **doble capa** salía **más barato por unidad** que el de **pared sencilla** del mismo tamaño. Era una señal clara, pero no se veía en ninguna parte.
3. **Correcciones sin rastro ni seguimiento:** el arreglo del 14-10 no dejó registro y nadie revisó las cotizaciones afectadas.
4. **Cantidad escribible:** el campo de cantidad acepta texto libre (teclado, pegar, rueda del mouse), y al salir del campo la app lo sube al múltiplo del mínimo sin avisar. Lo que se ve al escribir puede no ser lo que queda cotizado.
   - En este incidente las cantidades sí eran múltiplos, pero es un riesgo del mismo tipo. Se decidió no cambiarlo (§7.2).
5. **Cambios directos en la base de datos:** la consola de Firebase y el Admin SDK **no pasan por las Security Rules**. Una edición manual puede dejar una cotización incoherente y sin registro, como pasó con EMA2909-07.

---

## 5. Cotizaciones afectadas (cod 231)

| Cotización | Fecha | Cantidad | Cobrado vs. correcto | Estado |
|---|---|---|---|---|
| EMA2309-05 | 2026-09-23 | 5 000 | 50 % | GENERADA |
| EMA2309-06 | 2026-09-23 | 5 000 | 50 % | GENERADA |
| EMA2909-07 | 2026-09-29 | 10 000 (hoy dice 5 000, ver §3) | 50 % | GENERADA |
| EMA0210-02 | 2026-10-02 | 5 000 | 50 % | GENERADA |
| EMA0610-01 | 2026-10-06 | 5 000 | 50 % | GENERADA |

Todas las cotizaciones del cod 231 posteriores al 2026-10-14 23:10 están bien.

---

## 6. Otros hallazgos de la auditoría (2026-12-07)

Alcance: 598 cotizaciones, 1 236 líneas y 274 productos de catálogo (270 activos).

**Graves**
- **cod 30** "Bolsas Papel 10" y **cod 48** "Bandejas 5 lb" están **activos con precio 0** desde la importación.
  - EMA1611-05 cotizó 2 000 bandejas a **₡0**. Es la única línea en cero de todo el historial.
  - Con la corrección aplicada (§7.1) ya no se puede cotizar un producto con precio 0, y el módulo Catálogo avisa qué productos activos no tienen precio.
- **Papel Encerado 8x10:** escalas invertidas.
  - El lote de 2 000 (cod 74) sale **más barato por unidad** que los de 5 000 (cod 75) y 8 000 (cod 76).
  - Probablemente uno de los tres precios está mal.
- **EMA2909-07:** línea incoherente tras la edición manual (§3).

**A revisar**
- **AAR2010-01** y **JOR2310-01** (Papel Higiénico 400m, cod 242/243):
  - se cotizaron con mínimo 200/300 (hoy el catálogo dice 100/200);
  - el precio unitario quedó 19–25 % **por encima** del catálogo de hoy.
- **SUP1011-01** (cod 38): mínimo 30 000 cotizado y hoy 20 000, con el mismo precio unitario. Probablemente es solo un cambio del catálogo.
- **67 líneas** con precio unitario distinto en más de 0,5 % al catálogo de hoy.
  - Es esperable por tipo de cambio y actualizaciones de precio.
  - Dos casos extremos: **SUP1811-01** (cod 89, 52 % del precio de hoy) y **JUL2610-02** (cod 101, 140 %).
- **Rastro del catálogo:** ninguno de los 274 productos tiene registro de quién lo modificó. La versión actual tampoco lo registra: el historial del catálogo quedó entre las propuestas no aplicadas (§7.2).

---

## 7. Qué se cambió

El 2026-12-07 se prepararon salvaguardas en todas las capas: interfaz, verificación antes de guardar, catálogo, Security Rules y auditoría. El 2026-12-09 el negocio decidió aplicar **solo correcciones 100 % seguras**, porque el sistema calculó bien con un dato de catálogo equivocado. Una corrección se consideró segura si cumple tres condiciones:
- no cambia ningún flujo de trabajo válido;
- no requiere desplegar Security Rules;
- solo bloquea algo claramente inválido, y siempre con un mensaje visible.

### 7.1 Aplicado (desplegado el 2026-12-14)

1. **Nunca se cotiza gratis.** `calcularLinea` (`app/src/services/calculo.js`) rechaza la línea si el precio del producto es ≤ 0 o no es un número.
   - La fila queda en rojo con el motivo: "El producto no tiene un precio válido en el catálogo (debe ser mayor que 0)" (`app/src/components/TablaProductosCotizacion.jsx`).
   - Generar (Cotizador) y Guardar (edición del backoffice) ya se bloqueaban con cualquier línea inválida, pero no se veía por qué. Ahora se ve.
   - Los productos con precio válido se calculan igual que antes.
2. **Módulo Catálogo, solo visualización** (`app/src/pages/Catalogo.jsx`):
   - la tabla muestra el **mínimo (lote)**, el **precio del lote** y una columna nueva con el **precio por unidad** (`precioUnitarioCatalogo` en `app/src/services/catalogo.js`);
   - los productos sin precio aparecen en rojo, y un aviso lista los activos sin precio válido;
   - el formulario aclara que el precio es el de **todo el lote mínimo** y muestra un resumen en vivo: "₡X por N unidades = ₡Y por unidad (sin IVA)";
   - el mínimo debe ser un entero ≥ 1. Antes, un mínimo vacío se guardaba como 1 sin avisar.
3. **Cambios de precio en el historial.** Al editar una cotización, la nota del evento en `historial_estados` registra también los cambios de **precio unitario sin IVA** de cada línea, no solo los de cantidad (`resumirEdicionContenido` en `app/src/services/cotizaciones.js`). Solo cambia el texto de la nota.
4. **Auditoría de solo lectura** (`npm run auditar`, §12). `tools/auditarCotizaciones.js` usa las verificaciones de `tools/verificacionCotizacion.js`; la app no las ejecuta. Detecta:
   - productos activos con precio ≤ 0 o mínimo inválido;
   - escalas invertidas, duplicadas o con la firma de este incidente (un lote grande que cuesta en total lo mismo o menos que uno chico);
   - cotizaciones con montos incoherentes;
   - **cotizaciones modificadas fuera de la app**;
   - líneas cotizadas con un mínimo distinto del que hoy tiene el catálogo;
   - precios unitarios distintos del catálogo de hoy.

   Termina con código 2 si hay hallazgos graves.
5. **Documentación:** este documento, `CLAUDE.md` (reglas 7 y 10), `ARQUITECTURA.md` y `MAPA_SISTEMA.md`.

Ninguna de estas correcciones requiere desplegar Security Rules ni modifica datos guardados.

### 7.2 Propuesto, NO aplicado (decisión 2026-12-09)

Estas salvaguardas se programaron y probaron, pero **no se aplicaron**: cambian flujos diarios o exigen un despliegue coordinado de reglas, y el incidente fue un error de datos del catálogo, no del sistema. El código quedó en un respaldo fuera del repositorio, por si se decide aplicarlas más adelante.
- **Cantidad solo con − / +**, sin campo escribible, y `validarCantidad` estricta: entero, múltiplo del mínimo, sin redondear.
- **Verificación antes de Generar y Guardar:**
  - releer del servidor los productos usados y no guardar si alguno cambió;
  - comprobar la aritmética de cada línea y los totales (`verificarCotizacion`);
  - exigir que el total en pantalla coincida con el que se guarda;
  - vencer la caché del catálogo a los 10 minutos.
- **Edición del backoffice:**
  - identificar cada línea por `catalogoId` en lugar de por combinación;
  - conservar el precio cotizado o confirmar el vigente (panel "Precios distintos a los cotizados");
  - conservar la `condicion` de cada línea;
  - registrar `ultimaEdicion` (quién y cuándo) en la cotización.
- **Catálogo:** confirmación al cambiar precio, mínimo o moneda; alertas de escalas y tabla de productos similares en el formulario; historial de cambios por producto.
- **Procedencia de cada línea nueva** (`catalogoId`, `precioCatalogo`, `monedaCatalogo`, `precioLoteSinIVA`) y `esquema: 2` en las cotizaciones.
- **Security Rules nuevas:** rastro obligatorio al escribir el catálogo y al editar cotizaciones, precio > 0 en productos activos, *create* más estricto y transiciones de estado que no pueden tocar el contenido.

---

## 8. Cómo se verificó

Verificación del 2026-12-09, con solo las correcciones de §7.1:
- **Tests unitarios (Vitest):** 571 de 571 en los 8 archivos de tests del cotizador. Entre ellos:
  - `calculo.test.js`: precio 0, negativo o no numérico deja la línea inválida, también en USD; el caso del incidente (10 000 u de un lote de 2 500 = 4 lotes) se calcula bien;
  - `tabla-productos.test.js`: la tabla real muestra el motivo en la fila sin precio, no marca las válidas y conserva el campo de cantidad;
  - `catalogo.test.js`: precio por unidad del catálogo;
  - `mejoras-backoffice.test.js`: la nota de edición registra el cambio de precio unitario, y un cambio solo de cantidad no aparece como cambio de precio;
  - `verificacion-auditoria.test.js`: las verificaciones de la auditoría detectan la EMA2909-07 editada en la consola.
- **Security Rules en el emulador** (`npm run test:rules`, JDK 17): 189 de 189. Las reglas no cambiaron.
- **Lint** (oxlint, código del cotizador): 0 errores; 3 advertencias que ya existían.
- **Build** de la app: correcto.
- **Auditoría de producción** (solo lectura) el 2026-12-07: resultados en §5 y §6.

---

## 9. Límites conocidos (lo que todavía NO está cubierto)

- **La cantidad se escribe a mano.** Al salir del campo, la app la sube al siguiente múltiplo del mínimo (`ajustarCantidad`) sin avisar. Hay que revisar la tabla antes de generar.
- **No se verifica contra el servidor antes de guardar.** Si alguien cambia un producto mientras otra persona cotiza, se guarda el dato que la pantalla tenía en caché.
- **Editar una cotización guardada la recalcula con el catálogo de hoy** (el tipo de cambio de la cotización se conserva):
  - cada línea se busca por combinación (producto, tamaño, impresiones y material) y se toma la primera coincidencia: si hay varias escalas con la misma combinación, puede quedar otra;
  - la cantidad se ajusta al mínimo vigente;
  - no hay opción de conservar el precio cotizado;
  - se pierde la `condicion` guardada en cada línea, y el PDF la vuelve a deducir por nombre y material.

  Desde esta versión, los cambios de precio unitario quedan escritos en la nota del historial (§7.1).
- **El catálogo no tiene historial ni pide confirmación.** No queda registro de quién cambió un precio o un mínimo.
- **Un producto puede seguir activo con precio 0.** El formulario exige precio > 0 al guardar, pero ni el interruptor de activo ni las Rules lo impiden (así quedaron los de la importación). Ya no se puede cotizar, y el módulo Catálogo lo señala.
- **Las Rules no recalculan los montos línea por línea** (límite de expresiones de Firestore Rules). Un usuario con rol válido que se salte la interfaz podría escribir montos incoherentes; la auditoría lo marcaría.
- **El sistema no puede saber cuál es el precio correcto.** Si un precio se carga mal pero con un valor plausible, solo una revisión del negocio lo detecta. Ver el precio por unidad en el módulo Catálogo ayuda a notarlo, pero no lo impide.
- **Consola de Firebase / Admin SDK:** no pasan por las Rules. Quien tenga acceso al proyecto en Google Cloud puede editar datos sin rastro.
  - **Mitigación:** reducir al mínimo los usuarios con rol Owner/Editor en el proyecto y tratar la consola como **solo lectura** por política. Corregir datos **siempre desde la app**.
  - En las cotizaciones, la auditoría detecta estas escrituras, salvo que ocurran en los 2 s siguientes a la creación del documento o que alguien ajuste también `updatedAt` a mano. En el catálogo no puede detectarlas: no hay rastro con qué comparar.

---

## 10. Pendientes y decisiones del negocio

Todo arreglo de datos se hace **desde la app** (las correcciones ya están desplegadas), para que quede en el historial. **No usar la consola de Firebase.**

Antes de decidir, tener en cuenta que **editar una cotización la recalcula completa con el catálogo de hoy** (§9). No hay forma de conservar el precio cotizado, y el cambio de precio unitario queda en la nota del historial. Para dejar una cotización como registro histórico, **no editarla**. Al editar, revisar en la tabla que cada línea quedó con el producto y el mínimo correctos antes de guardar.

1. **EMA2909-07:** decidir si son 10 000 u o 5 000 u. Hoy la línea es incoherente (§3).
   - **10 000 u:** en el detalle → Editar, escribir 10 000 en la cantidad y guardar.
   - **5 000 u:** en el detalle → Editar y guardar.

   En los dos casos se recalcula al precio de hoy y la línea queda coherente.
2. **EMA2309-05, EMA2309-06, EMA0210-02 y EMA0610-01:** decidir si se recotizan al precio correcto (Editar y guardar) o quedan como registro histórico (no editarlas).
3. **EMA1611-05:** poner el precio correcto del cod 48 en Catálogo y luego editar la cotización y guardar, o quitar la línea. Mientras el cod 48 no tenga precio, la edición muestra el motivo en la línea y no deja guardar.
4. **Catálogo:**
   - cod 30 y cod 48: poner precio o desactivar;
   - Papel Encerado 8x10 (cod 74/75/76): revisar cuál precio está mal.
5. **Revisar** AAR2010-01, JOR2310-01, SUP1011-01, SUP1811-01 y JUL2610-02.
6. **Accesos:** revisar quién tiene acceso de Owner/Editor al proyecto `cotizador-personalizados` (Google Cloud / Firebase).
7. **Salvaguardas propuestas (§7.2):** decidir más adelante si se aplica alguna. Las que tocan Security Rules exigen desplegar app y reglas de forma coordinada.

---

## 11. Despliegue

Las correcciones de §7.1 son solo de la app: **no hay que desplegar Security Rules**.
1. `npm test` en la raíz y, en `app/`, `npm run lint` y `npm run build`.
2. Push a `main` → Netlify despliega la app.
3. Pedir a todos que **recarguen** (F5). Hasta recargar, las pestañas abiertas siguen con la versión anterior, que funciona igual que antes (sin el bloqueo del precio 0).

---

## 12. Operación: auditoría periódica

```bash
npm run auditar                                   # todo el historial
npm run auditar -- --desde 2026-12-01             # desde una fecha (hora de Costa Rica)
npm run auditar -- --json C:/ruta/fuera/del/repo/informe.json
```

- Requiere `secrets/serviceAccountKey.json`, que **nunca** se sube al repo.
- Es solo lectura. Las verificaciones de montos están en `tools/verificacionCotizacion.js`, con tests en `tests/verificacion-auditoria.test.js`; la app no las usa.
- Recomendado: correrla **cada semana** y **antes y después** de cualquier cambio masivo de catálogo.
- El informe JSON incluye montos y nombres: **guardarlo fuera del repositorio**.
