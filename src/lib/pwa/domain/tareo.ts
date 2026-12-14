/*
 * Reglas de tareo (sección 7, reglas 9–10).
 * Jornada normal configurable (8 h por defecto); el exceso es horas extra.
 * Un trabajador solo puede estar en un frente por franja horaria.
 */
import type { RegistroTareo, Tareo } from "../types";

export interface CalculoHoras {
  horasNormales: number;
  horasExtra: number;
}

/** Regla 9 — reparto de horas: lo que excede la jornada es extra. */
export function calcularHoras(
  entrada: string | undefined,
  salida: string | undefined,
  jornadaNormal: number,
  horasNoProductivas = 0
): CalculoHoras {
  if (!entrada || !salida) return { horasNormales: 0, horasExtra: 0 };
  const total = aHoras(salida) - aHoras(entrada);
  if (total <= 0) return { horasNormales: 0, horasExtra: 0 };
  const efectivas = Math.max(0, total - horasNoProductivas);
  const normales = Math.min(efectivas, jornadaNormal);
  return {
    horasNormales: redondear(normales),
    horasExtra: redondear(Math.max(0, efectivas - jornadaNormal)),
  };
}

/**
 * Regla 9 — Validación de solapamiento: un trabajador no puede estar en dos
 * frentes en la misma franja horaria. Compara la franja nueva contra los
 * registros «reasignado» existentes del mismo día.
 */
export function haySolapamiento(
  tareosDelDia: Tareo[],
  personalId: string,
  nuevaEntrada: string,
  nuevaSalida: string,
  excluirTareoId?: string
): boolean {
  const e1 = aHoras(nuevaEntrada);
  const s1 = aHoras(nuevaSalida);
  for (const t of tareosDelDia) {
    if (t.id === excluirTareoId) continue;
    for (const r of t.registros) {
      if (r.personalId !== personalId) continue;
      if (r.estado !== "reasignado") continue;
      if (!r.entrada || !r.salida) continue;
      const e2 = aHoras(r.entrada);
      const s2 = aHoras(r.salida);
      // solapamiento de intervalos: e1 < s2 && e2 < s1
      if (e1 < s2 && e2 < s1) return true;
    }
  }
  return false;
}

/** Regla 10 — HH por categoría (rol) y por partida. */
export function hhPorCategoria(
  tareos: Tareo[],
  categoriaPorTrabajador: Record<string, string>
): Record<string, number> {
  const res: Record<string, number> = {};
  for (const t of tareos) {
    for (const r of t.registros) {
      const cat = categoriaPorTrabajador[r.personalId];
      if (!cat) continue;
      if (r.estado === "presente" || r.estado === "reasignado") {
        res[cat] = redondear((res[cat] ?? 0) + r.horasNormales + r.horasExtra);
      }
    }
  }
  return res;
}

export function hhPorPartida(tareos: Tareo[]): Record<string, number> {
  const res: Record<string, number> = {};
  for (const t of tareos) {
    for (const r of t.registros) {
      if (!r.partidaId) continue;
      if (r.estado === "presente" || r.estado === "reasignado") {
        res[r.partidaId] = redondear(
          (res[r.partidaId] ?? 0) + r.horasNormales + r.horasExtra
        );
      }
    }
  }
  return res;
}

/** HH totales de un tareo (presentes + reasignados). */
export function hhTotales(tareo: Tareo): number {
  return redondear(
    tareo.registros
      .filter((r) => r.estado === "presente" || r.estado === "reasignado")
      .reduce((s, r) => s + r.horasNormales + r.horasExtra, 0)
  );
}

/** Cruzar HH del tareo vs. HH del reporte diario (métrica de exactitud). */
export function diferenciaHH(tareo: Tareo, reporte: { personal: { personalId: string; horas: number }[] }): number {
  const a = tareo.registros
    .filter((r) => r.estado === "presente" || r.estado === "reasignado")
    .reduce((s, r) => s + r.horasNormales + r.horasExtra, 0);
  const b = (reporte.personal ?? []).reduce((s, p) => s + (p.horas || 0), 0);
  return redondear(a - b);
}

function aHoras(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) + (m || 0) / 60;
}
function redondear(n: number): number {
  return Math.round(n * 100) / 100;
}

export type { RegistroTareo };
