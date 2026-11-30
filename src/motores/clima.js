/**
 * CEREBRO 5 — Clima para aplicar
 *
 * Responsabilidad única: leer el pronóstico por horas de open-meteo, guardarlo
 * para cuando no haya señal y decir, hora por hora, si se puede aplicar.
 *
 * La decisión es de dos niveles por criterio (viento, lluvia, temperatura,
 * humedad, Delta T): 1 es precaución y 2 es "mejor no aplicar". La hora toma el
 * peor nivel de sus criterios. Los umbrales están juntos en UMBRALES_CLIMA
 * para que una guía de campo nueva se corrija en un solo lugar.
 */

import { crearAlmacen, crearAlmacenVolatil } from '../estado/memoria.js';

/** Umbrales de aplicación. Viento y ráfagas en km/h, temperatura en °C, humedad y probabilidad en %. */
export const UMBRALES_CLIMA = {
  vientoCalma: 2,
  vientoModerado: 10,
  vientoFuerte: 15,
  rafagaModerada: 18,
  rafagaFuerte: 25,
  temperaturaElevada: 29,
  temperaturaAlta: 32,
  humedadAlgoBaja: 55,
  humedadBaja: 40,
  deltaTLimite: 8,
  deltaTAlto: 10,
  probabilidadPrecaucion: 30,
  probabilidadNo: 60,
  lluviaNoMm: 1,
  humedadHongos: 90,
};

/** Qué mira la app y por qué (la hoja "Cómo se decide" del clima). */
export const CRITERIOS_CLIMA = [
  {
    id: 'lluvia',
    titulo: 'Lluvia',
    ideal: 'Sin lluvia mientras se aplica ni en las horas siguientes.',
    porque:
      'La gota necesita secar sobre la hoja. Un sistémico necesita además tiempo para entrar al tejido; un protectante de contacto se lava con aguaceros fuertes y hay que reponerlo.',
  },
  {
    id: 'viento',
    titulo: 'Viento',
    ideal: 'Entre 2 y 10 km/h: se mueven las hojas, no las ramas.',
    porque:
      'Con más de 15 km/h la gota fina se va a otro lote (deriva). Con calma total, sobre todo al amanecer, puede haber inversión térmica: la nube de aspersión queda flotando y viaja lejos.',
  },
  {
    id: 'temperatura',
    titulo: 'Temperatura',
    ideal: 'Por debajo de 29 °C.',
    porque:
      'Con calor la gota se evapora antes de llegar, algunos productos se volatilizan (hormonales) y sube el riesgo de quemar el cultivo.',
  },
  {
    id: 'humedad',
    titulo: 'Humedad relativa',
    ideal: 'Por encima de 55 %.',
    porque: 'Con aire seco la gota se encoge en el camino y la parte fina se pierde.',
  },
  {
    id: 'deltaT',
    titulo: 'Delta T',
    ideal: 'Entre 2 y 8.',
    porque:
      'Resume en un número temperatura y humedad: cuánto se enfría el aire al evaporar agua. Por encima de 10 la evaporación es muy alta; por debajo de 2, con aire casi saturado, la gota tarda en secar y escurre.',
  },
];

/** Horas sin lluvia que se exigen después de aplicar. */
export const OPCIONES_HORAS_SECAS = [
  { horas: 1, label: '1 h', ayuda: 'Lo mínimo para que seque la gota.' },
  { horas: 2, label: '2 h', ayuda: 'Referencia general para la mayoría de productos foliares.' },
  { horas: 4, label: '4 h', ayuda: 'Sistémicos que entran despacio.' },
  { horas: 6, label: '6 h', ayuda: 'Herbicidas sistémicos como el glifosato suelen pedir de 4 a 6 h.' },
];

/** Horas del día (inicio incluido, fin excluido) en que se recomienda aplicar. */
export const HORAS_DE_APLICACION = { desde: 5, hasta: 18 };

/** Cuánto vale un pronóstico guardado antes de volver a pedirlo: 30 minutos. */
export const VIGENCIA_PRONOSTICO_MS = 30 * 60 * 1000;

// ── Estado guardado ──

/** Lugar del pronóstico: { nombre, lat, lon, origen } o null si no se ha escogido. */
export const LUGAR_CLIMA = crearAlmacen('cibo:clima:lugar', null);
/** Último pronóstico bajado: { lat, lon, obtenido, datos: { hourly } } o null. */
export const PRONOSTICO_CLIMA = crearAlmacen('cibo:clima:pronostico', null);
/** Horas sin lluvia exigidas después de aplicar (1, 2, 4 o 6). */
export const HORAS_SECAS = crearAlmacen('cibo:clima:horas-secas', 2);
/** Estado de la descarga; no se guarda. */
export const ESTADO_CLIMA = crearAlmacenVolatil({ cargando: false, error: '' });

// ── Direcciones de open-meteo ──

const VARIABLES_POR_HORA = [
  'temperature_2m',
  'relative_humidity_2m',
  'precipitation_probability',
  'precipitation',
  'wind_speed_10m',
  'wind_gusts_10m',
  'weather_code',
];

/** Dirección del pronóstico por horas de hoy y mañana para unas coordenadas. */
export function urlDePronostico(lat, lon) {
  const parametros = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    hourly: VARIABLES_POR_HORA.join(','),
    timezone: 'America/Bogota',
    forecast_days: '2',
    wind_speed_unit: 'kmh',
  });
  return `https://api.open-meteo.com/v1/forecast?${parametros}`;
}

/** Dirección para buscar un municipio de Colombia por nombre. */
export function urlDeMunicipios(nombre) {
  const parametros = new URLSearchParams({
    name: nombre,
    count: '6',
    language: 'es',
    countryCode: 'CO',
  });
  return `https://geocoding-api.open-meteo.com/v1/search?${parametros}`;
}

// ── Cálculos ──

/** Temperatura de bulbo húmedo (aproximación de Stull) a partir de temperatura y humedad. */
function bulboHumedo(t, hr) {
  return (
    t * Math.atan(0.151977 * Math.sqrt(hr + 8.313659)) +
    Math.atan(t + hr) -
    Math.atan(hr - 1.676331) +
    0.00391838 * hr ** 1.5 * Math.atan(0.023101 * hr) -
    4.686035
  );
}

/** Delta T: temperatura menos bulbo húmedo, con un decimal. Null si falta un dato. */
export function deltaT(t, hr) {
  return t == null || hr == null ? null : Math.round((t - bulboHumedo(t, hr)) * 10) / 10;
}

/** Convierte las columnas de open-meteo en una lista de horas con nombres en español. */
export function horasDelPronostico(datos) {
  const h = datos?.hourly;
  if (!h?.time) return [];
  return h.time.map((hora, i) => ({
    hora,
    t: h.temperature_2m?.[i] ?? null,
    hr: h.relative_humidity_2m?.[i] ?? null,
    prob: h.precipitation_probability?.[i] ?? 0,
    lluvia: h.precipitation?.[i] ?? 0,
    viento: h.wind_speed_10m?.[i] ?? null,
    rafaga: h.wind_gusts_10m?.[i] ?? null,
    codigo: h.weather_code?.[i] ?? null,
  }));
}

const redondear = (n) => Math.round(n);

/**
 * Evalúa una hora. `siguientes` son las horas secas que se exigen después:
 * la lluvia que caiga en ellas también cuenta.
 * Devuelve { nivel: 0|1|2, motivos: [{ nivel, criterio, texto }], deltaT }.
 */
export function evaluarHora(hora, siguientes = []) {
  const U = UMBRALES_CLIMA;
  const motivos = [];
  const agregar = (nivel, criterio, texto) => motivos.push({ nivel, criterio, texto });

  const ventana = [hora, ...siguientes];
  const probabilidad = Math.max(0, ...ventana.map((h) => h.prob || 0));
  const lluviaTotal = ventana.reduce((suma, h) => suma + (h.lluvia || 0), 0);

  if ((hora.lluvia || 0) >= 0.2) {
    agregar(2, 'lluvia', 'Está lloviendo');
  } else if (probabilidad >= U.probabilidadNo || lluviaTotal >= U.lluviaNoMm) {
    agregar(2, 'lluvia', `Lluvia probable antes de que seque (${redondear(probabilidad)} %)`);
  } else if (probabilidad >= U.probabilidadPrecaucion) {
    agregar(1, 'lluvia', `Posible lluvia (${redondear(probabilidad)} %)`);
  }

  const { viento, rafaga, t, hr } = hora;
  if (viento != null) {
    const porViento = viento <= U.vientoFuerte; // si el viento es moderado, lo que pesa son las ráfagas
    if (viento > U.vientoFuerte || (rafaga || 0) > U.rafagaFuerte) {
      agregar(
        2,
        'viento',
        porViento
          ? `Ráfagas fuertes de ${redondear(rafaga)} km/h: deriva`
          : `Viento fuerte (${redondear(viento)} km/h): deriva`
      );
    } else if (viento > U.vientoModerado || (rafaga || 0) > U.rafagaModerada) {
      agregar(
        1,
        'viento',
        viento <= U.vientoModerado
          ? `Ráfagas de ${redondear(rafaga)} km/h`
          : `Viento moderado (${redondear(viento)} km/h)`
      );
    } else if (viento < U.vientoCalma) {
      agregar(1, 'viento', 'Casi sin viento: posible inversión térmica');
    }
  }

  if (t != null) {
    if (t > U.temperaturaAlta) agregar(2, 'temperatura', `Mucho calor (${redondear(t)} °C): evaporación y quemazón`);
    else if (t > U.temperaturaElevada) agregar(1, 'temperatura', `Calor (${redondear(t)} °C)`);
  }

  if (hr != null) {
    if (hr < U.humedadBaja) agregar(2, 'humedad', `Aire muy seco (${redondear(hr)} %): la gota se evapora`);
    else if (hr < U.humedadAlgoBaja) agregar(1, 'humedad', `Aire algo seco (${redondear(hr)} %)`);
  }

  const delta = deltaT(t, hr);
  if (delta != null) {
    if (delta > U.deltaTAlto) agregar(2, 'deltaT', `Delta T de ${delta}: evaporación muy alta`);
    else if (delta > U.deltaTLimite) agregar(1, 'deltaT', `Delta T de ${delta}: en el límite`);
  }

  motivos.sort((a, b) => b.nivel - a.nivel);
  return { nivel: motivos.reduce((m, x) => Math.max(m, x.nivel), 0), motivos, deltaT: delta };
}

/** "AAAA-MM-DDTHH:00" en hora local: así llegan las horas de open-meteo. */
export function horaIso(fecha) {
  const f = new Date(fecha);
  const dos = (n) => String(n).padStart(2, '0');
  return `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}T${dos(f.getHours())}:00`;
}

/** Posición de la hora actual en la lista (o de la siguiente si no está). -1 si ya pasó todo. */
export function indiceDeHoraActual(horas, ahora = new Date()) {
  const actual = horaIso(ahora);
  const i = horas.findIndex((h) => h.hora === actual);
  return i >= 0 ? i : horas.findIndex((h) => h.hora > actual);
}

/**
 * Evalúa todas las horas desde `desde`, mirando las `horasSecas` siguientes
 * de cada una. Cada hora trae sus datos más nivel, motivos y deltaT.
 */
export function evaluarHoras(horas, { desde = 0, horasSecas = 2 } = {}) {
  if (desde < 0) return [];
  return horas.slice(desde).map((h, i) => {
    const posicion = desde + i;
    return { ...h, ...evaluarHora(h, horas.slice(posicion + 1, posicion + 1 + horasSecas)) };
  });
}

/** La hora siguiente a una "AAAA-MM-DDTHH:00": donde termina una ventana. */
function finDeHora(hora) {
  const f = new Date(`${hora}:00`);
  f.setHours(f.getHours() + 1);
  return horaIso(f);
}

/**
 * Ventanas recomendadas: rachas de horas seguidas, dentro del horario de
 * aplicación y del mismo día. Primero se buscan las de nivel 0; si no hay
 * ninguna, las de nivel 1 (con precaución).
 * Devuelve [{ inicio, fin, horas, nivel }].
 */
export function ventanasRecomendadas(evaluadas, { minimoHoras = 1 } = {}) {
  const enHorario = (h) => {
    const hora = Number(h.hora.slice(11, 13));
    return hora >= HORAS_DE_APLICACION.desde && hora < HORAS_DE_APLICACION.hasta;
  };
  const buscar = (nivelMaximo) => {
    const rachas = [];
    let actual = null;
    evaluadas.forEach((h) => {
      const sirve = enHorario(h) && h.nivel <= nivelMaximo;
      const mismoDia = actual && actual.horas[0].hora.slice(0, 10) === h.hora.slice(0, 10);
      if (sirve && actual && mismoDia) {
        actual.horas.push(h);
      } else if (sirve) {
        actual = { horas: [h] };
        rachas.push(actual);
      } else {
        actual = null;
      }
    });
    return rachas
      .filter((r) => r.horas.length >= minimoHoras)
      .map((r) => ({
        inicio: r.horas[0].hora,
        fin: finDeHora(r.horas[r.horas.length - 1].hora),
        horas: r.horas.length,
        nivel: Math.max(...r.horas.map((h) => h.nivel)),
      }));
  };
  const optimas = buscar(0);
  return optimas.length ? optimas : buscar(1);
}

/**
 * Presión de hongos en las próximas 24 horas: cuenta las horas con humedad
 * sobre 90 % y las de lluvia probable. Nivel 0 baja, 1 moderada, 2 alta.
 */
export function presionDeHongos(horas, desde = 0) {
  const U = UMBRALES_CLIMA;
  const ventana = horas.slice(Math.max(0, desde), Math.max(0, desde) + 24);
  const humedas = ventana.filter((h) => (h.hr || 0) >= U.humedadHongos).length;
  const lluviosas = ventana.filter((h) => (h.prob || 0) >= U.probabilidadNo).length;
  if (humedas >= 8 || (humedas >= 4 && lluviosas >= 3)) {
    return {
      nivel: 2,
      humedas,
      lluviosas,
      texto: `${humedas} h con humedad sobre 90 %: presión alta de hongos. Prioriza la protección preventiva.`,
    };
  }
  if (humedas >= 4 || lluviosas >= 3) {
    return {
      nivel: 1,
      humedas,
      lluviosas,
      texto: `${humedas} h con humedad sobre 90 %: presión moderada. Vigila y protege a tiempo.`,
    };
  }
  return { nivel: 0, humedas, lluviosas, texto: 'Presión baja de hongos en las próximas 24 h.' };
}

/** Descripción corta del código de tiempo WMO que entrega open-meteo. */
export function descripcionDelTiempo(codigo) {
  if (codigo == null) return '';
  if (codigo === 0) return 'Despejado';
  if (codigo <= 2) return 'Parcialmente nublado';
  if (codigo === 3) return 'Nublado';
  if (codigo <= 48) return 'Niebla';
  if (codigo <= 57) return 'Llovizna';
  if (codigo <= 67) return 'Lluvia';
  if (codigo <= 77) return 'Granizo o nieve';
  if (codigo <= 82) return 'Aguaceros';
  return 'Tormenta';
}

/** "2025-03-07T14:00" → "2 p. m.". */
export function horaLegible(hora) {
  const h = Number(String(hora).slice(11, 13));
  if (h === 0) return '12 a. m.';
  if (h === 12) return '12 m.';
  return h < 12 ? `${h} a. m.` : `${h - 12} p. m.`;
}

/** "hoy", "mañana" o la fecha misma, para rotular las ventanas. */
export function nombreDelDia(hora, ahora = new Date()) {
  const dia = String(hora).slice(0, 10);
  const hoy = horaIso(ahora).slice(0, 10);
  const manana = new Date(ahora);
  manana.setDate(manana.getDate() + 1);
  if (dia === hoy) return 'hoy';
  return dia === horaIso(manana).slice(0, 10) ? 'mañana' : dia;
}

// ── Descarga y caché ──

/** Pide un JSON con límite de tiempo. Lanza un error si la respuesta no es 200. */
export async function pedirJson(url, limiteMs = 12000) {
  const control = typeof AbortController === 'function' ? new AbortController() : null;
  const reloj = control ? setTimeout(() => control.abort(), limiteMs) : null;
  try {
    const respuesta = await fetch(url, control ? { signal: control.signal } : {});
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
    return await respuesta.json();
  } finally {
    if (reloj) clearTimeout(reloj);
  }
}

/** ¿El pronóstico guardado es del mismo sitio (a ~1 km) y tiene menos de 30 minutos? */
export function pronosticoVigente(lugar, guardado, ahora = Date.now()) {
  if (!lugar || !guardado) return false;
  return (
    Math.abs(guardado.lat - lugar.lat) < 0.01 &&
    Math.abs(guardado.lon - lugar.lon) < 0.01 &&
    ahora - guardado.obtenido < VIGENCIA_PRONOSTICO_MS
  );
}

/**
 * Baja el pronóstico del lugar escogido, salvo que el guardado siga vigente
 * (o que `forzar` pida uno nuevo). Si falla, deja el último guardado y un
 * mensaje en ESTADO_CLIMA.
 */
export async function cargarPronostico({ forzar = false } = {}) {
  const lugar = LUGAR_CLIMA.obtener();
  if (!lugar) return;
  if (!forzar && pronosticoVigente(lugar, PRONOSTICO_CLIMA.obtener())) return;
  if (ESTADO_CLIMA.obtener().cargando) return;

  ESTADO_CLIMA.fijar({ cargando: true, error: '' });
  try {
    const datos = await pedirJson(urlDePronostico(lugar.lat, lugar.lon));
    PRONOSTICO_CLIMA.fijar({
      lat: lugar.lat,
      lon: lugar.lon,
      obtenido: Date.now(),
      datos: { hourly: datos.hourly },
    });
    ESTADO_CLIMA.fijar({ cargando: false, error: '' });
  } catch {
    const sinSenal = typeof navigator !== 'undefined' && navigator.onLine === false;
    ESTADO_CLIMA.fijar({
      cargando: false,
      error: sinSenal
        ? 'Sin señal: se muestra el último pronóstico guardado.'
        : 'No se pudo bajar el pronóstico. Intenta de nuevo en un momento.',
    });
  }
}

/** Fija el lugar y baja su pronóstico. */
export function fijarLugarClima(lugar) {
  LUGAR_CLIMA.fijar(lugar);
  return cargarPronostico({ forzar: true });
}

/** Pide la ubicación al teléfono y la deja como lugar del clima. */
export function usarMiUbicacion() {
  return new Promise((resolver, rechazar) => {
    if (!navigator.geolocation) {
      rechazar(new Error('Este teléfono no comparte la ubicación con el navegador.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lugar = {
          nombre: 'Mi ubicación',
          lat: Math.round(pos.coords.latitude * 1e3) / 1e3,
          lon: Math.round(pos.coords.longitude * 1e3) / 1e3,
          origen: 'gps',
        };
        fijarLugarClima(lugar);
        resolver(lugar);
      },
      (error) =>
        rechazar(
          new Error(
            error.code === 1
              ? 'No diste permiso de ubicación. Puedes buscar el municipio.'
              : 'No se pudo leer la ubicación. Revisa que el GPS esté prendido o busca el municipio.'
          )
        ),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 }
    );
  });
}

/** Busca municipios de Colombia por nombre: [{ nombre, detalle, lat, lon, origen }]. */
export async function buscarMunicipio(nombre) {
  const respuesta = await pedirJson(urlDeMunicipios(nombre));
  return (respuesta.results || []).map((r) => ({
    nombre: r.name,
    detalle: [r.admin2, r.admin1]
      .filter(Boolean)
      .filter((x) => x !== r.name)
      .join(', '),
    lat: Math.round(r.latitude * 1e3) / 1e3,
    lon: Math.round(r.longitude * 1e3) / 1e3,
    origen: 'municipio',
  }));
}
