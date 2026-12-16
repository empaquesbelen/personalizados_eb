// ============================================================
// Lista de precios por volumen — administración (admin / superadmin).
// ------------------------------------------------------------
// La lista se mantiene SOLO desde este panel (no se importa de Excel): precios,
// escalas de volumen, productos y familias. Cada versión se puede DESCARGAR en
// el formato del Excel del negocio para comparar (exportarExcel.js).
// - Editar: se trabaja sobre un borrador (EditorLista). Para los asesores no
//   cambia nada hasta "Revisar y publicar": se ven todos los cambios contra la
//   vigente (precios con su %), se escribe el motivo y se confirma.
// - Cada publicación es una versión inmutable; "Restaurar" publica una copia
//   de una versión anterior como versión nueva (no borra nada).
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useVolumen } from './ContextoVolumen.jsx';
import {
  borradorDesdeLista,
  borradorVacio,
  CAMBIO_GRANDE_PCT,
  compararVersiones,
  listaDesdeBorrador,
  totalCambios,
} from './edicionLista.js';
import { resumenLista } from './listaPrecios.js';
import { listarVersiones, publicarLista } from './servicios.js';
import { formatoColones, formatoEntero, formatoFechaHora, formatoPorcentaje } from './formato.js';
import { CajaError, Cargando } from './componentes.jsx';
import { ICONO } from './iconos.jsx';
import EditorLista from './EditorLista.jsx';
import { descargarListaExcel } from './exportarExcel.js';

// `excel`: la carga inicial de la lista (única vez, antes de editarse en el panel).
const ORIGEN_LABEL = { excel: 'Carga inicial (Excel)', edicion: 'Edición', restauracion: 'Restauración' };
const MAX_FILAS_PRECIOS = 400;

function plural(n, uno, varios) {
  return `${formatoEntero(n)} ${n === 1 ? uno : varios}`;
}

function Kpi({ etiqueta, valor }) {
  return (
    <div className="vol-kpi">
      <span>{etiqueta}</span>
      <strong>{valor}</strong>
    </div>
  );
}

function mensajeError(e, prefijo) {
  if (e?.code === 'permission-denied') return 'No tenés permiso para publicar la lista de precios.';
  return e?.message ? `${prefijo}: ${e.message}` : prefijo;
}

// ---------------- Revisión de cambios ----------------

function ListaCambios({ titulo, items, nota = '' }) {
  if (!items.length) return null;
  return (
    <details className="vol-detalle-familia vol-rev-bloque" open={items.length <= 25}>
      <summary>{titulo}</summary>
      {nota && <p className="vol-ayuda">{nota}</p>}
      <ul className="vol-condiciones vol-rev-lista">
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </details>
  );
}

function TablaPrecios({ precios }) {
  const esGrande = (c) => c.pct != null && Math.abs(c.pct) >= CAMBIO_GRANDE_PCT;
  const grandes = precios.filter(esGrande).length;
  return (
    <details className="vol-detalle-familia vol-rev-bloque" open>
      <summary>{plural(precios.length, 'cambio de precio', 'cambios de precio')}</summary>
      {grandes > 0 && (
        <p className="vol-rev-alerta">
          {plural(grandes, 'precio cambia', 'precios cambian')} {CAMBIO_GRANDE_PCT} % o más (resaltados): revisá que no sea un error
          de digitación.
        </p>
      )}
      <div className="vol-tabla-wrap vol-rev-tabla">
        <table className="vol-tabla">
          <thead>
            <tr>
              <th>Código</th>
              <th>Descripción</th>
              <th>Familia</th>
              <th className="num">Escala</th>
              <th className="num">Antes</th>
              <th className="num">Ahora</th>
              <th className="num">Cambio</th>
            </tr>
          </thead>
          <tbody>
            {precios.slice(0, MAX_FILAS_PRECIOS).map((c) => (
              <tr key={`${c.productoId}-${c.min}`} className={esGrande(c) ? 'vol-fila-aviso' : undefined}>
                <td className="vol-numero">{c.codigo}</td>
                <td className="vol-col-desc">{c.descripcion}</td>
                <td>{c.familiaNombre}</td>
                <td className="num">{formatoEntero(c.min)}+</td>
                <td className="num">{c.antes == null ? '—' : formatoColones(c.antes)}</td>
                <td className="num">{c.despues == null ? '—' : formatoColones(c.despues)}</td>
                <td className="num">
                  {c.pct == null ? (c.antes == null ? 'escala nueva' : 'escala quitada') : `${c.pct > 0 ? '+' : ''}${formatoPorcentaje(c.pct)}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {precios.length > MAX_FILAS_PRECIOS && <p className="vol-ayuda">Se muestran los primeros {formatoEntero(MAX_FILAS_PRECIOS)}.</p>}
    </details>
  );
}

function RevisionCambios({ diff, avisos }) {
  const producto = (p) => `${p.codigo} — ${p.descripcion}`;
  const familia = (f) => `${f.nombre} (${f.unidad}${f.mix ? ', mix' : ''}; escalas ${f.escalas.join(' / ')})`;
  const avisosUnicos = [...new Set(avisos.map((a) => a.mensaje))];
  return (
    <div className="vol-rev">
      <ListaCambios titulo="Datos de la lista" items={diff.general} />
      <ListaCambios titulo={`Familias nuevas (${diff.familiasNuevas.length})`} items={diff.familiasNuevas.map(familia)} />
      <ListaCambios
        titulo={`Familias quitadas (${diff.familiasQuitadas.length})`}
        items={diff.familiasQuitadas.map((f) => f.nombre)}
        nota="Sus productos dejan de poder cotizarse al publicar (los pedidos ya generados no cambian)."
      />
      <ListaCambios
        titulo={`Familias modificadas (${diff.familiasCambios.length})`}
        items={diff.familiasCambios.map((c) => `${c.familia.nombre}: ${c.detalles.join(' · ')}`)}
      />
      <ListaCambios titulo={`Productos nuevos (${diff.productosNuevos.length})`} items={diff.productosNuevos.map(producto)} />
      <ListaCambios
        titulo={`Productos quitados (${diff.productosQuitados.length})`}
        items={diff.productosQuitados.map(producto)}
        nota="Dejan de poder cotizarse al publicar (los pedidos ya generados no cambian)."
      />
      <ListaCambios
        titulo={`Productos modificados (${diff.productosCambios.length})`}
        items={diff.productosCambios.map((c) => `${c.producto.codigo}: ${c.detalles.join(' · ')}`)}
      />
      {diff.precios.length > 0 && <TablaPrecios precios={diff.precios} />}
      {avisosUnicos.length > 0 && (
        <>
          <h3 className="vol-subtitulo">Avisos (no impiden publicar)</h3>
          <ul className="vol-avisos">
            {avisosUnicos.map((m) => (
              <li key={m} className="advertencia">
                {m}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------------- Editar (o crear) la lista ----------------

function EditarLista({ vigente, usuario, onPublicada, onCancelar }) {
  const [base] = useState(vigente); // la vigente al abrir el editor (null = todavía no hay lista)
  const [borrador, setBorrador] = useState(() => (vigente ? borradorDesdeLista(vigente) : borradorVacio()));
  const [paso, setPaso] = useState('editar'); // editar | revisar
  const [nota, setNota] = useState('');
  const [confirmado, setConfirmado] = useState(false);
  const [publicando, setPublicando] = useState(false);
  const [error, setError] = useState('');

  const resultado = useMemo(() => listaDesdeBorrador(borrador), [borrador]);
  const diff = useMemo(() => compararVersiones(base, resultado.lista), [base, resultado.lista]);
  const cambios = totalCambios(diff);
  const nErrores = resultado.errores.length;
  const desactualizado = (vigente?.id || null) !== (base?.id || null);
  const puedeRevisar = nErrores === 0 && cambios > 0 && !desactualizado;
  const puedePublicar = puedeRevisar && nota.trim().length > 0 && confirmado && !publicando;
  const versionNueva = (Number(base?.version) || 0) + 1;
  const resumen = resumenLista(resultado.lista);

  // Si se cierra o recarga la pestaña con cambios sin publicar, el navegador pregunta.
  useEffect(() => {
    if (!cambios || publicando) return undefined;
    const avisar = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [cambios, publicando]);

  function cancelar() {
    if (cambios > 0 && !window.confirm('¿Descartar los cambios sin publicar?')) return;
    onCancelar();
  }
  function revisar() {
    setError('');
    setConfirmado(false);
    setPaso('revisar');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function publicar() {
    setPublicando(true);
    setError('');
    try {
      const { version } = await publicarLista({
        lista: resultado.lista,
        usuario,
        origen: 'edicion',
        nota,
        esperaVigente: base?.id || null,
      });
      onPublicada(`Lista publicada: versión ${version}. Los asesores ya cotizan con estos precios.`);
    } catch (e) {
      console.error('Error publicando la lista de precios por volumen:', e);
      setError(mensajeError(e, 'No se pudo publicar la lista'));
    } finally {
      setPublicando(false);
    }
  }

  return (
    <section className="panel" aria-label="Editar la lista de precios">
      <div className="vol-admin-cab">
        <h2>{base ? `Editar la lista de precios (versión ${base.version})` : 'Crear la lista de precios'}</h2>
        <button type="button" className="btn btn-ghost btn-chico" onClick={cancelar} disabled={publicando}>
          Cancelar
        </button>
      </div>
      {desactualizado && (
        <CajaError>
          Otro administrador publicó una versión nueva mientras editabas. Estos cambios no se pueden publicar encima: cancelá y
          volvé a abrir el editor.
        </CajaError>
      )}

      {paso === 'editar' && (
        <>
          <EditorLista
            borrador={borrador}
            onCambiar={setBorrador}
            errores={resultado.errores}
            avisos={resultado.avisos}
            deshabilitado={publicando || desactualizado}
          />
          <div className="vol-ed-fija" role="region" aria-label="Estado de la edición">
            <span className="vol-ed-fija-estado">
              {cambios ? plural(cambios, 'cambio sin publicar', 'cambios sin publicar') : 'Sin cambios todavía'}
              {nErrores > 0 && (
                <>
                  {' · '}
                  <a href="#vol-ed-errores" className="vol-ed-fija-errores">
                    {plural(nErrores, 'error por corregir', 'errores por corregir')}
                  </a>
                </>
              )}
            </span>
            <button type="button" className="btn btn-ghost" onClick={cancelar}>
              Cancelar
            </button>
            <button type="button" className="btn btn-primario" onClick={revisar} disabled={!puedeRevisar}>
              Revisar y publicar
            </button>
          </div>
        </>
      )}

      {paso === 'revisar' && (
        <>
          <p className="texto-suave">
            Revisá los cambios. Al publicar se crea la <strong>versión {versionNueva}</strong> y pasa a ser la vigente para todos
            los asesores de inmediato. Los pedidos ya generados no cambian.
          </p>
          <div className="vol-resumen-import">
            <Kpi etiqueta="Familias (mix)" valor={`${resumen.familias} (${resumen.familiasMix})`} />
            <Kpi etiqueta="Productos activos" valor={`${resumen.activos}/${resumen.productos}`} />
            <Kpi etiqueta="Cambios" valor={formatoEntero(cambios)} />
            <Kpi etiqueta="Precios que cambian" valor={formatoEntero(diff.precios.length)} />
          </div>
          <RevisionCambios diff={diff} avisos={resultado.avisos} />

          <label className="campo" style={{ marginTop: 'var(--e-4)' }}>
            <span>Motivo del cambio *</span>
            <input
              type="text"
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Ej.: actualización de precios de enero"
              disabled={publicando}
            />
          </label>
          <label className="vol-confirmar">
            <input type="checkbox" checked={confirmado} onChange={(e) => setConfirmado(e.target.checked)} disabled={publicando} />
            <span>
              Revisé los cambios de precios, escalas y productos. Al publicar, esta lista pasa a ser la vigente para todos los
              asesores.
            </span>
          </label>
          {error && <CajaError>{error}</CajaError>}
          <div className="vol-acciones-fila">
            <button type="button" className="btn btn-ghost" onClick={() => setPaso('editar')} disabled={publicando}>
              ← Volver a editar
            </button>
            <button type="button" className="btn btn-primario" onClick={publicar} disabled={!puedePublicar}>
              {publicando ? 'Publicando…' : `Publicar versión ${versionNueva}`}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

// ---------------- Versiones ----------------

function ModalRestaurar({ version, enviando, error, onConfirmar, onCancelar }) {
  const [nota, setNota] = useState('');
  return (
    <div className="modal-overlay" role="presentation" onClick={() => !enviando && onCancelar()}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="vol-restaurar-titulo"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && !enviando && onCancelar()}
      >
        <h2 id="vol-restaurar-titulo">Restaurar la versión {version.version}</h2>
        <p className="texto-suave">
          Se publica una copia de la versión {version.version} ({version.fechaLista || 'sin fecha'}) como versión nueva y
          pasa a ser la vigente. No se borra ninguna versión.
        </p>
        <label className="campo">
          <span>Motivo *</span>
          <textarea rows={2} value={nota} onChange={(e) => setNota(e.target.value)} autoFocus />
        </label>
        {error && <CajaError>{error}</CajaError>}
        <div className="modal-acciones">
          <button type="button" className="btn btn-ghost" onClick={onCancelar} disabled={enviando}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primario" onClick={() => onConfirmar(nota)} disabled={enviando || !nota.trim()}>
            {enviando ? 'Publicando…' : 'Restaurar'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Versiones({ vigenteId, usuario, onPublicada }) {
  const [estado, setEstado] = useState({ clave: null, versiones: null, error: '' });
  const [restaurar, setRestaurar] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [errorRestaurar, setErrorRestaurar] = useState('');
  const clave = vigenteId || 'ninguna';

  useEffect(() => {
    let vivo = true;
    listarVersiones(15)
      .then((versiones) => vivo && setEstado({ clave, versiones, error: '' }))
      .catch((e) => {
        console.error('Error listando versiones de la lista por volumen:', e);
        if (vivo) setEstado({ clave, versiones: [], error: 'No se pudieron cargar las versiones.' });
      });
    return () => {
      vivo = false;
    };
  }, [clave]);

  const versiones = estado.clave === clave ? estado.versiones : null;

  async function confirmarRestaurar(nota) {
    setEnviando(true);
    setErrorRestaurar('');
    try {
      const { version } = await publicarLista({
        lista: restaurar,
        usuario,
        origen: 'restauracion',
        nota: `Restaura la versión ${restaurar.version}. ${nota.trim()}`,
        esperaVigente: vigenteId || null,
      });
      setRestaurar(null);
      onPublicada(`Se restauró la versión ${restaurar.version} como versión ${version}.`);
    } catch (e) {
      console.error('Error restaurando una versión de la lista por volumen:', e);
      setErrorRestaurar(mensajeError(e, 'No se pudo restaurar'));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="panel" aria-label="Versiones de la lista">
      <div className="vol-admin-cab">
        <h2>Versiones publicadas</h2>
      </div>
      {estado.error && <CajaError>{estado.error}</CajaError>}
      {versiones === null && <Cargando texto="Cargando versiones…" />}
      {versiones && versiones.length === 0 && !estado.error && <p className="texto-suave">Todavía no se publicó ninguna versión.</p>}
      {versiones && versiones.length > 0 && (
        <div className="vol-tabla-wrap">
          <table className="vol-tabla">
            <thead>
              <tr>
                <th className="num">Versión</th>
                <th>Publicada</th>
                <th>Por</th>
                <th>Origen</th>
                <th>Nota</th>
                <th className="num">Productos activos</th>
                <th>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {versiones.map((v) => (
                <tr key={v.id}>
                  <td className="num">
                    <strong>{v.version}</strong>
                  </td>
                  <td>{formatoFechaHora(v.creadoEn)}</td>
                  <td>{v.creadoPor?.nombre || '—'}</td>
                  <td>{ORIGEN_LABEL[v.origen] || v.origen}</td>
                  <td className="vol-col-desc">{v.nota || '—'}</td>
                  <td className="num">
                    {v.resumen?.activos ?? '—'}/{v.resumen?.productos ?? '—'}
                  </td>
                  <td className="vol-version-acciones">
                    <BotonExcel lista={v} chico etiqueta="Excel" />
                    {v.id === vigenteId ? (
                      <span className="vol-chip vol-chip--mix">Vigente</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-ghost btn-chico"
                        onClick={() => {
                          setErrorRestaurar('');
                          setRestaurar(v);
                        }}
                      >
                        Restaurar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {restaurar && (
        <ModalRestaurar
          version={restaurar}
          enviando={enviando}
          error={errorRestaurar}
          onConfirmar={confirmarRestaurar}
          onCancelar={() => setRestaurar(null)}
        />
      )}
    </section>
  );
}

// ---------------- Descargar Excel ----------------

/** Descarga la lista en el formato del Excel del negocio (para comparar). */
function BotonExcel({ lista, chico = false, etiqueta = 'Descargar Excel' }) {
  const [generando, setGenerando] = useState(false);
  const [error, setError] = useState('');
  async function descargar() {
    setGenerando(true);
    setError('');
    try {
      await descargarListaExcel(lista);
    } catch (e) {
      console.error('Error generando el Excel de la lista por volumen:', e);
      setError('No se pudo generar el Excel. Intentá de nuevo.');
    } finally {
      setGenerando(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={`btn btn-ghost${chico ? ' btn-chico' : ''}`}
        onClick={descargar}
        disabled={generando}
        title={`Descargar la versión ${lista.version} en el formato del Excel de la lista de precios`}
      >
        {ICONO.pdf}
        {generando ? 'Generando…' : etiqueta}
      </button>
      {error && <span className="texto-peligro">{error}</span>}
    </>
  );
}

// ---------------- Página ----------------

export default function PaginaListaPrecios() {
  const { perfil } = useAuth();
  const { cargandoLista, vigente, lista, errorLista } = useVolumen();
  const [modo, setModo] = useState('inicio'); // inicio | editar
  const [exito, setExito] = useState('');

  function publicada(mensaje) {
    setModo('inicio');
    setExito(mensaje);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (cargandoLista) return <Cargando texto="Cargando lista de precios…" />;

  return (
    <div className="vol-admin">
      <div className="vol-cabecera" style={{ marginBottom: 0 }}>
        <div>
          <h1>Lista de precios por volumen</h1>
          <p>
            Precios en colones, sin IVA, por unidad de venta. Se editan aquí: precios, escalas de volumen, productos y familias.
            Cada publicación queda como una versión.
          </p>
        </div>
      </div>

      {exito && (
        <div className="alerta-exito" role="status">
          {ICONO.check}
          <span>{exito}</span>
        </div>
      )}
      {errorLista && <CajaError>{errorLista}</CajaError>}

      {modo === 'inicio' && (
        <section className="panel" aria-label="Lista vigente">
          <div className="vol-admin-cab">
            <h2>Lista vigente</h2>
            <div className="vol-detalle-acciones">
              {lista && <BotonExcel lista={lista} />}
              <button
                type="button"
                className="btn btn-primario"
                onClick={() => {
                  setExito('');
                  setModo('editar');
                }}
              >
                {ICONO.lista}
                {lista ? 'Editar precios y productos' : 'Crear la lista de precios'}
              </button>
            </div>
          </div>
          {lista ? (
            <>
              <div className="vol-resumen-import" style={{ marginTop: 0 }}>
                <Kpi etiqueta="Versión" valor={lista.version} />
                <Kpi etiqueta="Fecha de la lista" valor={lista.fechaLista || '—'} />
                <Kpi etiqueta="Familias (mix)" valor={`${lista.resumen?.familias ?? lista.familias?.length ?? 0} (${lista.resumen?.familiasMix ?? 0})`} />
                <Kpi etiqueta="Productos activos" valor={`${lista.resumen?.activos ?? '—'}/${lista.resumen?.productos ?? '—'}`} />
              </div>
              <p className="texto-suave">
                Publicada {formatoFechaHora(vigente?.actualizadoEn)} por {vigente?.actualizadoPor?.nombre || '—'}
              </p>
              {(lista.notas || []).length > 0 && (
                <ul className="vol-condiciones">
                  {lista.notas.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="texto-suave">
              Todavía no hay una lista publicada. Creala desde aquí: familias, escalas de volumen, productos y precios.
            </p>
          )}
        </section>
      )}

      {modo === 'editar' && (
        <EditarLista vigente={lista} usuario={perfil} onPublicada={publicada} onCancelar={() => setModo('inicio')} />
      )}

      {modo === 'inicio' && <Versiones vigenteId={lista?.id || null} usuario={perfil} onPublicada={publicada} />}
    </div>
  );
}
