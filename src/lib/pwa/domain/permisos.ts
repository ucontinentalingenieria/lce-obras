/*
 * Permisos y propiedad (§C del prompt adicional).
 * El acceso de escritura de campo se concede por ASIGNACIÓN, no solo por rol.
 * Esta lógica vive en la capa de dominio para traducirse a políticas RLS en Supabase.
 */
import type { Expediente, ExpedienteEstado, Rol, Usuario } from "../types";

export interface PermisoVer {
  ver: boolean;
  motivo?: string;
}

/** ¿El usuario es uno de los jefes de obra del expediente (asignación múltiple)? */
export function esJefeAsignado(
  usuarioId: string,
  expediente: Pick<Expediente, "jefeObraId" | "jefesObraIds">
): boolean {
  return expediente.jefeObraId === usuarioId || (expediente.jefesObraIds ?? []).includes(usuarioId);
}

/**
 * Regla de propiedad (crítica): solo los Jefes de Obra asignados (uno o varios,
 * observación 4) pueden escribir en el expediente, y solo mientras esté
 * ASIGNADO, EN_EJECUCION o PARALIZADO.
 */
export function puedeEscribir(
  usuario: Pick<Usuario, "id" | "rol">,
  expediente: Pick<Expediente, "jefeObraId" | "jefesObraIds" | "estado">
): boolean {
  if (usuario.rol !== "jefe_obra") return false;
  if (!esJefeAsignado(usuario.id, expediente)) return false;
  const estados: ExpedienteEstado[] = ["ASIGNADO", "EN_EJECUCION", "PARALIZADO"];
  return estados.includes(expediente.estado);
}

/** El supervisor de frente escribe solo en su frente, dentro de su expediente asignado. */
export function puedeEscribirFrente(
  usuario: Pick<Usuario, "id" | "rol" | "frente" | "expedienteId">,
  expediente: Pick<Expediente, "id" | "jefeObraId" | "jefesObraIds" | "estado">,
  frente: string
): boolean {
  if (usuario.rol === "jefe_obra") return puedeEscribir(usuario, expediente);
  if (usuario.rol !== "supervisor_frente") return false;
  if (usuario.expedienteId !== expediente.id) return false;
  if (!usuario.frente || usuario.frente !== frente) return false;
  const estados: ExpedienteEstado[] = ["ASIGNADO", "EN_EJECUCION", "PARALIZADO"];
  return estados.includes(expediente.estado);
}

/** ¿Quién puede ver un expediente? */
export function puedeVerExpediente(usuario: Usuario, expediente: Expediente): boolean {
  switch (usuario.rol) {
    case "administrador":
    case "gerencia":
      return true;
    case "lider_proyecto":
      return expediente.liderId === usuario.id;
    case "jefe_obra":
      return esJefeAsignado(usuario.id, expediente);
    case "supervisor_frente":
      return usuario.expedienteId === expediente.id;
    case "cliente":
      return Boolean(usuario.obrasCompartidasIds?.includes(expediente.id)) &&
        !["BORRADOR", "LISTO_PARA_ASIGNAR", "ASIGNADO"].includes(expediente.estado);
    default:
      return false;
  }
}

/** El Jefe de Obra no edita el plan: solo propone Solicitudes de Cambio. */
export function puedeEditarPlan(usuario: Pick<Usuario, "id" | "rol">, expediente: Expediente): boolean {
  if (usuario.rol === "administrador") return true;
  if (usuario.rol !== "lider_proyecto") return false;
  return expediente.liderId === usuario.id;
}

/** Gerencia y Cliente consultan, no registran ni aprueban. */
export function esSoloLectura(rol: Rol): boolean {
  return rol === "gerencia" || rol === "cliente";
}

/** Dentro de una obra visible: qué reportes puede abrir cada rol. */
export function puedeVerReporte(
  usuario: Pick<Usuario, "rol" | "frente">,
  reporte: { estado: string; frente: string }
): boolean {
  if (usuario.rol === "cliente") return reporte.estado === "validado";
  if (usuario.rol === "supervisor_frente") return usuario.frente === reporte.frente;
  return true;
}

/** Obra y frente en los que el usuario puede registrar un reporte diario. */
export function opcionesReporte<E extends Pick<Expediente, "id" | "jefeObraId" | "jefesObraIds" | "estado">>(
  usuario: Pick<Usuario, "id" | "rol" | "frente" | "expedienteId">,
  expedientes: E[]
): { expedienteId: string; frente: "civil" | "electromecanico" }[] {
  return expedientes.flatMap((e) =>
    (["civil", "electromecanico"] as const)
      .filter((frente) => puedeEscribirFrente(usuario, e, frente))
      .map((frente) => ({ expedienteId: e.id, frente }))
  );
}

/** Guardia de rutas por rol (matriz §C del pliego). El menú sale de aquí. */
export const RUTAS_POR_ROL: Record<Rol, string[]> = {
  /* gestiona usuarios y parámetros; no opera obras */
  administrador: ["panel", "usuarios", "config", "indicadores", "bitacora", "organigrama", "alertas", "outbox", "acerca"],
  /* consulta todo lo de las obras, sin escribir */
  gerencia: ["panel", "control", "informe", "expedientes", "expediente", "reportes", "reporte", "curva-s", "costos", "recursos", "actas", "indicadores", "organigrama", "alertas", "outbox", "acerca"],
  lider_proyecto: ["panel", "control", "informe", "expedientes", "expediente", "reportes", "reporte", "validar", "tareo", "equipos", "materiales", "ordenes", "nc", "hse", "curva-s", "costos", "recursos", "actas", "indicadores", "bitacora", "organigrama", "alertas", "outbox", "acerca"],
  jefe_obra: ["panel", "control", "informe", "expedientes", "expediente", "reportes", "reporte", "tareo", "equipos", "materiales", "ordenes", "nc", "hse", "curva-s", "recursos", "organigrama", "alertas", "outbox", "acerca"],
  supervisor_frente: ["panel", "control", "reportes", "reporte", "tareo", "equipos", "materiales", "hse", "curva-s", "organigrama", "alertas", "outbox", "acerca"],
  cliente: ["panel", "informe", "cliente", "reporte", "curva-s", "alertas", "outbox", "acerca"],
};

export function rutaPermitida(rol: Rol, seccion: string): boolean {
  return RUTAS_POR_ROL[rol].includes(seccion);
}

/** Expedientes a los que un usuario puede navegar directamente. */
export function filtroExpedientesPorRol(
  usuario: Usuario,
  expedientes: Expediente[],
  _supervision?: { expedienteId?: string }
): Expediente[] {
  return expedientes.filter((e) => puedeVerExpediente(usuario, e));
}

void puedeEditarPlan;
