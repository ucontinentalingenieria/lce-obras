/*
 * Generador de datos semilla v2 (documentos maestro + adicional).
 * Expedientes con línea base, usuarios demo con credenciales, 3 expedientes,
 * solicitud de cambio pendiente y reporte devuelto.
 * Ejecutar: bun run scripts/generar-semilla.ts
 */
import { writeFileSync, mkdirSync } from "fs";
import { createHash } from "crypto";

const OUT = "public/data";
mkdirSync(OUT, { recursive: true });
const j = (name: string, data: unknown) =>
  writeFileSync(`${OUT}/${name}.json`, JSON.stringify(data, null, 1), "utf8");

const hash = (clave: string) => createHash("sha256").update("lce-obras-demo::" + clave).digest("hex");
const CLAVE_DEMO = hash("demo123");

/*
 * Observación 11: las fechas de la demo NO están fijas en marzo 2026.
 * Todo el calendario se deriva de HOY: el día 18 de la obra (fecha simulada)
 * siempre coincide con la fecha actual, y el resto de hitos se desplaza en bloque.
 */
const HOY_ISO = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Lima" }); // YYYY-MM-DD (Lima)
const D = (n: number) => sumarDias(HOY_ISO, n); // fecha relativa a hoy
const T = (n: number, hm: string) => `${D(n)}T${hm}:00-05:00`; // instante relativo a hoy

const sumarDias = (iso: string, n: number) => {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const r2 = (n: number) => Math.round(n * 100) / 100;

/* ================= usuarios (§J) =================
 * Nombres reales según el organigrama LCE 2026 (ORGANIGRAMA_EMPRESA.xlsx):
 * cargos mapeados a los roles de la demo. Credenciales de prueba intactas.
 */
const usuarios = [
  { id: "u-admin", nombre: "Flavia Demo — Adm. y Talento Humano", usuario: "admin", rol: "administrador", hash: CLAVE_DEMO, activo: true },
  { id: "u-lider1", nombre: "Andrea Demo — Gerente de Operaciones", usuario: "lider1", rol: "lider_proyecto", hash: CLAVE_DEMO, activo: true },
  { id: "u-lider2", nombre: "Ulises Demo — Contabilidad", usuario: "lider2", rol: "lider_proyecto", hash: CLAVE_DEMO, activo: true },
  { id: "u-020", nombre: "Valeria Demo — Jefe Oficina Técnica", usuario: "jefe1", rol: "jefe_obra", hash: CLAVE_DEMO, activo: true },
  { id: "u-021", nombre: "Elena Demo — Jefe de Producción", usuario: "jefe2", rol: "jefe_obra", hash: CLAVE_DEMO, activo: true },
  { id: "u-022", nombre: "Nicolás Demo — Jefe de Proyectos TI", usuario: "jefe3", rol: "jefe_obra", hash: CLAVE_DEMO, activo: true },
  { id: "u-sup1", nombre: "Walter Demo — Supervisor OT (Civil)", usuario: "sup1", rol: "supervisor_frente", frente: "civil", expedienteId: "exp-001", hash: CLAVE_DEMO, activo: true },
  { id: "u-sup2", nombre: "Julia Demo — Supervisor Electromecánico", usuario: "sup2", rol: "supervisor_frente", frente: "electromecanico", expedienteId: "exp-001", hash: CLAVE_DEMO, activo: true },
  { id: "u-ger", nombre: "Alberto Demo — Gerente General", usuario: "gerencia", rol: "gerencia", hash: CLAVE_DEMO, activo: true },
  { id: "u-cli", nombre: "Supervisor del Cliente (demo)", usuario: "cliente", rol: "cliente", hash: CLAVE_DEMO, activo: true },
];
j("usuarios", usuarios);

/* ================= estructura base del caso real anonimizado ================= */
type GrupoDef = { codigo: string; nombre: string; peso: number; frente: string; tareas: [string, string, string, number, number][] };
const ESTRUCTURA: GrupoDef[] = [
  { codigo: "1", nombre: "Obras civiles", peso: 0.2238, frente: "civil", tareas: [
    ["1.1", "Excavación para zapatas (manual)", "und", 8, 0.0537],
    ["1.2", "Habilitación de acero de refuerzo y pernos de anclaje", "und", 8, 0.3238],
    ["1.3", "Encofrado y desencofrado", "und", 8, 0.0531],
    ["1.4", "Aplicación de concreto premezclado", "und", 8, 0.5693],
  ]},
  { codigo: "2", nombre: "Estructuras metálicas", peso: 0.2689, frente: "civil", tareas: [
    ["2.1", "Montaje y desmontaje de andamios (3 cuerpos)", "glb", 1, 0.3442],
    ["2.2", "Columnas metálicas", "glb", 1, 0.0728],
    ["2.3", "Vigas metálicas", "glb", 1, 0.0259],
    ["2.4", "Correas metálicas superiores", "glb", 1, 0.0142],
    ["2.5", "Canaletas y bajantes pluviales", "glb", 1, 0.0615],
    ["2.6", "Cobertura TR-4", "glb", 1, 0.4814],
  ]},
  { codigo: "3", nombre: "Sistema de puesta a tierra", peso: 0.2445, frente: "electromecanico", tareas: [
    ["3.1", "Excavación para pozos de puesta a tierra (incluye relleno)", "und", 6, 0.1594],
    ["3.2", "Instalación de pozo de puesta a tierra", "und", 6, 0.4273],
    ["3.3", "Instalación de malla a tierra 4/0 AWG", "glb", 1, 0.1586],
    ["3.4", "Punto de aterramiento en 2/0 AWG", "glb", 1, 0.0741],
    ["3.5", "Medición de resistencia de puesta a tierra", "glb", 1, 0.0449],
    ["3.6", "Medición de continuidad estructural", "glb", 1, 0.0252],
    ["3.7", "Medición de tensión de toque y paso", "glb", 1, 0.1106],
  ]},
  { codigo: "4", nombre: "Sistema de protección atmosférica", peso: 0.2103, frente: "electromecanico", tareas: [
    ["4.1", "Instalación de captor Thompson 1/2\" x 24\" (con extensión)", "und", 6, 0.4341],
    ["4.2", "Bajante de pararrayo (Cu desnudo 70 mm²)", "glb", 1, 0.5659],
  ]},
  { codigo: "5", nombre: "Señalética", peso: 0.0451, frente: "electromecanico", tareas: [
    ["5.1", "Mapa de cobertura de protección atmosférica (1.2 x 0.80 m)", "und", 1, 0.7657],
    ["5.2", "Señalética de límite de protección atmosférica (0.40 x 0.70 m)", "und", 2, 0.1806],
    ["5.3", "Señalética de área protegida en alerta roja (refugio)", "und", 2, 0.0536],
  ]},
  { codigo: "6", nombre: "Orden y limpieza", peso: 0.0074, frente: "civil", tareas: [
    ["6.1", "Orden y limpieza", "glb", 1, 1.0],
  ]},
];
const CD = 39102.45;
const CRONOGRAMA_DEMO: Record<string, readonly [number, number]> = {
  "1.1": [1, 4], "1.2": [2, 6], "1.3": [4, 8], "1.4": [6, 10],
  "2.1": [9, 20], "2.2": [9, 13], "2.3": [11, 15], "2.4": [13, 17], "2.5": [16, 20], "2.6": [17, 21],
  "3.1": [1, 6], "3.2": [4, 10], "3.3": [8, 13], "3.4": [12, 15], "3.5": [15, 17], "3.6": [17, 18], "3.7": [18, 19],
  "4.1": [12, 18], "4.2": [14, 20],
  "5.1": [20, 23], "5.2": [21, 24], "5.3": [21, 24],
  "6.1": [23, 25],
};

function construirLineaBase(expId: string, version: number, congelada: string | null, fechaInicio: string): object {
  const pref = expId === "exp-001" ? "" : "e3-";
  const grupos = ESTRUCTURA.map((g) => ({
    id: `${pref}g-${g.codigo}`, codigo: g.codigo, nombre: g.nombre, peso: g.peso, frente: g.frente,
  }));
  const partidas: object[] = [];
  for (const g of ESTRUCTURA) {
    const cdGrupo = r2(CD * g.peso);
    for (const [codigo, nombre, unidad, metrado, pesoEnGrupo] of g.tareas) {
      const ventana = expId === "exp-001" ? CRONOGRAMA_DEMO[codigo] : undefined;
      partidas.push({
        id: `${pref}w-${g.codigo}.${codigo.split(".")[1]}`, grupoId: `${pref}g-${g.codigo}`,
        codigo, descripcion: nombre, unidad, metrado, precioUnit: r2(cdGrupo * pesoEnGrupo / metrado),
        peso: pesoEnGrupo, precioRef: r2(cdGrupo * pesoEnGrupo),
        ...(ventana ? { diaInicio: ventana[0], diaFin: ventana[1] } : {}),
      });
    }
  }
  const unidades = [2, 3, 4, 6, 5, 4, 3, 3, 5, 2, 2, 2, 1, 3, 2, 2, 1, 1, 2, 3, 3, 1, 1, 4, 2];
  const total = unidades.reduce((a, b) => a + b, 0);
  let acum = 0;
  const programado = unidades.map((u, i) => {
    acum += u / total;
    return { id: `${expId}-c-${String(i + 1).padStart(2, "0")}`, dia: i + 1, fecha: sumarDias(fechaInicio, i), programadoDia: r4(u / total), programadoAcum: r4(acum) };
  });
  return {
    id: `lb-${expId}-${version}`, expedienteId: expId, version, vigente: true, congeladaEn: congelada,
    costoDirecto: CD, gastosGeneralesPct: 15, utilidadPct: 10,
    grupos, partidas, programado,
    creadoPor: "u-lider1", creadoEn: congelada ?? T(-30, "10:00"),
    actualizadoPor: "u-lider1", actualizadoEn: congelada ?? T(-30, "10:00"),
    versionLocal: 1, syncEstado: "synced",
  };
}

function construirComponentes(expId: string): object[] {
  const pref = expId === "exp-001" ? "" : "e3-";
  return [
    { id: `${expId}-co1`, expedienteId: expId, nombre: "Obras civiles y zapatas", partidaIds: [`${pref}w-1.1`, `${pref}w-1.2`, `${pref}w-1.3`, `${pref}w-1.4`] },
    { id: `${expId}-co2`, expedienteId: expId, nombre: "Estructuras metálicas y cobertura", partidaIds: [`${pref}w-2.1`, `${pref}w-2.2`, `${pref}w-2.3`, `${pref}w-2.4`, `${pref}w-2.5`, `${pref}w-2.6`] },
    { id: `${expId}-co3`, expedienteId: expId, nombre: "Malla de puesta a tierra", partidaIds: [`${pref}w-3.1`, `${pref}w-3.2`, `${pref}w-3.3`, `${pref}w-3.4`] },
    { id: `${expId}-co4`, expedienteId: expId, nombre: "Mediciones y protocolos", partidaIds: [`${pref}w-3.5`, `${pref}w-3.6`, `${pref}w-3.7`] },
    { id: `${expId}-co5`, expedienteId: expId, nombre: "Sistema de captación (protección atmosférica)", partidaIds: [`${pref}w-4.1`, `${pref}w-4.2`] },
    { id: `${expId}-co6`, expedienteId: expId, nombre: "Señalética y refugios", partidaIds: [`${pref}w-5.1`, `${pref}w-5.2`, `${pref}w-5.3`, `${pref}w-6.1`] },
  ];
}

const checklistCompleto = { caracteristicas: true, componentes: true, frentes: true, cuadrillas: true, recursos: true, entregables: true, riesgos: true };
const checklistVacio = { caracteristicas: false, componentes: false, frentes: false, cuadrillas: false, recursos: false, entregables: false, riesgos: false };

/* ================= expedientes (§J) =================
 * Observación 11: calendario relativo a hoy — el día 18 de obra = fecha actual.
 * Observación 4: expedientes con asignación múltiple (jefes + supervisores).
 */
const FECHA_INI = D(-17); // día 1 de obra → el día 18 (borrador de hoy) cae en HOY
const expedientes = [
  {
    id: "exp-001", codigo: "EXP-2026-001",
    nombre: "Sistema de Protección Atmosférica — Oficinas XP",
    estado: "EN_EJECUCION",
    adjudicacion: {
      cliente: "Cliente Minero (demo)", proceso: "LIC-2026-0147", oc: "OC 4400669180",
      fechaAdjudicacion: D(-33), fechaInicioPrevista: FECHA_INI, plazoDias: 25,
      garantiaMeses: 6, ubicacion: "Plataforma XP, Chuquibambilla, Grau, Apurímac",
    },
    liderId: "u-lider1", jefeObraId: "u-020",
    jefesObraIds: ["u-020"],
    supervisoresIds: ["u-sup1", "u-sup2"],
    lineaBaseVigente: 1,
    asignaciones: [{ jefeObraId: "u-020", jefesObraIds: ["u-020"], supervisoresIds: ["u-sup1", "u-sup2"], desde: D(-24), hasta: null, motivo: "Asignación inicial — civil y electromecánica", porUsuarioId: "u-lider1" }],
    detalleObra: {
      completo: true, checklist: checklistCompleto, aceptadaEn: T(-19, "09:30"),
      descripcion: "Suministro e instalación del sistema de protección atmosférica y puesta a tierra de las oficinas XP, incluyendo obras civiles, estructuras metálicas, mediciones y señalética.",
      ubicacionTexto: "Plataforma XP, campamento minero, Chuquibambilla (Grau, Apurímac)",
      coordenadas: { lat: null, lng: null }, altitudMsnm: 4100,
      climaEsperado: "Tormentas eléctricas vespertinas frecuentes; lluvias intermitentes.",
      restriccionesAcceso: "Acceso coordinado con control de mina; permisos de trabajo en altura.",
      horariosTurnos: "Turno día 07:30–17:00; régimen 14x7.",
      rosterTrabajo: "Cuadrilla civil y montaje (7) + cuadrilla electromecánica (7).",
      requisitosSeguridad: "Charla de 5 minutos diaria; arnés de cuerpo entero en altura; anunciador de tormenta.",
      riesgos: [
        { id: "r1", descripcion: "Tormentas eléctricas en trabajo en altura", contingencia: "Desalojo a refugio según anunciador; paralización y registro de horas." },
        { id: "r2", descripcion: "Retraso en permisos de acceso del cliente", contingencia: "Coordinación previa con supervisión del cliente; registro de horas no productivas." },
      ],
    },
    entregables: [
      ["e1", "Planos as-built eléctricos", "pendiente"], ["e2", "Planos as-built civiles", "pendiente"],
      ["e3", "Protocolo de medición de continuidad", "en_revision"], ["e4", "Protocolo de tensión de toque y paso", "pendiente"],
      ["e5", "Protocolo de resistencia de puesta a tierra", "en_revision"], ["e6", "Señalética y plano de cobertura", "pendiente"],
      ["e7", "Informe final detallado", "pendiente"], ["e8", "Informe de liberación de área", "pendiente"],
    ].map(([id, nombre, estado]) => ({ id, nombre, estado })),
    creadoPor: "u-lider1", creadoEn: T(-30, "10:00"),
    actualizadoPor: "u-lider1", actualizadoEn: T(-19, "09:30"),
    versionLocal: 1, syncEstado: "synced",
  },
  {
    id: "exp-002", codigo: "EXP-2026-002",
    nombre: "Mantenimiento de tableros eléctricos — Taller Chuquibambilla",
    estado: "LISTO_PARA_ASIGNAR",
    adjudicacion: {
      cliente: "Cliente Minero (demo)", proceso: "LIC-2026-0162", oc: "OC 4400669455",
      fechaAdjudicacion: D(-15), fechaInicioPrevista: D(7), plazoDias: 10,
      garantiaMeses: 6, ubicacion: "Taller central, Chuquibambilla, Grau, Apurímac",
    },
    liderId: "u-lider1", jefeObraId: null,
    jefesObraIds: [],
    supervisoresIds: [],
    lineaBaseVigente: 1,
    asignaciones: [],
    detalleObra: { completo: false, checklist: checklistVacio, aceptadaEn: null },
    entregables: [
      { id: "e1", nombre: "Informe de termografía", estado: "pendiente" },
      { id: "e2", nombre: "Protocolo de pruebas", estado: "pendiente" },
    ],
    creadoPor: "u-lider1", creadoEn: T(-10, "11:00"),
    actualizadoPor: "u-lider1", actualizadoEn: T(-10, "12:20"),
    versionLocal: 1, syncEstado: "synced",
  },
  {
    id: "exp-003", codigo: "EXP-2026-003",
    nombre: "Puesta a tierra de subestación auxiliar SE-2",
    estado: "EN_EJECUCION",
    adjudicacion: {
      cliente: "Cliente Minero (demo)", proceso: "LIC-2026-0151", oc: "OC 4400669312",
      fechaAdjudicacion: D(-25), fechaInicioPrevista: FECHA_INI, plazoDias: 25,
      garantiaMeses: 6, ubicacion: "Subestación SE-2, Apurímac",
    },
    liderId: "u-lider2", jefeObraId: "u-021",
    jefesObraIds: ["u-021"],
    supervisoresIds: [],
    lineaBaseVigente: 2,
    asignaciones: [{ jefeObraId: "u-021", jefesObraIds: ["u-021"], supervisoresIds: [], desde: D(-23), hasta: null, motivo: "Asignación inicial", porUsuarioId: "u-lider2" }],
    detalleObra: {
      completo: true, checklist: checklistCompleto, aceptadaEn: T(-20, "08:00"),
      descripcion: "Sistema de puesta a tierra de la subestación auxiliar SE-2 con pozos, malla 4/0 AWG y mediciones.",
      ubicacionTexto: "Subestación SE-2", coordenadas: { lat: null, lng: null }, altitudMsnm: 3900,
      climaEsperado: "Vientos y lluvias", restriccionesAcceso: "Trabajo energizado cercano: permisos especiales",
      horariosTurnos: "Turno día 07:30–17:00", rosterTrabajo: "Cuadrilla electromecánica (7)",
      requisitosSeguridad: "Charla diaria; distancias de seguridad",
      riesgos: [{ id: "r1", descripcion: "Cercanía a instalaciones energizadas", contingencia: "Bloqueo y etiquetado; vigía permanente" }],
    },
    entregables: [
      { id: "e1", nombre: "Protocolo de resistencia de puesta a tierra", estado: "pendiente" },
      { id: "e2", nombre: "Planos as-built", estado: "pendiente" },
      { id: "e3", nombre: "Informe final", estado: "pendiente" },
    ],
    creadoPor: "u-lider2", creadoEn: T(-24, "09:00"),
    actualizadoPor: "u-lider2", actualizadoEn: T(-20, "08:00"),
    versionLocal: 1, syncEstado: "synced",
  },
];
j("expedientes", expedientes);

/*
 * Líneas base. Observación 2 (demostración): exp-003 tiene UNA REVISIÓN v2
 * vigente (metrado de pozos 6 → 7 por SC aprobada) y su v1 queda histórica —
 * al alternar versiones en la Curva S el avance real se conserva (los metrados
 * de los reportes se re-mapean por código de partida).
 */
const lb3v1 = construirLineaBase("exp-003", 1, T(-23, "08:00"), FECHA_INI) as any;
lb3v1.vigente = false;
const cdGrupo3v1 = r2((lb3v1.partidas as any[]).filter((p) => p.grupoId === "e3-g-3").reduce((s, p) => s + p.precioRef, 0));
const lb3v2Partidas = (lb3v1.partidas as any[]).map((p) => {
  if (p.id !== "e3-w-3.1") return p;
  const precioUnit = r2(p.precioRef / p.metrado);
  return { ...p, metrado: 7, precioUnit, precioRef: r2(precioUnit * 7) };
});
const cdGrupo3v2 = r2(lb3v2Partidas.filter((p) => p.grupoId === "e3-g-3").reduce((s, p) => s + p.precioRef, 0));
const cdTotal3v2 = r2(lb3v2Partidas.reduce((s, p) => s + p.precioRef, 0));
const lb3v2 = {
  ...lb3v1,
  id: "lb-exp-003-2", version: 2, vigente: true,
  congeladaEn: T(-5, "11:00"),
  motivoRevision: "Zanja adicional por colado de material en pozo P.T. N.º 5 — metrado de pozos de puesta a tierra 6 → 7 und (SC aprobada).",
  partidas: lb3v2Partidas.map((p) => ({ ...p, peso: r4((p.precioRef || 1) / (cdGrupo3v2 || 1)) })),
  grupos: (lb3v1.grupos as any[]).map((g) => ({
    ...g,
    peso: g.id === "e3-g-3" ? r4(cdGrupo3v2 / cdTotal3v2) : r4(((lb3v1.partidas as any[]).filter((p) => p.grupoId === g.id).reduce((s, p) => s + p.precioRef, 0)) / cdTotal3v2),
  })),
  costoDirecto: cdTotal3v2,
  creadoEn: T(-5, "11:00"), actualizadoEn: T(-5, "11:00"),
};
j("lineasBase", [
  construirLineaBase("exp-001", 1, T(-24, "08:00"), FECHA_INI),
  construirLineaBase("exp-002", 1, null, D(7)),
  lb3v1,
  lb3v2,
]);
j("componentes", [
  ...construirComponentes("exp-001"),
  ...construirComponentes("exp-003"),
]);

/* ================= cuadrillas y personal ================= */
const tarifas: Record<string, number> = {
  "Ayudante": 3.2, "Oficial civil": 3.8, "Oficial montajista": 3.9, "Oficial electricista": 3.9,
  "Operario civil": 4.8, "Operario andamiero": 4.8, "Operario electricista": 5.0, "Operario soldador": 5.2,
};
const personalDef = [
  ["t-001", "Personal demo 01", "Operario civil"],
  ["t-002", "Personal demo 02", "Oficial civil"],
  ["t-003", "Personal demo 03", "Oficial civil"],
  ["t-004", "Personal demo 04", "Ayudante"],
  ["t-005", "Personal demo 05", "Ayudante"],
  ["t-006", "Personal demo 06", "Operario andamiero"],
  ["t-007", "Personal demo 07", "Oficial montajista"],
  ["t-008", "Personal demo 08", "Operario electricista"],
  ["t-009", "Personal demo 09", "Oficial electricista"],
  ["t-010", "Personal demo 10", "Operario soldador"],
  ["t-011", "Personal demo 11", "Ayudante"],
  ["t-012", "Personal demo 12", "Oficial montajista"],
  ["t-013", "Personal demo 13", "Operario andamiero"],
  ["t-014", "Personal demo 14", "Ayudante"],
];
const cuadrillaDe: Record<string, string> = {
  "t-001": "c-civil-1", "t-002": "c-civil-1", "t-003": "c-civil-1", "t-004": "c-civil-1",
  "t-005": "c-civil-1", "t-006": "c-civil-1", "t-007": "c-civil-1",
  "t-008": "c-eme-1", "t-009": "c-eme-1", "t-010": "c-eme-1", "t-011": "c-eme-1",
  "t-012": "c-eme-1", "t-013": "c-eme-1", "t-014": "c-eme-1",
};
j("personal", personalDef.map(([id, nombre, categoria]) => ({ id, nombre, categoria, cuadrilla: cuadrillaDe[id] ?? "", activo: true, tarifaHH: tarifas[categoria] ?? 4.0 })));

const cuadrillas = [
  { id: "c-civil-1", nombre: "Cuadrilla Civil y Montaje", frente: "civil", supervisorId: "u-sup1", expedienteId: "exp-001" },
  { id: "c-eme-1", nombre: "Cuadrilla Electromecánica", frente: "electromecanico", supervisorId: "u-sup2", expedienteId: "exp-001" },
  { id: "c-eme-3", nombre: "Cuadrilla Electromecánica SE-2", frente: "electromecanico", supervisorId: "u-021", expedienteId: "exp-003" },
];
j("cuadrillas", cuadrillas);

const personalPorCuadrilla: Record<string, string[]> = {
  "c-civil-1": ["t-001", "t-002", "t-003", "t-004", "t-005", "t-006", "t-007"],
  "c-eme-1": ["t-008", "t-009", "t-010", "t-011", "t-012", "t-013", "t-014"],
  "c-eme-3": ["t-008", "t-009", "t-010", "t-011", "t-012", "t-013", "t-014"],
};

/* ================= recursos ================= */
const recursos = [
  ...[
    ["m-001", "Concreto premezclado", "m3", 148.5], ["m-002", "Cemento HS", "bls", 34.0],
    ["m-003", "Fierro corrugado 5/8\"", "und", 28.5], ["m-004", "Fierro corrugado 3/8\"", "und", 14.2],
    ["m-005", "Alambre n.º 8", "kg", 6.8], ["m-006", "Alambre n.º 16", "kg", 5.9],
    ["m-007", "Conductor de cobre desnudo 120 mm²", "m", 42.3], ["m-008", "Conductor de cobre desnudo 4/0 AWG", "m", 28.4],
    ["m-009", "Conductor de cobre desnudo 2/0 AWG", "m", 19.8], ["m-010", "Conector Burndy 4/0–4/0", "und", 18.6],
    ["m-011", "Varilla de cobre 3/4\" x 2.4 m", "und", 95.0], ["m-012", "Bentonita", "bls", 12.5],
    ["m-013", "Cemento conductivo", "bls", 28.0], ["m-014", "Caja de registro de PVC", "und", 8.9],
    ["m-015", "Captor aéreo Thompson", "und", 165.0], ["m-016", "Pernos J de anclaje 5/8\"", "und", 3.4],
    ["m-017", "Calaminón TR4", "und", 58.0], ["m-018", "Pintura base zincromato", "gln", 24.5],
    ["m-019", "Sikagrout 212", "und", 32.0], ["m-020", "Letreros de aluminio", "und", 85.0],
  ].map(([id, nombre, unidad, precio]) => ({ id, tipo: "material", nombre, unidad, precio })),
  ...[
    ["e-001", "Camión grúa (incl. operador y rigger)", "HE", 85.0], ["e-002", "Compresora", "HE", 25.0],
    ["e-003", "Computadora portátil", "HE", 5.0], ["e-004", "Escalera extensible", "HE", 3.0],
    ["e-005", "Máquina de soldar", "HE", 12.0], ["e-006", "Pistola de calor", "HE", 4.0],
    ["e-007", "Prensaterminales Burndy", "HE", 6.0], ["e-008", "Prensaterminales hidráulico", "HE", 8.0],
    ["e-009", "Retroexcavadora (incl. operador y vigía)", "HE", 95.0], ["e-010", "Rotomartillo", "HE", 6.0],
    ["e-011", "Taladro inalámbrico", "HE", 2.5], ["e-012", "Telurómetro", "HE", 15.0],
    ["e-013", "Vibradora de concreto", "HE", 18.0], ["e-014", "Vibroapisonador", "HE", 20.0],
    ["e-015", "Camión (incl. operador)", "HE", 60.0], ["e-016", "Mezcladora tipo trompo eléctrica", "HE", 15.0],
    ["e-017", "Eslingas", "HE", 2.0], ["e-018", "Arnés de cuerpo entero", "HE", 2.5],
  ].map(([id, nombre, unidad, precio]) => ({ id, tipo: "equipo", nombre, unidad, precio })),
  { id: "s-001", tipo: "subcontrata", nombre: "Alquiler de andamio (cuerpo/día)", unidad: "cuerpo/día", precio: 8.0 },
];
j("recursos", recursos);

/* ================= reportes de EXP-001 (10 días validados + devuelto + borrador) ================= */
const P_CIVIL = 0.5001;
const P_EME = 0.4999;
// avance real por debajo del programado (curva S con atraso)
const realDia = [0.045, 0.035, 0.04, 0.042, 0.038, 0.04, 0.042, 0.038, 0.045, 0.035];

function recursosDelDia(d: number, frente: string) {
  const materiales: { recursoId: string; cantidad: number }[] = [];
  const equipos: { recursoId: string; horas: number }[] = [];
  if (frente === "civil") {
    if (d <= 2) materiales.push({ recursoId: "m-006", cantidad: 12 });
    if (d >= 2 && d <= 4) materiales.push({ recursoId: "m-003", cantidad: 8 }, { recursoId: "m-016", cantidad: 16 });
    if (d === 4) materiales.push({ recursoId: "m-001", cantidad: 3 });
    if (d >= 5) materiales.push({ recursoId: "m-017", cantidad: 8 });
    if (d === 3 || d === 7) equipos.push({ recursoId: "e-001", horas: 6 });
    if (d <= 4) equipos.push({ recursoId: "e-009", horas: 4 }, { recursoId: "e-013", horas: 4 });
    equipos.push({ recursoId: "s-001", horas: 6 }, { recursoId: "e-005", horas: 6 });
  } else {
    if (d >= 1 && d <= 6) materiales.push({ recursoId: "m-012", cantidad: 6 }, { recursoId: "m-013", cantidad: 4 });
    if (d >= 4) materiales.push({ recursoId: "m-011", cantidad: 2 }, { recursoId: "m-008", cantidad: 40 });
    if (d >= 3 && d <= 8) equipos.push({ recursoId: "e-009", horas: 4 }, { recursoId: "e-014", horas: 4 });
    equipos.push({ recursoId: "e-008", horas: 5 }, { recursoId: "e-004", horas: 6 });
  }
  return { materiales, equipos };
}
function paralizacionDelDia(d: number) {
  if (d === 4) return [{ inicio: "15:00", fin: "18:00", motivo: "tormenta_electrica", nota: "Anunciador de tormenta activado; desalojo a refugio", horas: 3 }];
  if (d === 7) return [{ inicio: "08:00", fin: "09:00", motivo: "lluvia", nota: "", horas: 1 }];
  return [];
}

function tareasDe(pref: string, frente: string) {
  return ESTRUCTURA.filter((g) => g.frente === frente).flatMap((g) =>
    g.tareas.map(([codigo, , , metrado]) => ({ id: `${pref}w-${g.codigo}.${codigo.split(".")[1]}`, metrado }))
  );
}

const reportes: object[] = [];
const tareos: object[] = [];
let blobN = 0;

function generarDia(expId: string, pref: string, cuadrillasExp: { frente: string; id: string }[], d: number, rd: number, estado: string, autorPorFrente: Record<string, string>) {
  const fecha = sumarDias(FECHA_INI, d - 1);
  const par = paralizacionDelDia(d);
  const hnpDia = par.length && par[0].motivo === "tormenta_electrica" ? 3 : 0;
  for (const c of cuadrillasExp) {
    const frente = c.frente as string;
    const esCivil = frente === "civil";
    const pesoF = esCivil ? P_CIVIL : P_EME;
    const supId = autorPorFrente[frente];
    const tareoId = `tr-${expId}-${fecha}-${c.id}`;
    const registros: object[] = [];
    for (const pid of personalPorCuadrilla[c.id]) {
      registros.push({ personalId: pid, estado: "presente", entrada: "07:30", salida: hnpDia ? "18:30" : "17:00", horasNormales: 8, horasExtra: hnpDia ? 0 : 1.5, horasNoProductivas: hnpDia, frenteId: frente, partidaId: "" });
    }
    if (estado !== "borrador" || d % 2 === 0) {
      tareos.push({
        id: tareoId, expedienteId: expId, fecha, cuadrillaId: c.id, turno: "dia",
        registros, estado: estado === "enviado" ? "enviado" : estado,
        telemetria: { enviadoEn: `${fecha}T17:05:00-05:00`, validadoEn: estado === "validado" ? `${sumarDias(fecha, 1)}T09:00:00-05:00` : undefined },
        autorId: supId, creadoPor: supId, creadoEn: `${fecha}T07:40:00-05:00`,
        actualizadoPor: supId, actualizadoEn: `${fecha}T17:05:00-05:00`, versionLocal: 1, syncEstado: "synced",
      });
    }
    const personalReporte = (registros as { personalId: string; estado: string; horasNormales: number; horasExtra: number }[])
      .filter((r) => r.estado === "presente" || r.estado === "reasignado")
      .map((r) => ({ personalId: r.personalId, horas: r.horasNormales + r.horasExtra, rolEnObra: "" }));
    const rec = recursosDelDia(d, frente);
    const avances = tareasDe(pref, frente).map((t) => ({ partidaId: t.id, metradoDia: r4(rd * t.metrado), observacion: "" }));
    const evidencias: object[] = [];
    if (d <= 2 && expId === "exp-001") {
      for (const a of avances.slice(0, 2)) {
        blobN++;
        evidencias.push({ id: `ev-${blobN}`, partidaId: (a as { partidaId: string }).partidaId, archivoId: `blob-${blobN}`, tomadaEn: `${fecha}T10:14:00-05:00`, gps: { lat: null, lng: null }, pie: `${esCivil ? "Frente civil" : "Frente electromecánico"} — evidencia del día ${d}` });
      }
    }
    const clima = par.length && par[0].motivo === "tormenta_electrica"
      ? { condicion: "tormenta", nota: "Tormenta eléctrica desde las 15:00" }
      : par.length ? { condicion: "lluvia", nota: "Lluvia intermitente" }
      : { condicion: "despejado", nota: "" };
    const acumFrente = r4(realDia.slice(0, d).reduce((s, x) => s + x, 0) * pesoF);
    reportes.push({
      id: `rd-${expId}-${String(d).padStart(2, "0")}-${frente.slice(0, 4)}`,
      expedienteId: expId, numero: d, fecha, frente,
      estado: estado === "devuelto" ? "devuelto" : estado,
      clima, paralizaciones: par, avances, personal: personalReporte, recursos: rec, evidencias,
      seguridad: { charla5min: true, incidentes: 0, observaciones: par.length && par[0].motivo === "tormenta_electrica" ? "Desalojo a refugio por alerta roja de tormenta" : "" },
      avanceDia: r4(rd * pesoF), avanceAcumulado: acumFrente,
      autorId: supId,
      validadoPorId: estado === "validado" ? (expId === "exp-001" ? "u-lider1" : "u-lider2") : undefined,
      observaciones: estado === "devuelto" ? "Falta registrar al personal del turno de apoyo; completa el tareo antes de reenviar." : undefined,
      telemetria: {
        inicioEdicion: `${fecha}T07:12:00-05:00`, finEdicion: `${fecha}T17:50:00-05:00`,
        segundosEdicion: 480 + d * 9,
        enviadoEn: estado === "borrador" ? undefined : `${fecha}T18:05:00-05:00`,
        dentroDeJornada: estado !== "borrador" && estado !== "devuelto",
        validadoEn: estado === "validado" ? `${sumarDias(fecha, 1)}T09:00:00-05:00` : undefined,
      },
      conformidadCliente: { estado: "pendiente", por: null, en: null, comentario: "" },
      creadoPor: supId, creadoEn: `${fecha}T07:12:00-05:00`,
      actualizadoPor: estado === "validado" ? "u-lider1" : supId,
      actualizadoEn: estado === "validado" ? `${sumarDias(fecha, 1)}T09:00:00-05:00` : `${fecha}T18:05:00-05:00`,
      versionLocal: 1, syncEstado: "synced",
    });
  }
}

const CUADRILLAS_EXP1 = [{ frente: "civil", id: "c-civil-1" }, { frente: "electromecanico", id: "c-eme-1" }];
const CUADRILLAS_EXP3 = [{ frente: "electromecanico", id: "c-eme-3" }];
const AUTORES_EXP1 = { civil: "u-sup1", electromecanico: "u-sup2" };
const AUTORES_EXP3 = { civil: "u-021", electromecanico: "u-021" };

for (let d = 1; d <= 10; d++) generarDia("exp-001", "", CUADRILLAS_EXP1, d, realDia[d - 1], "validado", AUTORES_EXP1);
generarDia("exp-001", "", CUADRILLAS_EXP1, 11, 0.04, "devuelto", AUTORES_EXP1);
for (let d = 1; d <= 2; d++) generarDia("exp-003", "e3-", CUADRILLAS_EXP3, d, 0.03, "validado", AUTORES_EXP3);
j("reportes", reportes);
j("tareo", tareos);

/* ================= solicitud de cambio pendiente ================= */
j("solicitudesCambio", [
  {
    id: "sc-001", expedienteId: "exp-001", partidaId: "w-1.4", metradoPropuesto: 9,
    motivo: "En campo se identificó una zapata adicional (Z5) no prevista en el plan; se requiere ampliar el metrado de concreto de 8 a 9 und.",
    estado: "pendiente", porUsuarioId: "u-020", resueltaPorId: null,
    fecha: T(-8, "16:40"),
  },
]);

/* ================= valorización (exp-001) ================= */
const lb1 = construirLineaBase("exp-001", 1, null, FECHA_INI) as { partidas: { id: string; precioRef: number }[] };
const avanceValidado = r4(realDia.reduce((a, b) => a + b, 0)); // 0.40
j("valorizaciones", [{
  id: "v-exp-001-03", expedienteId: "exp-001", periodo: HOY_ISO.slice(0, 7), estado: "borrador",
  lineas: lb1.partidas.map((p) => ({ partidaId: p.id, avanceAcum: avanceValidado, montoAcum: r2(avanceValidado * p.precioRef) })),
  conformidadCliente: { fecha: null, por: null }, presentadaEn: null,
  creadoPor: "u-lider1", creadoEn: T(0, "08:00"),
  actualizadoPor: "u-lider1", actualizadoEn: T(0, "08:00"), versionLocal: 1, syncEstado: "synced",
}]);

/* ================= bitácora ================= */
j("bitacora", [
  { id: "a-1", fecha: T(-30, "10:00"), usuarioId: "u-lider1", rol: "lider_proyecto", entidad: "expedientes", entidadId: "exp-001", accion: "crear", detalle: "Expediente EXP-2026-001 creado con plan económico y programación" },
  { id: "a-2", fecha: T(-24, "08:00"), usuarioId: "u-lider1", rol: "lider_proyecto", entidad: "expedientes", entidadId: "exp-001", accion: "asignar", detalle: "Asignado equipo: Jefe de Obra Valeria Demo y supervisores de frentes civil y electromecánico — Línea Base v1 congelada" },
  { id: "a-3", fecha: T(-19, "09:30"), usuarioId: "u-020", rol: "jefe_obra", entidad: "expedientes", entidadId: "exp-001", accion: "aprobar", detalle: "Detalle de la obra completado — expediente pasa a EN_EJECUCION" },
  { id: "a-4", fecha: T(-16, "09:00"), usuarioId: "u-lider1", rol: "lider_proyecto", entidad: "reportes", entidadId: "rd-exp-001-01-civi", accion: "validar", detalle: "Reporte día 1 (civil) validado — Curva S recalculada" },
  { id: "a-5", fecha: T(-6, "09:10"), usuarioId: "u-lider1", rol: "lider_proyecto", entidad: "reportes", entidadId: "rd-exp-001-11-civi", accion: "rechazar", detalle: "Reporte día 11 (civil) devuelto con observaciones: falta personal del turno de apoyo" },
  { id: "a-6", fecha: T(-8, "16:40"), usuarioId: "u-020", rol: "jefe_obra", entidad: "solicitudesCambio", entidadId: "sc-001", accion: "crear", detalle: "Solicitud de cambio: metrado de concreto 8 → 9 und (zapata adicional Z5)" },
  { id: "a-7", fecha: T(0, "07:05"), usuarioId: "u-020", rol: "jefe_obra", entidad: "sesion", entidadId: "u-020", accion: "login", detalle: "Inicio de sesión (dispositivo de campo)" },
  { id: "a-8", fecha: T(-10, "12:20"), usuarioId: "u-lider1", rol: "lider_proyecto", entidad: "expedientes", entidadId: "exp-002", accion: "crear", detalle: "Expediente EXP-2026-002 creado — pendiente de asignar Jefe de Obra" },
  { id: "a-9", fecha: T(-5, "11:05"), usuarioId: "u-lider2", rol: "lider_proyecto", entidad: "lineasBase", entidadId: "lb-exp-003-2", accion: "aprobar", detalle: "Línea base v2 de EXP-2026-003 emitida por SC aprobada (pozos P.T. 6 → 7 und) — el avance real ya registrado se conserva" },
]);

/* ================= config ================= */
j("config", {
  jornadaNormalHoras: 8,
  horaLimiteEnvio: "18:30",
  umbralParalizacionHoras: 8,
  umbralAtrasoPp: 5,
  regimenTurnos: "14x7",
  fechaSimulada: HOY_ISO,
  diasProyeccion: 5,
  motivosParalizacion: ["tormenta_electrica", "lluvia", "coordinacion_cliente", "falta_permiso", "otros"],
  altaContraste: false,
  modoOscuro: false,
  susRespuestas: null,
  likertRespuestas: null,
});

/* ================= verificación ================= */
const acumReal = realDia.reduce((a, b) => a + b, 0);
const prog10 = 37 / 67;
console.log("Usuarios:", usuarios.length, "| Expedientes:", expedientes.length, "| Reportes:", reportes.length, "| Tareos:", tareos.length);
console.log("Real acumulado día 10 =", acumReal.toFixed(4), "vs programado", prog10.toFixed(4), "→ atraso");
console.log("Σ pesos grupos =", ESTRUCTURA.reduce((s, g) => s + g.peso, 0).toFixed(4));
console.log("Hash demo123 =", CLAVE_DEMO.slice(0, 16) + "…");
