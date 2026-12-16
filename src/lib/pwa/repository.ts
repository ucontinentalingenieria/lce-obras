/*
 * Capa de repositorio — única vía de lectura/escritura de datos.
 * Toda escritura de negocio pasa por `guardarConOutbox` (estado pending + cola).
 * Las escrituras de campo aplican la regla de propiedad `puedeEscribir` (§C).
 * IndexedDB guarda la copia local. La cola replica las operaciones confirmadas en Supabase.
 */
import * as idb from "./db";
import { tokenPara } from "./auth";
import { ErrorNube } from "./nube";
import { esCampo } from "./entorno";
import { obtenerArchivo } from "./adjuntos";
import { pendiente, sincronizarActividad } from "./actividad";
import { encolar, exclusivo, enviar, recibir, reprogramar } from "./cola";
import { registrarEvento } from "./telemetry";
import { crearCopiaRectificacion, esCopiaPendiente } from "./domain/rectificacion";
import { puedeEscribir, puedeEscribirFrente } from "./domain/permisos";
import { esBorradorEditable, esperaRevisionJefe, puedeEditarReporte } from "./domain/revision";
import type {
  Acta, BitacoraEntrada, Componente, ConfigApp, Cuadrilla, Expediente, IncidenteHSE, LineaBase, NoConformidad,
  OrdenTrabajo, OutboxOp, ParteEquipo, PedidoMaterial, Recurso, ReporteDiario, SolicitudCambio, Tareo,
  Trabajador, Usuario, Valorizacion, GrupoPartida, Partida, CronogramaDia, Conflicto,
} from "./types";
import { uuid } from "./format";

const ARCHIVOS = [
  "usuarios", "expedientes", "lineasBase", "componentes", "solicitudesCambio",
  "personal", "cuadrillas", "recursos", "reportes", "tareo", "valorizaciones", "bitacora",
  "equiposParte", "ordenes", "pedidos", "ncs", "incidentes", "actas",
] as const;

/*
 * Versión de la semilla: si los datos guardados en IndexedDB provienen de una
 * ejecución anterior (otra versión de la semilla), se re-siembra de forma
 * automática para que las credenciales de prueba y los datos de aceptación
 * siempre estén vigentes.
 */
const VERSION_SEMILLA = 5;
const SEMILLA_CRONOGRAMA = "semilla:cronograma-partidas:v1";

/* ================= semilla ================= */

export async function estaSembrado(): Promise<boolean> {
  return (await idb.kvGet<number>("sembrado")) === VERSION_SEMILLA;
}

/** Imágenes grises de ejemplo para las evidencias de la semilla. */
function blobGris(titulo: string): Blob {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
  <rect width="640" height="480" fill="#d9d9d9"/>
  <rect x="16" y="16" width="608" height="448" fill="none" stroke="#8a8a8a" stroke-width="2" stroke-dasharray="8 6"/>
  <text x="320" y="230" font-family="system-ui" font-size="26" fill="#5c5c5c" text-anchor="middle">${titulo}</text>
  <text x="320" y="270" font-family="system-ui" font-size="16" fill="#8a8a8a" text-anchor="middle">Evidencia de demostración (imagen en gris)</text>
</svg>`;
  return new Blob([svg], { type: "image/svg+xml" });
}

export async function sembrar(force = false): Promise<void> {
  if (esCampo()) return;
  if (!force && (await estaSembrado())) {
    await Promise.all([repararUsuariosDemo(), completarCronogramaDemo()]);
    return;
  }
  for (const nombre of ARCHIVOS) {
    const res = await fetch(`/data/${nombre}.json`);
    if (!res.ok) throw new Error(`No se pudo cargar la semilla: ${nombre}`);
    const data = (await res.json()) as { id: string }[];
    if (Array.isArray(data)) {
      await idb.guardarMuchos(nombre === "tareo" ? "tareos" : nombre, data.filter((x) => x && typeof x.id === "string" && x.id.length > 0));
    }
  }
  const config = (await (await fetch("/data/config.json")).json()) as ConfigApp;
  await idb.kvSet("config", config);

  const reportes = await idb.todos<ReporteDiario>("reportes");
  for (const r of reportes) {
    for (const ev of r.evidencias ?? []) {
      await idb.guardarBlob(ev.archivoId, blobGris(`Evidencia ${ev.archivoId.replace("blob-", "N.º ")}`));
    }
  }
  await limpiarUsuariosInvalidos();
  await idb.kvSet(SEMILLA_CRONOGRAMA, true);
  await idb.kvSet("sembrado", VERSION_SEMILLA);
}

async function completarCronogramaDemo(): Promise<void> {
  try {
    if (await idb.kvGet<boolean>(SEMILLA_CRONOGRAMA)) return;
    const res = await fetch("/data/lineasBase.json", { cache: "no-cache" });
    if (!res.ok) return;
    const semilla = (await res.json()) as LineaBase[];
    if (!Array.isArray(semilla) || !semilla.some((lb) => lb.partidas.some((p) => p.diaInicio && p.diaFin))) return;
    for (const datos of semilla) {
      const local = await idb.porId<LineaBase>("lineasBase", datos.id);
      if (!local || local.version !== datos.version || local.expedienteId !== datos.expedienteId) continue;
      const fechas = new Map(datos.partidas.map((p) => [p.id, p]));
      const partidas = local.partidas.map((p) => {
        const origen = fechas.get(p.id);
        if (p.diaInicio !== undefined || p.diaFin !== undefined ||
          !origen?.diaInicio || !origen.diaFin || origen.codigo !== p.codigo) return p;
        return { ...p, diaInicio: origen.diaInicio, diaFin: origen.diaFin };
      });
      if (partidas.some((p, i) => p !== local.partidas[i])) await idb.guardar("lineasBase", { ...local, partidas });
    }
    await idb.kvSet(SEMILLA_CRONOGRAMA, true);
  } catch {
    /* Se reintenta al abrir la demo con conexión. */
  }
}

/**
 * Validador defensivo: un registro de usuario necesita las claves mínimas para
 * autenticar y mostrarse. Protege contra datos corruptos heredados de
 * iteraciones anteriores del prototipo (p. ej. registros sin `usuario`, causa
 * del TypeError «reading 'toLowerCase'» en iniciarSesion).
 */
export function usuarioValido(u: unknown): u is Usuario {
  const x = u as Usuario;
  return (
    !!x &&
    typeof x.id === "string" && x.id.length > 0 &&
    typeof x.usuario === "string" && x.usuario.length > 0 &&
    typeof x.rol === "string" &&
    ((typeof x.hash === "string" && x.hash.length > 0) || (x.versionCuenta ?? 0) > 0)
  );
}

/** Elimina de IndexedDB los registros de usuario corruptos. */
async function limpiarUsuariosInvalidos(): Promise<void> {
  try {
    const lista = await idb.todos<Usuario>("usuarios");
    for (const u of lista) {
      if (!usuarioValido(u)) {
        const id = (u as { id?: string }).id;
        if (id) await idb.eliminar("usuarios", id);
      }
    }
  } catch {
    /* si falla la limpieza, la guardia defensiva de auth.ts evita el crash */
  }
}

/**
 * Completa usuarios faltantes y agrega el alcance de cliente a cuentas de
 * demostración antiguas. Las asignaciones explícitas, incluso vacías, se conservan.
 */
async function repararUsuariosDemo(): Promise<void> {
  await limpiarUsuariosInvalidos();
  try {
    const res = await fetch("/data/usuarios.json");
    if (!res.ok) return;
    const semilla = (await res.json()) as Usuario[];
    if (!Array.isArray(semilla)) return;
    for (const u of semilla) {
      if (!u?.id) continue;
      const existente = await idb.porId<Usuario>("usuarios", u.id);
      if (!existente) await idb.guardar("usuarios", u);
      else if (u.rol === "cliente" && existente.rol === "cliente" && existente.obrasCompartidasIds === undefined && u.obrasCompartidasIds) {
        await idb.guardar("usuarios", { ...existente, obrasCompartidasIds: u.obrasCompartidasIds });
      }
    }
  } catch {
    /* sin conexión y sin caché: se mantiene lo que exista */
  }
}

export async function reiniciarDatosDemo(): Promise<void> {
  if (esCampo()) throw new Error("El reinicio solo está disponible en la demostración.");
  await idb.reiniciarTodo();
  await sembrar(true);
}

/* ================= lecturas ================= */

/**
 * Normaliza un reporte leído de IndexedDB: garantiza que todos los campos anidados
 * existan (borradores guardados por versiones anteriores del prototipo pueden
 * carecer de claves, p. ej. evidencia sin `pie`), evitando inputs que pasan de
 * controlados a no controlados (React #16) y lecturas inseguras en pantallas.
 */
function normalizarReporte(r: ReporteDiario): ReporteDiario {
  return {
    ...r,
    clima: { condicion: r.clima?.condicion ?? "despejado", nota: r.clima?.nota ?? "" },
    paralizaciones: r.paralizaciones ?? [],
    avances: r.avances ?? [],
    personal: r.personal ?? [],
    recursos: { materiales: r.recursos?.materiales ?? [], equipos: r.recursos?.equipos ?? [] },
    evidencias: (r.evidencias ?? []).map((ev) => ({ ...ev, pie: ev.pie ?? "" })),
    seguridad: {
      charla5min: r.seguridad?.charla5min ?? false,
      incidentes: r.seguridad?.incidentes ?? 0,
      observaciones: r.seguridad?.observaciones ?? "",
      tiposTrabajo: r.seguridad?.tiposTrabajo ?? [],
      checklists: (r.seguridad?.checklists ?? []).map((cl) => ({
        tipo: cl.tipo,
        items: (cl.items ?? []).map((i) => ({ ...i, respuesta: i.respuesta ?? null, nota: i.nota ?? "" })),
      })),
    },
    firmaJefe: r.firmaJefe ?? null,
    conformidadCliente: {
      estado: r.conformidadCliente?.estado ?? "pendiente",
      por: r.conformidadCliente?.por ?? null,
      en: r.conformidadCliente?.en ?? null,
      comentario: r.conformidadCliente?.comentario ?? "",
      firmaId: r.conformidadCliente?.firmaId ?? null,
      firmaPorNombre: r.conformidadCliente?.firmaPorNombre ?? null,
      firmaHash: r.conformidadCliente?.firmaHash ?? null,
    },
    avanceDia: r.avanceDia ?? 0,
    avanceAcumulado: r.avanceAcumulado ?? 0,
  };
}

export const getUsuarios = async () => (await idb.todos<Usuario>("usuarios")).filter(usuarioValido);
export const getExpedientes = () => idb.todos<Expediente>("expedientes");
export const getLineasBase = () => idb.todos<LineaBase>("lineasBase");
export const getComponentes = () => idb.todos<Componente>("componentes");
export const getSolicitudesCambio = () => idb.todos<SolicitudCambio>("solicitudesCambio");
export const getReportes = async () => (await idb.todos<ReporteDiario>("reportes")).map(normalizarReporte);
export const getTareos = () => idb.todos<Tareo>("tareos");
export const getPersonal = () => idb.todos<Trabajador>("personal");
export const getCuadrillas = () => idb.todos<Cuadrilla>("cuadrillas");
export const getRecursos = async (obra?: string) => (await idb.todos<Recurso>("recursos"))
  .filter((r) => !obra || !r.expedienteId || r.expedienteId === obra);
export const getValorizaciones = () => idb.todos<Valorizacion>("valorizaciones");
export const getBitacora = () => idb.todos<BitacoraEntrada>("bitacora");
export const getEquiposParte = () => idb.todos<ParteEquipo>("equiposParte");
export const getOrdenes = () => idb.todos<OrdenTrabajo>("ordenes");
export const getPedidos = () => idb.todos<PedidoMaterial>("pedidos");
export const getNcs = () => idb.todos<NoConformidad>("ncs");
export const getIncidentes = () => idb.todos<IncidenteHSE>("incidentes");
export const getActas = () => idb.todos<Acta>("actas");

export async function getExpediente(id: string): Promise<Expediente | undefined> {
  return idb.porId<Expediente>("expedientes", id);
}
export async function getReporte(id: string): Promise<ReporteDiario | undefined> {
  const r = await idb.porId<ReporteDiario>("reportes", id);
  return r ? normalizarReporte(r) : undefined;
}
export async function getBlob(archivoId: string): Promise<Blob | undefined> {
  return obtenerArchivo(archivoId);
}
export async function guardarBlob(archivoId: string, blob: Blob): Promise<void> {
  await idb.guardarBlob(archivoId, blob);
}
export async function eliminarBlob(archivoId: string): Promise<void> {
  await idb.eliminarBlob(archivoId);
}

/** Línea base vigente de un expediente. */
export async function getLineaBaseVigente(expedienteId: string): Promise<LineaBase | undefined> {
  const lbs = await idb.todos<LineaBase>("lineasBase");
  return lbs
    .filter((l) => l.expedienteId === expedienteId && l.vigente)
    .sort((a, b) => b.version - a.version)[0];
}

/** Partidas (nivel tarea) de la línea base vigente, en forma de trabajo. */
export async function getPartidas(expedienteId: string): Promise<Partida[]> {
  const lb = await getLineaBaseVigente(expedienteId);
  if (!lb) return [];
  return lb.partidas.map((p) => {
    const g = lb.grupos.find((x) => x.id === p.grupoId);
    return {
      id: p.id, expedienteId, grupoId: p.grupoId, nivel: 2 as const, padreId: p.grupoId,
      codigo: p.codigo, nombre: p.descripcion,
      frente: g?.frente ?? "civil", unidad: p.unidad, metradoTotal: p.metrado,
      pesoEnGrupo: p.peso, precioRef: p.precioRef,
    };
  });
}

/** Grupos (nivel 1) de la línea base vigente. */
export async function getGrupos(expedienteId: string): Promise<GrupoPartida[]> {
  const lb = await getLineaBaseVigente(expedienteId);
  if (!lb) return [];
  return lb.grupos.map((g) => ({
    id: g.id, expedienteId, codigo: g.codigo, nombre: g.nombre, frente: g.frente, peso: g.peso,
  }));
}

/** Cronograma programado de la línea base vigente. */
export async function getCronograma(expedienteId: string): Promise<CronogramaDia[]> {
  const lb = await getLineaBaseVigente(expedienteId);
  if (!lb) return [];
  return lb.programado.map((c) => ({ ...c, expedienteId, version: lb.version }));
}

/** Guarda un borrador directamente (sin outbox): el autoguardado no sincroniza. */
export async function guardarBorrador(r: ReporteDiario, usuario: Usuario): Promise<void> {
  await conBloqueoReporte(r.id, async () => {
    const previo = await exigirBorradorAsignado(r, usuario);
    if (r.estado !== (previo?.estado ?? "borrador")) throw new Error("El estado del reporte cambió. Vuelve a abrirlo.");
    await idb.guardar("reportes", {
      ...r, borradorLocal: true, autorId: previo?.autorId ?? r.autorId ?? usuario.id,
      revisionJefe: previo?.revisionJefe, notaJefe: previo?.notaJefe,
      syncEstado: previo?.syncEstado ?? "synced", actualizadoEn: new Date().toISOString(),
    });
  });
}
export async function guardarBorradorTareo(t: Tareo, usuario: Usuario): Promise<void> {
  await conBloqueoReporte("tareo-" + t.id, async () => {
    await exigirTareoEditable(t, usuario);
    if (t.estado !== "borrador" && t.estado !== "devuelto") throw new Error("El tareo ya se envió.");
    await idb.guardar("tareos", { ...t, borradorLocal: true, syncEstado: "synced", actualizadoEn: new Date().toISOString() });
  });
}

/* ================= config ================= */

export const CONFIG_DEFECTO: ConfigApp = {
  jornadaNormalHoras: 8,
  horaLimiteEnvio: "18:30",
  umbralParalizacionHoras: 8,
  umbralAtrasoPp: 5,
  regimenTurnos: "14x7",
  fechaSimulada: null,
  diasProyeccion: 5,
  motivosParalizacion: ["tormenta_electrica", "lluvia", "coordinacion_cliente", "falta_permiso", "otros"],
  altaContraste: false,
  modoOscuro: false,
  modoNoche: false,
  modoUnaMano: false,
  susRespuestas: null,
  likertRespuestas: null,
};

export async function getConfig(): Promise<ConfigApp> {
  const perfil = await idb.kvGet<string>("usuarioActual");
  const evaluacion = perfil ? await idb.kvGet<Pick<ConfigApp, "susRespuestas" | "likertRespuestas">>("evaluacion:" + perfil) : undefined;
  return { ...CONFIG_DEFECTO, ...((await idb.kvGet<ConfigApp>("config")) ?? {}), ...evaluacion };
}
export async function setConfig(c: ConfigApp): Promise<void> {
  await idb.kvSet("config", c);
}

/* ================= bitácora ================= */

export async function registrarBitacora(
  usuario: { id: string; rol?: string },
  entidad: string,
  entidadId: string,
  accion: BitacoraEntrada["accion"],
  detalle: string
): Promise<void> {
  const e: BitacoraEntrada = {
    id: uuid(), fecha: new Date().toISOString(), usuarioId: usuario.id,
    rol: usuario.rol as BitacoraEntrada["rol"], entidad, entidadId, accion, detalle,
  };
  await idb.lote([{store:"bitacora",id:e.id,valor:e},pendiente("bitacora",usuario.id,e)]);
}

/* ================= cola de salida y sincronización ================= */

export async function getOutbox(): Promise<OutboxOp[]> {
  return (await idb.todos<OutboxOp>("outbox")).sort((a, b) => a.fechaEncolada.localeCompare(b.fechaEncolada));
}
export async function getConflictos(): Promise<Conflicto[]> {
  return (await idb.todos<Conflicto>("conflictos")).sort((a, b) => b.fecha.localeCompare(a.fecha));
}

export async function guardarConOutbox<T extends { id: string; syncEstado?: string; versionLocal?: number; actualizadoEn?: string; actualizadoPor?: string }>(
  store: string,
  obj: T,
  usuario: { id: string; rol?: string },
  detalleBitacora: string,
  accion: BitacoraEntrada["accion"] = "crear"
): Promise<T> {
  const nuevo: T = {
    ...obj,
    syncEstado: "pending",
    versionLocal: (obj.versionLocal ?? 0) + 1,
    actualizadoEn: new Date().toISOString(),
    actualizadoPor: usuario.id,
  };
  await encolar(store, nuevo, usuario.id);
  await registrarBitacora(usuario, store, nuevo.id, accion, detalleBitacora);
  return nuevo;
}

export { backoffSegundos, resolverEnNube } from "./cola";

export async function sincronizar(
  enLinea: boolean,
  usuario: { id: string; rol?: string },
  onProgreso?: (hecho: number, total: number) => void,
  completa = false,
) {
  return exclusivo("sincronizar", async () => {
    const ops = (await getOutbox()).filter(o => o.autor === usuario.id);
    let sincronizados = 0;
    let conflictos = 0;
    if (!enLinea) {
      for (const op of ops.filter(o => !o.error && !o.anterior)) await reprogramar(op, "Sin conexión");
      return { sincronizados, conflictos, reprogramados: ops.length, recibidos: 0, perfil: undefined, procesados: 0, configuracion: false };
    }
    const token = await tokenPara(usuario.id);
    // Las dependencias se vuelven a consultar porque el acuse del envío anterior
    // puede cambiar la revisión base mientras la cola está en curso.
    for (const inicial of ops) {
      const op = await idb.porId<OutboxOp>("outbox", inicial.id);
      if (!op || op.anterior || op.error === "conflicto" ||
        (!completa && op.siguienteIntento && Date.parse(op.siguienteIntento) > Date.now())) continue;
      const obj = op.payload as Record<string, unknown> | undefined;
      let conflicto = false;
      if (obj?.conflictoForzado) {
        // El ejercicio del taller nunca publica su versión ficticia en Supabase.
        const conf: Conflicto = {
          id: uuid(), entidad: op.entidad, entidadId: op.entidadId, local: obj,
          servidor: { ...obj, versionLocal: Number(obj.versionLocal ?? 1) + 3, avanceDia: 0.02, notaServidor: "Ejemplo de versión modificada por otro usuario" },
          fecha: new Date().toISOString(),
        };
        await idb.lote([{ store: "conflictos", id: conf.id, valor: conf },
          { store: op.entidad, id: op.entidadId, valor: { ...obj, syncEstado: "conflict" } },
          { store: "outbox", id: op.id }]);
        conflicto = true;
      } else {
        try {
          conflicto = await enviar(op, token) === "conflicto";
        } catch (e) {
          if (!(e instanceof ErrorNube) || e.codigo === "sesion") throw e;
          await reprogramar(op, e.message);
          if (e.codigo === "servicio" || e.codigo === "configuracion") throw e;
          continue;
        }
      }
      if (conflicto) conflictos++;
      else sincronizados++;
      await registrarBitacora(usuario, op.entidad, op.entidadId, conflicto ? "conflicto" : "sync",
        conflicto ? "Hay dos versiones del registro" : "Guardado en Supabase");
      await registrarEvento("sync_op", { entidad: op.entidad, conflicto });
      onProgreso?.(sincronizados + conflictos, ops.length);
    }
    const recibidos = await recibir(usuario.id, token, completa);
    const actividad = await sincronizarActividad(usuario.id, token);
    return { sincronizados, conflictos, reprogramados: ops.length - sincronizados - conflictos, ...recibidos, ...actividad };
  });
}

export async function getUltimaSync(): Promise<string | null> {
  return (await idb.kvGet<string>("ultimaSyncSupabase")) ?? null;
}

export async function resolverConflicto(
  conf: Conflicto,
  resolucion: "mia" | "otra" | "combinado",
  combinado?: Record<string, unknown>,
  usuario?: { id: string; rol?: string }
): Promise<void> {
  if (!usuario || conf.entidad !== "reportes") throw new Error("Sin permiso para resolver este conflicto.");
  await conBloqueoReporte(conf.entidadId, async () => {
    const [actor, guardado, actual] = await Promise.all([
      idb.porId<Usuario>("usuarios", usuario.id),
      idb.porId<Conflicto>("conflictos", conf.id),
      idb.porId<ReporteDiario & { conflictoForzado?: boolean }>("reportes", conf.entidadId),
    ]);
    if (!actor?.activo || actor.rol !== usuario.rol || !actual || actual.estado !== "borrador" ||
      actual.revisionJefe || (actual.autorId ?? actual.creadoPor) !== actor.id) {
      throw new Error("Solo puedes resolver conflictos de tus propios borradores disponibles.");
    }
    await exigirBorradorAsignado(actual, actor);
    const local = guardado?.local as ReporteDiario | undefined;
    const remoto = guardado?.servidor as ReporteDiario | undefined;
    if (!guardado || guardado.entidad !== "reportes" || guardado.entidadId !== actual.id ||
        local?.id !== actual.id || remoto?.id !== actual.id || actual.syncEstado !== "conflict" ||
        local.versionLocal !== actual.versionLocal || local.actualizadoEn !== actual.actualizadoEn) {
      throw new Error("La versión cambió o el conflicto ya fue resuelto. Actualiza la pantalla.");
    }
    // Solo se concilia el avance del ejemplo. Nunca se sustituyen firmas, estados ni autores.
    const avanceDia = resolucion === "mia" ? actual.avanceDia : resolucion === "otra" ? remoto.avanceDia : combinado?.avanceDia;
    if (typeof avanceDia !== "number" || !Number.isFinite(avanceDia) || avanceDia < 0 || avanceDia > 1) {
      throw new Error("Escribe un porcentaje entre 0 y 100.");
    }
    const final = {
      ...actual, avanceDia, syncEstado: "synced" as const,
      avanceAcumulado: Math.min(1, Math.max(0, actual.avanceAcumulado - actual.avanceDia) + avanceDia),
      versionLocal: Math.max(actual.versionLocal ?? 1, remoto.versionLocal ?? 1) + 1,
      actualizadoPor: actor.id, actualizadoEn: new Date().toISOString(),
    };
    delete final.conflictoForzado;
    await idb.guardar("reportes", final);
    await idb.eliminar("conflictos", guardado.id);
    await registrarBitacora(actor, "reportes", actual.id, "sync", `Conflicto resuelto · ${resolucion}`);
  });
}

export async function simularConflicto(reporteId: string, usuario: { id: string; rol?: string }): Promise<void> {
  await conBloqueoReporte(reporteId, async () => {
    const [r, actor] = await Promise.all([
      idb.porId<ReporteDiario>("reportes", reporteId),
      idb.porId<Usuario>("usuarios", usuario.id),
    ]);
    if (!actor?.activo || actor.rol !== usuario.rol || !r || r.estado !== "borrador" ||
      r.revisionJefe || (r.autorId ?? r.creadoPor) !== actor.id) {
      throw new Error("Solo puedes simular conflictos en tus propios borradores disponibles.");
    }
    await exigirBorradorAsignado(r, actor);
    if (r.syncEstado === "pending" || r.syncEstado === "conflict" ||
        (await getOutbox()).some((o) => o.entidad === "reportes" && o.entidadId === r.id)) {
      throw new Error("El reporte ya tiene una operación pendiente.");
    }
    await encolar("reportes", { ...r, conflictoForzado: true, syncEstado: "pending" }, usuario.id);
    await registrarBitacora(usuario, "reportes", reporteId, "demo", "Conflicto simulado programado para la próxima sincronización");
  });
}

/* ================= expedientes: escrituras con guardas ================= */

export async function guardarExpediente(
  e: Expediente, usuario: { id: string; rol?: string }, detalle: string
): Promise<Expediente> {
  return guardarConOutbox("expedientes", e, usuario, detalle);
}

export async function guardarLineaBase(lb: LineaBase, usuario: { id: string; rol?: string }, detalle: string): Promise<void> {
  await guardarConOutbox("lineasBase", lb, usuario, detalle);
}

export async function guardarComponentes(cs: Componente[], usuario: { id: string; rol?: string }, detalle: string): Promise<void> {
  for (const c of cs) await encolar("componentes", c, usuario.id);
  await registrarBitacora(usuario, "componentes", cs[0]?.expedienteId ?? "-", "editar", detalle);
}

/** Asignación / reasignación de Jefe de Obra: solo el Líder; congela línea base v1. */
export async function asignarJefeObra(
  expediente: Expediente,
  jefeObraId: string,
  motivo: string,
  usuario: { id: string; rol?: string }
): Promise<Expediente> {
  return asignarEquipo(expediente, [jefeObraId], [], motivo, usuario);
}

/**
 * Asignación múltiple de equipo (observación 4): un expediente puede tener VARIOS
 * jefes de obra y varios supervisores de frente — por especialidades involucradas,
 * alcance, duración y relevos del proyecto. Solo el Líder (o Administrador) asigna;
 * cierra asignaciones abiertas, congela la línea base y enlaza supervisores.
 */
export async function asignarEquipo(
  expediente: Expediente,
  jefesObraIds: string[],
  supervisoresIds: string[],
  motivo: string,
  usuario: { id: string; rol?: string }
): Promise<Expediente> {
  if (usuario.rol !== "lider_proyecto" && usuario.rol !== "administrador") {
    throw new Error("Solo el Líder de Proyecto asigna Jefes de Obra y Supervisores");
  }
  if (usuario.rol === "lider_proyecto" && expediente.liderId !== usuario.id) {
    throw new Error("Sin permiso para asignar el equipo de esta obra");
  }
  if (!jefesObraIds.length && !supervisoresIds.length) {
    throw new Error("Selecciona al menos un Jefe de Obra o Supervisor");
  }
  const ahora = new Date().toISOString().slice(0, 10);
  const asignaciones = expediente.asignaciones.map((a) =>
    a.hasta === null ? { ...a, hasta: ahora, motivo: `${a.motivo} (reasignado)` } : a
  );
  const jefes = [...new Set(jefesObraIds)].filter(Boolean);
  const sups = [...new Set(supervisoresIds)].filter(Boolean);
  asignaciones.push({
    jefeObraId: jefes[0] ?? "",
    jefesObraIds: jefes,
    supervisoresIds: sups,
    desde: ahora,
    hasta: null,
    motivo,
    porUsuarioId: usuario.id,
  });
  const nuevo: Expediente = {
    ...expediente,
    jefeObraId: jefes[0] ?? null,
    jefesObraIds: jefes,
    supervisoresIds: sups,
    asignaciones,
    estado: expediente.estado === "LISTO_PARA_ASIGNAR" ? "ASIGNADO" : expediente.estado,
    actualizadoEn: new Date().toISOString(),
    actualizadoPor: usuario.id,
    syncEstado: "pending",
    versionLocal: (expediente.versionLocal ?? 0) + 1,
  };
  await encolar("expedientes", nuevo, usuario.id, { asignar: true });

  /* Enlaza/desvincula supervisores: Usuario.expedienteId define a qué expediente
     reporta cada supervisor de frente (permiso de escritura por asignación). */
  const usuariosActuales = await idb.todos<Usuario>("usuarios");
  for (const u of usuariosActuales) {
    if (u.rol !== "supervisor_frente") continue;
    const debeEstar = sups.includes(u.id);
    const estaEnlazado = u.expedienteId === expediente.id;
    if (debeEstar && !estaEnlazado) {
      await idb.guardar("usuarios", { ...u, expedienteId: expediente.id });
    } else if (!debeEstar && estaEnlazado) {
      await idb.guardar("usuarios", { ...u, expedienteId: undefined });
    }
  }

  const lb = await getLineaBaseVigente(expediente.id);
  if (lb && !lb.congeladaEn) {
    await encolar("lineasBase", { ...lb, congeladaEn: new Date().toISOString(), vigente: true, syncEstado: "pending" }, usuario.id);
  }
  await registrarBitacora(
    usuario,
    "expedientes",
    nuevo.id,
    "asignar",
    `Equipo asignado: ${jefes.length} jefe(s) de obra y ${sups.length} supervisor(es) — ${motivo}`
  );
  return nuevo;
}

/** Serializa las transiciones con el autoguardado, incluso entre pestañas. */
async function conBloqueoReporte<T>(id: string, guardar: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    return await navigator.locks.request(`lce-reporte-${id}`, guardar);
  }
  return guardar();
}

async function exigirBorradorAsignado(r: ReporteDiario, usuario: Usuario): Promise<ReporteDiario | undefined> {
  const exp = await idb.porId<Expediente>("expedientes", r.expedienteId);
  if (!exp) throw new Error("Expediente no encontrado");
  if (!puedeEscribirFrente(usuario, exp, r.frente)) {
    await registrarBitacora(usuario, "reportes", r.id, "permiso", `Escritura rechazada: sin asignación en ${exp.codigo}`);
    throw new Error("Sin permiso para escribir en este expediente");
  }
  const previo = await idb.porId<ReporteDiario>("reportes", r.id);
  if (previo && (previo.expedienteId !== r.expedienteId || previo.frente !== r.frente)) {
    throw new Error("Sin permiso para cambiar la obra o el frente del reporte");
  }
  if (previo && !esBorradorEditable(previo)) throw new Error("El reporte ya fue enviado. Vuelve a abrirlo.");
  if (previo && !puedeEditarReporte(usuario, exp, previo)) throw new Error("El reporte está en revisión del Jefe de Obra");
  if (previo && previo.versionLocal !== r.versionLocal) throw new Error("El reporte cambió durante la revisión. Vuelve a abrirlo.");
  return previo;
}

export async function entregarReporteAlJefe(r: ReporteDiario, usuario: Usuario): Promise<ReporteDiario> {
  if (usuario.rol !== "supervisor_frente") throw new Error("Solo el Supervisor puede entregar el reporte al Jefe de Obra");
  return conBloqueoReporte(r.id, async () => {
    const previo = await exigirBorradorAsignado(r, usuario);
    const entregado: ReporteDiario = {
      ...r, estado: previo?.estado ?? "borrador", autorId: previo?.autorId ?? r.autorId ?? usuario.id,
      revisionJefe: { por: usuario.id, en: new Date().toISOString() }, notaJefe: undefined, firmaJefe: null,
    };
    return guardarConOutbox("reportes", entregado, usuario, `Reporte N.º ${r.numero} (${r.frente}) entregado al Jefe de Obra`, "editar");
  });
}

export async function devolverReporteAlSupervisor(r: ReporteDiario, comentario: string, usuario: Usuario): Promise<ReporteDiario> {
  if (usuario.rol !== "jefe_obra") throw new Error("Sin permiso: solo el Jefe de Obra puede devolver el reporte al Supervisor");
  const notaJefe = comentario.trim();
  if (!notaJefe) throw new Error("Indica qué debe corregir el Supervisor");
  return conBloqueoReporte(r.id, async () => {
    const previo = await exigirBorradorAsignado(r, usuario);
    if (!previo || !esperaRevisionJefe(previo)) throw new Error("El reporte no está en revisión del Jefe de Obra");
    const devuelto: ReporteDiario = {
      ...r, estado: previo.estado, autorId: previo.autorId ?? r.autorId,
      revisionJefe: null, notaJefe, firmaJefe: null,
    };
    return guardarConOutbox("reportes", devuelto, usuario, `Reporte N.º ${r.numero} devuelto al Supervisor: ${notaJefe}`, "editar");
  });
}

/** Envía el reporte firmado por el Jefe a la bandeja del Líder. */
export async function guardarReporte(r: ReporteDiario, usuario: Usuario, detalle: string): Promise<ReporteDiario> {
  if (usuario.rol === "supervisor_frente") throw new Error("El Supervisor debe entregar al Jefe de Obra para la revisión");
  return conBloqueoReporte(r.id, async () => {
    const previo = await exigirBorradorAsignado(r, usuario);
    if (r.estado !== "enviado") throw new Error("Para editar el reporte usa Guardar borrador");
    if (previo && esperaRevisionJefe(previo) && (r.firmaJefe?.por !== usuario.id || r.firmaJefe.rol !== "jefe_obra")) {
      throw new Error("Se requiere la firma del Jefe de Obra");
    }
    const nuevo = { ...r, autorId: previo?.autorId ?? r.autorId ?? usuario.id, revisionJefe: null, notaJefe: undefined };
    return guardarConOutbox("reportes", nuevo, usuario, detalle);
  });
}

async function exigirCuadrillaAsignada(t: Tareo, usuario: Usuario): Promise<void> {
  const [exp, cuadrilla] = await Promise.all([
    idb.porId<Expediente>("expedientes", t.expedienteId),
    idb.porId<Cuadrilla>("cuadrillas", t.cuadrillaId),
  ]);
  if (!exp) throw new Error("Expediente no encontrado");
  if (!cuadrilla || cuadrilla.expedienteId !== exp.id || !puedeEscribirFrente(usuario, exp, cuadrilla.frente)) {
    throw new Error("La cuadrilla no pertenece a una obra y frente que tengas asignados");
  }
}

async function exigirTareoEditable(t: Tareo, usuario: Usuario) {
  await exigirCuadrillaAsignada(t, usuario);
  const previo = await idb.porId<Tareo>("tareos", t.id);
  if (previo && (previo.expedienteId !== t.expedienteId || previo.cuadrillaId !== t.cuadrillaId ||
    previo.estado === "enviado" || previo.estado === "validado" || previo.versionLocal !== t.versionLocal)) {
    throw new Error("El tareo cambió o ya se envió. Vuelve a abrir la cuadrilla.");
  }
}

export async function guardarTareo(t: Tareo, usuario: Usuario, detalle: string): Promise<Tareo> {
  return conBloqueoReporte("tareo-" + t.id, async () => {
    await exigirTareoEditable(t, usuario);
    if (t.estado !== "enviado") throw new Error("Para editar el tareo usa el borrador.");
    const nuevo = { ...t, autorId: t.autorId ?? usuario.id };
    return guardarConOutbox("tareos", nuevo, usuario, detalle);
  });
}

/* ---------- validación: solo el Líder responsable de la obra ---------- */

async function exigirLiderDe(usuario: { id: string; rol?: string }, expedienteId: string): Promise<void> {
  const exp = await idb.porId<Expediente>("expedientes", expedienteId);
  if (usuario.rol !== "lider_proyecto" || exp?.liderId !== usuario.id) {
    await registrarBitacora(usuario, "expedientes", expedienteId, "permiso", "Validación rechazada: no es el Líder de la obra");
    throw new Error("Sin permiso: solo el Líder de esta obra valida sus reportes");
  }
}

async function reporteParaDecision(referencia: ReporteDiario, usuario: { id: string; rol?: string }) {
  await exigirLiderDe(usuario, referencia.expedienteId);
  const actual = await getReporte(referencia.id);
  if (actual && esperaRevisionJefe(actual)) throw new Error("El reporte sigue pendiente de revisión por el Jefe de Obra");
  if (!actual || actual.expedienteId !== referencia.expedienteId ||
    actual.estado !== "enviado" || actual.versionLocal !== referencia.versionLocal) {
    throw new Error("El reporte cambió o ya fue revisado. Actualiza la bandeja.");
  }
  return actual;
}

export async function validarReporte(referencia: ReporteDiario, usuario: { id: string; rol?: string }): Promise<void> {
  await conBloqueoReporte(referencia.id, async () => {
    const r = await reporteParaDecision(referencia, usuario);
    const validado: ReporteDiario = {
      ...r, estado: "validado", validadoPorId: usuario.id,
      telemetria: { ...r.telemetria, validadoEn: new Date().toISOString() },
    };
    await guardarConOutbox("reportes", validado, usuario, "Reporte N.º " + r.numero + " (" + r.frente + ") validado — Curva S recalculada", "validar");
    if (!r.rectificadoDe) return;
    const original = await idb.porId<ReporteDiario>("reportes", r.rectificadoDe);
    if (original) {
      await guardarConOutbox("reportes", { ...original, estado: "rectificado" }, usuario, "Reporte N.º " + original.numero + " reemplazado por su rectificación", "rectificar");
    }
  });
}

export async function devolverReporte(referencia: ReporteDiario, comentario: string, usuario: { id: string; rol?: string }): Promise<void> {
  await conBloqueoReporte(referencia.id, async () => {
    const r = await reporteParaDecision(referencia, usuario);
    if (!comentario.trim()) throw new Error("Escribe el motivo de devolución.");
    await guardarConOutbox("reportes", { ...r, estado: "devuelto", observaciones: comentario.trim() }, usuario,
      "Reporte N.º " + r.numero + " devuelto con observaciones: " + comentario.trim(), "editar");
  });
}

export async function solicitarRectificacion(
  original: ReporteDiario, motivo: string, usuario: { id: string; rol?: string }
): Promise<ReporteDiario> {
  await exigirLiderDe(usuario, original.expedienteId);
  if (original.estado !== "validado") throw new Error("Solo se rectifica un reporte validado");
  const todos = await idb.todos<ReporteDiario>("reportes");
  if (todos.some((r) => r.rectificadoDe === original.id && esCopiaPendiente(r))) {
    throw new Error(`El reporte N.º ${original.numero} ya tiene una rectificación abierta`);
  }
  const copia = crearCopiaRectificacion(original, {
    id: `r-${original.numero}-${original.frente.slice(0, 3)}-rect-${uuid().slice(0, 8)}`,
    motivo, usuarioId: usuario.id, ahora: new Date().toISOString(),
  });
  return guardarConOutbox("reportes", copia, usuario, `Rectificación del reporte N.º ${original.numero} pedida al Jefe de Obra: ${motivo}`, "rectificar");
}

export async function validarTareo(t: Tareo, usuario: { id: string; rol?: string }): Promise<void> {
  await conBloqueoReporte("tareo-" + t.id, async () => {
    await exigirLiderDe(usuario, t.expedienteId);
    const actual = await idb.porId<Tareo>("tareos", t.id);
    if (!actual || actual.estado !== "enviado" || actual.expedienteId !== t.expedienteId || actual.versionLocal !== t.versionLocal) {
      throw new Error("El tareo cambió o ya fue revisado. Actualiza la bandeja.");
    }
    const validado: Tareo = { ...actual, estado: "validado", telemetria: { ...actual.telemetria, validadoEn: new Date().toISOString() } };
    await guardarConOutbox("tareos", validado, usuario, "Tareo " + actual.fecha + " (" + actual.cuadrillaId + ") validado", "validar");
  });
}

export async function guardarValorizacion(v: Valorizacion, usuario: { id: string; rol?: string }, detalle: string): Promise<Valorizacion> {
  return guardarConOutbox("valorizaciones", v, usuario, detalle);
}

export async function guardarSolicitudCambio(sc: SolicitudCambio, usuario: { id: string; rol?: string }, detalle: string): Promise<SolicitudCambio> {
  return guardarConOutbox("solicitudesCambio", sc, usuario, detalle);
}

/* ============ gestión ampliada (v3): escrituras con outbox ============ */

export async function guardarParteEquipo(p: ParteEquipo, usuario: { id: string; rol?: string }, detalle: string): Promise<ParteEquipo> {
  return guardarConOutbox("equiposParte", p, usuario, detalle);
}
export async function eliminarParteEquipo(id: string, usuario: { id: string; rol?: string }): Promise<void> {
  const equipo = await idb.porId<ParteEquipo>("equiposParte", id);
  if (!equipo) throw new Error("El parte ya no está disponible.");
  await encolar("equiposParte", equipo, usuario.id, { eliminar: true });
  await registrarBitacora(usuario, "equiposParte", id, "eliminar", "Parte de equipo eliminado");
}
export async function guardarOrden(o: OrdenTrabajo, usuario: { id: string; rol?: string }, detalle: string): Promise<OrdenTrabajo> {
  return guardarConOutbox("ordenes", o, usuario, detalle);
}
export async function guardarPedido(p: PedidoMaterial, usuario: { id: string; rol?: string }, detalle: string): Promise<PedidoMaterial> {
  return guardarConOutbox("pedidos", p, usuario, detalle);
}
export async function guardarNC(n: NoConformidad, usuario: { id: string; rol?: string }, detalle: string): Promise<NoConformidad> {
  return guardarConOutbox("ncs", n, usuario, detalle);
}
export async function guardarIncidente(i: IncidenteHSE, usuario: { id: string; rol?: string }, detalle: string): Promise<IncidenteHSE> {
  return guardarConOutbox("incidentes", i, usuario, detalle);
}
export async function guardarActa(a: Acta, usuario: { id: string; rol?: string }, detalle: string): Promise<Acta> {
  return guardarConOutbox("actas", a, usuario, detalle);
}
