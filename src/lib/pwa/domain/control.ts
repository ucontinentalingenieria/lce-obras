/*
 * Datos de la pantalla «Control de obra»: cronograma por partida, calendario,
 * causas de paralización y curva de costos. Solo cálculo, sin interfaz.
 */
import type { LineaBase, Partida, Recurso, ReporteDiario, Tareo } from "../types";
import { costoPorPartida, totalesCosto } from "./costos";
import { reportesVigentes } from "./rectificacion";

type Rango = { ini: number; fin: number };

export interface FilaGantt {
  id: string;
  codigo: string;
  descripcion: string;
  grupoId: string;
  plan: Rango | null;
  /** Primer y último día con avance validado. */
  real: Rango | null;
  avance: number; // 0..1
  esperado: number | null; // 0..1 al día de corte
  estado: "terminada" | "atrasada" | "en_plazo" | "pendiente" | "sin_programa";
}

/** Margen antes de marcar una partida como atrasada. */
const TOLERANCIA = 0.05;

export function ventanasPartidas(lb: Pick<LineaBase, "partidas">, reportes: ReporteDiario[], diaCorte: number): FilaGantt[] {
  const validados = reportesVigentes(reportes).filter((r) => r.estado === "validado");
  return lb.partidas.map((p) => {
    let ejecutado = 0;
    const dias: number[] = [];
    for (const r of validados) {
      for (const a of r.avances ?? []) {
        if (a.partidaId !== p.id || a.metradoDia <= 0) continue;
        ejecutado += a.metradoDia;
        dias.push(r.numero);
      }
    }
    const avance = p.metrado > 0 ? Math.min(1, Math.round((ejecutado / p.metrado) * 1000) / 1000) : 0;
    const plan = p.diaInicio && p.diaFin && p.diaInicio > 0 && p.diaFin >= p.diaInicio
      ? { ini: p.diaInicio, fin: p.diaFin } : null;
    const esperado = plan ? Math.min(1, Math.max(0, (diaCorte - plan.ini + 1) / (plan.fin - plan.ini + 1))) : null;
    const estado: FilaGantt["estado"] =
      avance >= 0.999 ? "terminada"
      : esperado === null ? "sin_programa"
      : esperado === 0 && avance === 0 ? "pendiente"
      : avance < esperado - TOLERANCIA ? "atrasada"
      : "en_plazo";
    return {
      id: p.id, codigo: p.codigo, descripcion: p.descripcion, grupoId: p.grupoId, plan,
      real: dias.length ? { ini: Math.min(...dias), fin: Math.max(...dias) } : null,
      avance, esperado, estado,
    };
  });
}

export interface DiaObra {
  dia: number;
  fecha: string;
  estado: "validado" | "enviado" | "borrador" | "sin_reporte";
  clima: "lluvia" | "tormenta" | null;
  horasParadas: number;
  reportes: ReporteDiario[];
}

/** El día toma el estado del reporte que más falta por completar. */
export function calendarioObra(programado: { dia: number; fecha: string }[], reportes: ReporteDiario[]): DiaObra[] {
  const vigentes = reportesVigentes(reportes);
  return programado.map(({ dia, fecha }) => {
    const delDia = vigentes.filter((r) => r.fecha === fecha);
    const estado: DiaObra["estado"] = !delDia.length
      ? "sin_reporte"
      : delDia.some((r) => r.estado === "borrador" || r.estado === "devuelto")
        ? "borrador"
        : delDia.some((r) => r.estado === "enviado") ? "enviado" : "validado";
    const condiciones = delDia.map((r) => r.clima?.condicion);
    return {
      dia, fecha, estado,
      clima: condiciones.includes("tormenta") ? "tormenta" : condiciones.includes("lluvia") ? "lluvia" : null,
      horasParadas: delDia.reduce((s, r) => s + (r.paralizaciones ?? []).reduce((h, p) => h + (p.horas || 0), 0), 0),
      reportes: delDia,
    };
  });
}

export interface CausaParada {
  motivo: string;
  horas: number;
  acumulado: number; // 0..1
  reportes: ReporteDiario[];
}

export function paretoParalizaciones(reportes: ReporteDiario[]): CausaParada[] {
  const porMotivo = new Map<string, { horas: number; reportes: ReporteDiario[] }>();
  for (const r of reportesVigentes(reportes)) {
    if (r.estado !== "validado" && r.estado !== "enviado") continue;
    for (const p of r.paralizaciones ?? []) {
      const e = porMotivo.get(p.motivo) ?? { horas: 0, reportes: [] };
      e.horas += p.horas || 0;
      e.reportes.push(r);
      porMotivo.set(p.motivo, e);
    }
  }
  const ordenado = [...porMotivo].sort((a, b) => b[1].horas - a[1].horas);
  const total = ordenado.reduce((s, [, e]) => s + e.horas, 0);
  let suma = 0;
  return ordenado.map(([motivo, e]) => {
    suma += e.horas;
    return { motivo, horas: e.horas, acumulado: total ? Math.round((suma / total) * 1000) / 1000 : 0, reportes: e.reportes };
  });
}

export interface DiaCosto {
  dia: number;
  fecha: string;
  planificado: number;
  ganado: number | null;
  real: number | null;
}

/** Planificado, ganado y real acumulados; sin reportes validados posteriores no se dibuja. */
export function serieCostos(
  partidas: Partida[],
  reportes: ReporteDiario[],
  tareos: Tareo[],
  recursos: Recurso[],
  programado: { dia: number; fecha: string; programadoAcum: number }[]
): DiaCosto[] {
  const presupuesto = partidas.reduce((s, p) => s + (p.precioRef ?? 0), 0);
  const validados = reportesVigentes(reportes).filter((r) => r.estado === "validado");
  const fechasValidadas = new Set(validados.map((r) => r.fecha));
  return programado.map(({ dia, fecha, programadoAcum }) => {
    const base = { dia, fecha, planificado: Math.round(presupuesto * programadoAcum * 100) / 100 };
    if (!fechasValidadas.has(fecha)) return { ...base, ganado: null, real: null };
    const t = totalesCosto(
      costoPorPartida(partidas, validados.filter((r) => r.fecha <= fecha), tareos.filter((x) => x.fecha <= fecha), recursos)
    );
    return { ...base, ganado: t.ganado, real: t.real };
  });
}
