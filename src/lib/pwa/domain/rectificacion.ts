/*
 * Rectificación de un reporte validado (regla 13). El Líder no corrige metrados:
 * abre una copia que vuelve al Jefe de Obra como «Devuelto». El original sigue
 * vigente hasta que la corrección se valida; ahí queda «Rectificado».
 */
import type { ReporteDiario } from "../types";

/** Copia de rectificación que todavía no se valida. */
export const esCopiaPendiente = (r: Pick<ReporteDiario, "rectificadoDe" | "estado">): boolean =>
  Boolean(r.rectificadoDe) && r.estado !== "validado" && r.estado !== "rectificado";

/** Reportes que cuentan para acumulados: sin reemplazados ni correcciones abiertas. */
export function reportesVigentes<T extends Pick<ReporteDiario, "rectificadoDe" | "estado">>(reportes: T[]): T[] {
  return reportes.filter((r) => r.estado !== "rectificado" && !esCopiaPendiente(r));
}

export function crearCopiaRectificacion(
  original: ReporteDiario,
  { id, motivo, usuarioId, ahora }: { id: string; motivo: string; usuarioId: string; ahora: string }
): ReporteDiario {
  return {
    ...original,
    id,
    estado: "devuelto",
    rectificadoDe: original.id,
    motivoRectificacion: motivo,
    observaciones: motivo,
    firmaJefe: null,
    validadoPorId: undefined,
    conformidadCliente: { estado: "pendiente", por: null, en: null, comentario: "" },
    creadoPor: usuarioId,
    creadoEn: ahora,
    versionLocal: 0,
    telemetria: {
      ...original.telemetria,
      inicioEdicion: ahora,
      finEdicion: undefined,
      enviadoEn: undefined,
      validadoEn: undefined,
    },
  };
}
