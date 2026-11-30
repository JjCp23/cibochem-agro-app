/**
 * Buscador de problemas por nombre común.
 *
 * Responsabilidad única: interpretar una consulta libre ("tengo manchas en la
 * hoja del tomate", "arañita roja en rosas") y devolver el cultivo detectado,
 * los problemas que coinciden, los síntomas, las moléculas y los productos.
 *
 * Tolera errores de escritura: compara por una forma fonética (qu→k, c→k/s,
 * ll→y, v→b, z→s…) y por distancia de edición. Los productos salen de
 * buscarTexto y las recomendaciones de recomendar: aquí no se reimplementan.
 */

import { CULTIVOS } from '../data/cultivos.js';
import { RAMAS } from '../data/taxonomia.js';
import {
  EXPLICACION_SIN_PRODUCTO,
  PROBLEMAS_COMUNES,
  SINTOMAS_COMUNES,
  PALABRAS_VACIAS_CONSULTA,
  PALABRAS_VACIAS_NOMBRE,
  TIPO_DE_LISTA,
  RAMA_DE_TIPO,
} from '../data/problemas.js';
import { MOLECULAS_PARA_VERIFICAR } from './resistencia.js';
import { recomendar, nombreCultivo, normalizarTexto, buscarTexto } from './diagnostico.js';

/**
 * Forma fonética de una palabra: junta las maneras de escribir el mismo sonido
 * para que "arañita" y "aranita" o "broca" y "broka" coincidan.
 */
export function formaFonetica(texto) {
  return normalizarTexto(texto)
    .replace(/[^a-z0-9]/g, '')
    .replace(/qu(?=[ei])/g, 'k')
    .replace(/c(?=[aou])/g, 'k')
    .replace(/c(?=[ei])/g, 's')
    .replace(/g(?=[ei])/g, 'j')
    .replace(/ll/g, 'y')
    .replace(/v/g, 'b')
    .replace(/z/g, 's')
    .replace(/h/g, '')
    .replace(/x/g, 'ks')
    .replace(/(.)\1+/g, '$1');
}

/**
 * Distancia de edición con transposición (Damerau-Levenshtein) con corte: si
 * supera "maximo" devuelve maximo + 1 sin terminar el cálculo.
 */
export function distanciaDeEdicion(a, b, maximo = 2) {
  if (Math.abs(a.length - b.length) > maximo) return maximo + 1;
  const tabla = [];
  for (let i = 0; i <= a.length; i += 1) tabla.push([i]);
  for (let j = 1; j <= b.length; j += 1) tabla[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    let menorDeLaFila = Infinity;
    for (let j = 1; j <= b.length; j += 1) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(tabla[i - 1][j] + 1, tabla[i][j - 1] + 1, tabla[i - 1][j - 1] + costo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d = Math.min(d, tabla[i - 2][j - 2] + 1);
      }
      tabla[i][j] = d;
      menorDeLaFila = Math.min(menorDeLaFila, d);
    }
    if (menorDeLaFila > maximo) return maximo + 1;
  }
  return tabla[a.length][b.length];
}

/** Palabras con contenido de una consulta: sin tildes, sin vacías ni de una letra. */
export function palabrasDeConsulta(texto) {
  return normalizarTexto(texto)
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length > 1 && !PALABRAS_VACIAS_CONSULTA.has(p));
}

/** Palabras de un nombre de problema: como la consulta, pero con otras vacías. */
function palabrasDeNombre(texto) {
  return normalizarTexto(texto)
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length > 1 && !PALABRAS_VACIAS_NOMBRE.has(p));
}

/**
 * Qué tanto se parece una palabra escrita a una palabra del catálogo (0 a 1):
 * 1 igual, .95 singular/plural, .9 prefijo, .85 fonética igual, .75 prefijo
 * fonético, .7 y .6 con una o dos letras de error. 0 si no se parecen.
 */
export function parecidoDePalabras(escrita, conocida) {
  if (conocida === escrita) return 1;
  if (escrita.length >= 3 && conocida.startsWith(escrita)) return 0.9;
  if (escrita.replace(/e?s$/, '') === conocida.replace(/e?s$/, '')) return 0.95;
  const fe = formaFonetica(escrita);
  const fc = formaFonetica(conocida);
  if (fe.length >= 3 && fc === fe) return 0.85;
  if (fe.length >= 4 && fc.startsWith(fe)) return 0.75;
  if (escrita.length >= 5) {
    const tolerancia = escrita.length >= 8 ? 2 : 1;
    if (distanciaDeEdicion(fe, fc, tolerancia) <= tolerancia) return 0.7;
    if (
      escrita.length >= 6 &&
      conocida.length > escrita.length &&
      distanciaDeEdicion(fe, fc.slice(0, fe.length), 1) <= 1
    ) {
      return 0.6;
    }
  }
  return 0;
}

/** Clave para reconocer el mismo nombre escrito distinto: sin tildes ni signos. */
function claveDeNombre(texto) {
  return normalizarTexto(texto)
    .replace(/[^a-z0-9/() ]/g, '')
    .trim();
}

/** "Roya / Roya del café (Hemileia)" → ["Roya", "Roya del café"]. */
export function separarNombres(comun) {
  return String(comun)
    .split('/')
    .map((n) => n.replace(/\(.*?\)/g, '').trim())
    .filter(Boolean);
}

/**
 * Catálogo de problemas: los de cada cultivo (de CULTIVOS, unidos por nombre
 * en uno solo con la lista de cultivos donde aparece) más los generales de
 * PROBLEMAS_COMUNES, que absorben a los de cultivo que declaran en "une".
 */
export const CATALOGO_DE_PROBLEMAS = (() => {
  const todos = [];
  const porNombre = new Map();

  CULTIVOS.forEach((cultivo) => {
    ['plagas', 'enfermedades', 'malezas'].forEach((lista) => {
      (cultivo[lista] || []).forEach((problema) => {
        const clave = claveDeNombre(problema.comun);
        let entrada = porNombre.get(clave);
        if (!entrada) {
          entrada = {
            id: `org-${todos.length}`,
            nombre: separarNombres(problema.comun)[0],
            nombres: separarNombres(problema.comun),
            cientifico: problema.cientifico || problema.agente || '',
            tipo: TIPO_DE_LISTA[lista],
            agente: lista === 'enfermedades' ? problema.tipo || 'hongo' : null,
            objetivo: problema.objetivo || null,
            que: '',
            cultivos: [],
          };
          entrada.sinProducto = entrada.objetivo
            ? null
            : entrada.agente || (lista === 'plagas' ? 'plaga' : 'hongo');
          todos.push(entrada);
          porNombre.set(clave, entrada);
        }
        if (!entrada.cultivos.some((c) => c.cultivoId === cultivo.id)) {
          entrada.cultivos.push({ cultivoId: cultivo.id, problema, lista });
        }
      });
    });
  });

  PROBLEMAS_COMUNES.forEach((comun) => {
    const general = {
      id: `org-${todos.length}`,
      nombre: comun.nombres[0],
      nombres: comun.nombres,
      cientifico: comun.cientifico,
      tipo: comun.tipo,
      agente: comun.agente || null,
      objetivo: comun.objetivo,
      que: comun.que,
      sinProducto: comun.sinProducto || (comun.objetivo ? null : 'plaga'),
      cultivos: [],
      general: true,
    };
    (comun.une || []).forEach((nombre) => {
      const absorbido = porNombre.get(claveDeNombre(nombre));
      if (!absorbido) return;
      // Sus sinónimos pasan a la entrada de cultivo y sus cultivos al general
      absorbido.nombres = [...new Set([...absorbido.nombres, ...comun.nombres])];
      absorbido.que = absorbido.que || comun.que;
      absorbido.cultivos.forEach((c) => {
        if (!general.cultivos.some((g) => g.cultivoId === c.cultivoId)) general.cultivos.push(c);
      });
      absorbido.unidoA = general.id;
    });
    todos.push(general);
  });

  return todos
    .filter((p) => !p.unidoA)
    .map((p) => ({ ...p, palabras: p.nombres.map(palabrasDeNombre) }));
})();

/**
 * Detecta el cultivo nombrado en la consulta (por id, nombre o sinónimos entre
 * paréntesis). Gana el nombre que más palabras use ("papa criolla" sobre "papa").
 */
export function detectarCultivo(palabras) {
  let mejor = null;
  CULTIVOS.forEach((cultivo) => {
    const sinonimos = (cultivo.nombre.match(/\((.*?)\)/)?.[1] || '').split(',');
    [cultivo.id, ...separarNombres(cultivo.nombre.replace(/\(.*?\)/, '')), ...sinonimos]
      .map(palabrasDeConsulta)
      .filter((p) => p.length)
      .forEach((nombre) => {
        const coincide = nombre.every((n) => palabras.some((w) => parecidoDePalabras(w, n) >= 0.85));
        if (coincide && (!mejor || nombre.length > mejor.largo)) {
          mejor = { cultivoId: cultivo.id, largo: nombre.length, palabras: nombre };
        }
      });
  });
  return mejor;
}

/**
 * Puntaje (0 a 1) de un problema frente a las palabras de la consulta. Se
 * queda con su mejor nombre: pesa cuántas palabras del nombre se cubrieron y
 * qué fracción de la consulta explica; penaliza si falta la primera palabra.
 */
export function puntajeDeProblema(problema, palabras) {
  let mejor = 0;
  problema.palabras.forEach((nombre) => {
    if (!nombre.length) return;
    const parecidos = nombre.map((n) => Math.max(0, ...palabras.map((w) => parecidoDePalabras(w, n))));
    const cubiertas = parecidos.filter((v) => v > 0);
    if (!cubiertas.length) return;
    const usadas = palabras.filter((w) => nombre.some((n) => parecidoDePalabras(w, n) > 0)).length;
    const cobertura = cubiertas.length / nombre.length;
    const calidad = cubiertas.reduce((s, v) => s + v, 0) / cubiertas.length;
    const peso = (usadas / palabras.length) * 0.3 + cobertura * 0.7;
    const primera = parecidos[0] > 0 || cobertura === 1 ? 1 : 0.55;
    mejor = Math.max(mejor, calidad * peso * primera);
  });
  return mejor;
}

/**
 * Productos que controlan un problema, mejor primero y los "Pronto" al final.
 * Sin objetivo (bacterias, virus…) no hay ninguno.
 */
export function productosParaProblema(problema, cultivo = null, limite = 5) {
  if (!problema?.objetivo) return [];
  const rama = RAMAS.find((r) => r.id === RAMA_DE_TIPO[problema.tipo]);
  if (!rama) return [];
  return recomendar({ categorias: rama.categorias, objetivo: problema.objetivo, cultivo })
    .sort((a, b) => (a.estado === 'Pronto') - (b.estado === 'Pronto'))
    .slice(0, limite);
}

/** Explicación para un problema sin producto en el portafolio, o null si lo hay. */
export function explicacionSinProducto(problema) {
  if (!problema?.sinProducto) return null;
  return EXPLICACION_SIN_PRODUCTO[problema.sinProducto] || EXPLICACION_SIN_PRODUCTO.plaga;
}

/** Nombre legible de un objetivo del diagnóstico ("chupadores" → "Chupadores"). */
export function etiquetaDeObjetivo(id) {
  for (const rama of RAMAS) {
    const objetivo = rama.objetivos.find((o) => o.id === id);
    if (objetivo) return objetivo.label;
  }
  return id;
}

/**
 * Interpreta una consulta libre. "preferidos" son los cultivos de la finca del
 * usuario: sus problemas suben un poco en el orden.
 * Devuelve { organismos, sintomas, cultivo, moleculas, productos, palabras }.
 */
export function consultarProblema(consulta, { preferidos = [] } = {}) {
  const texto = normalizarTexto(consulta);
  const palabras = palabrasDeConsulta(consulta);
  const vacia = {
    organismos: [],
    sintomas: [],
    cultivo: null,
    moleculas: [],
    productos: [],
    palabras,
  };
  if (!texto.trim()) return vacia;

  const cultivo = detectarCultivo(palabras);
  // Las palabras del cultivo no describen el problema: se quitan si sobra algo
  const sinCultivo = cultivo
    ? palabras.filter((w) => !cultivo.palabras.some((c) => parecidoDePalabras(w, c) >= 0.85))
    : palabras;
  const clave = sinCultivo.length ? sinCultivo : palabras;

  const organismos = CATALOGO_DE_PROBLEMAS.map((problema) => {
    let puntaje = puntajeDeProblema(problema, clave);
    if (puntaje > 0 && cultivo && problema.cultivos.some((c) => c.cultivoId === cultivo.cultivoId)) puntaje *= 1.3;
    if (puntaje > 0 && problema.general) puntaje += 0.02;
    if (puntaje > 0 && preferidos.length && problema.cultivos.some((c) => preferidos.includes(c.cultivoId))) {
      puntaje *= 1.15;
    }
    return { problema, puntaje };
  })
    .filter((x) => x.puntaje >= 0.45)
    .sort((a, b) => b.puntaje - a.puntaje)
    .filter((x, _i, lista) => x.puntaje >= lista[0].puntaje * 0.6)
    .slice(0, 8)
    .map((x) => x.problema);

  const sintomas = SINTOMAS_COMUNES.filter((s) => s.frases.some((f) => texto.includes(f)));

  // Moléculas de otras casas: todas las palabras deben parecerse a su nombre
  const moleculas =
    clave.length && clave.join('').length >= 4
      ? MOLECULAS_PARA_VERIFICAR.filter((m) => m.otraCasa)
          .filter((m) => {
            const nombre = palabrasDeConsulta(m.nombre);
            return clave.every((w) => nombre.some((n) => parecidoDePalabras(w, n) >= 0.75));
          })
          .slice(0, 4)
      : [];

  return {
    organismos,
    sintomas,
    cultivo: cultivo ? { id: cultivo.cultivoId, nombre: nombreCultivo(cultivo.cultivoId) } : null,
    moleculas,
    productos: buscarTexto(consulta),
    palabras,
  };
}
