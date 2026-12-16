/*
 * Telemetría para la tesis (sección 9) — registro silencioso de eventos y
 * cálculo de los indicadores que alimentan la investigación.
 */
import type { Cuadrilla, MetricaEvento, ReporteDiario, Tareo } from "./types";
import { esCopiaPendiente } from "./domain/rectificacion";
import * as idb from "./db";
import { pendiente } from "./actividad";

export async function registrarEvento(tipo: string, datos: Record<string, unknown>): Promise<void> {
  const ev: MetricaEvento = {
    id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    tipo,
    fecha: new Date().toISOString(),
    datos,
  };
  const autor = await idb.kvGet<string>("usuarioActual");
  await idb.lote([{store:"telemetria",id:ev.id,valor:ev}, ...(autor ? [pendiente("telemetria",autor,ev)] : [])]);
}

export const getEventos = () => idb.todos<MetricaEvento>("telemetria");

/** Acumula tiempo activo de edición (pausas > 5 min no cuentan). */
export function sumarSegundosActivos(previos: number, ultimoRegistroISO: string | undefined, ahora = new Date()): number {
  if (!ultimoRegistroISO) return previos + 15; // primer tick estimado
  const ultimo = new Date(ultimoRegistroISO).getTime();
  const delta = (ahora.getTime() - ultimo) / 1000;
  if (delta <= 0) return previos;
  if (delta > 5 * 60) return previos + 15; // pausa larga: cuenta un tick mínimo
  return previos + delta;
}

export interface Metricas {
  tiempoMedioElaboracionMin: number | null;
  pctDentroJornada: number | null;
  desvioAvanceMedioPp: number | null;
  erroresConsolidacion: number;
  pctPartidasConEvidencia: number | null;
  exactitudHHPct: number | null;
  tiempoCierreTareoMin: number | null;
  desvioCostosPct: number | null;
  opsSinConflictoPct: number | null;
  totalReportes: number;
}

export function calcularMetricas(
  reportes: ReporteDiario[],
  tareos: Tareo[],
  desvioCostosPctTotal: number | null,
  opsSincronizadas: { total: number; sinConflicto: number } | null,
  cuadrillas: Pick<Cuadrilla, "id" | "frente">[] = []
): Metricas {
  const enviados = reportes.filter((r) => r.estado !== "borrador" && !r.rectificadoDe);
  const conTiempo = enviados.filter((r) => r.telemetria?.segundosEdicion);
  const tiempoMedio = conTiempo.length
    ? conTiempo.reduce((s, r) => s + (r.telemetria.segundosEdicion ?? 0), 0) / conTiempo.length / 60
    : null;

  const conJornada = enviados.filter((r) => r.telemetria?.dentroDeJornada !== undefined);
  const pctJornada = conJornada.length
    ? conJornada.filter((r) => r.telemetria.dentroDeJornada).length / conJornada.length
    : null;

  // Desvío entre avance enviado y verificado: casos de rectificación
  const rectificados = reportes.filter((r) => r.rectificadoDe);
  const desvios: number[] = [];
  for (const rec of rectificados) {
    if (rec.estado === "borrador" || rec.estado === "devuelto") continue; // copia aún sin corregir
    const orig = reportes.find((r) => r.id === rec.rectificadoDe);
    if (orig) desvios.push(Math.abs(rec.avanceDia - orig.avanceDia) * 100);
  }
  const desvioMedio = desvios.length ? desvios.reduce((a, b) => a + b, 0) / desvios.length : null;

  // % de partidas con avance del día que tienen ≥ 1 foto
  let partidasConAvance = 0;
  let partidasConFoto = 0;
  for (const r of reportes) {
    if (r.estado === "borrador") continue;
    const conAvance = (r.avances ?? []).filter((a) => a.metradoDia > 0).map((a) => a.partidaId);
    partidasConAvance += conAvance.length;
    const conFoto = new Set((r.evidencias ?? []).filter((e) => conAvance.includes(e.partidaId)).map((e) => e.partidaId));
    partidasConFoto += conFoto.size;
  }

  // Exactitud de HH: tareo vs reporte
  const diffs: number[] = [];
  for (const t of tareos) {
    const frente = cuadrillas.find((c) => c.id === t.cuadrillaId)?.frente;
    const rep = reportes.find(
      (r) =>
        r.expedienteId === t.expedienteId && r.fecha === t.fecha && r.frente === frente &&
        r.estado !== "borrador" && r.estado !== "rectificado" && !esCopiaPendiente(r)
    );
    if (!rep) continue;
    const hhTareo = t.registros
      .filter((x) => x.estado === "presente" || x.estado === "reasignado")
      .reduce((s, x) => s + x.horasNormales + x.horasExtra, 0);
    const hhRep = (rep.personal ?? []).reduce((s, p) => s + p.horas, 0);
    if (hhTareo > 0) diffs.push(Math.abs(hhTareo - hhRep) / hhTareo);
  }
  const exactitudHH = diffs.length ? (1 - diffs.reduce((a, b) => a + b, 0) / diffs.length) * 100 : null;

  // Tiempo de cierre de tareo: validadoEn − enviadoEn
  const cierres: number[] = [];
  for (const t of tareos) {
    if (t.telemetria?.validadoEn && t.telemetria?.enviadoEn) {
      cierres.push((new Date(t.telemetria.validadoEn).getTime() - new Date(t.telemetria.enviadoEn).getTime()) / 60000);
    }
  }
  const cierreMedio = cierres.length ? cierres.reduce((a, b) => a + b, 0) / cierres.length : null;

  return {
    tiempoMedioElaboracionMin: tiempoMedio !== null ? Math.round(tiempoMedio * 10) / 10 : null,
    pctDentroJornada: pctJornada !== null ? Math.round(pctJornada * 1000) / 10 : null,
    desvioAvanceMedioPp: desvioMedio !== null ? Math.round(desvioMedio * 100) / 100 : null,
    erroresConsolidacion: rectificados.length,
    pctPartidasConEvidencia: partidasConAvance ? Math.round((partidasConFoto / partidasConAvance) * 1000) / 10 : null,
    exactitudHHPct: exactitudHH !== null ? Math.round(exactitudHH * 10) / 10 : null,
    tiempoCierreTareoMin: cierreMedio !== null ? Math.round(cierreMedio) : null,
    desvioCostosPct: desvioCostosPctTotal,
    opsSinConflictoPct:
      opsSincronizadas && opsSincronizadas.total > 0
        ? Math.round((opsSincronizadas.sinConflicto / opsSincronizadas.total) * 1000) / 10
        : null,
    totalReportes: reportes.length,
  };
}

/** Operaciones de la cola ya sincronizadas y cuántas no tuvieron conflicto. */
export function resumenSincronizacion(eventos: MetricaEvento[]): { total: number; sinConflicto: number } {
  const ops = eventos.filter((e) => e.tipo === "sync_op");
  return { total: ops.length, sinConflicto: ops.filter((e) => !e.datos.conflicto).length };
}

/** Puntaje SUS (0–100): 10 ítems escala 1–5; ítems impares invertidos. */
export function puntajeSUS(respuestas: number[]): number | null {
  if (respuestas.length !== 10 || respuestas.some((r) => !r)) return null;
  let s = 0;
  respuestas.forEach((r, i) => {
    s += i % 2 === 0 ? r - 1 : 5 - r;
  });
  return Math.round(s * 2.5 * 10) / 10;
}
