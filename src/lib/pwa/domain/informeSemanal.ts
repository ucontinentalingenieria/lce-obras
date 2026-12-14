import type { LineaBase, ReporteDiario, Tareo } from "../types";
import { sumarDias } from "../format";
import { construirCurvaS, lecturaCurvaAlCorte } from "./curvaS";
import { hhTotales } from "./tareo";

export interface SemanaObra {
  numero: number;
  inicio: string;
  fin: string;
}

export function semanasDeObra(programado: readonly { fecha: string }[], reportes: readonly Pick<ReporteDiario, "fecha">[] = []): SemanaObra[] {
  const fechasPlan = programado.map(({ fecha }) => fecha).sort();
  const inicioObra = fechasPlan[0];
  if (!inicioObra) return [];
  const finObra = reportes.reduce((fin, { fecha }) => fecha > fin ? fecha : fin, fechasPlan[fechasPlan.length - 1]);
  const semanas: SemanaObra[] = [];
  for (let inicio = inicioObra; inicio <= finObra; inicio = sumarDias(inicio, 7)) {
    const ultimo = sumarDias(inicio, 6);
    semanas.push({ numero: semanas.length + 1, inicio, fin: ultimo < finObra ? ultimo : finObra });
  }
  return semanas;
}

export function resumirSemana(
  linea: LineaBase, versiones: LineaBase[], reportes: ReporteDiario[], tareos: Tareo[], semana: SemanaObra, hoy: string
) {
  const corte = semana.fin < hoy ? semana.fin : hoy;
  const validados = reportes.filter((r) => r.expedienteId === linea.expedienteId && r.estado === "validado" && r.fecha <= corte);
  const curva = construirCurvaS(linea, validados, { fechaCorte: corte, versiones });
  const lecturaInicio = lecturaCurvaAlCorte(curva, sumarDias(semana.inicio, -1));
  const lectura = lecturaCurvaAlCorte(curva, corte);
  const reportesSemana = validados.filter(({ fecha }) => fecha >= semana.inicio);
  const tareosSemana = tareos.filter((t) => t.expedienteId === linea.expedienteId && t.estado === "validado" && t.fecha >= semana.inicio && t.fecha <= corte);

  const puntosPorFecha = new Map(curva.puntos.map((punto) => [punto.fecha, punto]));
  const filas: { fecha: string; programado: number | null; validado: number | null; reportes: string[]; horas: number | null }[] = [];
  for (let fecha = semana.inicio; fecha <= corte; fecha = sumarDias(fecha, 1)) {
    const punto = puntosPorFecha.get(fecha);
    const delDia = tareosSemana.filter((tareo) => tareo.fecha === fecha);
    filas.push({
      fecha,
      programado: curva.programaComparable ? punto?.programadoDia ?? 0 : null,
      validado: punto?.realDia ?? null,
      reportes: punto?.reportes.map(({ id }) => id) ?? [],
      horas: delDia.length ? delDia.reduce((suma, t) => suma + hhTotales(t), 0) : null,
    });
  }
  const codigoPorId = new Map<string, string>();
  for (const version of versiones) {
    if (version.expedienteId !== linea.expedienteId) continue;
    for (const partida of version.partidas) codigoPorId.set(partida.id, partida.codigo);
  }
  for (const partida of linea.partidas) codigoPorId.set(partida.id, partida.codigo);

  const metrados = new Map<string, number>();
  const paradas = new Map<string, number>();
  const fotos: { id: string; reporteId: string; fecha: string; pie: string }[] = [];
  for (const reporte of reportesSemana) {
    for (const avance of reporte.avances ?? []) {
      const codigo = codigoPorId.get(avance.partidaId);
      if (codigo) metrados.set(codigo, (metrados.get(codigo) ?? 0) + avance.metradoDia);
    }
    for (const parada of reporte.paralizaciones ?? []) paradas.set(parada.motivo, (paradas.get(parada.motivo) ?? 0) + parada.horas);
    for (const evidencia of reporte.evidencias ?? []) fotos.push({ id: evidencia.id, reporteId: reporte.id, fecha: reporte.fecha, pie: evidencia.pie });
  }
  const totalHoras = filas.reduce((suma, fila) => suma + (fila.horas ?? 0), 0);
  return {
    corte, filas, fotos,
    inicio: lecturaInicio.real ?? 0,
    avance: lectura.real,
    programado: lectura.plan,
    desvioPp: lectura.desvioPp,
    diasConReporte: new Set(reportesSemana.map(({ fecha }) => fecha)).size,
    reportes: reportesSemana.length,
    horas: tareosSemana.length ? totalHoras : null,
    partidas: linea.partidas.flatMap(({ codigo, descripcion, unidad }) => {
      const metrado = metrados.get(codigo);
      return metrado ? [{ codigo, descripcion, unidad, metrado }] : [];
    }),
    paradas: [...paradas.entries()].map(([motivo, horas]) => ({ motivo, horas })),
  };
}
