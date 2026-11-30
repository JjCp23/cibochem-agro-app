/**
 * Perfiles de uso, actividad y consejo del día.
 *
 * Un teléfono puede lo usan varias personas (el agrónomo, el operario, la
 * familia). Cada perfil guarda su nombre, rol, zona, cultivos y si prefiere
 * letra grande, y además se queda con SUS favoritos, lotes, mezcla y demás.
 *
 * Cómo se separa lo de cada perfil sin cambiar el resto de la app: las claves
 * de siempre (cibo:favoritos, cibo:lotes…) son las del perfil activo. Al
 * cambiar de perfil, lo del que sale se copia a "cibo:perfil:<id>:<clave>", lo
 * del que entra se copia a las claves de siempre y la app se reabre para que
 * todos los almacenes lean lo nuevo.
 */

import { useAlmacen, crearAlmacen } from './memoria.js';
import { CULTIVOS } from '../data/cultivos.js';
import { PRODUCTOS } from '../data/productos.js';
import { CAMPO } from '../data/campo.js';
import { normalizarTexto } from '../motores/diagnostico.js';
import { fechaIso } from '../motores/plan.js';

/**
 * Roles de uso. `accesos` son los atajos que el inicio muestra primero;
 * `imagen` es la ilustración de la tarjeta.
 */
export const ROLES = [
  {
    id: 'agronomo',
    nombre: 'Agrónomo o asesor técnico',
    corto: 'Agrónomo',
    detalle: 'Diagnostico y recomiendo en finca',
    imagen: 'umbrales',
    accesos: ['diagnostico', 'plan', 'mezcla', 'lotes'],
  },
  {
    id: 'comercial',
    nombre: 'Asesor comercial',
    corto: 'Comercial',
    detalle: 'Visito clientes y recomiendo el portafolio',
    imagen: 'catalogo',
    accesos: ['diagnostico', 'catalogo', 'plan', 'mezcla'],
  },
  {
    id: 'agricultor',
    nombre: 'Agricultor o productor',
    corto: 'Agricultor',
    detalle: 'Manejo mis lotes',
    imagen: 'campo',
    accesos: ['lotes', 'mezcla', 'diagnostico', 'plan'],
  },
  {
    id: 'operario',
    nombre: 'Operario o aplicador',
    corto: 'Operario',
    detalle: 'Preparo y aplico las mezclas',
    imagen: 'bomba',
    accesos: ['mezcla', 'chequeo', 'lotes', 'diagnostico'],
  },
  {
    id: 'estudiante',
    nombre: 'Estudiante',
    corto: 'Estudiante',
    detalle: 'Estoy aprendiendo',
    imagen: 'idea',
    accesos: ['diagnostico', 'aprender', 'plan', 'catalogo'],
  },
];

/** Rol por id; si no existe, el primero. */
export function rolDe(id) {
  return ROLES.find((r) => r.id === id) || ROLES[0];
}

/** Colores que se reparten entre los perfiles en orden. */
export const COLORES_DE_PERFIL = ['#2B7FB8', '#5C9A3D', '#E8722C', '#177E8E', '#C2760E', '#7A5AA6'];

/** Consejos generales de aplicación: acompañan o reemplazan los de producto en el consejo del día. */
export const CONSEJOS_GENERALES = [
  'Calibra el equipo al empezar el ciclo y cada vez que cambies boquillas: el volumen real por hectárea casi nunca es el que se supone.',
  'Llena el tanque hasta el 70 % con el agitador andando antes de echar el primer producto: así no se forman grumos en el fondo.',
  'Los polvos (WP, WG) van primero y las emulsiones (EC) después. Si mezclas por primera vez, haz la prueba de frasco y espera 15 minutos.',
  'Revisa el pH del agua: muchos productos se degradan en agua alcalina. Si la etiqueta pide corregir, hazlo antes de agregar el producto.',
  'Con viento de más de 15 km/h la gota fina se va al lote vecino. Aplica temprano, cuando el aire está fresco y quieto pero no en calma total.',
  'Un producto de contacto solo protege donde cae la gota: la cobertura, sobre todo en el envés, decide el resultado.',
  'Triple lavado del envase, perforarlo y entregarlo al punto de acopio: el agua del lavado va al tanque, no a la quebrada.',
  'Guantes de nitrilo, gafas, respirador y overol también para preparar la mezcla: el producto concentrado es el más peligroso.',
  'Cambia la boquilla cuando el caudal suba más de un 10 % frente a una nueva: una boquilla gastada desperdicia producto y deja franjas.',
  'Respeta el periodo de reentrada de la etiqueta antes de que la gente vuelva al lote sin protección.',
  'Anota cada aplicación: producto, dosis, fecha y lote. Es lo que permite rotar bien y responder si un comprador pregunta.',
  'No apliques con rocío o lluvia encima de la hoja: el producto se diluye y escurre.',
];

// ── Perfiles ──

/** Lista de perfiles: { id, nombre, color, rol, zona, cultivos, letraGrande, creado }. */
export const PERFILES = crearAlmacen('cibo:perfiles', []);
/** Id del perfil que está usando la app (vacío si aún no hay ninguno). */
export const PERFIL_ACTIVO = crearAlmacen('cibo:perfil-activo', '');

/** Claves que pertenecen a cada perfil: lo que se guarda aparte al cambiar de perfil. */
export const CLAVES_DEL_PERFIL = [
  'cibo:favoritos',
  'cibo:recientes',
  'cibo:mezcla:productos',
  'cibo:mezcla:condiciones',
  'cibo:chequeo',
  'cibo:plan:ajustes',
  'cibo:pdf:para',
  'cibo:clima:lugar',
  'cibo:clima:pronostico',
  'cibo:clima:horas-secas',
  'cibo:fincas',
  'cibo:lotes',
  'cibo:registros',
  'cibo:lote-activo',
  'cibo:catalogo:modo',
  'cibo:actividad',
  'cibochem-modo-campo',
];

/** Clave bajo la que se guarda el dato de un perfil que no está activo. */
export const claveDePerfil = (idPerfil, clave) => `cibo:perfil:${idPerfil}:${clave}`;

/** El localStorage, o null si el navegador no deja usarlo. */
export function almacenamientoLocal() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Copia los datos vivos del perfil `idPerfil` a su espacio aparte. */
export function guardarDatosDelPerfil(idPerfil, almacen = almacenamientoLocal()) {
  if (!almacen || !idPerfil) return;
  CLAVES_DEL_PERFIL.forEach((clave) => {
    const valor = almacen.getItem(clave);
    if (valor == null) almacen.removeItem(claveDePerfil(idPerfil, clave));
    else almacen.setItem(claveDePerfil(idPerfil, clave), valor);
  });
}

/** Pone como datos vivos los que el perfil `idPerfil` tenía guardados aparte (o los borra si no tenía). */
export function cargarDatosDelPerfil(idPerfil, almacen = almacenamientoLocal()) {
  if (!almacen) return;
  CLAVES_DEL_PERFIL.forEach((clave) => {
    const valor = almacen.getItem(claveDePerfil(idPerfil, clave));
    if (valor == null) almacen.removeItem(clave);
    else almacen.setItem(clave, valor);
  });
}

/** Recarga la app para que los almacenes lean los datos del perfil nuevo. */
function reabrirApp() {
  try {
    window.location.reload();
  } catch {
    // Sin ventana (pruebas): nada que recargar
  }
}

/**
 * Crea un perfil y lo deja activo. Si ya había otro, guarda sus datos aparte,
 * arranca el nuevo en blanco y reabre la app (salvo `reabrirApp: false`).
 */
export function crearPerfil(datos, { reabrirApp: reabrir = true } = {}) {
  const id = `perfil-${Date.now().toString(36)}`;
  const perfil = { ...datos, id, creado: new Date().toISOString() };
  const anterior = PERFIL_ACTIVO.obtener();
  const habiaPerfiles = PERFILES.obtener().length > 0;
  if (habiaPerfiles && anterior) {
    guardarDatosDelPerfil(anterior);
    cargarDatosDelPerfil(id);
  }
  PERFILES.fijar((lista) => [...lista, perfil]);
  PERFIL_ACTIVO.fijar(id);
  if (habiaPerfiles && reabrir) reabrirApp();
  return perfil;
}

/** Cambia campos de un perfil. */
export function editarPerfil(id, cambios) {
  PERFILES.fijar((lista) => lista.map((p) => (p.id === id ? { ...p, ...cambios } : p)));
}

/** Pasa a otro perfil: guarda lo del actual, carga lo del nuevo y reabre la app. */
export function cambiarPerfil(id) {
  const actual = PERFIL_ACTIVO.obtener();
  if (id === actual || !PERFILES.obtener().some((p) => p.id === id)) return;
  guardarDatosDelPerfil(actual);
  cargarDatosDelPerfil(id);
  PERFIL_ACTIVO.fijar(id);
  reabrirApp();
}

/**
 * Borra un perfil y todo lo suyo. Si era el activo, pasa al primero que
 * quede (o a ninguno, con la app en blanco) y reabre la app.
 */
export function borrarPerfil(id) {
  const almacen = almacenamientoLocal();
  const restantes = PERFILES.obtener().filter((p) => p.id !== id);
  if (almacen) CLAVES_DEL_PERFIL.forEach((clave) => almacen.removeItem(claveDePerfil(id, clave)));
  if (PERFIL_ACTIVO.obtener() === id) {
    if (almacen) CLAVES_DEL_PERFIL.forEach((clave) => almacen.removeItem(clave));
    const siguiente = restantes[0];
    if (siguiente) cargarDatosDelPerfil(siguiente.id);
    PERFILES.fijar(restantes);
    PERFIL_ACTIVO.fijar(siguiente ? siguiente.id : '');
    reabrirApp();
    return;
  }
  PERFILES.fijar(restantes);
}

/** El perfil activo (se vuelve a pintar al cambiar), o null si no hay. */
export function usePerfilActivo() {
  const [perfiles] = useAlmacen(PERFILES);
  const [activo] = useAlmacen(PERFIL_ACTIVO);
  return perfiles.find((p) => p.id === activo) || null;
}

// ── Nombre ──

// Segundos nombres comunes: "José Luis" se saluda como "José Luis", no como "José"
const SEGUNDOS_NOMBRES = new Set(
  'jose maria fernanda camila david carlos andres luis alberto antonio manuel felipe alejandro alejandra paola lucia isabel sofia daniel esteban sebastian pablo miguel angel eduardo fernando javier ricardo enrique alfonso francisco ignacio julian marcela patricia carolina andrea valentina juliana catalina natalia milena del de'.split(
    ' '
  )
);

/** Nombre con que se saluda: el primero, o los dos primeros si el segundo es un nombre compuesto común. */
export function primerNombre(nombreCompleto) {
  const partes = String(nombreCompleto || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!partes.length) return '';
  const mayuscula = (p) => p.charAt(0).toUpperCase() + p.slice(1);
  const usar = partes.length >= 2 && SEGUNDOS_NOMBRES.has(normalizarTexto(partes[1])) ? partes.slice(0, 2) : partes.slice(0, 1);
  return usar.map(mayuscula).join(' ');
}

/** Iniciales para el círculo del perfil: "ana maría pérez" → "AM"; "?" si no hay nombre. */
export function iniciales(nombreCompleto) {
  const partes = String(nombreCompleto || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (((partes[0] || [])[0] || '') + ((partes[1] || [])[0] || '')).toUpperCase() || '?';
}

// ── Actividad ──

/** Lo que la persona ha hecho en la app: [{ tipo, fecha }], las últimas 300. */
export const ACTIVIDAD = crearAlmacen('cibo:actividad', []);

/** Anota una acción ("diagnostico", "receta", "compartido"…) con la fecha y hora. */
export function registrarActividad(tipo) {
  ACTIVIDAD.fijar((lista) => [...lista.slice(-299), { tipo, fecha: new Date().toISOString() }]);
}

/** El lunes (a las 00:00) de la semana de una fecha. */
export function inicioDeSemana(fecha = new Date()) {
  const f = new Date(fecha);
  f.setHours(0, 0, 0, 0);
  f.setDate(f.getDate() - ((f.getDay() + 6) % 7));
  return f;
}

// ── Cultivos y consejo del día ──

/** Los cultivos del perfil primero (en su orden) y luego los demás. */
export function cultivosOrdenados(preferidos = []) {
  return [
    ...preferidos.map((id) => CULTIVOS.find((c) => c.id === id)).filter(Boolean),
    ...CULTIVOS.filter((c) => !preferidos.includes(c.id)),
  ];
}

/** Número de día desde 1970: cambia a la medianoche local. */
function diaDesdeEpoca(fecha = new Date()) {
  return Math.floor(new Date(fechaIso(fecha) + 'T12:00:00').getTime() / 864e5);
}

/** Número pequeño y estable a partir de un texto: cada perfil recibe un consejo distinto el mismo día. */
function huellaDeTexto(texto) {
  return [...String(texto || '')].reduce((suma, c) => (suma * 31 + c.charCodeAt(0)) % 9973, 7);
}

/**
 * Consejo del día: { texto, producto|null }. Mezcla los consejos de producto
 * (de los cultivos del perfil, si tiene) con los generales, uno distinto cada
 * día. Al operario solo le tocan los generales.
 */
export function consejoDelDia(perfil, fecha = new Date()) {
  const cultivos = perfil?.cultivos || [];
  const deProducto = PRODUCTOS.filter((p) => p.estado !== 'Pronto' && CAMPO[p.id]?.consejo)
    .filter((p) => !cultivos.length || (CAMPO[p.id].cultivos || []).some((c) => cultivos.includes(c)))
    .map((p) => ({ texto: CAMPO[p.id].consejo.replace(/\*\*/g, ''), producto: p }));
  const generales = CONSEJOS_GENERALES.map((texto) => ({ texto, producto: null }));
  const mezclados =
    perfil?.rol === 'operario'
      ? generales
      : deProducto.flatMap((c, i) =>
          i % 2 === 1 && generales[(i >> 1) % generales.length] ? [c, generales[(i >> 1) % generales.length]] : [c]
        );
  const lista = mezclados.length ? mezclados : generales;
  return lista[(diaDesdeEpoca(fecha) + huellaDeTexto(perfil?.id)) % lista.length];
}
