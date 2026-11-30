/**
 * Pruebas de integridad y lógica agronómica.
 *
 * No usa framework a propósito: corre con `node scripts/verificar.mjs` sin
 * instalar nada extra, y es lo que ejecuta GitHub Actions antes de desplegar.
 *
 * Lo que se verifica aquí no es "que el código no explote", sino que las
 * decisiones agronómicas sigan siendo correctas: que la rotación compare por
 * número de grupo, que un triazol nunca se recomiende para un oomiceto y que
 * las cuentas de mezcla cuadren.
 */

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { PRODUCTOS } from '../src/data/productos.js';
import { RAMAS, etiquetaDe } from '../src/data/taxonomia.js';
import {
  GRUPOS_MOA,
  TRANSLOCACION,
  ESTADIOS,
  fichasDeProducto,
  grupoDeRotacion,
} from '../src/data/gruposMoA.js';
import { TEMAS, PREGUNTAS } from '../src/data/conocimiento.js';
import {
  recomendar,
  compartenModoDeAccion,
  construirPrograma,
  estadiosDeProducto,
  alternativasDeRotacion,
} from '../src/motores/index.js';
import {
  calcularMezcla,
  calcularCalibracion,
  unidadesSugeridas,
  UNIDADES,
  recetaDeMezcla,
  formatear,
  unidadAmigable,
  envasesNecesarios,
  partirCantidad,
  describirEnvase,
  ORDEN_TANQUE,
  formulacionDe,
  analizarFormulaciones,
  pasoDeCarga,
} from '../src/motores/aplicacion.js';
import { buscarTexto, normalizarTexto } from '../src/motores/diagnostico.js';
import { codigosDeGrupo } from '../src/data/gruposMoA.js';
import { alternarEnLista, anteponerReciente, productosDeIds } from '../src/estado/memoria.js';
import { CAMPO } from '../src/data/campo.js';
import { CULTIVOS } from '../src/data/cultivos.js';
import { GRUPOS_QUIMICOS, GRUPOS_FUNCIONALES } from '../src/data/gruposQuimicos.js';
import { ICONO_ILUSTRADO } from '../src/data/iconosIlustrados.js';
import { FOTOS_PRODUCTOS } from '../src/data/fotosProductos.js';
import { itemValorado, resumenDeBodega, formatearPesos, cantidadLegible } from '../src/motores/bodega.js';
import { recomendacionTecnica, recomendar as recomendarConCultivo } from '../src/motores/diagnostico.js';
import {
  gemelosDe,
  mismaMoleculaDe,
  productoDesdeMolecula,
  mismosModoDeAccion,
  clavesDeGrupo,
  MOLECULAS_PARA_VERIFICAR,
} from '../src/motores/resistencia.js';
import {
  consultarProblema,
  CATALOGO_DE_PROBLEMAS,
  formaFonetica,
  distanciaDeEdicion,
  parecidoDePalabras,
  productosParaProblema,
  explicacionSinProducto,
  etiquetaDeObjetivo,
} from '../src/motores/consulta.js';
import {
  PROBLEMAS_COMUNES,
  SINTOMAS_COMUNES,
  EXPLICACION_SIN_PRODUCTO,
} from '../src/data/problemas.js';

let fallos = 0;
let pruebas = 0;

function check(condicion, mensaje) {
  pruebas += 1;
  if (!condicion) {
    console.error(`  ✗ ${mensaje}`);
    fallos += 1;
  }
}

function seccion(titulo) {
  console.log(`\n${titulo}`);
}

const buscar = (id) => PRODUCTOS.find((p) => p.id === id);

// ────────────────────────────────────────────────────────────
seccion('Integridad de los datos de producto');
const REQUERIDOS = [
  'id', 'nombre', 'ia', 'categoria', 'grupo', 'familia',
  'mecanismo', 'movimiento', 'objetivos', 'escenarios',
  'momento', 'riesgo', 'presentaciones', 'estado',
];
const ids = new Set();
PRODUCTOS.forEach((p) => {
  REQUERIDOS.forEach((campo) => {
    const v = p[campo];
    const vacio = v == null || v === '' || (Array.isArray(v) && v.length === 0);
    check(!vacio, `${p.nombre}: falta "${campo}"`);
  });
  check(!ids.has(p.id), `id duplicado: ${p.id}`);
  ids.add(p.id);
  check(
    ['Insecticida', 'Herbicida', 'Fungicida', 'Bioestimulante', 'Regulador'].includes(p.categoria),
    `${p.nombre}: categoría inválida "${p.categoria}"`
  );
  check(['Alto', 'Medio', 'Bajo', 'Nulo'].includes(p.riesgo), `${p.nombre}: riesgo inválido`);
  check(['Disponible', 'Nuevo', 'Pronto'].includes(p.estado), `${p.nombre}: estado inválido`);
});

// ────────────────────────────────────────────────────────────
seccion('Integridad de las fichas de grupo');
Object.entries(GRUPOS_MOA).forEach(([clave, g]) => {
  ['nombre', 'sitioAccion', 'mecanismo', 'sintomas', 'translocacion', 'riesgo', 'rotacionMotivo'].forEach(
    (campo) => check(g[campo], `${clave}: falta "${campo}"`)
  );
  check(TRANSLOCACION[g.translocacion], `${clave}: translocación "${g.translocacion}" no existe`);
  if (clave.startsWith('IRAC')) {
    check(Array.isArray(g.estadios) && g.estadios.length > 0, `${clave}: sin estadios`);
  }
  g.estadios?.forEach((e) =>
    check(ESTADIOS.some((x) => x.id === e), `${clave}: estadio "${e}" desconocido`)
  );
});

// ────────────────────────────────────────────────────────────
seccion('Cobertura: todo producto clasificado hereda su ficha');
PRODUCTOS.forEach((p) => {
  if (!p.sistema) return;
  const esperadas = String(p.grupo).split('+').length;
  check(
    fichasDeProducto(p).length === esperadas,
    `${p.nombre} (${p.sistema} ${p.grupo}): ${fichasDeProducto(p).length}/${esperadas} fichas`
  );
});

// ────────────────────────────────────────────────────────────
seccion('Etiquetas declaradas en la taxonomía');
const validas = new Set();
RAMAS.forEach((r) =>
  [...r.objetivos, ...r.escenarios, ...r.momentos].forEach((o) => validas.add(o.id))
);
PRODUCTOS.forEach((p) =>
  [...(p.objetivos || []), ...(p.escenarios || []), ...(p.momento || [])].forEach((t) =>
    check(validas.has(t), `${p.nombre}: etiqueta "${t}" no existe en taxonomia.js`)
  )
);

// ────────────────────────────────────────────────────────────
seccion('Ninguna opción del diagnóstico queda sin productos');
RAMAS.forEach((r) => {
  r.objetivos.forEach((o) => {
    const n = recomendar({ categorias: r.categorias, objetivo: o.id }).length;
    check(n > 0, `${r.titulo} → objetivo "${o.label}" no devuelve ningún producto`);
  });
  r.escenarios.forEach((e) => {
    const n = PRODUCTOS.filter(
      (p) => r.categorias.includes(p.categoria) && p.escenarios?.includes(e.id)
    ).length;
    check(n > 0, `${r.titulo} → escenario "${e.label}" sin productos`);
  });
  r.momentos.forEach((m) => {
    const n = PRODUCTOS.filter(
      (p) => r.categorias.includes(p.categoria) && p.momento?.includes(m.id)
    ).length;
    check(n > 0, `${r.titulo} → momento "${m.label}" sin productos`);
  });
});

// ────────────────────────────────────────────────────────────
seccion('Todo producto es alcanzable desde alguna rama del diagnóstico');
PRODUCTOS.forEach((p) => {
  const alcanzable = RAMAS.some(
    (r) =>
      r.categorias.includes(p.categoria) &&
      r.objetivos.some((o) => p.objetivos?.includes(o.id))
  );
  check(alcanzable, `${p.nombre} no se puede encontrar desde ninguna rama`);
});

// ────────────────────────────────────────────────────────────
seccion('Rotación: se compara por número de grupo, no por letra (regla IRAC)');
check(grupoDeRotacion('IRAC', '3A') === '3', '3A debe reducirse a 3');
check(grupoDeRotacion('IRAC', '22A') === '22', '22A debe reducirse a 22');
check(grupoDeRotacion('FRAC', 'M03') === 'M03', 'los códigos multisitio se conservan completos');
check(
  compartenModoDeAccion(buscar('cyper'), buscar('lambdox')),
  'dos piretroides (3A) deben chocar entre sí'
);
check(
  !compartenModoDeAccion(buscar('cyper'), buscar('eseoese')),
  '3A y 22A tocan el canal de sodio en sitios distintos: NO deben chocar'
);
check(
  compartenModoDeAccion(buscar('ridder'), buscar('tioxam')),
  'una mezcla 6+4A debe chocar con un 4A puro'
);
check(
  !compartenModoDeAccion(buscar('manconex'), buscar('cloropaz')),
  'M03 y M05 son grupos multisitio distintos'
);

// ────────────────────────────────────────────────────────────
seccion('El objetivo es filtro duro: un triazol no controla oomicetos');
const oomicetos = recomendar({ categoria: 'Fungicida', objetivo: 'oomicetos', momento: 'preventivo' });
check(oomicetos.length > 0, 'debe haber productos para oomicetos');
oomicetos.forEach((p) =>
  check(
    p.objetivos.includes('oomicetos'),
    `${p.nombre} apareció en oomicetos sin controlarlos`
  )
);
check(
  !oomicetos.some((p) => String(p.grupo).trim() === '3'),
  'un triazol puro (FRAC 3) no debe aparecer: el oomiceto no tiene ergosterol'
);

// ────────────────────────────────────────────────────────────
seccion('Programa de rotación: ningún pase repite modo de acción');
const programa = construirPrograma(
  { categoria: 'Insecticida', objetivo: 'lepidopteros', momento: 'larvas-activas' },
  4
);
check(programa.length >= 3, 'debe encontrar al menos 3 pases distintos');
for (let i = 0; i < programa.length; i += 1) {
  for (let j = i + 1; j < programa.length; j += 1) {
    check(
      !compartenModoDeAccion(programa[i], programa[j]),
      `el programa repite modo de acción: ${programa[i].nombre} y ${programa[j].nombre}`
    );
  }
}

// ────────────────────────────────────────────────────────────
seccion('Alternativas de rotación: nunca comparten sitio de acción');
['ridder', 'reddi', 'benevolo'].forEach((id) => {
  const p = buscar(id);
  alternativasDeRotacion(p).forEach((alt) =>
    check(!compartenModoDeAccion(p, alt), `${alt.nombre} no debería ser alternativa de ${p.nombre}`)
  );
});

// ────────────────────────────────────────────────────────────
seccion('Ciclo de vida: los reguladores no alcanzan adultos');
check(!estadiosDeProducto(buscar('acarisil')).includes('adulto'), 'IRAC 7C no mata adultos');
check(!estadiosDeProducto(buscar('zutano')).includes('adulto'), 'IRAC 15 no mata adultos');
check(estadiosDeProducto(buscar('cyper')).includes('adulto'), 'un piretroide sí mata adultos');

// ────────────────────────────────────────────────────────────
seccion('Calculadora de mezcla');
const m1 = calcularMezcla({ dosis: 1, unidad: 'L/ha', area: 2, volumenHa: 200, capacidadBomba: 20 });
check(m1.numeroBombas === 20, '2 ha a 200 L/ha con bomba de 20 L son 20 bombas');
check(m1.productoTotal === 2, '1 L/ha en 2 ha son 2 L');
check(
  Math.abs(m1.productoPorBomba * m1.numeroBombas - m1.productoTotal) < 1e-9,
  'producto por bomba × número de bombas debe igualar el total'
);

const m2 = calcularMezcla({ dosis: 2, unidad: 'cc/L', area: 1, volumenHa: 200, capacidadBomba: 20 });
check(Math.abs(m2.productoPorBomba - 0.04) < 1e-9, '2 cc/L en bomba de 20 L son 40 cc');

const m3 = calcularMezcla({ dosis: 500, unidad: 'g/ha', area: 1, volumenHa: 200, capacidadBomba: 20 });
check(Math.abs(m3.productoTotal - 0.5) < 1e-9, '500 g/ha en 1 ha son 0.5 Kg');

check(
  calcularMezcla({ dosis: 0, unidad: 'L/ha', area: 1, volumenHa: 200, capacidadBomba: 20 }) === null,
  'una dosis de cero no debe producir resultado'
);

const cal = calcularCalibracion({ gastoLitros: 4, anchoFranja: 2, distancia: 100 });
check(cal.volumenHa === 200, '4 L en una franja de 2 m × 100 m son 200 L/ha');

// ────────────────────────────────────────────────────────────
seccion('Unidades sugeridas según el envase');
PRODUCTOS.forEach((p) => {
  const u = unidadesSugeridas(p);
  check(u.length > 0, `${p.nombre}: sin unidades sugeridas`);
  u.forEach((x) => check(UNIDADES[x], `${p.nombre}: unidad inválida "${x}"`));
});

// ────────────────────────────────────────────────────────────
seccion('Contenido de referencia');
check(TEMAS.length > 0, 'debe haber temas en el módulo Aprender');
TEMAS.forEach((t) => {
  check(t.id && t.titulo && t.resumen, `tema incompleto: ${t.id}`);
  check(t.secciones?.length > 0, `${t.id}: sin secciones`);
  t.secciones.forEach((s) => check(s.titulo && s.texto, `${t.id}: sección incompleta`));
});
PREGUNTAS.forEach((q) => check(q.p && q.r, 'pregunta frecuente incompleta'));

// ────────────────────────────────────────────────────────────
seccion('Búsqueda: sin tildes, varias palabras, nombres comunes y códigos');
check(normalizarTexto('Ácaros ÑAME') === 'acaros name', 'normalizar quita tildes y pasa a minúsculas');
check(buscarTexto('').length === PRODUCTOS.length, 'una búsqueda vacía devuelve todo');
check(buscarTexto('tioxam')[0]?.id === 'tioxam', 'el nombre comercial va primero');
check(
  buscarTexto('antranilicas').some((p) => p.familia === 'Diamidas antranílicas'),
  'buscar sin tilde encuentra la familia con tilde'
);
const moscaBlanca = buscarTexto('mosca blanca');
check(moscaBlanca.length > 0, '"mosca blanca" debe encontrar productos por su objetivo');
moscaBlanca.forEach((p) =>
  check(p.objetivos.includes('chupadores'), `${p.nombre} apareció en "mosca blanca" sin controlar chupadores`)
);
const grupo4A = buscarTexto('4a');
check(grupo4A.length > 0, 'buscar "4a" debe devolver neonicotinoides');
grupo4A.forEach((p) =>
  check(
    codigosDeGrupo(p.grupo).some((c) => c.toUpperCase() === '4A'),
    `buscar "4a" no debe traer ${p.nombre} (${p.grupo})`
  )
);
check(
  buscarTexto('3').some((p) => codigosDeGrupo(p.grupo).includes('3A')),
  'buscar el grupo 3 debe incluir el subgrupo 3A'
);
check(buscarTexto('zzzz').length === 0, 'una búsqueda sin sentido no devuelve nada');

// ────────────────────────────────────────────────────────────
seccion('Programa de rotación: arranca después de lo último aplicado');
const ultimo = buscar('lambdox');
const programaTrasUltimo = construirPrograma(
  { categoria: 'Insecticida', objetivo: 'chupadores', ultimoUsado: ultimo },
  3
);
check(programaTrasUltimo.length > 0, 'debe haber programa tras un piretroide');
programaTrasUltimo.forEach((p) =>
  check(!compartenModoDeAccion(p, ultimo), `${p.nombre} repite el sitio de acción de ${ultimo.nombre}`)
);

// ────────────────────────────────────────────────────────────
seccion('Receta de mezcla para compartir');
const receta = recetaDeMezcla({
  area: 2,
  volumenHa: 200,
  capacidadBomba: 20,
  lineas: [
    { producto: buscar('cyper'), dosis: 300, unidad: 'cc/ha' },
    { producto: buscar('tioxam'), dosis: 200, unidad: 'g/ha' },
    { producto: null, dosis: 1, unidad: 'L/ha' },
  ],
});
check(typeof receta === 'string', 'con productos y dosis válidos debe haber receta');
check(receta.includes('30 cc'), '300 cc/ha con bomba de 20 L a 200 L/ha son 30 cc por bomba');
check(receta.includes('400 g'), '200 g/ha en 2 ha son 400 g para el lote');
check(
  receta.indexOf('TIOXAM 250 WG (WG)') < receta.indexOf('CYPER West 200 EC (EC)'),
  'en el orden de carga el granulado (WG) va antes que el emulsionable (EC)'
);
check(
  recetaDeMezcla({ area: 1, volumenHa: 200, capacidadBomba: 20, lineas: [] }) === null,
  'sin líneas no hay receta'
);
check(formatear(20) === '20' && formatear(1.5) === '1.5', 'los números no llevan ceros sobrantes');
check(unidadAmigable(0.35, 'L') === '350 cc', '0.35 L se muestra como 350 cc');

// ────────────────────────────────────────────────────────────
seccion('Envases a llevar');
{
  const e1 = envasesNecesarios(1.5, 'L', ['250 cc', '1 L', '4 L']);
  check(e1.texto === '1 × 1 L + 2 × 250 cc' && e1.sobrante === 0, '1.5 L se cubre exacto con 1 L y dos de 250 cc');
  const e2 = envasesNecesarios(0.9, 'Kg', ['100 g', '1 Kg']);
  check(e2.texto === '1 × 1 Kg', 'si sobra poco, mejor una bolsa de 1 Kg que nueve sobres de 100 g');
  const e3 = envasesNecesarios(3.1, 'L', ['250 cc', '1 L', '4 L']);
  check(e3.texto === '3 × 1 L + 1 × 250 cc', '3.1 L: sobrar 2.9 L con un galón es demasiado');
  check(envasesNecesarios(0.1, 'L', ['4 L']).texto === '1 × 4 L', 'con un solo envase posible, se lleva ese');
  check(
    envasesNecesarios(1.5, 'L', ['100 g', '1 Kg']) === null &&
      envasesNecesarios(1, 'L', ['Caja']) === null &&
      envasesNecesarios(0, 'L', ['1 L']) === null,
    'base distinta, envase sin medida o cantidad cero no dan resultado'
  );
  PRODUCTOS.forEach((p) => {
    const base = unidadesSugeridas(p)[0].startsWith('K') || unidadesSugeridas(p)[0].startsWith('g') ? 'Kg' : 'L';
    const r = envasesNecesarios(2.3, base, p.presentaciones);
    if (r) check(r.cubierto >= 2.3 - 1e-9, `${p.nombre}: los envases deben cubrir lo necesario`);
  });
  check(partirCantidad(0.35, 'L').unidad === 'cc' && unidadAmigable(1.234, 'L') === '1.23 L', 'las cantidades se muestran igual que antes');
}

// ────────────────────────────────────────────────────────────
seccion('Memoria local: favoritos y recientes');
check(alternarEnLista(['a'], 'b').join() === 'a,b', 'alternar agrega lo que no está');
check(alternarEnLista(['a', 'b'], 'a').join() === 'b', 'alternar quita lo que ya está');
check(anteponerReciente(['a', 'b', 'c'], 'c').join() === 'c,a,b', 'lo reciente va primero sin duplicarse');
check(anteponerReciente(['a', 'b', 'c'], 'd', 3).join() === 'd,a,b', 'la lista de recientes tiene tope');
check(
  productosDeIds(['tioxam', 'ya-no-existe'], PRODUCTOS).length === 1,
  'los ids de productos retirados del portafolio se ignoran'
);

// ────────────────────────────────────────────────────────────
seccion('Guía de campo: datos por producto y grupos químicos');
const idsProductos = new Set(PRODUCTOS.map((p) => p.id));
Object.keys(CAMPO).forEach((id) => check(idsProductos.has(id), `CAMPO tiene un producto que no existe: ${id}`));
check(Object.keys(CAMPO).length === PRODUCTOS.length, 'cada producto debe tener su ficha de campo');
const idsCultivo = new Set(CULTIVOS.map((c) => c.id));
Object.entries(CAMPO).forEach(([id, c]) => {
  (c.cultivos || []).forEach((cu) => check(idsCultivo.has(cu), `${id}: cultivo desconocido ${cu}`));
  if (c.etiqueta) {
    check(/^https?:\/\//.test(c.etiqueta.fuente || ''), `${id}: dato de etiqueta sin URL de fuente`);
    check(['alta', 'media'].includes(c.etiqueta.confianza), `${id}: dato de etiqueta de confianza baja`);
    const texto = JSON.stringify(c.etiqueta);
    check(!/pc_dias|pr_horas|dosis/i.test(texto), `${id}: la app no muestra dosis ni periodos de carencia o reentrada`);
  }
});
PRODUCTOS.filter((p) => p.sistema).forEach((p) =>
  clavesDeGrupo(p).forEach((k) => check(GRUPOS_QUIMICOS[k], `${p.nombre}: sin ficha de grupo químico ${k}`))
);
GRUPOS_FUNCIONALES.forEach((g) => g.productos.forEach((id) => check(idsProductos.has(id), `grupo funcional ${g.id}: producto ${id} no existe`)));
check(buscar('protecsol').grupo === 'P07', 'los fosfonatos son FRAC P07 desde la reclasificación de FRAC');

seccion('Datos que usan el comparador y el diagnóstico');
{
  const objetivosValidos = new Set(RAMAS.flatMap((r) => r.objetivos.map((o) => o.id)));
  const momentosValidos = new Set(RAMAS.flatMap((r) => r.momentos.map((o) => o.id)));
  PRODUCTOS.forEach((p) => {
    p.objetivos.forEach((o) => check(objetivosValidos.has(o), `${p.nombre}: "${o}" no es un objetivo (¿es un momento?)`));
    (p.momento || []).forEach((m) => check(momentosValidos.has(m), `${p.nombre}: "${m}" no es un momento válido`));
    check(CAMPO[p.id]?.enCampo && CAMPO[p.id]?.accion, `${p.nombre}: faltan "qué se ve en campo" o el tipo de acción`);
    (CAMPO[p.id]?.cultivos || []).forEach((c) =>
      check(CULTIVOS.some((x) => x.id === c) && ICONO_ILUSTRADO[c], `${p.nombre}: el cultivo ${c} no tiene nombre o ícono`)
    );
  });
  PRODUCTOS.filter((p) => !p.sistema).forEach((p) =>
    check(GRUPOS_FUNCIONALES.filter((g) => g.productos.includes(p.id)).length === 1, `${p.nombre}: debe tener una sola base funcional`)
  );
  check(
    !/overflow-x-auto|min-w-\[3\d/.test(readFileSync('src/components/Comparador.jsx', 'utf8')),
    'el comparador no debe obligar a desplazarse de lado en el teléfono'
  );
}

seccion('Marcas gemelas y misma molécula');
check(gemelosDe(buscar('ridder')).some((p) => p.id === 'furioso'), 'RIDDER y FURIOSO son la misma composición');
check(gemelosDe(buscar('undazol')).some((p) => p.id === 'powerplus'), 'UNDAZOL y POWEREX son propiconazol 250 g/L');
check(gemelosDe(buscar('algasoil')).length === 0, 'sin concentración declarada no se afirma que dos productos sean idénticos');
check(mismaMoleculaDe(buscar('limpion')).some((p) => p.id === 'limpionpro'), 'LIMPION PRO es la misma molécula que LIMPION');
PRODUCTOS.forEach((p) =>
  gemelosDe(p).forEach((g) => check(!p.sistema || compartenModoDeAccion(p, g), `${p.nombre} y ${g.nombre} son gemelos pero no comparten grupo`))
);

seccion('Verificador de cruces con moléculas de otras casas');
check(MOLECULAS_PARA_VERIFICAR.length > 100, 'debe haber más de cien moléculas para escoger');
const clorpirifos = productoDesdeMolecula(MOLECULAS_PARA_VERIFICAR.find((m) => m.nombre === 'Clorpirifos'));
check(clorpirifos.sistema === 'IRAC' && clorpirifos.grupo === '1', 'el clorpirifos se traduce a IRAC 1');
check(mismosModoDeAccion(clorpirifos).some((p) => p.id === 'metomil40'), 'después de clorpirifos, METOMIL no es rotación');
MOLECULAS_PARA_VERIFICAR.forEach((m) => check(/^(IRAC|FRAC|HRAC):/.test(m.grupo), `${m.nombre}: grupo con formato inválido`));

seccion('Cultivos: cada problema apunta a un objetivo del diagnóstico');
const objetivosValidos = new Set(RAMAS.flatMap((r) => r.objetivos.map((o) => o.id)));
CULTIVOS.forEach((c) => {
  check(ICONO_ILUSTRADO[c.id], `${c.nombre}: sin ícono`);
  [...c.plagas, ...c.enfermedades, ...c.malezas].forEach((x) =>
    check(x.objetivo === null || objetivosValidos.has(x.objetivo), `${c.nombre} · ${x.comun}: objetivo inválido ${x.objetivo}`)
  );
  c.enfermedades
    .filter((e) => ['bacteria', 'virus', 'protista'].includes(e.tipo))
    .forEach((e) => check(e.objetivo === null, `${c.nombre} · ${e.comun}: ${e.tipo} no se maneja con fungicida`));
});
check(
  CULTIVOS.find((c) => c.id === 'arroz').enfermedades.find((e) => /piricularia/i.test(e.comun)).objetivo === 'hongos-foliares',
  'la piricularia del arroz es un hongo foliar'
);

// ────────────────────────────────────────────────────────────
seccion('Diagnóstico por cultivo y recomendación técnica');
{
  const arroz = recomendacionTecnica({ categorias: ['Fungicida'], objetivo: 'hongos-foliares', cultivo: 'arroz' });
  check(arroz?.principal, 'arroz con hongos foliares debe tener recomendación');
  check(arroz.principal.objetivos.includes('hongos-foliares'), 'la recomendación respeta el filtro duro del objetivo');
  check(
    !arroz.acompanante || /^M/.test(String(arroz.acompanante.grupo)),
    'el acompañante de un fungicida de riesgo alto es un multisitio'
  );
  check(
    !arroz.siguiente || !compartenModoDeAccion(arroz.siguiente, arroz.principal),
    'la siguiente aplicación no repite sitio de acción'
  );
  const maleza = recomendacionTecnica({ categorias: ['Herbicida'], objetivo: 'gramineas', escenario: 'arroz', cultivo: 'arroz' });
  check(
    !maleza.siguiente || maleza.siguiente.escenarios.includes('arroz'),
    'en herbicidas, la rotación sugerida sirve en el mismo cultivo'
  );
  const enFlor = recomendarConCultivo({ categorias: ['Insecticida'], objetivo: 'chupadores', etapa: 'Floración' });
  const neonic = enFlor.find((p) => p.id === 'tioxam');
  check(
    neonic && neonic.alertas.some((a) => /floración/i.test(a)),
    'en floración los neonicotinoides llevan alerta por los polinizadores'
  );
  const papa = recomendarConCultivo({ categorias: ['Insecticida'], objetivo: 'masticadores', cultivo: 'papa' });
  const metomil = papa.find((p) => p.id === 'metomil40');
  check(!metomil || metomil.razones.some((r) => /papa/.test(r)), 'el cultivo de la ficha técnica aparece como razón');
}

// ────────────────────────────────────────────────────────────
seccion('Orden de carga del tanque');
// La caneca de la pestaña "Orden" se llena con estos niveles: nunca pueden
// bajar de un paso al siguiente y el último deja la caneca llena.
ORDEN_TANQUE.forEach((p, i) => {
  check(p.paso === i + 1, `el paso ${p.paso} está fuera de orden`);
  check(p.nivel > 0 && p.nivel <= 1, `paso ${p.paso}: nivel fuera de rango`);
  if (i > 0) check(p.nivel >= ORDEN_TANQUE[i - 1].nivel, `paso ${p.paso}: el nivel baja respecto al anterior`);
});
check(ORDEN_TANQUE[ORDEN_TANQUE.length - 1].nivel === 1, 'el último paso debe dejar la caneca llena');
{
  const wg = formulacionDe({ nombre: 'PRUEBA 80 WG' });
  const ec = formulacionDe({ nombre: 'PRUEBA 20 EC' });
  check(wg && ec && wg.ordenCarga < ec.ordenCarga, 'un granulado dispersable (WG) entra antes que un emulsionable (EC)');
  check(
    analizarFormulaciones([{ nombre: 'A WG' }, { nombre: 'B SC' }, { nombre: 'C EC' }]).riesgo,
    'tres formulaciones distintas en el tanque deben marcar riesgo de incompatibilidad'
  );
  check(
    !analizarFormulaciones([{ nombre: 'A EC' }, { nombre: 'B EC' }]).riesgo,
    'dos productos de la misma formulación no son riesgo por formulación'
  );
  // Todo producto con sigla conocida cae en un paso de la caneca
  PRODUCTOS.forEach((p) => {
    const f = formulacionDe(p);
    if (f) check(ORDEN_TANQUE.some((o) => o.paso === f.ordenCarga), `${p.id}: su formulación ${f.sigla} tiene paso de carga`);
  });
}

// ────────────────────────────────────────────────────────────
seccion('Búsqueda: códigos de grupo, 2,4-D e ingredientes en español');
{
  // Un código nunca coincide por prefijo: "HRAC 2" no puede traer la
  // concentración 200 ni "IRAC 1" un fungicida por la palabra "respiración".
  // Cada caso: consulta, sistema, grupo de rotación y un producto esperado.
  const casosDeGrupo = [
    ['HRAC 2', 'HRAC', '2', 'acertado'],
    ['IRAC 1', 'IRAC', '1', 'metomil40'],
    ['IRAC 5', 'IRAC', '5', 'trosador'],
    ['IRAC 6', 'IRAC', '6', 'oromectin'],
    ['FRAC 3', 'FRAC', '3', 'flutri'],
    ['FRAC 11', 'FRAC', '11', 'tenaz'],
    ['HRAC 9', 'HRAC', '9', 'reddi'],
    ['M3', 'FRAC', 'M03', 'manconex'],
    ['FRAC P07', 'FRAC', 'P07', 'protecsol'],
  ];
  casosDeGrupo.forEach(([consulta, sistema, grupo, esperado]) => {
    const esDelGrupo = (p) =>
      p.sistema === sistema && codigosDeGrupo(p.grupo).some((c) => grupoDeRotacion(p.sistema, c) === grupo);
    const resultado = buscarTexto(consulta);
    check(resultado.some((p) => p.id === esperado), `"${consulta}" debe encontrar ${esperado}`);
    check(
      PRODUCTOS.filter(esDelGrupo).every((p) => resultado.includes(p)),
      `"${consulta}" debe encontrar todos los productos de ${sistema} ${grupo}`
    );
    resultado.forEach((p) =>
      check(esDelGrupo(p), `"${consulta}" no debe traer ${p.nombre} (${p.sistema || 'sin sistema'} ${p.grupo})`)
    );
  });

  // Los subgrupos siguen funcionando solos
  [['3A', 'cyper'], ['4A', 'tioxam']].forEach(([codigo, esperado]) => {
    const resultado = buscarTexto(codigo);
    check(resultado.some((p) => p.id === esperado), `"${codigo}" debe encontrar ${esperado}`);
    resultado.forEach((p) =>
      check(codigosDeGrupo(p.grupo).includes(codigo), `"${codigo}" no debe traer ${p.nombre} (${p.grupo})`)
    );
  });

  // Las siglas solo se comparan con el sistema del producto
  ['IRAC', 'FRAC', 'HRAC'].forEach((sistema) => {
    const resultado = buscarTexto(sistema.toLowerCase());
    check(resultado.length > 0, `"${sistema}" debe encontrar productos`);
    resultado.forEach((p) => check(p.sistema === sistema, `"${sistema}" no debe traer ${p.nombre} (${p.sistema || 'sin sistema'})`));
  });

  // Sin sistema en la consulta, un número sigue encontrando la concentración,
  // pero como palabra completa: "250" no es "2500" ni "25"
  const concentracion = buscarTexto('250');
  check(concentracion.some((p) => p.id === 'tioxam'), '"250" debe encontrar TIOXAM 250 WG');
  concentracion.forEach((p) =>
    check(/(^|\D)250(\D|$)/.test(`${p.nombre} ${p.ia}`), `"250" no debe traer ${p.nombre} (${p.ia})`)
  );

  // 2,4-D se escribe de varias formas y siempre es la misma molécula
  const conDosCuatroD = PRODUCTOS.filter((p) => /2,4-D/i.test(p.ia));
  ['2,4-D', '2,4 D', '24d', '2,4-d'].forEach((consulta) => {
    const resultado = buscarTexto(consulta);
    check(
      conDosCuatroD.length > 0 && conDosCuatroD.every((p) => resultado.includes(p)),
      `"${consulta}" debe encontrar todos los productos con 2,4-D`
    );
    resultado.forEach((p) => check(/2,4-D/i.test(p.ia), `"${consulta}" no debe traer ${p.nombre} (${p.ia})`));
  });

  // Ingredientes en grafía española contra la grafía inglesa de la etiqueta
  const ingredientes = [
    ['azoxistrobina', 'tenaz', /azoxystrobin/i],
    ['clorotalonil', 'cloropaz', /chlorothalonil/i],
    ['tiametoxam', 'tioxam', /thiametoxam/i],
    ['emamectina', 'multa', /emamectin/i],
    ['mesotriona', 'mesotriol', /mesotrione/i],
    ['piraclostrobina', 'blindax', /pyraclostrobin/i],
    ['piriproxifen', 'acarisil', /pyriproxifen/i],
    ['oxifluorfen', 'desmalexe', /oxyfluorfen/i],
    ['cletodim', 'pastrol', /clethodim/i],
    ['espinosad', 'trosador', /spinosad/i],
    ['benomilo', 'benoagro', /benomil/i],
    ['mancoceb', 'manconex', /mancozeb/i],
    ['fluopicolida', 'kurax', /fluopicolide/i],
    ['Azoxystrobin', 'tenaz', /azoxystrobin/i],
  ];
  ingredientes.forEach(([consulta, esperado, patron]) => {
    const resultado = buscarTexto(consulta);
    check(resultado.some((p) => p.id === esperado), `"${consulta}" debe encontrar ${esperado}`);
    resultado.forEach((p) => check(patron.test(p.ia), `"${consulta}" no debe traer ${p.nombre} (${p.ia})`));
  });
  check(
    !buscarTexto('triazol').some((p) => p.id === 'triasol'),
    'la forma química no confunde "triazol" con TRIASOL, que es atrazina'
  );

  // Lo que ya funcionaba: tildes, nombres de plagas y nombres comerciales
  const conTilde = buscarTexto('arañita').map((p) => p.id);
  const sinTilde = buscarTexto('aranita').map((p) => p.id);
  check(conTilde.length > 0 && conTilde.join() === sinTilde.join(), '"arañita" y "aranita" dan lo mismo');
  buscarTexto('aranita').forEach((p) =>
    check(p.objetivos.includes('acaros'), `${p.nombre} apareció en "aranita" sin controlar ácaros`)
  );
  const coquito = buscarTexto('coquito');
  check(coquito.length > 0, '"coquito" debe encontrar herbicidas por su objetivo');
  coquito.forEach((p) =>
    check(p.objetivos.includes('ciperaceas'), `${p.nombre} apareció en "coquito" sin controlar ciperáceas`)
  );
  check(buscarTexto('benevolo')[0]?.id === 'benevolo', 'el nombre comercial "benevolo" va primero');
  check(buscarTexto('stop west')[0]?.id === 'stopwest', 'un nombre comercial de dos palabras va primero');
}

// ────────────────────────────────────────────────────────────
seccion('Correcciones de la revisión: dosis pequeñas, carga, etiquetas');
check(unidadAmigable(0.0006, 'Kg') === '0.6 g', `0.6 g por bomba no se redondea a 1 g (salió ${unidadAmigable(0.0006, 'Kg')})`);
check(unidadAmigable(0.0025, 'L') === '2.5 cc', `2.5 cc no se redondea a 3 cc (salió ${unidadAmigable(0.0025, 'L')})`);
check(unidadAmigable(0.0004, 'Kg') === '0.4 g', '0.4 g no se muestra como 0 g');
check(unidadAmigable(0.35, 'L') === '350 cc', '350 cc se sigue mostrando entero');
PRODUCTOS.filter((p) => p.categoria === 'Bioestimulante').forEach((p) => {
  check(pasoDeCarga(p).paso === 11 || formulacionDe(p), `${p.id}: el bioestimulante va con los foliares (paso 11)`);
});
{
  const combo = PRODUCTOS.find((p) => p.presentaciones?.includes('Caja'));
  if (combo) check(pasoDeCarga(combo).paso === null, `${combo.id}: sin formulación deducible no se inventa el paso`);
}
check(etiquetaDe('estres', 'objetivo') !== etiquetaDe('estres', 'momento'), 'estrés como objetivo y como momento tienen su propia etiqueta');
check(
  !/,\s*22$/.test(productoDesdeMolecula({ nombre: 'Paraquat', familia: 'bipiridilo, 22', grupo: 'HRAC:22' }).familia),
  'la familia no repite el número de grupo'
);

// ────────────────────────────────────────────────────────────
seccion('Bodega: valor del inventario');
{
  const item = { nombre: 'X', marca: 'cibochem', productoId: 'tenaz', cantidad: 3800, base: 'cc', precio: { valor: 112000, presentacion: 1000 } };
  const v = itemValorado(item);
  check(Math.round(v.valor) === 425600, `3.8 L a $112.000 el litro valen $425.600 (salió ${v.valor})`);
  check(v.linea === 'Fungicida', 'la línea sale del producto Cibochem');
  const aj = itemValorado(item, { cantidad: 1000, valor: 100000, presentacion: 1000 });
  check(aj.valor === 100000 && aj.ajustado, 'los ajustes del teléfono cambian cantidad y precio');
  const sin = itemValorado({ ...item, precio: null });
  check(sin.valor === null, 'sin precio no se inventa valor');
  const r = resumenDeBodega([v, sin]);
  check(r.conPrecio === 1 && r.sinPrecio === 1 && Math.round(r.valor) === 425600, 'el resumen suma solo lo que tiene precio');
  check(formatearPesos(15855350) === '$ 15.855.350', `pesos con punto de miles (salió ${formatearPesos(15855350)})`);
  check(cantidadLegible(8470, 'g') === '8.47 Kg' && cantidadLegible(250, 'cc') === '250 cc', 'cantidades legibles');
}

// ────────────────────────────────────────────────────────────
seccion('Buscador de problemas por nombre común');
{
  const nombres = (q) => consultarProblema(q).organismos.map((o) => o.nombre);
  const primero = (q) => nombres(q)[0];

  check(PROBLEMAS_COMUNES.length > 0 && SINTOMAS_COMUNES.length > 0, 'la base de problemas está vacía');
  PROBLEMAS_COMUNES.forEach((p) => {
    check(['plaga', 'enfermedad', 'maleza'].includes(p.tipo), `${p.nombres[0]}: tipo inválido "${p.tipo}"`);
    check(p.nombres.length > 0 && p.que, `${p.nombres[0]}: falta nombre o descripción`);
  });
  // Todo objetivo citado existe en la taxonomía y toda explicación está definida
  const objetivosValidos = new Set(RAMAS.flatMap((r) => r.objetivos.map((o) => o.id)));
  PROBLEMAS_COMUNES.filter((p) => p.objetivo).forEach((p) =>
    check(objetivosValidos.has(p.objetivo), `${p.nombres[0]}: objetivo "${p.objetivo}" no existe en la taxonomía`)
  );
  SINTOMAS_COMUNES.forEach((s) =>
    s.objetivos.forEach((o) => check(objetivosValidos.has(o), `${s.que}: objetivo "${o}" no existe en la taxonomía`))
  );
  PROBLEMAS_COMUNES.filter((p) => p.sinProducto).forEach((p) =>
    check(EXPLICACION_SIN_PRODUCTO[p.sinProducto], `${p.nombres[0]}: sin explicación para "${p.sinProducto}"`)
  );
  const idsCatalogo = new Set(CATALOGO_DE_PROBLEMAS.map((p) => p.id));
  check(idsCatalogo.size === CATALOGO_DE_PROBLEMAS.length, 'ids repetidos en el catálogo de problemas');

  // Fonética y parecido
  check(formaFonetica('Quimica') === formaFonetica('kimika'), 'la fonética debería igualar qu/c con k');
  check(formaFonetica('vaca') === formaFonetica('baca'), 'la fonética debería igualar v con b');
  check(distanciaDeEdicion('broca', 'borca') === 1, 'una transposición cuesta 1');
  check(parecidoDePalabras('pulgones', 'pulgones') === 1, 'palabra igual debería valer 1');
  check(parecidoDePalabras('pulgon', 'pulgones') > 0, 'singular y plural deberían parecerse');
  check(parecidoDePalabras('tomate', 'gusano') === 0, 'palabras distintas no deberían parecerse');

  // Consultas de ejemplo: con tilde, sin tilde, mal escritas, con cultivo
  check(primero('mosca blanca') === 'Mosca blanca', 'mosca blanca');
  check(primero('mosca blanka') === 'Mosca blanca', 'mosca blanka (mal escrita)');
  check(nombres('arañita roja').includes('Ácaros'), 'arañita roja debería llevar a ácaros');
  check(nombres('aranita roja').includes('Ácaros'), 'aranita roja (sin tilde)');
  check(nombres('broca').includes('Broca del café'), 'broca');
  check(nombres('broka del cafe').includes('Broca del café'), 'broka del cafe');
  check(nombres('gota de la papa').includes('Gota'), 'gota de la papa');
  check(nombres('pulgón verde').includes('Pulgones') && nombres('pulgon verde').includes('Pulgones'), 'pulgón con y sin tilde');
  check(nombres('babosas').includes('Babosas y caracoles'), 'babosas');

  const tomate = consultarProblema('tengo manchas en la hoja del tomate');
  check(tomate.cultivo?.id === 'tomate' && tomate.cultivo.nombre === 'Tomate', 'detecta el cultivo tomate');
  check(tomate.sintomas.some((s) => s.objetivos.includes('manchas')), 'detecta el síntoma de manchas en la hoja');
  check(tomate.organismos.length > 0, 'manchas en tomate debería sugerir problemas');
  check(consultarProblema('cogollero del maiz').cultivo?.id === 'maiz', 'detecta el cultivo maíz');

  // Consulta vacía o sin sentido: nada que mostrar
  const vacia = consultarProblema('   ');
  check(!vacia.cultivo && vacia.organismos.length === 0 && vacia.productos.length === 0, 'consulta vacía devuelve algo');
  check(consultarProblema('xqzwv').organismos.length === 0, 'texto sin sentido no debería coincidir');
  // El orden no cambia el resultado
  check(primero('blanca mosca') === 'Mosca blanca', 'el orden de las palabras no debería importar');

  // Productos por problema: solo los del objetivo, con los "Pronto" al final
  const mosca = CATALOGO_DE_PROBLEMAS.find((p) => p.nombre === 'Mosca blanca');
  const paraMosca = productosParaProblema(mosca, 'tomate');
  check(paraMosca.length > 0 && paraMosca.length <= 5, 'mosca blanca debería tener hasta 5 productos');
  check(paraMosca.every((p) => p.categoria === 'Insecticida'), 'mosca blanca solo con insecticidas');
  check(
    paraMosca.every((p, i) => i === 0 || !(paraMosca[i - 1].estado === 'Pronto' && p.estado !== 'Pronto')),
    'los productos "Pronto" deberían ir al final'
  );

  // Sin producto: se explica, no se fuerza una recomendación
  const nematodos = CATALOGO_DE_PROBLEMAS.find((p) => p.nombre === 'Nematodos');
  check(productosParaProblema(nematodos).length === 0, 'nematodos no debería tener productos');
  check(/nematicida/.test(explicacionSinProducto(nematodos)), 'nematodos debería explicar que no hay nematicida');
  check(explicacionSinProducto(mosca) === null, 'un problema con producto no lleva explicación');
  check(etiquetaDeObjetivo('chupadores') === 'Chupadores' && etiquetaDeObjetivo('zzz') === 'zzz', 'etiqueta de objetivo');

  // Los productos de la consulta son los de buscarTexto
  check(consultarProblema('glifosato').productos.length === buscarTexto('glifosato').length, 'productos de la consulta');
}

// ────────────────────────────────────────────────────────────
seccion('Clima, plan de rotación, fincas y perfiles (almacenamiento simulado)');
{
  // Almacenamiento simulado: los almacenes leen window.localStorage al crearse,
  // así que se define antes de importar los módulos de estado.
  const guardado = new Map();
  const recargas = { n: 0 };
  globalThis.window = {
    localStorage: {
      getItem: (k) => (guardado.has(k) ? guardado.get(k) : null),
      setItem: (k, v) => guardado.set(k, String(v)),
      removeItem: (k) => guardado.delete(k),
    },
    location: { reload: () => { recargas.n += 1; } },
  };
  const clima = await import('../src/motores/clima.js');
  const plan = await import('../src/motores/plan.js');
  const fincas = await import('../src/estado/fincas.js');
  const perfiles = await import('../src/estado/perfiles.js');

  // ── Clima: umbrales y textos ──
  const buena = { hora: '2025-03-07T07:00', t: 24, hr: 70, prob: 0, lluvia: 0, viento: 6, rafaga: 10, codigo: 0 };
  const eval1 = (cambios, siguientes = []) => clima.evaluarHora({ ...buena, ...cambios }, siguientes);
  const textos = (r) => r.motivos.map((m) => m.texto);
  check(eval1({}).nivel === 0 && eval1({}).motivos.length === 0, 'una hora tranquila se puede aplicar (nivel 0)');
  check(eval1({ viento: 16 }).nivel === 2 && textos(eval1({ viento: 16 })).includes('Viento fuerte (16 km/h): deriva'), 'más de 15 km/h es viento fuerte');
  check(eval1({ viento: 15 }).nivel === 1 && textos(eval1({ viento: 15 })).includes('Viento moderado (15 km/h)'), '15 km/h todavía es solo viento moderado');
  check(eval1({ viento: 10, rafaga: 18 }).nivel === 0, '10 km/h con ráfagas de 18 km/h está dentro del límite');
  check(textos(eval1({ viento: 8, rafaga: 19 })).includes('Ráfagas de 19 km/h') && eval1({ viento: 8, rafaga: 19 }).nivel === 1, 'ráfagas sobre 18 km/h piden precaución');
  check(textos(eval1({ viento: 12, rafaga: 26 })).includes('Ráfagas fuertes de 26 km/h: deriva') && eval1({ viento: 12, rafaga: 26 }).nivel === 2, 'ráfagas sobre 25 km/h: no aplicar');
  check(textos(eval1({ viento: 1 })).includes('Casi sin viento: posible inversión térmica'), 'menos de 2 km/h avisa de inversión térmica');
  check(eval1({ t: 29 }).nivel === 0 && eval1({ t: 30 }).nivel === 1 && eval1({ t: 33 }).nivel === 2, 'temperatura: 29 bien, sobre 29 precaución, sobre 32 no');
  check(textos(eval1({ t: 33, hr: 80 })).includes('Mucho calor (33 °C): evaporación y quemazón'), 'texto de calor extremo');
  check(eval1({ hr: 55 }).nivel === 0 && eval1({ hr: 54 }).nivel === 1 && eval1({ hr: 39 }).nivel === 2, 'humedad: bajo 55 precaución, bajo 40 no');
  check(textos(eval1({ hr: 39, t: 20 })).includes('Aire muy seco (39 %): la gota se evapora'), 'texto de aire muy seco');
  check(eval1({ prob: 29 }).nivel === 0 && eval1({ prob: 30 }).nivel === 1 && eval1({ prob: 60 }).nivel === 2, 'lluvia: 30 % precaución, 60 % no');
  check(textos(eval1({ prob: 45 })).includes('Posible lluvia (45 %)'), 'texto de posible lluvia');
  check(textos(eval1({ lluvia: 0.2 })).includes('Está lloviendo') && eval1({ lluvia: 0.2 }).nivel === 2, 'lluvia de 0,2 mm ya es "Está lloviendo"');
  check(eval1({ lluvia: 0.19 }).nivel === 0, 'menos de 0,2 mm no cuenta como lluvia');
  check(eval1({}, [{ prob: 80, lluvia: 0 }]).nivel === 2, 'la lluvia probable en las horas secas bloquea la hora');
  check(textos(eval1({}, [{ prob: 80, lluvia: 0 }])).includes('Lluvia probable antes de que seque (80 %)'), 'texto de lluvia antes de que seque');
  check(eval1({}, [{ prob: 0, lluvia: 0.6 }, { prob: 0, lluvia: 0.4 }]).nivel === 2, '1 mm de lluvia acumulada en las horas siguientes bloquea');
  const d = clima.deltaT(24, 70);
  check(d > 2 && d < 8, `Delta T de 24 °C con 70 % está en el rango ideal (salió ${d})`);
  check(clima.deltaT(35, 30) > 10, 'aire caliente y seco sube el Delta T por encima de 10');
  check(clima.deltaT(null, 50) === null && clima.deltaT(25, null) === null, 'sin dato no hay Delta T');
  check(eval1({ t: 35, hr: 30 }).motivos[0].nivel === 2, 'los motivos salen del más grave al más leve');

  // ── Clima: horas, ventanas y presión de hongos ──
  const dia = (fecha, mal = () => false) =>
    Array.from({ length: 24 }, (_, h) => ({
      ...buena,
      hora: `${fecha}T${String(h).padStart(2, '0')}:00`,
      t: h < 8 ? 18 : 24,
      hr: 70,
      prob: mal(h) ? 90 : 0,
    }));
  const horas = [...dia('2025-03-07', (h) => h === 9), ...dia('2025-03-08')];
  const evaluadas = clima.evaluarHoras(horas, { desde: 0, horasSecas: 1 });
  check(evaluadas.length === 48 && evaluadas[9].nivel === 2, 'se evalúan todas las horas desde la actual');
  check(evaluadas[8].nivel === 2, 'la hora anterior a la lluvia también se descarta (horas secas)');
  check(clima.evaluarHoras(horas, { desde: -1 }).length === 0, 'sin hora actual no hay evaluación');
  const ventanas = clima.ventanasRecomendadas(evaluadas);
  check(ventanas[0].inicio === '2025-03-07T05:00' && ventanas[0].fin === '2025-03-07T08:00' && ventanas[0].horas === 3, 'primera ventana: de 5 a 8 a. m. (antes de la lluvia)');
  check(ventanas[1].inicio === '2025-03-07T10:00' && ventanas[1].fin === '2025-03-07T18:00', 'segunda ventana: de 10 a. m. a 6 p. m. (el horario termina a las 18)');
  check(ventanas[2].inicio === '2025-03-08T05:00' && ventanas[2].horas === 13, 'una ventana nunca cruza al día siguiente');
  check(clima.ventanasRecomendadas(evaluadas, { minimoHoras: 5 }).every((v) => v.horas >= 5), 'el mínimo de horas filtra ventanas cortas');
  const regulares = clima.evaluarHoras(dia('2025-03-07').map((h) => ({ ...h, viento: 12 })), { horasSecas: 2 });
  const conPrecaucion = clima.ventanasRecomendadas(regulares);
  check(conPrecaucion.length === 1 && conPrecaucion[0].nivel === 1, 'si ninguna hora es perfecta, ofrece las de precaución');
  const lluvioso = clima.evaluarHoras(dia('2025-03-07', () => true), { horasSecas: 2 });
  check(clima.ventanasRecomendadas(lluvioso).length === 0, 'con lluvia todo el día no hay ventana');
  const humedas = (n, prob = 0) => Array.from({ length: 24 }, (_, i) => ({ hr: i < n ? 95 : 60, prob: i < n ? prob : 0 }));
  check(clima.presionDeHongos(humedas(3)).nivel === 0 && clima.presionDeHongos(humedas(3)).texto === 'Presión baja de hongos en las próximas 24 h.', 'poca humedad: presión baja');
  check(clima.presionDeHongos(humedas(4)).nivel === 1 && clima.presionDeHongos(humedas(4)).texto.includes('presión moderada'), '4 horas húmedas: presión moderada');
  check(clima.presionDeHongos(humedas(8)).nivel === 2 && clima.presionDeHongos(humedas(8)).texto.includes('presión alta'), '8 horas húmedas: presión alta');
  check(clima.presionDeHongos(humedas(4, 70)).nivel === 2, '4 horas húmedas y 3 lluviosas: presión alta');
  check(clima.horaLegible('2025-03-07T00:00') === '12 a. m.' && clima.horaLegible('2025-03-07T12:00') === '12 m.' && clima.horaLegible('2025-03-07T15:00') === '3 p. m.' && clima.horaLegible('2025-03-07T09:00') === '9 a. m.', 'las horas se leen como en Colombia');
  check(clima.descripcionDelTiempo(0) === 'Despejado' && clima.descripcionDelTiempo(3) === 'Nublado' && clima.descripcionDelTiempo(63) === 'Lluvia' && clima.descripcionDelTiempo(95) === 'Tormenta' && clima.descripcionDelTiempo(null) === '', 'códigos del tiempo en español');
  const ahora = new Date(2025, 2, 7, 14, 35);
  check(clima.horaIso(ahora) === '2025-03-07T14:00', 'la hora de open-meteo se redondea hacia abajo');
  check(clima.indiceDeHoraActual(horas, ahora) === 14, 'se encuentra la hora actual en la lista');
  check(clima.nombreDelDia('2025-03-07T16:00', ahora) === 'hoy' && clima.nombreDelDia('2025-03-08T06:00', ahora) === 'mañana' && clima.nombreDelDia('2025-03-09T06:00', ahora) === '2025-03-09', 'hoy, mañana o la fecha');
  check(clima.horasDelPronostico({ hourly: { time: ['2025-03-07T00:00'], temperature_2m: [20] } })[0].viento === null, 'las columnas que faltan quedan en null');
  check(clima.horasDelPronostico(null).length === 0, 'sin pronóstico no hay horas');

  // ── Clima: descarga, caché y sin señal ──
  const url = clima.urlDePronostico(4.6, -74.1);
  check(url.startsWith('https://api.open-meteo.com/v1/forecast?') && url.includes('latitude=4.6') && url.includes('forecast_days=2') && url.includes('wind_speed_unit=kmh') && url.includes('America%2FBogota'), 'dirección del pronóstico de open-meteo');
  check(clima.urlDeMunicipios('Rionegro').includes('countryCode=CO') && clima.urlDeMunicipios('Rionegro').includes('name=Rionegro'), 'dirección de búsqueda de municipios');
  const pedidos = [];
  let falla = false;
  globalThis.fetch = async (u) => {
    pedidos.push(u);
    if (falla) throw new Error('sin red');
    if (u.includes('geocoding')) {
      return { ok: true, json: async () => ({ results: [{ name: 'Rionegro', admin2: 'Rionegro', admin1: 'Antioquia', latitude: 6.1551, longitude: -75.3737 }] }) };
    }
    return { ok: true, json: async () => ({ hourly: { time: ['2025-03-07T00:00'], temperature_2m: [20] } }) };
  };
  await clima.fijarLugarClima({ nombre: 'Finca', lat: 4.6, lon: -74.1, origen: 'municipio' });
  check(pedidos.length === 1 && clima.PRONOSTICO_CLIMA.obtener()?.datos.hourly.time.length === 1, 'al fijar el lugar se baja el pronóstico');
  check(JSON.parse(guardado.get('cibo:clima:lugar')).nombre === 'Finca' && guardado.has('cibo:clima:pronostico'), 'lugar y pronóstico quedan en cibo:clima:*');
  await clima.cargarPronostico();
  check(pedidos.length === 1, 'un pronóstico de menos de 30 minutos no se vuelve a pedir');
  const guardadoCache = clima.PRONOSTICO_CLIMA.obtener();
  check(clima.pronosticoVigente(clima.LUGAR_CLIMA.obtener(), guardadoCache) && !clima.pronosticoVigente(clima.LUGAR_CLIMA.obtener(), guardadoCache, guardadoCache.obtenido + 31 * 60 * 1000), 'el pronóstico vale 30 minutos');
  check(!clima.pronosticoVigente({ lat: 5, lon: -74.1 }, guardadoCache), 'un pronóstico de otro sitio no sirve');
  await clima.cargarPronostico({ forzar: true });
  check(pedidos.length === 2, 'forzar vuelve a pedir');
  falla = true;
  await clima.cargarPronostico({ forzar: true });
  check(clima.ESTADO_CLIMA.obtener().error.startsWith('No se pudo bajar el pronóstico') && !clima.ESTADO_CLIMA.obtener().cargando, 'si falla la red avisa y no queda cargando');
  check(clima.PRONOSTICO_CLIMA.obtener()?.datos.hourly.time.length === 1, 'si falla la red se conserva el último pronóstico');
  falla = false;
  const municipios = await clima.buscarMunicipio('Rionegro');
  check(municipios.length === 1 && municipios[0].nombre === 'Rionegro' && municipios[0].detalle === 'Antioquia' && municipios[0].lat === 6.155 && municipios[0].origen === 'municipio', 'municipios: nombre, detalle sin repetir, coordenadas a 3 decimales');
  check(clima.HORAS_SECAS.obtener() === 2 && clima.OPCIONES_HORAS_SECAS.map((o) => o.horas).join() === '1,2,4,6', 'por defecto 2 horas secas; se ofrecen 1, 2, 4 y 6');

  // ── Plan de rotación ──
  const fungicida = { categorias: ['Fungicida'], objetivo: 'hongos-foliares' };
  const p1 = plan.planDeRotacion({ criterio: fungicida, aplicaciones: 6, intervaloDias: 14, inicio: '2025-03-01' });
  check(p1.pasos.length === 6 && p1.pasos.every((p, i) => p.numero === i + 1), 'el plan trae el número de aplicaciones pedido');
  check(p1.pasos[0].fecha === '2025-03-01' && p1.pasos[1].fecha === '2025-03-15' && p1.pasos[2].fecha === '2025-03-29', 'las fechas se separan por el intervalo');
  let anterior = null;
  p1.pasos.forEach((p) => {
    if (!p.producto || plan.esMultisitio(p.producto)) return;
    check(!anterior || !compartenModoDeAccion(p.producto, anterior), `paso ${p.numero}: ${p.producto.nombre} no repite el sitio de acción del anterior`);
    anterior = p.producto;
  });
  Object.entries(p1.usos).forEach(([clave, veces]) => {
    const [sistema, codigo] = clave.split(':');
    check(veces <= plan.maximoDeUsos(sistema, codigo), `el plan no pasa el máximo de usos de ${clave} (${veces})`);
  });
  p1.pasos
    .filter((p) => p.producto && p.producto.categoria === 'Fungicida' && !plan.esMultisitio(p.producto) && clavesDeGrupo(p.producto).some((c) => plan.riesgoDeSitio(...c.split(':')) === 'alto'))
    .forEach((p) => check(p.acompanante && plan.esMultisitio(p.acompanante) && p.motivo.includes('Es de riesgo alto'), `paso ${p.numero}: el de riesgo alto va con un multisitio`));
  check(p1.pasos[0].motivo.startsWith('Arranca con '), 'el primer paso dice con qué arranca');
  check(p1.pasos[1].motivo.startsWith('Cambia a ') && p1.pasos[1].motivo.includes('lo anterior fue'), 'los demás pasos explican el cambio de sitio');
  check(p1.pasos[5].motivo.startsWith('Solo multisitio:'), 'cuando los demás sitios se agotan, el plan queda en multisitio');
  const largo = plan.planDeRotacion({ criterio: fungicida, aplicaciones: 12, inicio: '2025-03-01' });
  check(largo.pasos.every((p) => p.producto || p.aviso.startsWith('Ninguna opción del portafolio')), 'un paso sin producto trae su aviso');
  const insecticida = { categorias: ['Insecticida'], objetivo: 'chupadores' };
  const p2 = plan.planDeRotacion({ criterio: insecticida, aplicaciones: 4, inicio: '2025-03-01' });
  check(p2.pasos.slice(1).every((p, i) => !p.producto || !p2.pasos[i].producto || !compartenModoDeAccion(p.producto, p2.pasos[i].producto)), 'insecticidas: ninguna aplicación repite el sitio de la anterior');
  check(p2.sistemas.length === 1 && p2.sistemas[0] === 'IRAC', 'el plan resume los sistemas usados');
  const previo = p1.pasos[0].producto;
  const p3 = plan.planDeRotacion({ criterio: fungicida, aplicaciones: 3, inicio: '2025-03-01', previos: [previo] });
  check(!compartenModoDeAccion(p3.pasos[0].producto, previo) && p3.pasos[0].motivo.startsWith('Cambia a '), 'con una aplicación previa, el plan arranca cambiando de sitio');
  check(plan.planDeRotacion({ criterio: { categorias: ['Fungicida'], objetivo: 'objetivo-inexistente' }, aplicaciones: 2, inicio: '2025-03-01' }).pasos.every((p) => !p.producto && p.aviso), 'sin candidatos solo quedan avisos');
  check(plan.maximoDeUsos('FRAC', '11') === 2 && plan.maximoDeUsos('FRAC', '3') === 3 && plan.maximoDeUsos('FRAC', 'M03') === Infinity, 'topes: riesgo alto 2, medio 3, multisitio sin tope');
  check(plan.INTERVALOS_DEL_PLAN.join() === '7,10,14,21,30' && Object.keys(plan.REGLAS_DE_VENTANA).join() === 'IRAC,FRAC,HRAC', 'intervalos y reglas de ventana del plan');
  const texto = plan.textoDelPlan({ titulo: 'Plan', pasos: p1.pasos.slice(0, 2), nota: 'Nota' });
  check(texto.startsWith('Plan\n\n1. 1 mar: ') && texto.includes('\n2. 15 mar: ') && texto.endsWith('Dosis y cultivo registrado: según la etiqueta ICA de cada producto.'), 'texto del plan para compartir');
  check(plan.textoDelPlan({ titulo: 'T', pasos: [{ numero: 1, fecha: '2025-03-01', producto: null }] }).includes('1. 1 mar: sin opción del portafolio'), 'un paso vacío se dice en el texto');

  // ── Fechas ──
  const hoy = new Date(2025, 2, 10, 9, 0);
  check(plan.fechaIso(hoy) === '2025-03-10' && plan.fechaIso(plan.sumarDias(hoy, 25)) === '2025-04-04', 'fechas ISO y suma de días (cruza de mes)');
  check(plan.diasDesde('2025-03-08', hoy) === 2 && plan.diasDesde('2025-03-12', hoy) === -2, 'días desde una fecha');
  check(plan.fechaRelativa('2025-03-10', hoy) === 'hoy' && plan.fechaRelativa('2025-03-09', hoy) === 'ayer' && plan.fechaRelativa('2025-03-11', hoy) === 'mañana' && plan.fechaRelativa('2025-03-05', hoy) === 'hace 5 días' && plan.fechaRelativa('2025-03-13', hoy) === 'en 3 días', 'fechas relativas');
  check(plan.fechaCorta('2025-12-01') === '1 dic', 'fecha corta');

  // ── Fincas, lotes y registros ──
  const idFinca = fincas.guardarFinca({ nombre: 'La Esperanza', municipio: 'Rionegro' });
  const idLote = fincas.guardarLote({ nombre: 'Lote 1', fincaId: idFinca, cultivoId: 'papa', siembra: '2025-01-15' });
  check(fincas.FINCAS.obtener().length === 1 && fincas.LOTES.obtener()[0].fincaId === idFinca, 'finca y lote creados');
  fincas.guardarFinca({ id: idFinca, municipio: 'La Ceja' });
  check(fincas.FINCAS.obtener().length === 1 && fincas.FINCAS.obtener()[0].nombre === 'La Esperanza' && fincas.FINCAS.obtener()[0].municipio === 'La Ceja', 'editar una finca no la duplica ni pierde campos');
  check(JSON.parse(guardado.get('cibo:fincas'))[0].municipio === 'La Ceja' && guardado.has('cibo:lotes'), 'se guarda en cibo:fincas y cibo:lotes');

  // Un producto de riesgo alto (no multisitio): dos usos agotan su sitio de acción
  const riesgoso = PRODUCTOS.find(
    (p) => p.sistema && p.estado !== 'Pronto' && !plan.esMultisitio(p) && clavesDeGrupo(p).length === 1 && plan.riesgoDeSitio(...clavesDeGrupo(p)[0].split(':')) === 'alto'
  );
  const otro = PRODUCTOS.find((p) => p.sistema && p.estado !== 'Pronto' && !compartenModoDeAccion(p, riesgoso));
  const hoyReal = new Date();
  const dias = (n) => plan.fechaIso(plan.sumarDias(hoyReal, n));
  const tanda = fincas.agregarRegistros({ loteId: idLote, fecha: dias(-20), items: [{ productoId: riesgoso.id, dosis: '1 L/ha' }, { productoId: otro.id }] });
  check(tanda.length === 2 && tanda[0].tanda === tanda[1].tanda && tanda[0].estado === 'aplicado' && tanda[0].origen === 'manual' && tanda[0].dosis === '1 L/ha', 'una tanda comparte fecha, estado y marca');
  fincas.agregarRegistros({ loteId: idLote, fecha: dias(-10), items: [{ productoId: riesgoso.id }] });
  const [prog] = fincas.agregarRegistros({ loteId: idLote, fecha: dias(-3), estado: 'programado', items: [{ productoId: otro.id }], origen: 'plan' });
  fincas.agregarRegistros({ loteId: idLote, fecha: dias(3), estado: 'programado', items: [{ molecula: 'Clorpirifos' }] });
  fincas.agregarRegistros({ loteId: idLote, fecha: dias(30), estado: 'programado', items: [{ productoId: otro.id }] });
  check(fincas.REGISTROS.obtener().length === 6 && JSON.parse(guardado.get('cibo:registros')).length === 6, 'los registros se guardan en cibo:registros');
  const lote = fincas.LOTES.obtener()[0];
  const estado = fincas.estadoDelLote(lote, fincas.REGISTROS.obtener(), hoyReal);
  check(estado.aplicados.length === 3 && estado.programados.length === 3, 'el lote separa lo aplicado de lo programado');
  check(estado.aplicados[0].fecha === dias(-20) && estado.ultimo.fecha === dias(-10), 'lo aplicado va de lo más viejo a lo más nuevo y la última es la más reciente');
  check(estado.proxima.id === prog.id && estado.diasParaProxima === -3, 'la próxima aplicación es la programada más cercana (atrasada = días negativos)');
  const claveRiesgosa = clavesDeGrupo(riesgoso)[0];
  check(estado.resistencia.usos[claveRiesgosa] === 2 && estado.resistencia.agotados.some((a) => a.clave === claveRiesgosa), 'dos usos de un sitio de riesgo alto lo agotan en el ciclo');
  check(estado.resistencia.ultimoPorSistema[riesgoso.sistema].dias >= 0, 'se recuerda la última aplicación de cada sistema');
  check(fincas.registrosDelCiclo(fincas.REGISTROS.obtener(), { ...lote, siembra: dias(-1) }, hoyReal).length === 0, 'lo anterior a la siembra no cuenta en el ciclo');
  check(fincas.registrosDelCiclo(fincas.REGISTROS.obtener(), { ...lote, siembra: undefined }, hoyReal).length === 3, 'sin fecha de siembra cuentan los últimos seis meses');
  const alertas = fincas.alertasDeLotes([lote], fincas.REGISTROS.obtener(), hoyReal);
  check(alertas.map((a) => a.tipo).join() === 'atrasada,proxima,agotado', 'alertas: atrasada, próxima y sitio agotado, en ese orden (lo que cae en más de 7 días no avisa)');
  check(alertas[0].dias === -3 && alertas[1].dias === 3, 'las alertas traen los días');
  const historial = fincas.historialDelLote(fincas.REGISTROS.obtener(), idLote);
  check(historial.length === 6 && historial[0].fecha === dias(30) && historial[5].fecha === dias(-20), 'historial del lote: lo más reciente primero');
  fincas.marcarAplicado(prog.id, dias(-1));
  check(fincas.REGISTROS.obtener().find((r) => r.id === prog.id).estado === 'aplicado' && fincas.REGISTROS.obtener().find((r) => r.id === prog.id).fecha === dias(-1), 'marcar como aplicada cambia estado y fecha');
  fincas.borrarRegistro(prog.id);
  check(fincas.REGISTROS.obtener().length === 5 && !fincas.REGISTROS.obtener().some((r) => r.id === prog.id), 'borrar un registro');
  check(fincas.productoDeRegistro({ molecula: 'Clorpirifos' })?.externo === true && fincas.productoDeRegistro({ productoId: 'no-existe' }) === null, 'un registro puede ser del portafolio o una molécula de otra casa');

  // copia de seguridad
  const copia = fincas.exportarLotes();
  check(copia.app === 'CiboCAMPO' && copia.tipo === 'lotes' && copia.version === 1 && copia.registros.length === 5, 'la copia de seguridad trae fincas, lotes y registros');
  let rechazo = false;
  try { fincas.importarLotes({ app: 'otra' }); } catch { rechazo = true; }
  check(rechazo, 'no se importa un archivo que no es de CiboCAMPO');
  fincas.agregarRegistros({ loteId: idLote, fecha: dias(-1), items: [{ productoId: otro.id }] });
  const resumen = fincas.importarLotes(JSON.parse(JSON.stringify(copia)));
  check(resumen.registros === 5 && fincas.REGISTROS.obtener().length === 6, 'importar mezcla por id: no borra lo que ya había');

  // lote activo y borrado en cascada
  fincas.LOTE_ACTIVO.fijar(idLote);
  const idLote2 = fincas.guardarLote({ nombre: 'Lote 2', fincaId: idFinca });
  fincas.agregarRegistros({ loteId: idLote2, items: [{ productoId: otro.id }] });
  check(fincas.REGISTROS.obtener().find((r) => r.loteId === idLote2).fecha === plan.fechaIso(new Date()), 'sin fecha, el registro es de hoy');
  fincas.borrarLote(idLote);
  check(fincas.LOTE_ACTIVO.obtener() === '' && guardado.get('cibo:lote-activo') === '""', 'borrar el lote activo suelta el lote activo');
  check(!fincas.REGISTROS.obtener().some((r) => r.loteId === idLote) && fincas.REGISTROS.obtener().length === 1, 'borrar un lote borra sus registros y deja los de otros lotes');
  fincas.borrarFinca(idFinca);
  check(fincas.FINCAS.obtener().length === 0 && fincas.LOTES.obtener().length === 0 && fincas.REGISTROS.obtener().length === 0, 'borrar una finca borra sus lotes y registros');
  fincas.irALotes({ vista: 'nuevo' });
  check(fincas.PEDIDO_DE_LOTES.obtener().vista === 'nuevo' && typeof fincas.PEDIDO_DE_LOTES.obtener().vez === 'number', 'pedido de abrir la pestaña de lotes');

  // ── Perfiles ──
  const A = perfiles.crearPerfil({ nombre: 'Ana', rol: 'agronomo', zona: null, cultivos: ['papa'], letraGrande: false, color: perfiles.COLORES_DE_PERFIL[0] });
  check(perfiles.PERFILES.obtener().length === 1 && perfiles.PERFIL_ACTIVO.obtener() === A.id && recargas.n === 0, 'el primer perfil queda activo sin reabrir la app');
  check(JSON.parse(guardado.get('cibo:perfiles'))[0].nombre === 'Ana' && JSON.parse(guardado.get('cibo:perfil-activo')) === A.id, 'perfiles en cibo:perfiles y cibo:perfil-activo');
  guardado.set('cibo:favoritos', '["a1"]');
  guardado.set('cibo:lotes', '[{"id":"l"}]');
  await new Promise((r) => setTimeout(r, 5)); // el id del perfil sale de la hora: que no coincidan
  const B = perfiles.crearPerfil({ nombre: 'Beto', rol: 'operario', cultivos: [] }, { reabrirApp: false });
  check(perfiles.PERFIL_ACTIVO.obtener() === B.id && !guardado.has('cibo:favoritos') && !guardado.has('cibo:lotes'), 'el perfil nuevo arranca en blanco');
  check(guardado.get(perfiles.claveDePerfil(A.id, 'cibo:favoritos')) === '["a1"]' && guardado.get(perfiles.claveDePerfil(A.id, 'cibo:lotes')) === '[{"id":"l"}]', 'lo del perfil anterior se guarda aparte');
  check(recargas.n === 0, 'sin reabrirApp no se recarga');
  guardado.set('cibo:favoritos', '["b1"]');
  perfiles.cambiarPerfil(A.id);
  check(perfiles.PERFIL_ACTIVO.obtener() === A.id && guardado.get('cibo:favoritos') === '["a1"]' && recargas.n === 1, 'cambiar de perfil devuelve sus datos y reabre la app');
  check(guardado.get(perfiles.claveDePerfil(B.id, 'cibo:favoritos')) === '["b1"]', 'los datos del perfil que sale quedan guardados');
  perfiles.cambiarPerfil(A.id);
  check(recargas.n === 1, 'cambiar al perfil que ya está activo no hace nada');
  perfiles.editarPerfil(A.id, { nombre: 'Ana María', letraGrande: true });
  check(perfiles.PERFILES.obtener()[0].nombre === 'Ana María' && perfiles.PERFILES.obtener()[0].letraGrande === true && perfiles.PERFILES.obtener()[0].rol === 'agronomo', 'editar un perfil conserva el resto');
  perfiles.borrarPerfil(B.id);
  check(perfiles.PERFILES.obtener().length === 1 && !guardado.has(perfiles.claveDePerfil(B.id, 'cibo:favoritos')) && guardado.get('cibo:favoritos') === '["a1"]' && recargas.n === 1, 'borrar un perfil inactivo borra solo sus datos');
  perfiles.borrarPerfil(A.id);
  check(perfiles.PERFILES.obtener().length === 0 && perfiles.PERFIL_ACTIVO.obtener() === '' && !guardado.has('cibo:favoritos') && recargas.n === 2, 'borrar el único perfil deja la app en blanco y la reabre');
  check(perfiles.CLAVES_DEL_PERFIL.length === 17 && perfiles.CLAVES_DEL_PERFIL.includes('cibo:registros') && perfiles.CLAVES_DEL_PERFIL.includes('cibo:clima:pronostico'), 'claves que cada perfil guarda aparte');
  check(perfiles.rolDe('operario').corto === 'Operario' && perfiles.rolDe('nada').id === 'agronomo' && perfiles.ROLES.length === 5, 'roles de uso');

  // nombre, actividad y consejo
  check(perfiles.primerNombre('  juan pérez') === 'Juan' && perfiles.primerNombre('jose luis perez') === 'Jose Luis' && perfiles.primerNombre('') === '', 'nombre con que se saluda');
  check(perfiles.iniciales('ana maría pérez') === 'AM' && perfiles.iniciales('ana') === 'A' && perfiles.iniciales('') === '?', 'iniciales del perfil');
  for (let i = 0; i < 305; i += 1) perfiles.registrarActividad('diagnostico');
  check(perfiles.ACTIVIDAD.obtener().length === 300 && perfiles.ACTIVIDAD.obtener()[0].tipo === 'diagnostico' && guardado.has('cibo:actividad'), 'la actividad guarda las últimas 300');
  check(plan.fechaIso(perfiles.inicioDeSemana(new Date(2025, 2, 6, 15))) === '2025-03-03' && plan.fechaIso(perfiles.inicioDeSemana(new Date(2025, 2, 9, 15))) === '2025-03-03' && plan.fechaIso(perfiles.inicioDeSemana(new Date(2025, 2, 10))) === '2025-03-10', 'la semana empieza el lunes');
  check(perfiles.cultivosOrdenados(['cafe']).length === CULTIVOS.length && perfiles.cultivosOrdenados([CULTIVOS[2].id])[0].id === CULTIVOS[2].id, 'los cultivos del perfil van primero y no se pierde ninguno');
  const c1 = perfiles.consejoDelDia({ id: 'p1', cultivos: [] }, new Date(2025, 2, 6));
  check(c1.texto.length > 20 && !c1.texto.includes('**'), 'hay consejo del día sin marcas de negrita');
  check(perfiles.consejoDelDia({ id: 'p1', cultivos: [] }, new Date(2025, 2, 6)).texto === c1.texto, 'el consejo no cambia durante el día');
  check(new Set(Array.from({ length: 10 }, (_, i) => perfiles.consejoDelDia({ id: 'p1' }, new Date(2025, 2, 6 + i)).texto)).size > 5, 'el consejo cambia cada día');
  check(Array.from({ length: 15 }, (_, i) => perfiles.consejoDelDia({ id: 'op', rol: 'operario' }, new Date(2025, 2, 6 + i))).every((c) => c.producto === null), 'al operario solo le tocan consejos generales');

  delete globalThis.window;
  delete globalThis.fetch;
}

// ────────────────────────────────────────────────────────────
seccion('Presentación de cada producto: envases y fotos');
{
  const esperado = {
    '100 cc': 'frasco', '250 cc': 'frasco', '500 cc': 'frasco', '1 L': 'botella', '4 L': 'garrafa',
    '20 L': 'bidon', '10 g': 'sobre', '250 g': 'sobre', '500 g': 'bolsa', '1 Kg': 'bolsa', '5 Kg': 'saco', '20 Kg': 'saco',
  };
  Object.entries(esperado).forEach(([texto, tipo]) => {
    check(describirEnvase(texto).tipo === tipo, `${texto} se dibuja como ${tipo} (salió ${describirEnvase(texto).tipo})`);
  });
  check(describirEnvase('Caja').tipo === 'caja', 'una presentación sin medida se dibuja como caja');

  const tipos = ['sobre', 'bolsa', 'saco', 'frasco', 'botella', 'garrafa', 'bidon', 'caja'];
  PRODUCTOS.forEach((p) => {
    check(p.presentaciones?.length > 0, `${p.id} tiene al menos una presentación`);
    (p.presentaciones || []).forEach((t) => {
      const e = describirEnvase(t);
      check(tipos.includes(e.tipo), `${p.id}: «${t}» tiene un envase dibujable`);
      check(e.tipo !== 'caja' || /^caja$/i.test(t.trim()), `${p.id}: «${t}» no se entiende como medida`);
    });
  });

  // Solo fotos reales: cada una apunta a un producto, existe y cita su fuente
  Object.entries(FOTOS_PRODUCTOS).forEach(([id, foto]) => {
    check(PRODUCTOS.some((p) => p.id === id), `la foto ${id} corresponde a un producto`);
    check(existsSync(new URL(`../public/productos/${foto.archivo}`, import.meta.url)), `existe public/productos/${foto.archivo}`);
    check(typeof foto.fuente === 'string' && foto.fuente.length > 10, `la foto de ${id} dice de dónde salió`);
  });
}

// ────────────────────────────────────────────────────────────
seccion('App instalable: manifiesto, iconos y service worker');
let manifiesto = null;
try {
  manifiesto = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));
} catch {
  check(false, 'public/manifest.webmanifest debe existir y ser JSON válido');
}
if (manifiesto) {
  check(manifiesto.name && manifiesto.short_name, 'el manifiesto necesita nombre y nombre corto');
  check(manifiesto.start_url === './' && manifiesto.scope === './', 'rutas relativas para servir desde Pages');
  check(manifiesto.display === 'standalone', 'la app instalada se abre sin barra del navegador');
  ['192x192', '512x512'].forEach((t) =>
    check(manifiesto.icons.some((i) => i.sizes === t), `falta el icono de ${t}`)
  );
  check(manifiesto.icons.some((i) => i.purpose === 'maskable'), 'falta el icono adaptable (maskable)');
  manifiesto.icons.forEach((i) => check(existsSync(`public/${i.src}`), `no existe el icono ${i.src}`));
}
const plantillaSw = existsSync('scripts/sw-plantilla.js') ? readFileSync('scripts/sw-plantilla.js', 'utf8') : '';
check(
  plantillaSw.includes('__VERSION__') && plantillaSw.includes('__ARCHIVOS__'),
  'la plantilla del service worker debe tener los marcadores que llena el build'
);

// ────────────────────────────────────────────────────────────
seccion('Artefacto de un solo archivo: todos los módulos en la lista del generador');
{
  const generador = readFileSync('scripts/generar-artefacto.mjs', 'utf8');
  const listados = new Set([...generador.matchAll(/'(src\/[^']+)'/g)].map((m) => m[1]));
  const recorrer = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? recorrer(`${dir}/${e.name}`) : [`${dir}/${e.name}`]
    );
  recorrer('src')
    .filter((f) => /\.(js|jsx)$/.test(f) && !['src/main.jsx', 'src/motores/index.js'].includes(f))
    .forEach((f) => check(listados.has(f), `${f} no está en la lista de módulos de generar-artefacto.mjs`));
}

// ────────────────────────────────────────────────────────────
seccion('Artefacto de un solo archivo: nada usado sin importar');
const rutaArtefacto = 'dist-artefacto/CibochemCampo.jsx';
if (!existsSync(rutaArtefacto)) {
  console.log('  (no generado todavía; corre npm run artefacto)');
} else {
  const src = readFileSync(rutaArtefacto, 'utf8');
  const importados = new Set(['React']);
  for (const m of src.matchAll(/import\s+(?:React\s*,\s*)?\{([^}]+)\}\s*from/g)) {
    m[1].split(',').forEach((x) => importados.add(x.trim()));
  }
  for (const m of src.matchAll(/import\s+(?:React\s*,\s*)?\{([^}]+)\}\s*from/g)) {
    check(
      m[1].split(',').every((x) => x.trim()),
      'el encabezado del artefacto tiene un nombre vacío en un import'
    );
  }
  const declarados = new Set();
  for (const m of src.matchAll(/^(?:export\s+)?(?:function|const|let|class)\s+(\w+)/gm)) {
    declarados.add(m[1]);
  }
  // El encabezado del artefacto se genera solo; si un módulo estrena un hook y
  // no queda importado, la app falla en tiempo de ejecución y no al compilar.
  const hooks = ['useState', 'useEffect', 'useMemo', 'useRef', 'useCallback', 'useReducer', 'useContext', 'useLayoutEffect'];
  hooks.forEach((h) => {
    const seUsa = new RegExp('[^.\\w]' + h + '\\s*\\(').test(src);
    check(
      !seUsa || importados.has(h) || declarados.has(h) || src.includes('React.' + h),
      `el artefacto usa ${h} sin importarlo`
    );
  });
}

// ────────────────────────────────────────────────────────────
console.log(`\n${'─'.repeat(56)}`);
if (fallos === 0) {
  console.log(`✓ ${pruebas} verificaciones pasaron`);
  console.log(
    `  ${PRODUCTOS.length} productos · ${Object.keys(GRUPOS_MOA).length} grupos de modo de acción · ${TEMAS.length} temas`
  );
  process.exit(0);
} else {
  console.error(`✗ ${fallos} de ${pruebas} verificaciones fallaron`);
  process.exit(1);
}
