/**
 * Fincas, lotes y registros de aplicaciones.
 *
 * Una finca tiene lotes y un lote tiene registros: cada registro es una
 * aplicación ya hecha ("aplicado") o por hacer ("programado"). De ese
 * historial sale lo que la app avisa: qué toca aplicar pronto y qué sitios de
 * acción ya llegaron a su máximo en el ciclo.
 *
 * Todo vive en el teléfono (localStorage), igual que los favoritos.
 */

import { PRODUCTOS } from '../data/productos.js';
import { MOLECULAS_PARA_VERIFICAR, productoDesdeMolecula } from '../motores/resistencia.js';
import { contarSitios, maximoDeUsos, fechaIso, sumarDias, diasDesde } from '../motores/plan.js';
import { crearAlmacen, crearAlmacenVolatil } from './memoria.js';

export const FINCAS = crearAlmacen('cibo:fincas', []);
export const LOTES = crearAlmacen('cibo:lotes', []);
export const REGISTROS = crearAlmacen('cibo:registros', []);
/** Id del lote que la app muestra primero (vacío si ninguno). */
export const LOTE_ACTIVO = crearAlmacen('cibo:lote-activo', '');
/** Pedido de abrir la pestaña de lotes en una vista concreta; no se guarda. */
export const PEDIDO_DE_LOTES = crearAlmacenVolatil(null);

/** Abre la pestaña de lotes. `pedido` puede traer { vista, ... } (por defecto "lista"). */
export function irALotes(pedido = {}) {
  PEDIDO_DE_LOTES.fijar({ vista: 'lista', ...pedido, vez: Date.now() });
}

/** Id nuevo con prefijo: "lote-m1x2y3-ab12". */
export function nuevoId(prefijo) {
  return `${prefijo}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Agrega o actualiza un elemento por id y devuelve el id. */
function guardarEn(almacen, prefijo, datos) {
  const id = datos.id || nuevoId(prefijo);
  almacen.fijar((lista) =>
    lista.some((x) => x.id === id)
      ? lista.map((x) => (x.id === id ? { ...x, ...datos, id } : x))
      : [...lista, { ...datos, id }]
  );
  return id;
}

/** Crea o edita una finca. Devuelve su id. */
export function guardarFinca(datos) {
  return guardarEn(FINCAS, 'finca', datos);
}

/** Crea o edita un lote (lleva `fincaId`). Devuelve su id. */
export function guardarLote(datos) {
  return guardarEn(LOTES, 'lote', datos);
}

/** Borra un lote con todos sus registros. Si era el activo, lo suelta. */
export function borrarLote(id) {
  LOTES.fijar((lista) => lista.filter((l) => l.id !== id));
  REGISTROS.fijar((lista) => lista.filter((r) => r.loteId !== id));
  if (LOTE_ACTIVO.obtener() === id) LOTE_ACTIVO.fijar('');
}

/** Borra una finca con sus lotes y los registros de esos lotes. */
export function borrarFinca(id) {
  LOTES.obtener()
    .filter((l) => l.fincaId === id)
    .map((l) => l.id)
    .forEach(borrarLote);
  FINCAS.fijar((lista) => lista.filter((f) => f.id !== id));
}

/**
 * Anota una tanda de aplicaciones en un lote. Cada ítem es { productoId } o
 * { molecula } (de otra casa) más lo que se quiera guardar (dosis, etc.).
 * Todos los ítems de la tanda comparten fecha, estado y la marca `tanda`.
 */
export function agregarRegistros({ loteId, fecha, estado = 'aplicado', items, origen = 'manual', nota = '' }) {
  const tanda = nuevoId('tanda');
  const nuevos = items.map((item) => ({
    id: nuevoId('reg'),
    loteId,
    fecha: fecha || fechaIso(new Date()),
    estado,
    tanda,
    origen,
    nota,
    ...item,
  }));
  REGISTROS.fijar((lista) => [...lista, ...nuevos]);
  return nuevos;
}

/** Marca como aplicada (hoy, o en la fecha dada) una aplicación programada. */
export function marcarAplicado(id, fecha = fechaIso(new Date())) {
  REGISTROS.fijar((lista) => lista.map((r) => (r.id === id ? { ...r, estado: 'aplicado', fecha } : r)));
}

/** Borra un registro. */
export function borrarRegistro(id) {
  REGISTROS.fijar((lista) => lista.filter((r) => r.id !== id));
}

/** Historial de un lote: lo más reciente primero y, en el mismo día, lo programado antes. */
export function historialDelLote(registros, loteId) {
  return registros
    .filter((r) => r.loteId === loteId)
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || (a.estado === 'programado' ? -1 : 1));
}

/** El producto de un registro: del portafolio (`productoId`) o una molécula de otra casa. */
export function productoDeRegistro(registro) {
  if (registro?.productoId) return PRODUCTOS.find((p) => p.id === registro.productoId) || null;
  if (registro?.molecula) {
    const molecula = MOLECULAS_PARA_VERIFICAR.find((m) => m.nombre === registro.molecula);
    return molecula ? productoDesdeMolecula(molecula) : null;
  }
  return null;
}

/**
 * Aplicaciones hechas en el ciclo actual del lote: desde la siembra (o, si no
 * se anotó, desde hace seis meses) hasta hoy, de la más vieja a la más nueva.
 */
export function registrosDelCiclo(registros, lote, hoy = new Date()) {
  const desde = lote?.siembra || fechaIso(sumarDias(hoy, -183));
  return registros
    .filter((r) => r.loteId === lote?.id && r.estado === 'aplicado' && r.fecha >= desde && r.fecha <= fechaIso(hoy))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/**
 * Resistencia del ciclo: cuántas veces se usó cada sitio de acción, cuáles
 * llegaron a su máximo y cuál fue la última aplicación de cada sistema.
 */
export function resistenciaDelLote(aplicados, hoy = new Date()) {
  const productos = aplicados.map(productoDeRegistro).filter(Boolean);
  const usos = contarSitios(productos);
  const agotados = Object.entries(usos)
    .filter(([clave, veces]) => {
      const [sistema, codigo] = clave.split(':');
      return veces >= maximoDeUsos(sistema, codigo);
    })
    .map(([clave, veces]) => ({ clave, usos: veces }));
  const ultimoPorSistema = {};
  aplicados.forEach((registro) => {
    const producto = productoDeRegistro(registro);
    if (producto?.sistema) {
      ultimoPorSistema[producto.sistema] = { producto, fecha: registro.fecha, dias: diasDesde(registro.fecha, hoy) };
    }
  });
  return { usos, agotados, ultimoPorSistema };
}

/**
 * Resumen de un lote: lo aplicado en el ciclo, lo programado (por fecha), la
 * próxima aplicación y en cuántos días toca (negativo si ya se pasó), la
 * última hecha y el estado de resistencia.
 */
export function estadoDelLote(lote, registros, hoy = new Date()) {
  const propios = registros.filter((r) => r.loteId === lote.id);
  const aplicados = registrosDelCiclo(propios, lote, hoy);
  const programados = propios
    .filter((r) => r.estado === 'programado')
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  const proxima = programados[0] || null;
  return {
    aplicados,
    programados,
    proxima,
    diasParaProxima: proxima ? -diasDesde(proxima.fecha, hoy) : null,
    ultimo: aplicados[aplicados.length - 1] || null,
    resistencia: resistenciaDelLote(aplicados, hoy),
  };
}

/**
 * Avisos de todos los lotes: aplicaciones atrasadas o que tocan en los
 * próximos 7 días, y sitios de acción agotados. Orden: atrasadas, próximas y
 * agotados; dentro de cada tipo, por días.
 */
export function alertasDeLotes(lotes, registros, hoy = new Date()) {
  const alertas = [];
  lotes.forEach((lote) => {
    const estado = estadoDelLote(lote, registros, hoy);
    estado.programados.forEach((registro) => {
      const dias = -diasDesde(registro.fecha, hoy);
      if (dias <= 7) alertas.push({ tipo: dias < 0 ? 'atrasada' : 'proxima', lote, registro, dias });
    });
    estado.resistencia.agotados.forEach((a) =>
      alertas.push({ tipo: 'agotado', lote, clave: a.clave, usos: a.usos })
    );
  });
  const prioridad = { atrasada: 0, proxima: 1, agotado: 2 };
  return alertas.sort((a, b) => prioridad[a.tipo] - prioridad[b.tipo] || (a.dias ?? 0) - (b.dias ?? 0));
}

// ── Copia de seguridad ──

/** Todo lo de fincas, lotes y registros en un objeto listo para guardar como archivo. */
export function exportarLotes() {
  return {
    app: 'CiboCAMPO',
    tipo: 'lotes',
    version: 1,
    creada: new Date().toISOString(),
    fincas: FINCAS.obtener(),
    lotes: LOTES.obtener(),
    registros: REGISTROS.obtener(),
  };
}

/**
 * Mezcla una copia con lo que ya hay: lo de la copia reemplaza a lo que tenga
 * el mismo id y lo demás se conserva. Devuelve cuántos de cada cosa traía.
 */
export function importarLotes(copia) {
  if (!copia || copia.app !== 'CiboCAMPO' || copia.tipo !== 'lotes') {
    throw new Error('No es una copia de lotes de CiboCAMPO');
  }
  const mezclar = (actuales, nuevos) => {
    const porId = new Map(actuales.map((x) => [x.id, x]));
    (nuevos || []).filter((x) => x?.id).forEach((x) => porId.set(x.id, x));
    return [...porId.values()];
  };
  FINCAS.fijar((lista) => mezclar(lista, copia.fincas));
  LOTES.fijar((lista) => mezclar(lista, copia.lotes));
  REGISTROS.fijar((lista) => mezclar(lista, copia.registros));
  return {
    fincas: copia.fincas?.length || 0,
    lotes: copia.lotes?.length || 0,
    registros: copia.registros?.length || 0,
  };
}
