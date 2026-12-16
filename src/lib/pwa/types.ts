/*
 * Tipos del dominio — LCE Obras.
 * Basado en el documento maestro + prompt adicional (expedientes, roles, línea base).
 */

export type SyncEstado = "pending" | "synced" | "conflict";
export type EstadoReporte = "borrador" | "enviado" | "devuelto" | "validado" | "rectificado";
export type EstadoTareo = "borrador" | "enviado" | "validado" | "devuelto";
export type Frente = "civil" | "electromecanico";

export type Rol =
  | "administrador"
  | "lider_proyecto"
  | "jefe_obra"
  | "supervisor_frente"
  | "gerencia"
  | "cliente";

export const ETIQUETA_ROL: Record<Rol, string> = {
  administrador: "Administrador",
  lider_proyecto: "Líder de Proyecto",
  jefe_obra: "Jefe de Obra",
  supervisor_frente: "Supervisor de frente",
  gerencia: "Gerencia",
  cliente: "Cliente",
};

export type ExpedienteEstado =
  | "BORRADOR"
  | "LISTO_PARA_ASIGNAR"
  | "ASIGNADO"
  | "EN_EJECUCION"
  | "PARALIZADO"
  | "POR_CIERRE"
  | "CERRADO";

export const ETIQUETA_ESTADO_EXP: Record<ExpedienteEstado, { simbolo: string; texto: string }> = {
  BORRADOR: { simbolo: "○", texto: "Borrador" },
  LISTO_PARA_ASIGNAR: { simbolo: "◐", texto: "Listo para asignar" },
  ASIGNADO: { simbolo: "●", texto: "Asignado" },
  EN_EJECUCION: { simbolo: "●", texto: "En ejecución" },
  PARALIZADO: { simbolo: "!", texto: "Paralizado" },
  POR_CIERRE: { simbolo: "◐", texto: "Por cierre" },
  CERRADO: { simbolo: "●", texto: "Cerrado" },
};

export interface Auditoria {
  creadoPor?: string;
  creadoEn?: string;
  actualizadoPor?: string;
  actualizadoEn?: string;
  versionLocal?: number;
  syncEstado?: SyncEstado;
}

/* ---------- usuarios y sesión ---------- */

export interface Usuario {
  id: string;
  nombre: string;
  usuario: string; // nombre de inicio de sesión
  hash?: string; // Exclusivo de los perfiles locales de demostración
  original?: boolean;
  versionCuenta?: number;
  rol: Rol;
  frente?: Frente;
  cuadrillaId?: string;
  expedienteId?: string; // para supervisores de frente
  obrasCompartidasIds?: string[]; // acceso explícito de clientes por expediente
  activo: boolean;
  claveProvisional?: boolean; // fuerza cambio de contraseña en el primer ingreso
}

export interface Sesion {
  tokenDemo?: string;
  usuarioId: string;
  iniciadaEn: string; // ISO
  expiraEn: string; // ISO — 12 h (efímera) · 30 días (persistente)
  dispositivoId: string;
  /** true = sobrevive al cierre de la app (kv); false = solo la pestaña actual (sessionStorage) */
  persistente?: boolean;
}

/* ---------- expediente ---------- */

export interface Asignacion {
  jefeObraId: string;
  /** Asignación múltiple (observación 4): varios jefes de obra y supervisores
   *  por especialidad, alcance, duración y relevos del proyecto. */
  jefesObraIds?: string[];
  supervisoresIds?: string[];
  desde: string; // fecha
  hasta: string | null;
  motivo: string;
  porUsuarioId: string;
}

export interface DetalleObra {
  completo?: boolean;
  descripcion?: string;
  ubicacionTexto?: string;
  coordenadas?: { lat: number | null; lng: number | null };
  altitudMsnm?: number | null;
  climaEsperado?: string;
  restriccionesAcceso?: string;
  horariosTurnos?: string;
  rosterTrabajo?: string;
  requisitosSeguridad?: string;
  riesgos?: { id: string; descripcion: string; contingencia: string }[];
  checklist: {
    caracteristicas: boolean;
    componentes: boolean;
    frentes: boolean;
    cuadrillas: boolean;
    recursos: boolean;
    entregables: boolean;
    riesgos: boolean;
  };
  aceptadaEn?: string | null;
}

export interface Entregable {
  id: string;
  nombre: string;
  estado: "pendiente" | "en_revision" | "entregado";
  archivo?: string;
}

export interface Expediente extends Auditoria {
  id: string;
  codigo: string; // EXP-2026-001
  nombre: string;
  estado: ExpedienteEstado;
  adjudicacion: {
    cliente: string;
    proceso: string; // N.º de licitación
    oc: string; // N.º de OC/contrato
    fechaAdjudicacion: string;
    fechaInicioPrevista: string;
    plazoDias: number;
    garantiaMeses: number;
    ubicacion: string;
  };
  liderId: string;
  /** Jefe de obra principal (compatibilidad); el equipo completo vive en jefesObraIds. */
  jefeObraId: string | null;
  /** Observación 4: asignación múltiple del expediente. */
  jefesObraIds?: string[];
  supervisoresIds?: string[];
  lineaBaseVigente: number;
  asignaciones: Asignacion[];
  detalleObra: DetalleObra;
  entregables: Entregable[];
  motivoParalizacion?: string | null;
}

/* ---------- línea base ---------- */

export interface LineaBase extends Auditoria {
  id: string; // lb-<expedienteId>-<version>
  expedienteId: string;
  version: number;
  vigente: boolean;
  congeladaEn: string | null;
  motivoRevision?: string;
  costoDirecto: number;
  gastosGeneralesPct: number; // 15
  utilidadPct: number; // 10
  grupos: { id: string; codigo: string; nombre: string; peso: number; frente: Frente }[];
  partidas: {
    id: string;
    grupoId: string;
    codigo: string;
    descripcion: string;
    unidad: string;
    metrado: number;
    precioUnit: number;
    peso: number; // dentro del grupo
    precioRef: number; // metrado × precioUnit
    diaInicio?: number;
    diaFin?: number;
  }[];
  programado: { id: string; dia: number; fecha: string; programadoDia: number; programadoAcum: number }[];
}

export interface Componente {
  id: string;
  expedienteId: string;
  nombre: string;
  partidaIds: string[];
}

export interface SolicitudCambio {
  id: string;
  expedienteId: string;
  partidaId: string;
  metradoPropuesto: number;
  /** metrado vigente al resolver la solicitud */
  metradoAnterior?: number;
  motivo: string;
  estado: "pendiente" | "aprobada" | "rechazada";
  porUsuarioId: string;
  resueltaPorId: string | null;
  resolucion?: string;
  fecha: string;
}

/* ---------- partidas de trabajo (vista de la línea base vigente) ---------- */

export interface Partida {
  id: string;
  expedienteId: string;
  grupoId: string;
  /** Nivel jerárquico: 1 = grupo, 2 = tarea (partida ejecutable). */
  nivel?: 1 | 2;
  /** Grupo al que pertenece una tarea (nivel 2). */
  padreId?: string;
  codigo: string;
  nombre: string;
  frente: Frente;
  unidad: string;
  metradoTotal: number;
  pesoEnGrupo: number;
  /** Peso del grupo en la obra (solo nivel 1). */
  peso?: number;
  precioRef: number;
}

export interface GrupoPartida {
  id: string;
  expedienteId: string;
  codigo: string;
  nombre: string;
  frente: Frente;
  peso: number;
}

export interface CronogramaDia {
  id: string;
  expedienteId: string;
  version: number;
  dia: number;
  fecha: string;
  programadoDia: number;
  programadoAcum: number;
}

/* ---------- reportes ---------- */

export interface Paralizacion {
  inicio: string; // HH:mm
  fin: string;
  motivo: string;
  nota?: string;
  horas: number;
}

export interface AvancePartida {
  partidaId: string;
  metradoDia: number;
  observacion?: string;
}

export interface PersonalDia {
  personalId: string;
  horas: number;
  rolEnObra?: string;
}

export interface Evidencia {
  id: string;
  partidaId: string;
  archivoId: string;
  tomadaEn: string;
  gps?: { lat: number | null; lng: number | null };
  pie: string;
}

export interface Telemetria {
  inicioEdicion?: string;
  finEdicion?: string;
  segundosEdicion?: number;
  enviadoEn?: string;
  dentroDeJornada?: boolean;
  validadoEn?: string;
}

/* ---------- firmas digitales (v3) ---------- */

/** Firma manuscrita en pantalla: imagen PNG en "blobs" + hash de verificación. */
export interface Firma {
  imagenId: string;
  por: string; // usuarioId
  porNombre: string;
  rol: string;
  en: string; // ISO
  hash: string; // SHA-256 de verificación (ver domain/verificacion.ts)
}

/* ---------- checklist HSE dinámico (v3) ---------- */

export type TipoTrabajoHSE = "altura" | "energias" | "izaje" | "espacio" | "excavacion" | "electrico";

export interface ItemHSE {
  id: string;
  texto: string;
  respuesta: "ok" | "no" | "na" | null;
  nota?: string;
}

export interface ChecklistHSE {
  tipo: TipoTrabajoHSE;
  items: ItemHSE[];
}

export interface SeguridadDia {
  charla5min: boolean;
  incidentes: number;
  observaciones?: string;
  /** Tipos de trabajo del día → activan checklist dinámico IPERC. */
  tiposTrabajo?: TipoTrabajoHSE[];
  /** Checklists IPERC diligenciados por tipo de trabajo. */
  checklists?: ChecklistHSE[];
}

export interface ReporteDiario extends Auditoria {
  id: string;
  expedienteId: string;
  numero: number; // N.º de día de obra
  fecha: string; // fecha de ejecución (no de carga)
  frente: Frente;
  estado: EstadoReporte;
  clima: { condicion: "despejado" | "nublado" | "lluvia" | "tormenta"; nota?: string };
  paralizaciones: Paralizacion[];
  avances: AvancePartida[];
  personal: PersonalDia[];
  recursos: {
    materiales: { recursoId: string; cantidad: number }[];
    equipos: { recursoId: string; horas: number }[];
  };
  evidencias: Evidencia[];
  seguridad: SeguridadDia;
  avanceDia: number;
  avanceAcumulado: number;
  autorId?: string;
  validadoPorId?: string;
  observaciones?: string; // del Líder al devolver
  revisionJefe?: { por: string; en: string } | null;
  notaJefe?: string;
  rectificadoDe?: string;
  motivoRectificacion?: string;
  telemetria: Telemetria;
  /** Firma manuscrita del responsable que envía el reporte. */
  firmaJefe?: Firma | null;
  /** Resumen ejecutivo del día (redactado con IA o a mano) para gerencia. */
  resumenEjecutivo?: string;
  conformidadCliente: {
    estado: "pendiente" | "conforme" | "observado";
    por?: string | null;
    en?: string | null;
    comentario?: string;
    /** Firma manuscrita del supervisor del cliente (v3). */
    firmaId?: string | null;
    firmaPorNombre?: string | null;
    firmaHash?: string | null;
  };
}

/* ---------- tareo ---------- */

export interface Trabajador {
  id: string;
  nombre: string;
  categoria: string;
  cuadrilla: string;
  activo: boolean;
  tarifaHH?: number;
}

export interface RegistroTareo {
  personalId: string;
  estado: "presente" | "ausente" | "permiso" | "descanso" | "capacitacion" | "reasignado";
  entrada?: string;
  salida?: string;
  horasNormales: number;
  horasExtra: number;
  /** Observación 8: horas extra autorizadas manualmente (anulan la calculada por horario). */
  heManual?: number | null;
  horasNoProductivas: number;
  frenteId?: Frente;
  partidaId?: string;
  observacion?: string;
}

export interface Tareo extends Auditoria {
  id: string;
  expedienteId: string;
  fecha: string;
  cuadrillaId: string;
  turno: "dia" | "noche";
  registros: RegistroTareo[];
  estado: EstadoTareo;
  telemetria?: Telemetria;
  autorId?: string;
}

export interface Cuadrilla {
  id: string;
  nombre: string;
  frente: Frente;
  supervisorId: string;
  expedienteId: string;
}

/* ---------- catálogos ---------- */

export interface Recurso {
  expedienteId?: string;
  id: string;
  tipo: "material" | "equipo" | "subcontrata";
  nombre: string;
  unidad: string;
  precio?: number;
}

export interface PropuestaPartida {
  codigo: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  precio: number;
}

export interface Valorizacion extends Auditoria {
  id: string;
  expedienteId: string;
  periodo: string;
  estado: "borrador" | "presentada" | "conformada" | "facturable";
  lineas: { partidaId: string; avanceAcum: number; montoAcum: number }[];
  conformidadCliente: { fecha: string | null; por: string | null };
  presentadaEn?: string | null;
}

export interface BitacoraEntrada {
  id: string;
  fecha: string;
  usuarioId: string;
  rol?: Rol;
  entidad: string;
  entidadId: string;
  accion:
    | "crear" | "editar" | "enviar" | "validar" | "rectificar" | "sync" | "conflicto"
    | "demo" | "login" | "logout" | "permiso" | "asignar" | "aprobar" | "rechazar" | "eliminar";
  detalle: string;
}

export interface OutboxOp {
  sinConexion?: boolean;
  dispositivo?: string;
  autor?: string;
  obra?: string;
  asignar?: boolean;
  error?: string;
  base?: number;
  anterior?: string; // operación local a confirmar antes de enviar esta versión
  id: string;
  entidad: string;
  entidadId: string;
  accion: "guardar" | "eliminar";
  fechaEncolada: string;
  reintentos: number;
  /** Próximo intento programado (backoff exponencial tras fallos). */
  siguienteIntento?: string;
  payload?: unknown;
}

export interface Conflicto {
  revisionNube?: number;
  autor?: string;
  id: string;
  entidad: string;
  entidadId: string;
  campo?: string;
  local: unknown;
  servidor: unknown;
  fecha: string;
  resuelto?: "mia" | "otra" | "combinado";
}

export interface ConfigApp {
  jornadaNormalHoras: number;
  horaLimiteEnvio: string;
  umbralParalizacionHoras: number;
  umbralAtrasoPp: number;
  regimenTurnos: "14x7" | "21x7";
  fechaSimulada: string | null;
  diasProyeccion: number; // días para el ritmo de proyección de término
  motivosParalizacion: string[];
  altaContraste: boolean;
  modoOscuro: boolean;
  /** Modo noche profundo para turno noche (menor luminancia, acentos calibrados). */
  modoNoche?: boolean;
  /** Modo "una mano": targets táctiles ampliados para uso con guantes. */
  modoUnaMano?: boolean;
  susRespuestas?: number[] | null;
  likertRespuestas?: Record<string, number> | null;
}

export interface MetricaEvento {
  id: string;
  tipo: string;
  fecha: string;
  datos: Record<string, unknown>;
}

/* ---------- gestión ampliada (v3) ---------- */

/** Parte diario de equipo: horómetro, combustible y estado operativo. */
export interface ParteEquipo extends Auditoria {
  id: string;
  expedienteId: string;
  fecha: string;
  recursoId: string;
  horometroInicio: number;
  horometroFin: number;
  horasTrabajo: number;
  combustible: number; // galones
  estadoOperativo: "operativo" | "mantenimiento" | "averiado";
  operador?: string;
  observacion?: string;
}

/** Libro de órdenes: instrucciones del cliente o gerencia con folio. */
export interface OrdenTrabajo extends Auditoria {
  id: string;
  expedienteId: string;
  numero: number;
  fecha: string;
  hora?: string;
  instruye: string; // quién dicta la orden (texto libre)
  instruccion: string;
  afectaPlazo: boolean;
  afectaCosto: boolean;
  respuesta?: string;
  estado: "registrada" | "respondida" | "cerrada";
  registradaPorId: string;
}

/** Pedido de materiales desde campo con aprobación del Líder. */
export interface LineaPedido {
  recursoId: string;
  cantidad: number;
  comentario?: string;
}

export interface PedidoMaterial extends Auditoria {
  id: string;
  expedienteId: string;
  numero: number;
  fecha: string;
  solicitanteId: string;
  destino: string; // frente / ubicación de entrega
  lineas: LineaPedido[];
  urgencia: "normal" | "alta" | "critica";
  nota?: string;
  estado: "pendiente" | "aprobado" | "rechazado" | "entregado";
  resueltoPorId?: string | null;
  resolucion?: string;
}

/** No conformidad: observación → plan de acción → cierre con evidencia. */
export interface NoConformidad extends Auditoria {
  id: string;
  expedienteId: string;
  numero: number;
  fecha: string;
  origen: "reporte" | "valorizacion" | "libre";
  referenciaId?: string; // reporteId u otro
  descripcion: string;
  gravedad: "menor" | "mayor" | "critica";
  planAccion: string;
  responsableId?: string;
  fechaCompromiso: string;
  estado: "abierta" | "tratamiento" | "cerrada";
  cierreNota?: string;
  porId: string;
}

/** Incidente / casi-accidente de seguridad (HSE). */
export interface IncidenteHSE extends Auditoria {
  id: string;
  expedienteId: string;
  fecha: string;
  tipo: "casi_accidente" | "incidente" | "accidente_leve" | "accidente_inc" | "acta_observacion";
  descripcion: string;
  accion: string; // acción inmediata + correctiva
  responsableId?: string;
  severidad: "baja" | "media" | "alta";
  estado: "abierto" | "cerrado";
  cierreNota?: string;
  reporteId?: string;
  porId: string;
}

/** Acta generada desde el expediente (imprimible a PDF). */
export interface Acta extends Auditoria {
  id: string;
  expedienteId: string;
  tipo: "inicio" | "paralizacion" | "reinicio" | "ampliacion" | "conformidad";
  fecha: string;
  cuerpo: string;
  referencias?: string;
  porId: string;
  hash?: string;
}

/* ---------- alertas inteligentes (v3) ---------- */

export interface Alerta {
  id: string;
  severidad: "alta" | "media" | "baja";
  titulo: string;
  detalle: string;
  hash: string; // destino de navegación, p. ej. "#/reporte/abc"
  categoria: "plazo" | "validacion" | "materiales" | "hse" | "sync" | "calidad" | "costos" | "clima";
}

/* ===== Resultados de cálculo ===== */

export interface PuntoCurva {
  dia: number;
  fecha: string;
  programadoDia: number;
  programadoAcum: number;
  realDia: number | null;
  realAcum: number | null;
  desvioPp: number | null;
  idc: number | null;
  reportes: { id: string; estado: string }[]; // trazabilidad del punto
}

export interface CurvaRes {
  puntos: PuntoCurva[];
  programadoAcumFinal: number;
  realAcumUltimoValidado: number | null;
  diaUltimoValidado: number | null;
  fechaUltimoValidado: string | null;
  desvioPpActual: number | null;
  idcActual: number | null;
  etiqueta: "Adelantado" | "En plazo" | "Atrasado" | "Sin datos";
  proyeccionFecha: string | null;
  diasAtraso: number | null;
  valorGanado: number | null;
  valorPlanificado: number | null;
}
