/*
 * Revisión de la línea base por una solicitud de cambio de metrado aprobada.
 * Solo cambia la partida afectada: su costo varía (metrado nuevo − anterior) ×
 * precio unitario, y el costo directo varía lo mismo (se respeta el redondeo
 * del presupuesto original). Los pesos se recalculan con los nuevos costos.
 */
import type { LineaBase } from "../types";

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

export function revisarMetrado(
  lb: LineaBase,
  partidaId: string,
  metradoNuevo: number
): Pick<LineaBase, "partidas" | "grupos" | "costoDirecto"> {
  let delta = 0;
  const conMetrado = lb.partidas.map((p) => {
    if (p.id !== partidaId) return p;
    const precioUnit = p.precioUnit || p.precioRef / (p.metrado || 1);
    const precioRef = r2(p.precioRef + (metradoNuevo - p.metrado) * precioUnit);
    delta = precioRef - p.precioRef;
    return { ...p, metrado: metradoNuevo, precioRef };
  });

  const costoGrupo: Record<string, number> = {};
  for (const p of conMetrado) costoGrupo[p.grupoId] = (costoGrupo[p.grupoId] ?? 0) + p.precioRef;
  const sumaGrupos = Object.values(costoGrupo).reduce((s, v) => s + v, 0);

  return {
    partidas: conMetrado.map((p) => ({ ...p, peso: r4(p.precioRef / (costoGrupo[p.grupoId] || 1)) })),
    grupos: lb.grupos.map((g) => ({ ...g, peso: sumaGrupos > 0 ? r4((costoGrupo[g.id] ?? 0) / sumaGrupos) : g.peso })),
    costoDirecto: r2(lb.costoDirecto + delta),
  };
}

/** Metrado «de» una solicitud: el guardado al resolverla o, si sigue pendiente, el vigente. */
export function metradoAnteriorDe(sc: { metradoAnterior?: number }, vigente: number): number {
  return sc.metradoAnterior ?? vigente;
}
