/*
 * IndicesEVM (solicitud del Ing. José): índices de desempeño del trabajo y del
 * costo sobre el valor ganado — SPI, CPI y TCPI, más proyecciones EAC/ETC/VAC.
 * Convención del prototipo: todos los montos se miden al nivel de COSTO DIRECTO
 * de la línea base (mismo nivel que el valor ganado y el costo real de partidas),
 * por lo que BAC = costo directo. En producción, si AC incluye GG/utilidad,
 * BAC debe pasar a totalSinIGV.
 */
import type { LineaBase, ReporteDiario, Tareo, Recurso } from "../types";
import { construirCurvaS } from "./curvaS";
import { costoPorPartida } from "./costos";

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export interface IndicesEVM {
  bac: number; // presupuesto al término (costo directo de la línea base)
  pv: number | null; // valor planificado (programado × BAC) al día del último reporte
  ev: number | null; // valor ganado (avance real × BAC)
  ac: number | null; // costo real acumulado (HH × tarifa + materiales + equipos)
  cv: number | null; // variación de costo = EV − AC
  sv: number | null; // variación de cronograma = EV − PV
  spi: number | null; // índice de desempeño del trabajo = EV / PV
  cpi: number | null; // índice de desempeño del costo = EV / AC
  tcpi: number | null; // índice de desempeño para terminar = (BAC − EV) / (BAC − AC)
  eac: number | null; // estimación al término = BAC / CPI
  etc: number | null; // por gastar = EAC − AC
  vac: number | null; // variación al término = BAC − EAC
  avanceReal: number | null;
  diaUltimoValidado: number | null;
  etiquetaSpi: string; // Adelantado / En plazo / Atrasado / Sin datos
  etiquetaCpi: string; // Favorable / En objetivo / Desfavorable / Sin datos
  etiquetaTcpi: string; // Alcanzable / Exigente / Sin datos
}

/** Semáforo estándar EVM: ≥1.02 favorable, 0.98–1.02 en objetivo, <0.98 desfavorable. */
export function colorIndice(v: number | null): "#16ca2e" | "#145aff" | "#ffa64d" | "#f26052" | "#6b7280" {
  if (v === null) return "#6b7280";
  if (v >= 1.02) return "#16ca2e";
  if (v >= 0.98) return "#145aff";
  if (v >= 0.9) return "#ffa64d";
  return "#f26052";
}

export function calcularIndicesEVM(
  lb: LineaBase,
  reportes: ReporteDiario[],
  tareos: Tareo[],
  recursos: Recurso[]
): IndicesEVM {
  const bac = lb.costoDirecto;
  const curva = construirCurvaS(lb, reportes);
  const avance = curva.realAcumUltimoValidado;
  const ultimo = [...curva.puntos].reverse().find((p) => p.realAcum !== null) ?? null;

  const ev = avance !== null ? r2(avance * bac) : null;
  const pv = ultimo ? r2(ultimo.programadoAcum * bac) : null;

  /* costo real acumulado: mismo método que «Costos y valorización» */
  const partidasNivel2 = lb.partidas.map((p) => {
    const g = lb.grupos.find((x) => x.id === p.grupoId);
    return {
      id: p.id, expedienteId: lb.expedienteId, grupoId: p.grupoId, nivel: 2 as const, padreId: p.grupoId,
      codigo: p.codigo, nombre: p.descripcion, frente: g?.frente ?? "civil", unidad: p.unidad,
      metradoTotal: p.metrado, pesoEnGrupo: p.peso, precioRef: p.precioRef,
    };
  });
  const delExp = reportes.filter((r) => r.expedienteId === lb.expedienteId);
  const tareosExp = tareos.filter((t) => t.expedienteId === lb.expedienteId);
  const ac = partidasNivel2.length
    ? r2(costoPorPartida(partidasNivel2, delExp, tareosExp, recursos).reduce((s, c) => s + c.costoReal, 0))
    : null;

  const cv = ev !== null && ac !== null ? r2(ev - ac) : null;
  const sv = ev !== null && pv !== null ? r2(ev - pv) : null;
  const spi = ev !== null && pv !== null && pv > 0 ? r3(ev / pv) : null;
  const cpi = ev !== null && ac !== null && ac > 0 ? r3(ev / ac) : null;
  /* TCPI: eficiencia requerida en el resto de la obra para cumplir el presupuesto.
     Si BAC − AC ≤ 0 (ya se gastó el presupuesto) deja de ser interpretable. */
  const tcpi = ev !== null && ac !== null && bac - ac > 0 ? r3((bac - ev) / (bac - ac)) : null;
  const eac = cpi !== null && cpi > 0 ? r2(bac / cpi) : null;
  const etc = eac !== null && ac !== null ? r2(eac - ac) : null;
  const vac = eac !== null ? r2(bac - eac) : null;

  const etiquetaSpi =
    spi === null ? "Sin datos" : spi >= 1.02 ? "Adelantado" : spi >= 0.98 ? "En plazo" : "Atrasado";
  const etiquetaCpi =
    cpi === null ? "Sin datos" : cpi >= 1.02 ? "Favorable" : cpi >= 0.98 ? "En objetivo" : "Desfavorable";
  const etiquetaTcpi =
    tcpi === null
      ? ac !== null && bac - ac <= 0
        ? "Presupuesto agotado"
        : "Sin datos"
      : tcpi <= 1.05
        ? "Alcanzable con el ritmo actual"
        : "Exigente — requiere eficiencia mayor";

  return {
    bac, pv, ev, ac, cv, sv, spi, cpi, tcpi, eac, etc, vac,
    avanceReal: avance,
    diaUltimoValidado: curva.diaUltimoValidado,
    etiquetaSpi, etiquetaCpi, etiquetaTcpi,
  };
}
