import type { Expediente } from "../types";

// Las listas generales y las bandejas mantienen su alcance de varias obras.
const POR_OBRA = new Set([
  "panel", "cliente", "control", "curva-s", "informe", "costos",
  "tareo", "equipos", "ordenes", "materiales", "nc", "hse", "actas",
]);

export function idObraEnRuta([seccion, id, obraNueva]: string[]): string | undefined {
  if (seccion === "reporte" && id === "nuevo") return obraNueva;
  if (POR_OBRA.has(seccion) || ["expediente", "reportes", "recursos"].includes(seccion)) return id;
}

/** Recibe únicamente la obra visible seleccionada en la ruta actual. */
export function destinoDeMenu(hash: string, obra: Pick<Expediente, "id" | "estado"> | null): string {
  if (!obra || obra.estado === "BORRADOR" || !POR_OBRA.has(hash.slice(2))) return hash;
  return hash + "/" + obra.id;
}
