/* Lectura de los datos de demostración para las pruebas. */
import { readFileSync } from "node:fs";

export const semilla = (nombre) =>
  JSON.parse(readFileSync(new URL(`../../public/data/${nombre}.json`, import.meta.url), "utf8"));

/** `fetch` mínimo que sirve /data/*.json desde public/. */
export function servirSemillaPorFetch() {
  globalThis.fetch = async (url) => {
    const nombre = String(url).replace(/^\/data\//, "").replace(/\.json$/, "");
    return { ok: true, json: async () => semilla(nombre) };
  };
}

/** Partidas de una línea base en la forma que usan los cálculos (igual que getPartidas). */
export function partidasDe(lb) {
  return lb.partidas.map((p) => ({
    id: p.id, expedienteId: lb.expedienteId, grupoId: p.grupoId, nivel: 2, codigo: p.codigo,
    nombre: p.descripcion, frente: lb.grupos.find((g) => g.id === p.grupoId)?.frente ?? "civil",
    unidad: p.unidad, metradoTotal: p.metrado, pesoEnGrupo: p.peso, precioRef: p.precioRef,
  }));
}
