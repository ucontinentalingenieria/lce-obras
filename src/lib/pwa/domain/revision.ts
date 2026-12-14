import { puedeEscribirFrente } from "./permisos";
import type { Expediente, ReporteDiario, Usuario } from "../types";

type EstadoRevision = Pick<ReporteDiario, "estado" | "revisionJefe">;

export function esBorradorEditable(reporte: EstadoRevision): boolean {
  return reporte.estado === "borrador" || reporte.estado === "devuelto";
}

export function esperaRevisionJefe(reporte: EstadoRevision): boolean {
  return esBorradorEditable(reporte) && Boolean(reporte.revisionJefe);
}

export function puedeEditarReporte(usuario: Usuario, obra: Expediente, reporte: Pick<ReporteDiario, "estado" | "frente" | "revisionJefe">): boolean {
  return esBorradorEditable(reporte) && puedeEscribirFrente(usuario, obra, reporte.frente) &&
    (usuario.rol !== "supervisor_frente" || !esperaRevisionJefe(reporte));
}
