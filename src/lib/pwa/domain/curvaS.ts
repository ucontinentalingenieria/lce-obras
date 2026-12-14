/*
 * Curva S e indicadores (§G del prompt adicional).
 * La curva real se calcula de forma INDEPENDIENTE desde los metrados de los
 * reportes VALIDADOS y la línea base vigente: los días sin reporte validado
 * quedan vacíos (sin relleno ni arrastre).
 */
import type { LineaBase, PuntoCurva, ReporteDiario } from "../types";
import { sumarDias, fmtFecha } from "../format";
import { reportesVigentes } from "./rectificacion";

export interface CurvaRes {
  puntos: PuntoCurva[];
  programaComparable: boolean;
  programadoAcumFinal: number;
  realAcumUltimoValidado: number | null;
  diaUltimoValidado: number | null;
  fechaUltimoValidado: string | null;
  desvioPpActual: number | null;
  idcActual: number | null;
  etiqueta: "Adelantado" | "En plazo" | "Atrasado" | "Sin datos";
  proyeccionFecha: string | null;
  diasAtraso: number | null;
  valorGanado: number | null;
  valorPlanificado: number | null;
}

const r4 = (n: number) => Math.round(n * 10000) / 10000;
const r2 = (n: number) => Math.round(n * 100) / 100;

interface OpcionesCurva {
  incluirPendientes?: boolean;
  fechaCorte?: string;
  diasProyeccion?: number;
  partidasIds?: readonly string[];
  versiones?: readonly LineaBase[];
}

function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(hasta + "T12:00:00Z") - Date.parse(desde + "T12:00:00Z")) / 86400000);
}

/** El plan se registra por obra. Los alcances parciales miden su propio avance sin estimar un plan por partida. */
export function construirCurvaS(
  lb: LineaBase,
  reportes: ReporteDiario[],
  opciones: OpcionesCurva = {}
): CurvaRes {
  const programado = [...lb.programado].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const ids = opciones.partidasIds && new Set(opciones.partidasIds);
  const programaComparable = !ids && programado.length > 0;
  const pesosPorGrupo = new Map(lb.grupos.map((grupo) => [grupo.id, grupo.peso]));
  const partidas = lb.partidas
    .filter((partida) => !ids || ids.has(partida.id))
    .map((partida) => ({ ...partida, pesoEnObra: (pesosPorGrupo.get(partida.grupoId) ?? 0) * partida.peso }));
  const pesoAlcance = ids ? partidas.reduce((suma, partida) => suma + partida.pesoEnObra, 0) : 1;
  const partidasPorId = new Map(partidas.map((partida) => [partida.id, partida]));
  const destinoPorCodigo = new Map(partidas.map((partida) => [partida.codigo, partida.id]));
  const equivalencias = new Map<string, string>();
  for (const version of opciones.versiones ?? []) {
    if (version.expedienteId !== lb.expedienteId) continue;
    for (const partida of version.partidas) {
      const enDestino = destinoPorCodigo.get(partida.codigo);
      if (enDestino) equivalencias.set(partida.id, enDestino);
    }
  }

  const fuentesPorFecha = new Map<string, ReporteDiario[]>();
  for (const reporte of reportesVigentes(reportes)) {
    if (reporte.expedienteId !== lb.expedienteId || (opciones.fechaCorte && reporte.fecha > opciones.fechaCorte)) continue;
    if (reporte.estado !== "validado" && !(opciones.incluirPendientes && ["enviado", "borrador"].includes(reporte.estado))) continue;
    if (!Number.isFinite(diasEntre(reporte.fecha, reporte.fecha))) continue;
    const avances = (reporte.avances ?? [])
      .map((avance) => partidasPorId.has(avance.partidaId)
        ? avance
        : { ...avance, partidaId: equivalencias.get(avance.partidaId) ?? avance.partidaId })
      .filter((avance) => partidasPorId.has(avance.partidaId));
    if (ids && !avances.length) continue;
    const fuentes = fuentesPorFecha.get(reporte.fecha) ?? [];
    fuentes.push({ ...reporte, avances });
    fuentesPorFecha.set(reporte.fecha, fuentes);
  }

  const planPorFecha = new Map(programado.map((plan) => [plan.fecha, plan]));
  const fechas = [...new Set([...planPorFecha.keys(), ...fuentesPorFecha.keys()])].sort();
  const inicio = programado[0]?.fecha ?? fechas[0];
  const ejecutado = new Map<string, number>();
  let programaAcum = 0;
  let acumuladoAnterior = 0;
  const puntos: PuntoCurva[] = fechas.map((fecha) => {
    const plan = planPorFecha.get(fecha);
    if (plan && programaComparable) programaAcum = plan.programadoAcum;
    const fuentes = fuentesPorFecha.get(fecha) ?? [];
    for (const fuente of fuentes) {
      for (const avance of fuente.avances) {
        ejecutado.set(avance.partidaId, (ejecutado.get(avance.partidaId) ?? 0) + avance.metradoDia);
      }
    }
    const realAcum = fuentes.length && pesoAlcance > 0
      ? r4(partidas.reduce((suma, partida) => {
        const realizado = Math.max(0, ejecutado.get(partida.id) ?? 0);
        const avance = partida.metrado > 0 ? Math.min(1, realizado / partida.metrado) : 0;
        return suma + partida.pesoEnObra * avance;
      }, 0) / pesoAlcance)
      : null;
    const realDia = realAcum === null ? null : r4(realAcum - acumuladoAnterior);
    if (realAcum !== null) acumuladoAnterior = realAcum;
    return {
      dia: diasEntre(inicio, fecha) + 1,
      fecha,
      programadoDia: programaComparable ? plan?.programadoDia ?? 0 : 0,
      programadoAcum: programaAcum,
      realDia,
      realAcum,
      desvioPp: programaComparable && realAcum !== null ? r4(realAcum - programaAcum) : null,
      idc: programaComparable && realAcum !== null ? idc(realAcum, programaAcum) : null,
      reportes: fuentes.map(({ id, estado }) => ({ id, estado })),
    };
  });

  const ultimo = puntos.findLast((punto) => punto.realAcum !== null);
  const real = ultimo?.realAcum ?? null;
  const plan = ultimo && programaComparable ? ultimo.programadoAcum : null;
  const indice = ultimo?.idc ?? null;
  const proyeccion = calcularProyeccion(
    programaComparable && !opciones.incluirPendientes ? puntos : [],
    programado.at(-1)?.fecha,
    opciones.diasProyeccion
  );
  return {
    puntos,
    programaComparable,
    programadoAcumFinal: programaComparable ? programado.at(-1)?.programadoAcum ?? 0 : 0,
    realAcumUltimoValidado: real,
    diaUltimoValidado: ultimo?.dia ?? null,
    fechaUltimoValidado: ultimo?.fecha ?? null,
    desvioPpActual: ultimo?.desvioPp ?? null,
    idcActual: indice,
    etiqueta: estadoDelCronograma(indice),
    ...proyeccion,
    valorGanado: programaComparable && real !== null ? r2(real * lb.costoDirecto) : null,
    valorPlanificado: plan !== null ? r2(plan * lb.costoDirecto) : null,
  };
}

function calcularProyeccion(puntos: PuntoCurva[], fechaFin?: string, diasConfigurados = 5) {
  const ventana = Number.isFinite(diasConfigurados) && diasConfigurados >= 1 ? Math.floor(diasConfigurados) : 5;
  const ritmo = puntos.filter((punto) => punto.realDia !== null).slice(-ventana);
  const ultimo = ritmo.at(-1);
  const promedio = ritmo.length ? ritmo.reduce((suma, punto) => suma + (punto.realDia ?? 0), 0) / ritmo.length : 0;
  const real = ultimo?.realAcum ?? null;
  const proyeccionFecha = ultimo && real !== null && promedio > 0 && real < 1
    ? sumarDias(ultimo.fecha, Math.ceil((1 - real) / promedio))
    : null;
  return {
    proyeccionFecha,
    diasAtraso: proyeccionFecha && fechaFin ? diasEntre(fechaFin, proyeccionFecha) : null,
  };
}

export function estadoDelCronograma(indice: number | null): CurvaRes["etiqueta"] {
  if (indice === null) return "Sin datos";
  if (indice >= 1.02) return "Adelantado";
  return indice >= 0.98 ? "En plazo" : "Atrasado";
}

/** Compara el último real disponible con el plan de la misma fecha de corte. No agrega puntos sin reporte. */
export function lecturaCurvaAlCorte(
  curva: Pick<CurvaRes, "puntos" | "programaComparable">,
  fechaCorte: string,
  costoDirecto?: number
) {
  const puntoReal = curva.puntos.findLast((punto) => punto.fecha <= fechaCorte && punto.realAcum !== null);
  const real = puntoReal?.realAcum ?? null;
  const plan = curva.programaComparable
    ? curva.puntos.findLast((punto) => punto.fecha <= fechaCorte)?.programadoAcum ?? 0
    : null;
  return {
    real,
    plan,
    fechaUltimoReal: puntoReal?.fecha ?? null,
    desvioPp: real === null || plan === null ? null : r4(real - plan) * 100,
    idc: real === null || plan === null ? null : idc(real, plan),
    valorGanado: real !== null && costoDirecto !== undefined && curva.programaComparable ? r2(real * costoDirecto) : null,
    valorPlanificado: plan !== null && costoDirecto !== undefined ? r2(plan * costoDirecto) : null,
  };
}

/**
 * Cifras de la curva para mostrar en texto: lo programado a la fecha `hoy`
 * (fracción 0..1) y el desvío en puntos porcentuales.
 */
export function resumenCurva(
  curva: Pick<CurvaRes, "puntos" | "desvioPpActual">,
  hoyISO: string
): { programadoHoy: number; desvioPp: number | null } {
  const alDia = [...curva.puntos].reverse().find((p) => p.fecha <= hoyISO);
  return {
    programadoHoy: alDia?.programadoAcum ?? 0,
    desvioPp: curva.desvioPpActual === null ? null : r2(curva.desvioPpActual * 100),
  };
}

/** IDC = realAcum / programadoAcum */
export function idc(realAcum: number, programadoAcum: number): number | null {
  if (programadoAcum <= 0) return null;
  return r2(realAcum / programadoAcum);
}

/** Texto «Último reporte validado: dd/mm — hace N días» */
export function textoUltimoValidado(fechaISO: string | null, hoyISO: string): string {
  if (!fechaISO) return "Sin reportes validados";
  const dias = Math.round(
    (new Date(hoyISO + "T12:00:00Z").getTime() - new Date(fechaISO + "T12:00:00Z").getTime()) / 86400000
  );
  return `Último reporte validado: ${fmtFecha(fechaISO)}${dias > 0 ? ` — hace ${dias} día(s)` : " — hoy"}`;
}

/** Consistencia: Σ avance diario validado ≈ avance acumulado (§G.2 regla 10). */
export function serieConsistente(puntos: PuntoCurva[], tolerancia = 0.002): boolean {
  const conValor = puntos.filter((p) => p.realAcum !== null);
  if (!conValor.length) return true;
  const sumaDias = conValor.reduce((s, p) => s + (p.realDia ?? 0), 0);
  return Math.abs(sumaDias - conValor[conValor.length - 1].realAcum!) <= tolerancia;
}
