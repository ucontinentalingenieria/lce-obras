/*
 * Costos y valorización (sección 7, reglas 11–12).
 * costoReal por partida = HH × tarifa + materiales × precio + equipos × tarifa.
 * Presupuesto por partida = precio referencial (nace de la propuesta económica).
 * Desvío = costo real − valor ganado (presupuesto × avance validado).
 */
import type { LineaBase, Partida, ReporteDiario, Tareo, Recurso, Valorizacion } from "../types";
import { manoDeObraPorPartida } from "./manoDeObra";

/** Tarifa referencial de mano de obra (USD/HH) — valor demo configurable. */
export const TARIFA_HH_REFERENCIAL = 4.5;

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Total sin IGV de la propuesta: suma de componentes redondeados
 * (costo directo + GG + utilidad), igual que la propuesta económica del Excel.
 * Evita el sesgo de redondeo de `cd × (1 + gg + ut)` — la demo debe mostrar
 * exactamente USD 48,878.07 para la línea base sembrada.
 */
export function totalSinIGV(
  lb: Pick<LineaBase, "costoDirecto" | "gastosGeneralesPct" | "utilidadPct">
): number {
  const cd = lb.costoDirecto;
  return r2(cd + r2((cd * lb.gastosGeneralesPct) / 100) + r2((cd * lb.utilidadPct) / 100));
}

export interface CostoPartida {
  partidaId: string;
  hh: number;
  costoHH: number;
  costoMateriales: number;
  costoEquipos: number;
  costoReal: number;
  presupuestado: number;
  ganado: number;
  desvio: number;
  desvioPct: number | null;
}

export function costoPorPartida(
  partidasNivel2: Partida[],
  reportes: ReporteDiario[],
  tareos: Tareo[],
  recursos: Recurso[]
): CostoPartida[] {
  const recursoPorId: Record<string, Recurso | undefined> = {};
  for (const r of recursos) recursoPorId[r.id] = r;

  const hhPartida = manoDeObraPorPartida(partidasNivel2, reportes, tareos);

  // Materiales y equipos por partida: el consumo validado del día se prorratea
  // entre las partidas con avance de ese reporte, según su peso en el grupo.
  const matPartida: Record<string, Record<string, number>> = {};
  const eqPartida: Record<string, Record<string, number>> = {};
  const metradoPartida: Record<string, number> = {};

  for (const r of reportes) {
    if (r.estado !== "validado") continue;
    for (const a of r.avances ?? []) {
      metradoPartida[a.partidaId] = (metradoPartida[a.partidaId] ?? 0) + a.metradoDia;
    }
    const idsConAvance = (r.avances ?? []).filter((a) => a.metradoDia > 0).map((a) => a.partidaId);
    if (!idsConAvance.length) continue;
    const pesos = partidasNivel2.filter((p) => idsConAvance.includes(p.id));
    const suma = pesos.reduce((s, p) => s + (p.pesoEnGrupo ?? 0), 0);
    if (suma <= 0) continue;
    const asignar = (mapa: Record<string, Record<string, number>>, rid: string, qty: number) => {
      for (const p of pesos) {
        mapa[p.id] = mapa[p.id] ?? {};
        mapa[p.id][rid] = (mapa[p.id][rid] ?? 0) + (qty * (p.pesoEnGrupo ?? 0)) / suma;
      }
    };
    for (const m of r.recursos?.materiales ?? []) asignar(matPartida, m.recursoId, m.cantidad);
    for (const e of r.recursos?.equipos ?? []) asignar(eqPartida, e.recursoId, e.horas);
  }

  return partidasNivel2.map((p) => {
    const hh = hhPartida[p.id] ?? 0;
    const costoMateriales = Object.entries(matPartida[p.id] ?? {}).reduce((s, [rid, qty]) => {
      return s + qty * (recursoPorId[rid]?.precio ?? 0);
    }, 0);
    const costoEquipos = Object.entries(eqPartida[p.id] ?? {}).reduce((s, [rid, h]) => {
      return s + h * (recursoPorId[rid]?.precio ?? 0);
    }, 0);
    const costoHH = hh * TARIFA_HH_REFERENCIAL;
    const costoReal = costoHH + costoMateriales + costoEquipos;
    const presupuestado = p.precioRef ?? 0;
    const avance = Math.min(1, (metradoPartida[p.id] ?? 0) / (p.metradoTotal || 1));
    const ganado = presupuestado * avance;
    const desvio = costoReal - ganado;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    return {
      partidaId: p.id,
      hh: r2(hh),
      costoHH: r2(costoHH),
      costoMateriales: r2(costoMateriales),
      costoEquipos: r2(costoEquipos),
      costoReal: r2(costoReal),
      presupuestado,
      ganado: r2(ganado),
      desvio: r2(desvio),
      desvioPct: ganado > 0 ? Math.round((desvio / ganado) * 1000) / 10 : null,
    };
  });
}

/** Totales de un conjunto de partidas: el desvío compara lo gastado con lo ganado. */
export function totalesCosto(costos: Pick<CostoPartida, "costoReal" | "ganado" | "presupuestado">[]) {
  const sumar = (k: "costoReal" | "ganado" | "presupuestado") =>
    Math.round(costos.reduce((s, c) => s + c[k], 0) * 100) / 100;
  const real = sumar("costoReal");
  const ganado = sumar("ganado");
  const desvio = Math.round((real - ganado) * 100) / 100;
  return {
    presupuestado: sumar("presupuestado"),
    real,
    ganado,
    desvio,
    desvioPct: ganado > 0 ? Math.round((desvio / ganado) * 1000) / 10 : null,
  };
}

/** Valorización solo sobre partidas con avance validado (regla 12). */
export function generarValorizacion(
  proyectoId: string,
  periodo: string,
  partidasNivel2: Partida[],
  reportesValidados: ReporteDiario[]
): Omit<Valorizacion, "id"> {
  const metrado = new Map<string, number>();
  for (const r of reportesValidados) {
    for (const a of r.avances ?? []) {
      metrado.set(a.partidaId, (metrado.get(a.partidaId) ?? 0) + a.metradoDia);
    }
  }
  const lineas = partidasNivel2
    .filter((p) => (metrado.get(p.id) ?? 0) > 0)
    .map((p) => {
      const avanceAcum = Math.min(1, (metrado.get(p.id) ?? 0) / (p.metradoTotal || 1));
      return {
        partidaId: p.id,
        avanceAcum: Math.round(avanceAcum * 10000) / 10000,
        montoAcum: Math.round(avanceAcum * (p.precioRef ?? 0) * 100) / 100,
      };
    });
  return {
    expedienteId: proyectoId,
    periodo,
    estado: "borrador",
    lineas,
    conformidadCliente: { fecha: null, por: null },
    presentadaEn: null,
    syncEstado: "pending",
    versionLocal: 1,
  };
}

export function totalValorizacion(v: Valorizacion): number {
  return Math.round(v.lineas.reduce((s, l) => s + l.montoAcum, 0) * 100) / 100;
}
