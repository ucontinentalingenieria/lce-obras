/*
 * Código de verificación de reportes firmados (v3).
 * SHA-256 sobre los campos que hacen único al envío: id, versión, estado,
 * fecha, avance y firma. Permite validar integridad sin backend (arbitraje).
 */
import type { ReporteDiario } from "../types";

async function sha256(texto: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Código corto tipo "LCE-4F2A91C0B7" para imprimir en el reporte. */
export async function codigoVerificacion(r: ReporteDiario): Promise<string> {
  const base = [
    r.id,
    r.expedienteId,
    r.fecha,
    r.numero,
    r.frente,
    r.estado,
    r.avanceAcumulado.toFixed(4),
    r.autorId ?? "",
    r.firmaJefe?.hash ?? "",
  ].join("|");
  const h = await sha256("lce-obras::reporte::" + base);
  return "LCE-" + h.slice(0, 10).toUpperCase();
}

/** Hash completo (para firmas y actas). */
export async function hashEntidad(prefix: string, partes: (string | number)[]): Promise<string> {
  return sha256(prefix + "::" + partes.join("|"));
}
