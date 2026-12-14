import type { Cuadrilla, Expediente, Tareo, Usuario } from "@/lib/pwa/types";

export function alcanceTareo(
  usuario: Pick<Usuario, "rol" | "expedienteId" | "frente">,
  expedientes: Pick<Expediente, "id">[],
  cuadrillas: Cuadrilla[],
  tareos: Tareo[],
) {
  const ids = new Set(expedientes.map((expediente) => expediente.id));
  const visibles = cuadrillas.filter((cuadrilla) => ids.has(cuadrilla.expedienteId) && (
    usuario.rol !== "supervisor_frente" || (
      cuadrilla.expedienteId === usuario.expedienteId && cuadrilla.frente === usuario.frente
    )
  ));
  const expedientePorCuadrilla = new Map(visibles.map((cuadrilla) => [cuadrilla.id, cuadrilla.expedienteId]));
  return {
    cuadrillas: visibles,
    tareos: tareos.filter((tareo) => expedientePorCuadrilla.get(tareo.cuadrillaId) === tareo.expedienteId),
  };
}

export function crearCsv(filas: (string | number | null | undefined)[][]): string {
  return filas.map((fila) => fila.map((celda) => {
    if (typeof celda === "number") return String(celda);
    const valor = celda ?? "";
    const texto = /^[\s\uFEFF]*[=+@-]/.test(valor) || /^[\r\n\t]/.test(valor) ? `'${valor}` : valor;
    return `"${texto.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n");
}
