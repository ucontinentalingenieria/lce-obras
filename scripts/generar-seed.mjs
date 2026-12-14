/*
 * Generador de la semilla de reportes diarios (demo) — LCE Obras.
 *
 * Observación 11: las fechas NO están fijas en marzo 2026 — el calendario se
 * deriva de HOY (America/Lima): el día 18 de obra siempre es la fecha actual.
 *
 * Serie de avance: días 1–18 con fracciones ≈ 0.019…0.011 (acumulado ≈ 0.329).
 * Observación 13: Civil y Electromecánica tienen series de avance DIFERENTES
 * (cada frente avanza a su propio ritmo sobre su propio alcance); el avance de
 * obra se recalcula ponderado por el peso económico de cada frente (≈ 0.5 c/u).
 *   Estados: validado hasta el día 15, enviado 16–17, borrador 18.
 *
 * Además: exp-003 recibe un reporte validado (día 1) y uno DEVUELTO con
 * observaciones (día 2) — requisito del prompt adicional §J — sin tocar la
 * curva de exp-001. config.json: fechaSimulada = hoy.
 *
 * Uso:   node scripts/generar-seed.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(RAIZ, "public", "data");

const leer = (n) => JSON.parse(readFileSync(join(DATA, n), "utf8"));
const escribir = (n, d) => writeFileSync(join(DATA, n), JSON.stringify(d, null, 1) + "\n");
const r4 = (x) => Math.round(x * 10000) / 10000;
const r3 = (x) => Math.round(x * 1000) / 1000;

/* ---------- fechas relativas a hoy (observación 11) ---------- */
const hoyLima = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Lima" });
const sumarDiasISO = (iso, n) => {
  const f = new Date(`${iso}T12:00:00Z`);
  f.setUTCDate(f.getUTCDate() + n);
  return f.toISOString().slice(0, 10);
};
const HOY_ISO = hoyLima();
const INICIO = sumarDiasISO(HOY_ISO, -17); // día 1 → el día 18 cae en HOY
const FECHA_SIMULADA = HOY_ISO;

/* ---------- series de avance DIFERENCIADAS por frente (observación 13) ----------
 * El avance de obra total sigue la serie del maestro (≈ 0.329 acumulado al día 18),
 * pero cada frente tiene su propia fracción diaria: el electromecánico arrancó
 * más rápido (-excavación de pozos) y el civil se aceleró al final (cobertura).
 * Σ FR_CIVIL ≈ 0.297 y Σ FR_EME ≈ 0.361 → avance de frente distinto cada día. */
const FR_CIVIL = [
  0.017, 0.009, 0.019, 0.023, 0.020, 0.024, 0.033, 0.024, 0.010, 0.007,
  0.011, 0.010, 0.024, 0.019, 0.021, 0.007, 0.009, 0.010,
];
const FR_EME = [
  0.021, 0.011, 0.023, 0.029, 0.024, 0.028, 0.041, 0.028, 0.012, 0.009,
  0.013, 0.012, 0.030, 0.023, 0.025, 0.009, 0.011, 0.012,
];
const DIAS = FR_CIVIL.length; // 18

const fechaDia = (d) => sumarDiasISO(INICIO, d - 1);
const hora = (fecha, hm) => `${fecha}T${hm}:00-05:00`;
const diaDe = (fecha) => Math.round((Date.parse(`${fecha}T12:00:00Z`) - Date.parse(`${INICIO}T12:00:00Z`)) / 86400000) + 1;

/* ---------- línea base ---------- */
const lbs = leer("lineasBase.json");
const lb1 = lbs.find((l) => l.expedienteId === "exp-001" && l.version === 1);
const lb3 = lbs.find((l) => l.expedienteId === "exp-003" && l.version === 1);
if (!lb1 || !lb3) throw new Error("No se encontraron las líneas base de la demo");

const GRUPOS_FRENTE = {
  civil: lb1.grupos.filter((g) => g.frente === "civil").map((g) => g.id),
  electromecanico: lb1.grupos.filter((g) => g.frente === "electromecanico").map((g) => g.id),
};
const pesoGrupo1 = Object.fromEntries(lb1.grupos.map((g) => [g.id, g.peso]));

/* Avance acumulado ponderado del frente con metrados redondeados
   (réplica exacta del cálculo del asistente: Σ pesoGrupo × Σ pesoTarea × frac). */
function avanceFrenteAcum(lb, grupoIds, acumuladoPorPartida) {
  let acc = 0;
  for (const gid of grupoIds) {
    const pesoG = pesoGrupo1[gid] ?? 0;
    let accG = 0;
    for (const p of lb.partidas.filter((x) => x.grupoId === gid)) {
      accG += p.peso * Math.min(1, (acumuladoPorPartida[p.id] ?? 0) / p.metrado);
    }
    acc += pesoG * Math.min(1, accG);
  }
  return acc;
}

/* metrado del día para cada partida del frente (fracción uniforme) */
function metradosDia(lb, grupoIds, f) {
  const avances = [];
  for (const p of lb.partidas.filter((x) => grupoIds.includes(x.grupoId))) {
    avances.push({ partidaId: p.id, metradoDia: r4(f * p.metrado), observacion: "" });
  }
  return avances;
}

/* ---------- personal desde el tareo (coherencia HH) ---------- */
const tareos = leer("tareo.json");
function personalDia(fecha, cuadrillaId, defectoIds) {
  const t = tareos.find((x) => x.fecha === fecha && x.cuadrillaId === cuadrillaId);
  if (!t) return defectoIds.map((id) => ({ personalId: id, horas: 9.5, rolEnObra: "" }));
  return t.registros
    .filter((r) => r.estado === "presente")
    .map((r) => ({ personalId: r.personalId, horas: r3(r.horasNormales + r.horasExtra), rolEnObra: "" }));
}

const CIVIL_IDS = ["t-001", "t-002", "t-003", "t-004", "t-005", "t-006", "t-007"];
const EME_IDS = ["t-008", "t-009", "t-010", "t-011", "t-012", "t-013", "t-014"];

/* ---------- catálogos para recursos ---------- */
const MAT_CIVIL = ["m-001", "m-002", "m-003", "m-004", "m-005", "m-006"];
const MAT_EME = ["m-007", "m-008", "m-009", "m-010", "m-011", "m-012"];
const EQ_CIVIL = [{ recursoId: "e-009", horas: 4 }, { recursoId: "e-013", horas: 4 }, { recursoId: "s-001", horas: 6 }, { recursoId: "e-005", horas: 6 }];
const EQ_EME = [{ recursoId: "e-003", horas: 4 }, { recursoId: "e-007", horas: 4 }, { recursoId: "e-011", horas: 6 }, { recursoId: "e-015", horas: 3 }];

const CLIMAS = ["despejado", "nublado", "despejado", "nublado"];
let blobSeq = 0;
const evId = () => `ev-${++blobSeq}`;

function evidencia(partidaId, fecha, pie) {
  return {
    id: evId(),
    partidaId,
    archivoId: `blob-${blobSeq}`,
    tomadaEn: hora(fecha, "10:14"),
    gps: { lat: null, lng: null },
    pie,
  };
}

/* paralizaciones demo (alimentan métricas de IDC/HH) */
const PARALIZACIONES = {
  9: {
    civil: [{ inicio: "13:00", fin: "16:00", motivo: "lluvia", nota: "Lluvia moderada — se suspendió movimiento de tierras", horas: 3 }],
  },
  14: {
    electromecanico: [{ inicio: "11:00", fin: "12:30", motivo: "tormenta_electrica", nota: "Tormenta eléctrica — desalojo temporal según protocolo", horas: 1.5 }],
  },
};
const CLIMA_DIA = { 9: { condicion: "lluvia", nota: "Lluvia desde el mediodía" }, 14: { condicion: "tormenta", nota: "Tormenta eléctrica al mediodía" } };

/* ---------- reportes de exp-001 ---------- */
const reportes = [];
const acumPartidas = {}; // metrado acumulado por partida (exp-001)
const acumFrente = { civil: [], electromecanico: [] }; // avance acumulado por día (frente)

for (let d = 1; d <= DIAS; d++) {
  const fecha = fechaDia(d);
  const estado = d <= 15 ? "validado" : d <= 17 ? "enviado" : "borrador";
  for (const frente of ["civil", "electromecanico"]) {
    /* Observación 13: cada frente tiene su propia fracción del día */
    const f = frente === "civil" ? FR_CIVIL[d - 1] : FR_EME[d - 1];
    const grupoIds = GRUPOS_FRENTE[frente];
    const avances = metradosDia(lb1, grupoIds, f);
    for (const a of avances) acumPartidas[a.partidaId] = r4((acumPartidas[a.partidaId] ?? 0) + a.metradoDia);
    const frenteAcum = r4(avanceFrenteAcum(lb1, grupoIds, acumPartidas));
    const frenteAntes = acumFrente[frente][acumFrente[frente].length - 1] ?? 0;
    acumFrente[frente].push(frenteAcum);

    const esValidado = estado === "validado";
    const esBorrador = estado === "borrador";
    const cuadrilla = frente === "civil" ? "c-civil-1" : "c-eme-1";
    const autor = frente === "civil" ? "u-sup1" : "u-sup2";

    const clima = CLIMA_DIA[d] ?? { condicion: CLIMAS[d % CLIMAS.length], nota: "" };
    const paro = PARALIZACIONES[d]?.[frente] ?? [];
    if (paro.length && !clima.nota) clima.nota = "Paralización registrada por el supervisor";

    /* evidencias: solo los primeros 3 reportes (d1 civil, d1 eme, d2 civil) */
    const evidencias = [];
    if (d === 1 && frente === "civil") {
      evidencias.push(evidencia("w-1.1", fecha, "Frente civil — excavación de zapatas, día 1"), evidencia("w-1.2", fecha, "Frente civil — habilitación de acero, día 1"), evidencia("w-2.1", fecha, "Frente civil — andamios, día 1"));
    } else if (d === 1) {
      evidencias.push(evidencia("w-3.1", fecha, "Frente electromecánico — excavación de pozos P.T., día 1"), evidencia("w-3.2", fecha, "Frente electromecánico — pozos de puesta a tierra, día 1"));
    } else if (d === 2 && frente === "civil") {
      evidencias.push(evidencia("w-1.4", fecha, "Frente civil — vaciado de concreto, día 2"), evidencia("w-2.2", fecha, "Frente civil — columnas metálicas, día 2"));
    }

    /* seguridad: un incidente leve demo el día 14 */
    const seguridad = {
      charla5min: true,
      incidentes: d === 14 ? 1 : 0,
      observaciones: d === 14 ? "Caída leve de material durante montaje — sin lesiones; se refuerza señalización" : "",
    };

    const telemetria = {
      inicioEdicion: hora(fecha, "07:12"),
      finEdicion: hora(fecha, esBorrador ? "17:50" : "17:45"),
      segundosEdicion: 420 + ((d * 37) % 220),
      ...(esBorrador ? {} : { enviadoEn: hora(fecha, "18:05") }),
      dentroDeJornada: true,
      ...(esValidado ? { validadoEn: hora(fechaDia(d + 1), "09:05") } : {}),
    };

    reportes.push({
      id: `rd-exp-001-d${String(d).padStart(2, "0")}-${frente === "civil" ? "civil" : "eme"}`,
      expedienteId: "exp-001",
      numero: d,
      fecha,
      frente,
      estado,
      clima,
      paralizaciones: paro,
      avances,
      personal: personalDia(fecha, cuadrilla, frente === "civil" ? CIVIL_IDS : EME_IDS),
      recursos: {
        materiales: [{ recursoId: (frente === "civil" ? MAT_CIVIL : MAT_EME)[d % 6], cantidad: 4 + (d % 5) }],
        equipos: (frente === "civil" ? EQ_CIVIL : EQ_EME).map((e) => ({ ...e, horas: Math.min(e.horas, 8 - (paro.length ? 3 : 0)) })),
      },
      evidencias,
      seguridad,
      avanceDia: r4(frenteAcum - frenteAntes),
      avanceAcumulado: frenteAcum,
      autorId: autor,
      ...(esValidado ? { validadoPorId: "u-lider1" } : {}),
      conformidadCliente:
        d === 1 && frente === "civil"
          ? { estado: "conforme", por: "u-cli", en: hora(fechaDia(3), "10:00"), comentario: "Conforme con el avance del primer día" }
          : { estado: "pendiente", por: null, en: null, comentario: "" },
      creadoPor: autor,
      creadoEn: hora(fecha, "07:12"),
      actualizadoPor: esValidado ? "u-lider1" : autor,
      actualizadoEn: esValidado ? hora(fechaDia(d + 1), "09:05") : esBorrador ? hora(fecha, "17:50") : hora(fecha, "18:05"),
      versionLocal: 1,
      syncEstado: "synced",
    });
  }
}

/* ---------- reportes de exp-003 (día 1 validado, día 2 devuelto — §J) ---------- */
const GRUPOS_EME_3 = lb3.grupos.filter((g) => g.frente === "electromecanico").map((g) => g.id);
const acum3 = {};
let acum3Antes = 0;
[[1, "validado"], [2, "devuelto"]].forEach(([d, estado], idx) => {
  const f = idx === 0 ? 0.019 : 0.010;
  const fecha = fechaDia(d);
  const avances = metradosDia(lb3, GRUPOS_EME_3, f);
  for (const a of avances) acum3[a.partidaId] = r4((acum3[a.partidaId] ?? 0) + a.metradoDia);
  const frenteAcum = r4(avanceFrenteAcum(lb3, GRUPOS_EME_3, acum3));
  reportes.push({
    id: `rd-exp-003-d${String(d).padStart(2, "0")}-eme`,
    expedienteId: "exp-003",
    numero: d,
    fecha,
    frente: "electromecanico",
    estado,
    clima: { condicion: idx === 0 ? "despejado" : "nublado", nota: "" },
    paralizaciones: [],
    avances,
    personal: personalDia(fecha, "c-eme-3", ["t-008", "t-009", "t-010", "t-011", "t-012", "t-013", "t-014"]),
    recursos: { materiales: [{ recursoId: "m-009", cantidad: 3 }], equipos: [{ recursoId: "e-007", horas: 4 }] },
    evidencias: idx === 0 ? [evidencia("e3-w-3.1", fecha, "SE-2 — pozo de puesta a tierra, día 1")] : [],
    seguridad: { charla5min: true, incidentes: 0, observaciones: "" },
    avanceDia: r4(frenteAcum - acum3Antes),
    avanceAcumulado: frenteAcum,
    autorId: "u-021",
    ...(estado === "validado" ? { validadoPorId: "u-lider2" } : {}),
    ...(estado === "devuelto" ? { observaciones: "Revisar el metrado de pozos de puesta a tierra: no coincide con lo programado. Subsanar las observaciones y reenviar." } : {}),
    telemetria: {
      inicioEdicion: hora(fecha, "07:20"),
      finEdicion: hora(fecha, "17:40"),
      segundosEdicion: 380 + idx * 60,
      enviadoEn: hora(fecha, "18:10"),
      dentroDeJornada: true,
      ...(estado === "validado" ? { validadoEn: hora(fechaDia(d + 1), "09:20") } : {}),
    },
    conformidadCliente: { estado: "pendiente", por: null, en: null, comentario: "" },
    creadoPor: "u-021",
    creadoEn: hora(fecha, "07:20"),
    actualizadoPor: estado === "validado" ? "u-lider2" : "u-021",
    actualizadoEn: estado === "validado" ? hora(fechaDia(d + 1), "09:20") : hora(fechaDia(d + 1), "08:40"),
    versionLocal: 1,
    syncEstado: "synced",
  });
  acum3Antes = frenteAcum;
});

/* ---------- verificaciones ---------- */
const pesoGrupos = lb1.grupos.reduce((s, g) => s + g.peso, 0);
if (Math.abs(pesoGrupos - 1) > 0.001) throw new Error(`Σ pesos de grupos ≠ 1: ${pesoGrupos}`);
for (const g of lb1.grupos) {
  const sp = lb1.partidas.filter((p) => p.grupoId === g.id).reduce((s, p) => s + p.peso, 0);
  if (Math.abs(sp - 1) > 0.002) throw new Error(`Σ pesos del grupo ${g.nombre} ≠ 1: ${sp}`);
}

let errores = 0;
const pesoCivil = lb1.grupos.filter((g) => g.frente === "civil").reduce((s, g) => s + g.peso, 0);
const pesoEme = lb1.grupos.filter((g) => g.frente === "electromecanico").reduce((s, g) => s + g.peso, 0);
for (let d = 1; d <= DIAS; d++) {
  const delDia = (frente) =>
    reportes
      .filter((r) => r.expedienteId === "exp-001" && r.numero === d && r.frente === frente)
      .reduce((s, r) => s + r.avances.reduce((ss, a) => {
        const p = lb1.partidas.find((x) => x.id === a.partidaId);
        const g = lb1.grupos.find((x) => x.id === p.grupoId);
        return ss + g.peso * p.peso * (a.metradoDia / p.metrado);
      }, 0), 0);
  const cC = delDia("civil");
  const cE = delDia("electromecanico");
  /* el aporte a la OBRA pondera por el peso económico del frente (≈ 0.5 c/u) */
  if (Math.abs(cC - FR_CIVIL[d - 1] * pesoCivil) > 1e-4) {
    console.error(`✗ Día ${d} civil: aporte ${cC.toFixed(5)} ≠ ${FR_CIVIL[d - 1]} × ${pesoCivil}`);
    errores++;
  }
  if (Math.abs(cE - FR_EME[d - 1] * pesoEme) > 1e-4) {
    console.error(`✗ Día ${d} eme: aporte ${cE.toFixed(5)} ≠ ${FR_EME[d - 1]} × ${pesoEme}`);
    errores++;
  }
  const exceso = Object.entries(acumPartidas).filter(([id, m]) => {
    const p = lb1.partidas.find((x) => x.id === id);
    return m > p.metrado + 1e-9;
  });
  if (exceso.length) { console.error(`✗ Exceso de metrado en: ${exceso.map(([i]) => i).join(",")}`); errores++; }
}
if (errores) throw new Error(`${errores} verificación(es) fallaron`);

/* acumulados oficiales (solo validados al día 15) por frente — observación 13 */
const sumaFr = (arr, hasta) => arr.slice(0, hasta).reduce((s, x) => s + x, 0);
const acumCivil15 = sumaFr(FR_CIVIL, 15) * pesoCivil;
const acumEme15 = sumaFr(FR_EME, 15) * pesoEme;
const acumCivil18 = sumaFr(FR_CIVIL, 18) * pesoCivil;
const acumEme18 = sumaFr(FR_EME, 18) * pesoEme;
const prog18 = lb1.programado.find((p) => p.dia === 18)?.programadoAcum ?? 0;
const acumObra15 = acumCivil15 + acumEme15;

console.log("──────────────────────────────────────────────");
console.log(`✓ Σ pesos de grupos = ${pesoGrupos.toFixed(4)} (civil ${pesoCivil.toFixed(4)} / eme ${pesoEme.toFixed(4)})`);
console.log(`✓ Aporte diario exacto por frente para los ${DIAS} días (series DIFERENTES)`);
console.log(`✓ Acumulado oficial día 15 — Civil: ${(acumCivil15 * 100).toFixed(2)} % · Electromec.: ${(acumEme15 * 100).toFixed(2)} %`);
console.log(`✓ Acumulado obra al día 15:               ${(acumObra15 * 100).toFixed(2)} %`);
console.log(`✓ Con pendientes al día 18 — Civil: ${(acumCivil18 * 100).toFixed(2)} % · Electromec.: ${(acumEme18 * 100).toFixed(2)} % (obra = ${((acumCivil18 + acumEme18) * 100).toFixed(1)} %)`);
console.log(`✓ Programado al día 18 (LB):              ${(prog18 * 100).toFixed(2)} % → curva muestra atraso (IDC ≈ ${(acumObra15 / prog18).toFixed(2)})`);
console.log(`✓ Sin exceso de metrado en ninguna partida`);
console.log(`✓ Fechas dinámicas: día 1 = ${INICIO} · día 18 (hoy) = ${FECHA_SIMULADA}`);
console.log(`✓ Reportes generados: ${reportes.length} (exp-001: ${reportes.filter((r) => r.expedienteId === "exp-001").length}, exp-003: ${reportes.filter((r) => r.expedienteId === "exp-003").length})`);
console.log(`✓ Evidencias: ${blobSeq} (blobs blob-1…blob-${blobSeq})`);
console.log("──────────────────────────────────────────────");

/* ---------- escritura ---------- */
escribir("reportes.json", reportes);

const config = leer("config.json");
config.fechaSimulada = FECHA_SIMULADA;
escribir("config.json", config);

/* bitácora: registrar el reporte devuelto de exp-003 (§J) */
const bitacora = leer("bitacora.json");
if (!bitacora.some((b) => b.entidadId === "rd-exp-003-d02-eme")) {
  bitacora.push({
    id: `a-${bitacora.length + 1}`,
    fecha: hora(fechaDia(3), "08:40"),
    usuarioId: "u-lider2",
    rol: "lider_proyecto",
    entidad: "reportes",
    entidadId: "rd-exp-003-d02-eme",
    accion: "rechazar",
    detalle: "Reporte del día 2 devuelto con observaciones — subsanar y reenviar (SE-2)",
  });
  escribir("bitacora.json", bitacora);
}

console.log(`✓ Escritos: public/data/reportes.json (${reportes.length} reportes), config.json (fechaSimulada ${FECHA_SIMULADA}), bitacora.json`);
