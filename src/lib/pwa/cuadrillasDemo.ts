import * as repo from "./repository";
import type { Cuadrilla, Frente, Partida, Trabajador, Usuario } from "./types";

export const nombreFrente: Record<Frente, string> = {
  civil: "Civil y montaje",
  electromecanico: "Electromecánico",
};

export function estadoCuadrillas(obraId: string, partidas: Partida[], grupos: Cuadrilla[], personal: Trabajador[]) {
  const frentes = new Set(partidas.filter((p) => p.expedienteId === obraId).map((p) => p.frente));
  return [...frentes].map((frente) => {
    const cuadrillas = grupos.filter((c) => c.expedienteId === obraId && c.frente === frente);
    const activos = personal.filter((p) => p.activo !== false && cuadrillas.some((c) => c.id === p.cuadrilla));
    const id = cuadrillas[0]?.id ?? "demo-cua-" + obraId + "-" + frente;
    const prefijo = "demo-per-" + id + "-";
    // Si se interrumpe la escritura del segundo integrante, se puede completar al reintentar.
    const incompleta = activos.length === 1 && activos[0].id === prefijo + "1" && !personal.some((p) => p.id === prefijo + "2");
    return { frente, id, prefijo, activos: activos.length, pendiente: !activos.length || incompleta };
  });
}

export async function prepararCuadrillasDemo(obraId: string, sesion: Usuario) {
  const preparar = async () => {
    const [obra, usuarios, partidas, cuadrillas, personal] = await Promise.all([
      repo.getExpediente(obraId), repo.getUsuarios(), repo.getPartidas(obraId), repo.getCuadrillas(), repo.getPersonal(),
    ]);
    const lider = usuarios.find((u) => u.id === sesion.id && u.activo && u.rol === "lider_proyecto");
    if (!obra || !lider || sesion.rol !== "lider_proyecto" || obra.liderId !== lider.id || ["POR_CIERRE", "CERRADO"].includes(obra.estado)) {
      throw new Error("Solo el Líder responsable puede preparar las cuadrillas de una obra abierta.");
    }
    const faltantes = estadoCuadrillas(obraId, partidas, cuadrillas, personal).filter((f) => f.pendiente);
    for (const { frente, id, prefijo } of faltantes) {
      const existente = cuadrillas.find((c) => c.id === id);
      if (existente && (existente.expedienteId !== obraId || existente.frente !== frente)) {
        throw new Error("La cuadrilla corresponde a otra obra o frente.");
      }
      if (!existente) {
        const supervisor = usuarios.find((u) => u.activo && u.rol === "supervisor_frente" && u.expedienteId === obraId && u.frente === frente);
        const grupo: Cuadrilla = { id, nombre: "Cuadrilla de prueba · " + nombreFrente[frente], frente, expedienteId: obraId, supervisorId: supervisor?.id ?? "" };
        await repo.guardarConOutbox("cuadrillas", grupo, lider, "Cuadrilla de prueba de " + obra.codigo + " · " + nombreFrente[frente]);
      }
      const cargos = frente === "civil" ? ["Operario civil", "Ayudante civil"] : ["Técnico electricista", "Oficial montajista"];
      for (const [i, categoria] of cargos.entries()) {
        const personaId = prefijo + (i + 1);
        if (personal.some((p) => p.id === personaId)) continue;
        const trabajador: Trabajador = {
          id: personaId, nombre: "Personal de prueba " + (i + 1) + " · " + nombreFrente[frente],
          categoria, cuadrilla: id, activo: true,
        };
        await repo.guardarConOutbox("personal", trabajador, lider, "Personal de prueba de " + obra.codigo + " · " + categoria);
      }
    }
    return faltantes.length;
  };
  return typeof navigator !== "undefined" && navigator.locks
    ? navigator.locks.request("lce-cuadrillas-" + obraId, preparar)
    : preparar();
}
