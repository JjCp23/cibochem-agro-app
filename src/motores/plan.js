/**
 * CEREBRO 4 — Plan de rotación del ciclo
 *
 * Responsabilidad única: repartir las aplicaciones de un ciclo de cultivo sin
 * repetir el sitio de acción de la aplicación anterior y sin pasar el máximo
 * de usos de cada grupo (el que recomiendan IRAC, FRAC y HRAC).
 *
 * Reutiliza al cerebro de diagnóstico (qué productos encajan) y al de
 * resistencia (qué sitios de acción ocupan), pero no los reimplementa.
 *
 * Aquí también viven las cuentas de fechas que comparten el plan y los lotes.
 */

import { PRODUCTOS } from '../data/productos.js';
import { fichaGrupo } from '../data/gruposMoA.js';
import { GRUPOS_QUIMICOS } from '../data/gruposQuimicos.js';
import { recomendar } from './diagnostico.js';
import { compartenModoDeAccion, gruposDeRotacion, clavesDeGrupo } from './resistencia.js';

/** Máximo de usos por ciclo según el riesgo de resistencia del grupo. Los multisitio no tienen tope. */
export const LIMITE_USOS_POR_RIESGO = { alto: 2, medio: 3, bajo: Infinity };

/** Separaciones entre aplicaciones que ofrece el plan, en días. */
export const INTERVALOS_DEL_PLAN = [7, 10, 14, 21, 30];

/** Regla que sigue el plan según el comité de resistencia del producto. */
export const REGLAS_DE_VENTANA = {
  IRAC: {
    titulo: 'Insecticidas: una ventana por generación',
    texto:
      'Un mismo grupo IRAC no se repite en generaciones seguidas de la plaga. Una generación dura de 2 a 5 semanas según la plaga y el clima (más corta con calor): cada aplicación del plan cambia de grupo.',
    fuente: 'IRAC, enfoque de ventanas de modo de acción',
  },
  FRAC: {
    titulo: 'Fungicidas: los de riesgo alto, contados y acompañados',
    texto:
      'Los grupos de riesgo alto (FRAC 1, 7, 11) van máximo dos veces por ciclo, nunca seguidos y siempre con un multisitio (M). Los de riesgo medio (como los triazoles, FRAC 3), máximo tres.',
    fuente: 'FRAC, recomendaciones de manejo de resistencia',
  },
  HRAC: {
    titulo: 'Herbicidas: sobre la misma población, otro sitio',
    texto:
      'Las malezas que sobreviven a un herbicida dejan semilla resistente. En el mismo ciclo, cada aplicación sobre la misma población cambia de sitio de acción, y se combina con control cultural (rotación de cultivo, coberturas, limpieza de maquinaria).',
    fuente: 'HRAC, guías de manejo de resistencia',
  },
};

// ── Fechas (siempre "AAAA-MM-DD" en hora local, al mediodía para evitar saltos de horario) ──

/** Fecha en formato "AAAA-MM-DD" a partir de un Date o una marca de tiempo. */
export function fechaIso(fecha) {
  const f = new Date(fecha);
  const dos = (n) => String(n).padStart(2, '0');
  return `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}`;
}

/** Date desplazado una cantidad de días (puede ser negativa). */
export function sumarDias(fecha, dias) {
  const f = new Date(fecha);
  f.setDate(f.getDate() + dias);
  return f;
}

/** Días transcurridos desde una fecha "AAAA-MM-DD" hasta hoy (negativo si es futura). */
export function diasDesde(fechaTexto, hoy = new Date()) {
  const f = new Date(`${fechaTexto}T12:00:00`);
  const h = new Date(`${fechaIso(hoy)}T12:00:00`);
  return Math.round((h - f) / 864e5);
}

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "2025-03-07" → "7 mar". */
export function fechaCorta(fechaTexto) {
  const [, mes, dia] = String(fechaTexto).split('-').map(Number);
  return mes ? `${dia} ${MESES_CORTOS[mes - 1]}` : String(fechaTexto);
}

/** "hoy", "ayer", "mañana", "hace 5 días" o "en 3 días". */
export function fechaRelativa(fechaTexto, hoy = new Date()) {
  const d = diasDesde(fechaTexto, hoy);
  if (d === 0) return 'hoy';
  if (d === 1) return 'ayer';
  if (d === -1) return 'mañana';
  return d > 0 ? `hace ${d} días` : `en ${-d} días`;
}

// ── Sitios de acción y su tope por ciclo ──

/** Los productos cuyo grupo FRAC empieza por M son multisitio: protegen sin crear resistencia. */
export function esMultisitio(producto) {
  return /^M/.test(String(producto?.grupo || ''));
}

/** Riesgo de resistencia de un sitio de acción: "alto", "medio" o "bajo". */
export function riesgoDeSitio(sistema, codigo) {
  const grupo = GRUPOS_QUIMICOS[`${sistema}:${codigo}`];
  if (grupo?.riesgo) return String(grupo.riesgo).toLowerCase();
  const riesgo = String(fichaGrupo(sistema, codigo)?.riesgo || '').toLowerCase();
  return riesgo === 'nulo' ? 'bajo' : riesgo || 'medio';
}

/** Cuántas veces por ciclo se puede usar un sitio de acción (infinito para multisitio). */
export function maximoDeUsos(sistema, codigo) {
  return /^M/.test(codigo) ? Infinity : LIMITE_USOS_POR_RIESGO[riesgoDeSitio(sistema, codigo)] ?? LIMITE_USOS_POR_RIESGO.medio;
}

/** Cuenta cuántas veces se usó cada sitio de acción ("IRAC:3" → 2) en una lista de productos. */
export function contarSitios(productos) {
  const conteo = {};
  productos
    .filter((p) => p?.sistema)
    .forEach((p) => {
      clavesDeGrupo(p).forEach((clave) => {
        conteo[clave] = (conteo[clave] || 0) + 1;
      });
    });
  return conteo;
}

/**
 * Reparte las aplicaciones del ciclo. En cada paso escoge, entre los productos
 * que encajan con el problema, el que:
 *   - no comparte sitio de acción con el último que no sea multisitio,
 *   - no llegó al máximo de usos de ninguno de sus sitios, y
 *   - menos veces usó sus sitios (los ya usados pesan más).
 * Los de riesgo alto llevan un acompañante multisitio. Si no queda nada, usa
 * solo multisitio; si tampoco hay, el paso queda con un aviso.
 *
 * `previos` son los productos ya aplicados en el lote: el plan arranca después.
 */
export function planDeRotacion({ criterio, aplicaciones = 4, intervaloDias = 14, inicio, previos = [] }) {
  const candidatos = recomendar({ ...criterio, ultimoUsado: null }).filter(
    (p) => p.estado !== 'Pronto' && p.sistema
  );
  const multisitios = candidatos.filter(esMultisitio);
  // Acompañantes posibles: los multisitio del problema o, si no hay, cualquier fungicida multisitio
  const acompanantes = multisitios.length
    ? multisitios
    : PRODUCTOS.filter((p) => p.categoria === 'Fungicida' && esMultisitio(p) && p.estado !== 'Pronto');

  const usados = previos.filter((p) => p?.sistema);
  const pasos = [];

  for (let i = 0; i < aplicaciones; i += 1) {
    const fecha = fechaIso(sumarDias(inicio ? new Date(`${inicio}T12:00:00`) : new Date(), i * intervaloDias));
    const ultimo = [...usados].reverse().find((p) => !esMultisitio(p)) || null;
    const conteo = contarSitios(usados);

    const elegido =
      candidatos
        // Si hay con qué alternar, el multisitio no entra como rotación normal
        .filter((p) => !esMultisitio(p) || multisitios.length === candidatos.length)
        .map((p, orden) => {
          if (ultimo && compartenModoDeAccion(p, ultimo)) return null;
          const llegoAlMaximo = clavesDeGrupo(p).some((clave) => {
            const [sistema, codigo] = clave.split(':');
            return (conteo[clave] || 0) >= maximoDeUsos(sistema, codigo);
          });
          if (llegoAlMaximo) return null;
          const vecesUsado = clavesDeGrupo(p).reduce((suma, clave) => suma + (conteo[clave] || 0), 0);
          const repetido = usados.some((u) => u.id === p.id) ? 1 : 0;
          return { p, puntaje: orden + vecesUsado * 4 + repetido * 2 };
        })
        .filter(Boolean)
        .sort((a, b) => a.puntaje - b.puntaje)[0]?.p || null;

    const paso = { numero: i + 1, fecha, producto: elegido, acompanante: null, motivo: '', aviso: '' };

    if (!elegido && multisitios.length) {
      paso.producto = multisitios[0];
      paso.motivo =
        'Solo multisitio: los demás sitios ya llegaron a su máximo o repetirían el anterior. Protege sin crear resistencia; aplícalo antes de la infección.';
      usados.push(multisitios[0]);
    } else if (!elegido) {
      paso.aviso =
        'Ninguna opción del portafolio cumple las reglas aquí. Usa un producto de otro sitio de acción (de otra casa) o un control no químico, y vuelve al plan en la siguiente.';
    } else {
      const sitios = gruposDeRotacion(elegido).join(' + ');
      paso.motivo = ultimo
        ? `Cambia a ${elegido.sistema} ${sitios}: lo anterior fue ${ultimo.sistema} ${gruposDeRotacion(ultimo).join(' + ')}.`
        : `Arranca con ${elegido.sistema} ${sitios}.`;
      const riesgoAlto = clavesDeGrupo(elegido).some((clave) => {
        const [sistema, codigo] = clave.split(':');
        return riesgoDeSitio(sistema, codigo) === 'alto';
      });
      if (elegido.categoria === 'Fungicida' && riesgoAlto && !esMultisitio(elegido)) {
        paso.acompanante = acompanantes[0] || null;
        paso.motivo += paso.acompanante
          ? ` Es de riesgo alto: va con ${paso.acompanante.nombre} (multisitio).`
          : ' Es de riesgo alto: acompáñalo con un multisitio.';
      }
      usados.push(elegido);
    }
    pasos.push(paso);
  }

  return {
    pasos,
    usos: contarSitios(pasos.map((p) => p.producto).filter(Boolean)),
    sistemas: [...new Set(pasos.map((p) => p.producto?.sistema).filter(Boolean))],
    candidatos: candidatos.length,
  };
}

/** Texto del plan listo para compartir por WhatsApp o mensaje. */
export function textoDelPlan({ titulo, pasos, nota }) {
  const lineas = [titulo, ''];
  pasos.forEach((paso) => {
    if (!paso.producto) {
      lineas.push(`${paso.numero}. ${fechaCorta(paso.fecha)}: sin opción del portafolio (cambia de sitio de acción).`);
      return;
    }
    const extra = paso.acompanante
      ? ` + ${paso.acompanante.nombre} (${paso.acompanante.sistema} ${paso.acompanante.grupo})`
      : '';
    lineas.push(
      `${paso.numero}. ${fechaCorta(paso.fecha)}: ${paso.producto.nombre} (${paso.producto.sistema} ${paso.producto.grupo})${extra}`
    );
  });
  if (nota) lineas.push('', nota);
  lineas.push('', 'Dosis y cultivo registrado: según la etiqueta ICA de cada producto.');
  return lineas.join('\n');
}
