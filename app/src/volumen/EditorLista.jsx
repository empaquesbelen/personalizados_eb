// ============================================================
// Editor de la lista de precios por volumen (BORRADOR) — panel del admin.
// ------------------------------------------------------------
// La lista se mantiene SOLO desde aquí (no se importa de Excel):
//  - Lista: título, fecha y notas (salen en el carrito y en el detalle del pedido; no en el PDF).
//  - Familias: nombre, unidad de venta, mix, orden; agregar y quitar.
//  - ESCALAS de volumen: columnas de la familia (cantidad mínima de cada
//    rango); agregar, cambiar la cantidad y quitar.
//  - Productos: código, descripción, un precio por escala, IVA y activo;
//    agregar, mover a otra familia y quitar.
// Trabaja sobre el borrador de edicionLista.js: lo escrito se guarda tal cual
// (texto) y cada error se marca en su celda. Nada se publica desde aquí.
// ============================================================
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { normalizarTexto } from './busqueda.js';
import { interpretarCantidad } from './precios.js';
import { TASAS_IVA } from './dominio.js';
import { formatoEntero } from './formato.js';
import { ICONO } from './iconos.jsx';
import {
  agregarEscala,
  agregarFamilia,
  agregarNota,
  agregarProducto,
  cambiarDato,
  cambiarEscala,
  cambiarFamilia,
  cambiarNota,
  cambiarPrecio,
  cambiarProducto,
  moverFamilia,
  moverProducto,
  ordenarEscalas,
  preciosEnEscala,
  quitarEscala,
  quitarFamilia,
  quitarNota,
  quitarProducto,
  UNIDADES_SUGERIDAS,
} from './edicionLista.js';

const MOTIVO_INACTIVO = { precio_sospechoso: 'Precio sospechoso', manual: 'Desactivado' };
const MAX_ERRORES_VISIBLES = 40;

function plural(n, uno, varios) {
  return `${formatoEntero(n)} ${n === 1 ? uno : varios}`;
}

/** Rango legible de cada columna (clave → "25–49" | "100+"), como en el catálogo. */
function rangosDeColumnas(escalas) {
  const validas = escalas
    .map((e) => ({ clave: e.clave, r: interpretarCantidad(e.texto) }))
    .filter((x) => x.r.ok)
    .map((x) => ({ clave: x.clave, min: x.r.cantidad }))
    .sort((a, b) => a.min - b.min);
  const rangos = new Map();
  validas.forEach((x, i) => {
    const sig = validas.slice(i + 1).find((y) => y.min > x.min);
    rangos.set(x.clave, sig ? `${formatoEntero(x.min)}–${formatoEntero(sig.min - 1)}` : `${formatoEntero(x.min)}+`);
  });
  return rangos;
}

function textoDescartados(mins) {
  return mins.map((m) => (Number.isFinite(m) ? formatoEntero(m) : 'sin cantidad')).join(', ');
}

// ---------------- Una familia ----------------

function Familia({
  familia: f,
  posicion,
  total,
  productos,
  totalProductos,
  activos,
  otras,
  abierta,
  onAlternar,
  info,
  invalido,
  enfocar,
  setEnfocar,
  borrador,
  onCambiar,
  onAbrirFamilia,
  deshabilitado,
}) {
  const nombre = f.nombre.trim() || 'Familia sin nombre';
  const unidad = f.unidad.trim();
  const errores = info?.errores || [];
  const avisos = info?.avisos || [];
  const rangos = rangosDeColumnas(f.escalas);
  const cuerpoId = `vol-fam-cuerpo-${f.id}`;
  const escalasTexto = f.escalas.map((e) => e.texto.trim()).filter(Boolean).join(' · ') || 'sin escalas';

  function quitar() {
    const msg = totalProductos
      ? `¿Quitar la familia "${nombre}" y sus ${plural(totalProductos, 'producto', 'productos')}? Dejan de poder cotizarse cuando publiques la lista (los pedidos ya generados no cambian).`
      : `¿Quitar la familia "${nombre}"?`;
    if (!window.confirm(msg)) return;
    onCambiar(quitarFamilia(borrador, f.id));
  }
  function nuevaEscala() {
    const nb = agregarEscala(borrador, f.id);
    const escalas = nb.familias.find((x) => x.id === f.id).escalas;
    onCambiar(nb);
    setEnfocar(`escala:${escalas[escalas.length - 1].clave}`);
  }
  function quitarColumna(e) {
    const n = preciosEnEscala(borrador, f.id, e.clave);
    const cual = e.texto.trim() || '(sin cantidad)';
    if (n > 0 && !window.confirm(`Se borran ${plural(n, 'precio', 'precios')} de la escala ${cual} en "${nombre}". ¿Continuar?`)) return;
    onCambiar(quitarEscala(borrador, f.id, e.clave));
  }
  function nuevoProducto() {
    const nb = agregarProducto(borrador, f.id);
    const id = nb.productos[nb.productos.length - 1].id;
    onCambiar(nb);
    setEnfocar(`producto:${id}`);
  }
  function quitarFila(p) {
    const vacio = p.nuevo && !p.codigo.trim() && !p.descripcion.trim() && !Object.values(p.precios).some((t) => String(t).trim());
    const cual = `${p.codigo.trim() || 'este producto'}${p.descripcion.trim() ? ` — ${p.descripcion.trim()}` : ''}`;
    if (!vacio && !window.confirm(`¿Quitar ${cual} de la lista? Deja de poder cotizarse cuando publiques (los pedidos ya generados no cambian).`)) {
      return;
    }
    onCambiar(quitarProducto(borrador, p.id));
  }
  function mover(p, destinoId) {
    if (!destinoId) return;
    const { borrador: nb, descartados } = moverProducto(borrador, p.id, destinoId);
    const destino = otras.find((x) => x.id === destinoId);
    const nombreDestino = destino?.nombre.trim() || 'la otra familia';
    if (
      descartados.length &&
      !window.confirm(
        `"${nombreDestino}" no tiene ${descartados.length === 1 ? 'la escala' : 'las escalas'} ${textoDescartados(descartados)}: ${
          descartados.length === 1 ? 'ese precio se pierde' : 'esos precios se pierden'
        }. ¿Mover igual?`,
      )
    ) {
      return;
    }
    onCambiar(nb);
    onAbrirFamilia(destinoId);
  }

  return (
    <section
      className={`vol-ed-familia${errores.length ? ' vol-ed-familia--error' : ''}`}
      id={`vol-fam-${f.id}`}
      aria-label={f.nombre.trim() ? `Familia ${f.nombre.trim()}` : 'Familia sin nombre'}
    >
      <div className="vol-ed-cab">
        <button type="button" className="vol-ed-toggle" aria-expanded={abierta} aria-controls={cuerpoId} onClick={onAlternar}>
          <span className="vol-ed-caret" aria-hidden="true">
            {abierta ? '▾' : '▸'}
          </span>
          <span className="vol-ed-nombre">{nombre}</span>
        </button>
        <span className="vol-ed-meta">
          {f.mix && <span className="vol-chip vol-chip--mix">Mix</span>}
          <span>
            Escalas {escalasTexto}
            {unidad ? ` ${unidad}` : ''}
          </span>
          <span>
            {formatoEntero(activos)}/{plural(totalProductos, 'producto', 'productos')} activos
          </span>
          {errores.length > 0 && <span className="vol-chip vol-chip--inactivo">{plural(errores.length, 'error', 'errores')}</span>}
          {avisos.length > 0 && <span className="vol-chip vol-chip--aviso">{plural(avisos.length, 'aviso', 'avisos')}</span>}
        </span>
        <span className="vol-ed-cab-acciones">
          <button
            type="button"
            className="vol-ed-icono"
            onClick={() => onCambiar(moverFamilia(borrador, f.id, -1))}
            disabled={deshabilitado || posicion === 0}
            aria-label={`Subir la familia ${nombre}`}
            title="Subir"
          >
            ↑
          </button>
          <button
            type="button"
            className="vol-ed-icono"
            onClick={() => onCambiar(moverFamilia(borrador, f.id, 1))}
            disabled={deshabilitado || posicion === total - 1}
            aria-label={`Bajar la familia ${nombre}`}
            title="Bajar"
          >
            ↓
          </button>
          <button type="button" className="btn btn-ghost btn-chico vol-ed-peligro" onClick={quitar} disabled={deshabilitado}>
            {ICONO.basura}
            Quitar familia
          </button>
        </span>
      </div>

      {abierta && (
        <div className="vol-ed-cuerpo" id={cuerpoId}>
          <div className="vol-ed-campos-familia">
            <label className="campo">
              <span>Nombre de la familia</span>
              <input
                type="text"
                value={f.nombre}
                onChange={(e) => onCambiar(cambiarFamilia(borrador, f.id, { nombre: e.target.value }))}
                aria-invalid={invalido(f.id, null, 'nombre')}
                autoFocus={enfocar === `familia:${f.id}`}
                disabled={deshabilitado}
              />
            </label>
            <label className="campo">
              <span>Unidad de venta</span>
              <input
                type="text"
                list="vol-unidades"
                value={f.unidad}
                onChange={(e) => onCambiar(cambiarFamilia(borrador, f.id, { unidad: e.target.value }))}
                placeholder="cajas, bultos, kilos…"
                aria-invalid={invalido(f.id, null, 'unidad')}
                disabled={deshabilitado}
              />
            </label>
            <label className="vol-check vol-ed-mix">
              <input
                type="checkbox"
                checked={f.mix === true}
                onChange={(e) => onCambiar(cambiarFamilia(borrador, f.id, { mix: e.target.checked }))}
                disabled={deshabilitado}
              />
              <span>
                <strong>Mix</strong>: la escala se decide sumando las cantidades de todos los productos de la familia
              </span>
            </label>
          </div>

          <div className="vol-ed-escalas-barra">
            <span>
              <strong>Escalas de volumen</strong>: cantidad mínima de cada rango{unidad ? ` (en ${unidad})` : ''}. Precios por
              unidad de venta, <strong>en colones y sin IVA</strong>.
            </span>
            <button type="button" className="btn btn-ghost btn-chico" onClick={nuevaEscala} disabled={deshabilitado}>
              {ICONO.mas}
              Agregar escala
            </button>
          </div>

          <div className="vol-tabla-wrap">
            <table className="vol-tabla vol-ed-grilla">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Descripción</th>
                  {f.escalas.map((e, i) => (
                    <th key={e.clave} className="vol-ed-col-escala">
                      <div className="vol-ed-escala">
                        <input
                          type="text"
                          inputMode="numeric"
                          className="vol-ed-input vol-ed-input--num"
                          value={e.texto}
                          placeholder="Cant."
                          onChange={(ev) => onCambiar(cambiarEscala(borrador, f.id, e.clave, ev.target.value))}
                          onBlur={() => onCambiar(ordenarEscalas(borrador, f.id))}
                          aria-label={`Cantidad mínima de la escala ${i + 1} de ${nombre}`}
                          aria-invalid={invalido(f.id, null, `escala:${e.clave}`)}
                          autoFocus={enfocar === `escala:${e.clave}`}
                          disabled={deshabilitado}
                        />
                        <button
                          type="button"
                          className="vol-ed-x"
                          onClick={() => quitarColumna(e)}
                          aria-label={`Quitar la escala ${e.texto.trim() || i + 1} de ${nombre}`}
                          title="Quitar esta escala"
                          disabled={deshabilitado}
                        >
                          ×
                        </button>
                      </div>
                      <small className="vol-ed-rango">{rangos.get(e.clave) || '—'}</small>
                    </th>
                  ))}
                  <th>IVA</th>
                  <th>Activo</th>
                  <th>
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {productos.map((p) => {
                  const etiqueta = p.codigo.trim() || 'producto nuevo';
                  const tasas = TASAS_IVA.includes(Number(p.ivaPct)) ? TASAS_IVA : [...TASAS_IVA, Number(p.ivaPct)];
                  const clase = info?.filasError.has(p.id) ? 'vol-fila-error' : info?.filasAviso.has(p.id) ? 'vol-fila-aviso' : undefined;
                  return (
                    <tr key={p.id} className={clase}>
                      <td>
                        <input
                          type="text"
                          className="vol-ed-input vol-ed-input--cod"
                          value={p.codigo}
                          placeholder="Código"
                          onChange={(e) => onCambiar(cambiarProducto(borrador, p.id, { codigo: e.target.value }))}
                          aria-label={`Código de ${etiqueta}`}
                          aria-invalid={invalido(f.id, p.id, 'codigo')}
                          autoFocus={enfocar === `producto:${p.id}`}
                          disabled={deshabilitado}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="vol-ed-input vol-ed-input--desc"
                          value={p.descripcion}
                          placeholder="Descripción"
                          onChange={(e) => onCambiar(cambiarProducto(borrador, p.id, { descripcion: e.target.value }))}
                          aria-label={`Descripción de ${etiqueta}`}
                          aria-invalid={invalido(f.id, p.id, 'descripcion')}
                          disabled={deshabilitado}
                        />
                      </td>
                      {f.escalas.map((e) => (
                        <td key={e.clave}>
                          <input
                            type="text"
                            inputMode="decimal"
                            className="vol-ed-input vol-ed-input--precio"
                            value={p.precios[e.clave] ?? ''}
                            placeholder="—"
                            onChange={(ev) => onCambiar(cambiarPrecio(borrador, p.id, e.clave, ev.target.value))}
                            aria-label={`Precio de ${etiqueta} desde ${e.texto.trim() || '?'}${unidad ? ` ${unidad}` : ''}`}
                            aria-invalid={invalido(f.id, p.id, `precio:${e.clave}`) || invalido(f.id, p.id, 'precios')}
                            disabled={deshabilitado}
                          />
                        </td>
                      ))}
                      <td>
                        <select
                          className="vol-select-tabla"
                          value={Number(p.ivaPct)}
                          onChange={(e) => onCambiar(cambiarProducto(borrador, p.id, { ivaPct: Number(e.target.value) }))}
                          aria-label={`IVA de ${etiqueta}`}
                          disabled={deshabilitado}
                        >
                          {tasas.map((t) => (
                            <option key={t} value={t}>
                              {t} %
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <label className="vol-check">
                          <input
                            type="checkbox"
                            checked={p.activo === true}
                            onChange={(e) =>
                              onCambiar(
                                cambiarProducto(
                                  borrador,
                                  p.id,
                                  e.target.checked ? { activo: true, inactivoMotivo: null } : { activo: false, inactivoMotivo: 'manual' },
                                ),
                              )
                            }
                            aria-label={`${etiqueta} activo`}
                            disabled={deshabilitado}
                          />
                          {p.activo ? 'Sí' : 'No'}
                        </label>
                        {!p.activo && p.inactivoMotivo && (
                          <span className="vol-chip vol-chip--inactivo vol-ed-motivo">{MOTIVO_INACTIVO[p.inactivoMotivo] || p.inactivoMotivo}</span>
                        )}
                      </td>
                      <td>
                        <div className="vol-ed-acciones">
                          {otras.length > 0 && (
                            <select
                              className="vol-select-tabla"
                              value=""
                              onChange={(e) => mover(p, e.target.value)}
                              aria-label={`Mover ${etiqueta} a otra familia`}
                              disabled={deshabilitado}
                            >
                              <option value="">Mover a…</option>
                              {otras.map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.nombre.trim() || 'Familia sin nombre'}
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            type="button"
                            className="vol-quitar"
                            onClick={() => quitarFila(p)}
                            aria-label={`Quitar ${etiqueta}`}
                            title="Quitar producto"
                            disabled={deshabilitado}
                          >
                            {ICONO.basura}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="vol-ed-pie-familia">
            <button type="button" className="btn btn-ghost btn-chico" onClick={nuevoProducto} disabled={deshabilitado}>
              {ICONO.mas}
              Agregar producto
            </button>
            {productos.length < totalProductos && (
              <span className="vol-ayuda">
                Se muestran {formatoEntero(productos.length)} de {formatoEntero(totalProductos)} (búsqueda activa).
              </span>
            )}
          </div>

          {errores.length > 0 && (
            <ul className="vol-errores vol-ed-mensajes">
              {errores.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}
          {avisos.length > 0 && (
            <ul className="vol-avisos vol-ed-mensajes">
              {avisos.map((m) => (
                <li key={m} className="advertencia">
                  {m}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------- Editor completo ----------------

/**
 * @param {{borrador:object, onCambiar:(b:object)=>void, errores:Array, avisos:Array, deshabilitado?:boolean}} props
 *   `errores`/`avisos` = los de listaDesdeBorrador(borrador).
 */
export default function EditorLista({ borrador, onCambiar, errores, avisos, deshabilitado = false }) {
  const [filtro, setFiltro] = useState('');
  const filtroDiferido = useDeferredValue(filtro);
  const [abiertas, setAbiertas] = useState(() => new Set());
  const [enfocar, setEnfocar] = useState(null); // 'familia:<id>' | 'escala:<clave>' | 'producto:<id>'
  const [irA, setIrA] = useState(null); // familia a la que hay que desplazarse

  // autoFocus solo actúa al montar: después se limpia para no re-enfocar.
  useEffect(() => {
    if (enfocar) setEnfocar(null);
  }, [enfocar]);
  useEffect(() => {
    if (!irA) return;
    document.getElementById(`vol-fam-${irA}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    setIrA(null);
  }, [irA]);

  const indice = useMemo(() => {
    const campos = new Set();
    const porFamilia = new Map();
    const generales = [];
    const de = (id) => {
      if (!porFamilia.has(id)) porFamilia.set(id, { errores: [], avisos: [], filasError: new Set(), filasAviso: new Set() });
      return porFamilia.get(id);
    };
    for (const e of errores) {
      if (!e.familiaId) {
        generales.push(e.mensaje);
        continue;
      }
      const f = de(e.familiaId);
      f.errores.push(e.mensaje);
      if (e.productoId) f.filasError.add(e.productoId);
      if (e.campo) campos.add(`${e.familiaId}|${e.productoId || ''}|${e.campo}`);
    }
    for (const a of avisos) {
      if (!a.familiaId) continue;
      const f = de(a.familiaId);
      if (!f.avisos.includes(a.mensaje)) f.avisos.push(a.mensaje);
      if (a.productoId) f.filasAviso.add(a.productoId);
    }
    return { campos, porFamilia, generales };
  }, [errores, avisos]);
  const invalido = (familiaId, productoId, campo) => indice.campos.has(`${familiaId}|${productoId || ''}|${campo}`);

  const porFamilia = useMemo(() => {
    const m = new Map();
    for (const p of borrador.productos) {
      if (!m.has(p.familiaId)) m.set(p.familiaId, []);
      m.get(p.familiaId).push(p);
    }
    return m;
  }, [borrador.productos]);

  const terminos = normalizarTexto(filtroDiferido).split(' ').filter(Boolean);
  const filtrando = terminos.length > 0;
  const coincide = (texto) => terminos.every((t) => normalizarTexto(texto).includes(t));

  const abrir = (id) => setAbiertas((s) => (s.has(id) ? s : new Set(s).add(id)));
  function alternar(id) {
    setAbiertas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }
  function irAFamilia(id) {
    setFiltro('');
    abrir(id);
    setIrA(id);
  }
  function nuevaFamilia() {
    const nb = agregarFamilia(borrador);
    const id = nb.familias[nb.familias.length - 1].id;
    onCambiar(nb);
    setFiltro('');
    abrir(id);
    setEnfocar(`familia:${id}`);
    setIrA(id);
  }
  function nuevaNota() {
    const nb = agregarNota(borrador);
    onCambiar(nb);
    setEnfocar(`nota:${nb.notas[nb.notas.length - 1].clave}`);
  }

  let visiblesTotal = 0;
  const bloques = borrador.familias.map((f, i) => {
    const productos = porFamilia.get(f.id) || [];
    const familiaCoincide = !filtrando || coincide(f.nombre);
    // Con búsqueda: si la familia no coincide, solo sus productos que coinciden (los nuevos siempre se ven).
    const visibles =
      filtrando && !familiaCoincide ? productos.filter((p) => p.nuevo || coincide(`${p.codigo} ${p.descripcion}`)) : productos;
    if (filtrando && !familiaCoincide && visibles.length === 0) return null;
    visiblesTotal += 1;
    return (
      <Familia
        key={f.id}
        familia={f}
        posicion={i}
        total={borrador.familias.length}
        productos={visibles}
        totalProductos={productos.length}
        activos={productos.filter((p) => p.activo).length}
        otras={borrador.familias.filter((x) => x.id !== f.id)}
        abierta={abiertas.has(f.id) || (filtrando && !familiaCoincide)}
        onAlternar={() => alternar(f.id)}
        info={indice.porFamilia.get(f.id)}
        invalido={invalido}
        enfocar={enfocar}
        setEnfocar={setEnfocar}
        borrador={borrador}
        onCambiar={onCambiar}
        onAbrirFamilia={abrir}
        deshabilitado={deshabilitado}
      />
    );
  });

  return (
    <div className="vol-editor">
      <datalist id="vol-unidades">
        {UNIDADES_SUGERIDAS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>

      <div className="vol-ed-datos">
        <label className="campo">
          <span>Título de la lista</span>
          <input type="text" value={borrador.titulo} onChange={(e) => onCambiar(cambiarDato(borrador, 'titulo', e.target.value))} disabled={deshabilitado} />
        </label>
        <label className="campo">
          <span>Fecha de la lista (la ven los asesores)</span>
          <input
            type="text"
            value={borrador.fechaLista}
            onChange={(e) => onCambiar(cambiarDato(borrador, 'fechaLista', e.target.value))}
            placeholder="Ej.: 1 de diciembre 2026"
            disabled={deshabilitado}
          />
        </label>
      </div>

      <fieldset className="vol-ed-notas">
        <legend>
          Notas de la lista <small>(salen en el carrito y en el PDF del pedido)</small>
        </legend>
        {borrador.notas.map((n, i) => (
          <div className="vol-ed-nota" key={n.clave}>
            <input
              type="text"
              className="vol-ed-input"
              value={n.texto}
              onChange={(e) => onCambiar(cambiarNota(borrador, n.clave, e.target.value))}
              aria-label={`Nota ${i + 1}`}
              autoFocus={enfocar === `nota:${n.clave}`}
              disabled={deshabilitado}
            />
            <button
              type="button"
              className="vol-quitar"
              onClick={() => onCambiar(quitarNota(borrador, n.clave))}
              aria-label={`Quitar la nota ${i + 1}`}
              title="Quitar nota"
              disabled={deshabilitado}
            >
              {ICONO.basura}
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-chico" onClick={nuevaNota} disabled={deshabilitado}>
          {ICONO.mas}
          Agregar nota
        </button>
      </fieldset>

      <div className="vol-aviso vol-aviso--info vol-ed-ayuda">
        <span>
          <strong>Cómo se edita:</strong> cada familia tiene sus <strong>escalas de volumen</strong> (columnas) con la cantidad
          mínima de cada rango: 25 · 50 · 100 significa de 25 a 49, de 50 a 99 y 100 o más. En cada producto escribí el{' '}
          <strong>precio por unidad de venta, en colones y sin IVA</strong>, con coma para los decimales (4,67) y sin separador
          de miles. Celda vacía = el producto no tiene esa escala. Nada cambia para los asesores hasta que revisás y publicás.
        </span>
      </div>

      <div className="vol-ed-barra">
        <input
          type="search"
          className="vol-ed-buscar"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          placeholder="Buscar familia, código o descripción…"
          aria-label="Buscar en la lista"
        />
        <span className="vol-ed-conteo">
          {plural(borrador.familias.length, 'familia', 'familias')} · {plural(borrador.productos.length, 'producto', 'productos')}
        </span>
        <button type="button" className="btn btn-ghost btn-chico" onClick={() => setAbiertas(new Set(borrador.familias.map((f) => f.id)))}>
          Abrir todas
        </button>
        <button type="button" className="btn btn-ghost btn-chico" onClick={() => setAbiertas(new Set())}>
          Cerrar todas
        </button>
        <button type="button" className="btn btn-primario btn-chico" onClick={nuevaFamilia} disabled={deshabilitado}>
          {ICONO.mas}
          Agregar familia
        </button>
      </div>

      <div className="vol-ed-familias">
        {bloques}
        {!borrador.familias.length && <p className="texto-suave">Todavía no hay familias: agregá la primera con «Agregar familia».</p>}
        {filtrando && borrador.familias.length > 0 && visiblesTotal === 0 && <p className="texto-suave">Nada coincide con la búsqueda.</p>}
      </div>

      {errores.length > 0 && (
        <div className="vol-ed-resumen" id="vol-ed-errores">
          <h3 className="vol-subtitulo">Para corregir antes de publicar ({formatoEntero(errores.length)})</h3>
          <ul className="vol-errores">
            {errores.slice(0, MAX_ERRORES_VISIBLES).map((e, i) => (
              <li key={i}>
                {e.familiaId ? (
                  <button type="button" className="vol-ed-link" onClick={() => irAFamilia(e.familiaId)}>
                    {e.mensaje}
                  </button>
                ) : (
                  e.mensaje
                )}
              </li>
            ))}
          </ul>
          {errores.length > MAX_ERRORES_VISIBLES && (
            <p className="vol-ayuda">…y {formatoEntero(errores.length - MAX_ERRORES_VISIBLES)} más.</p>
          )}
        </div>
      )}
    </div>
  );
}
