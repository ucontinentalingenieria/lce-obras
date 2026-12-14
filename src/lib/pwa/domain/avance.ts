/*
 * Reglas de negocio: avance por metrados y pesos (sección 7, reglas 1–5).
 * Todas las funciones son puras para poder verificarse con facilidad.
 */
import type { Partida, ReporteDiario } from "../types";

/** Regla 1 — Avance de una tarea (nivel 2): fracción 0..1 */
export function avanceTarea(metradoEjecutadoAcum: number, metradoTotal: number): number {
  if (!metradoTotal || metradoTotal <= 0) return 0;
  return Math.min(1, metradoEjecutadoAcum / metradoTotal);
}

/** Regla 2 — Avance de un grupo (nivel 1): Σ (pesoEnGrupo_i × avanceTarea_i) */
export function avanceGrupo(
  tareas: Partida[],
  ejecutadoPorTarea: Record<string, number>
): number {
  let acc = 0;
  for (const t of tareas) {
    const peso = t.pesoEnGrupo ?? 0;
    acc += peso * avanceTarea(ejecutadoPorTarea[t.id] ?? 0, t.metradoTotal ?? 0);
  }
  return Math.min(1, acc);
}

/** Regla 3 — Avance de obra: Σ (peso_grupo_j × avanceGrupo_j) */
export function avanceObra(
  grupos: { id: string; peso?: number }[], // nivel 1
  avancePorGrupo: Record<string, number>
): number {
  let acc = 0;
  for (const g of grupos) acc += (g.peso ?? 0) * (avancePorGrupo[g.id] ?? 0);
  return acc;
}

/** Metrado acumulado por tarea a partir de reportes (cualquier estado o filtrado).
 *  Recibe solo partidas de nivel 2 (tareas). */
export function metradoAcumulado(
  partidas: Partida[],
  reportes: Pick<ReporteDiario, "avances">[]
): Record<string, number> {
  const acc: Record<string, number> = {};
  for (const p of partidas) {
    if (p.nivel === undefined || p.nivel === 2) acc[p.id] = 0;
  }
  for (const r of reportes) {
    for (const a of r.avances ?? []) {
      if (acc[a.partidaId] !== undefined) acc[a.partidaId] += a.metradoDia || 0;
    }
  }
  return acc;
}

/** Regla 4 — Avance del día: avanceObra(hoy) − avanceObra(ayer). */
export function avanceDia(
  avanceObraHoy: number,
  avanceObraAyer: number
): number {
  return Math.max(0, avanceObraHoy - avanceObraAyer);
}

/** Regla 5 — Pesos automáticos desde precios (retorna pesos normalizados por grupo). */
export function calcularPesosDesdePrecios(
  tareas: { id: string; precio: number }[]
): Record<string, number> {
  const total = tareas.reduce((s, t) => s + Math.max(0, t.precio), 0);
  const pesos: Record<string, number> = {};
  if (total <= 0) {
    const uni = tareas.length ? 1 / tareas.length : 0;
    for (const t of tareas) pesos[t.id] = uni;
    return pesos;
  }
  for (const t of tareas) pesos[t.id] = Math.max(0, t.precio) / total;
  return pesos;
}

/** Valida que los pesos de un nivel sumen ~1 (tolerancia por redondeo). */
export function pesosValidos(pesos: number[], tolerancia = 0.001): boolean {
  const s = pesos.reduce((a, b) => a + b, 0);
  return Math.abs(s - 1) <= tolerancia;
}

/** Suma de horas de paralización por motivo. */
export function horasParalizacion(
  reportes: Pick<ReporteDiario, "paralizaciones">[],
  motivo?: string
): number {
  let h = 0;
  for (const r of reportes) {
    for (const p of r.paralizaciones ?? []) {
      if (!motivo || p.motivo === motivo) h += p.horas || 0;
    }
  }
  return Math.round(h * 100) / 100;
}
