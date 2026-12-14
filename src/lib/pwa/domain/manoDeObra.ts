/*
 * Horas-hombre por partida.
 *  1. Si el tareo anota la partida de un trabajador, sus horas van a esa partida.
 *  2. El resto de horas de cada reporte VALIDADO se reparte entre las partidas
 *     con avance ese día según su peso (igual que materiales y equipos); un día
 *     sin avance se reparte entre las partidas de su frente.
 */
import type { Partida, ReporteDiario, Tareo } from "../types";
import { hhPorPartida } from "./tareo";

export function manoDeObraPorPartida(
  partidas: Partida[],
  reportes: ReporteDiario[],
  tareos: Tareo[]
): Record<string, number> {
  const hh: Record<string, number> = { ...hhPorPartida(tareos) };

  const yaAsignados = new Set<string>();
  for (const t of tareos) {
    for (const r of t.registros) {
      if (r.partidaId && (r.estado === "presente" || r.estado === "reasignado")) {
        yaAsignados.add(`${t.expedienteId}|${t.fecha}|${r.personalId}`);
      }
    }
  }

  for (const r of reportes) {
    if (r.estado !== "validado") continue;
    const horas = (r.personal ?? [])
      .filter((p) => !yaAsignados.has(`${r.expedienteId}|${r.fecha}|${p.personalId}`))
      .reduce((s, p) => s + (p.horas || 0), 0);
    if (horas <= 0) continue;

    const conAvance = new Set((r.avances ?? []).filter((a) => a.metradoDia > 0).map((a) => a.partidaId));
    let destino = partidas.filter((p) => conAvance.has(p.id));
    if (!destino.length) {
      destino = partidas.filter((p) => p.frente === r.frente && r.expedienteId === p.expedienteId);
    }
    const suma = destino.reduce((s, p) => s + (p.pesoEnGrupo ?? 0), 0);
    if (suma <= 0) continue;
    for (const p of destino) hh[p.id] = (hh[p.id] ?? 0) + (horas * (p.pesoEnGrupo ?? 0)) / suma;
  }
  return hh;
}
