import type { Cuadrilla, Expediente, NoConformidad, OrdenTrabajo, PedidoMaterial, ReporteDiario, Tareo, Usuario } from "../types";
import { opcionesReporte, puedeVerExpediente, rutaPermitida } from "./permisos";
import { esperaRevisionJefe } from "./revision";

export interface Pendiente {
  id: string;
  titulo: string;
  detalle: string;
  accion: string;
  hash: string;
  seccion: string;
  cantidad: number;
}

export interface EntradaPendientes {
  usuario: Usuario;
  hoy: string;
  expedientes: Expediente[];
  reportes: ReporteDiario[];
  tareos: Tareo[];
  cuadrillas?: Cuadrilla[];
  pedidos: PedidoMaterial[];
  ordenes: OrdenTrabajo[];
  ncs: NoConformidad[];
}

const FRENTE = { civil: "Civil y montaje", electromecanico: "Electromecánico" } as const;

/** El supervisor puede estar asignado por frente sin tener una cuadrilla explícita. */
export function tareosPorAtender({ usuario, hoy, expedientes, tareos, cuadrillas }: Pick<EntradaPendientes, "usuario" | "hoy" | "expedientes" | "tareos" | "cuadrillas">) {
  const obras = new Set(opcionesReporte(usuario, expedientes).map((o) => o.expedienteId));
  return tareos.filter((t) => {
    if (!obras.has(t.expedienteId) || t.fecha > hoy || !["devuelto", "borrador"].includes(t.estado)) return false;
    const grupo = cuadrillas?.find((c) => c.id === t.cuadrillaId && c.expedienteId === t.expedienteId);
    if (cuadrillas && !grupo) return false;
    if (usuario.rol === "jefe_obra") return true;
    if (usuario.cuadrillaId && usuario.cuadrillaId !== t.cuadrillaId) return false;
    return grupo ? grupo.frente === usuario.frente : t.cuadrillaId === usuario.cuadrillaId;
  }).sort((a, b) => a.fecha.localeCompare(b.fecha));
}

export function pendientesDe({ usuario, hoy, expedientes, reportes, tareos, cuadrillas, pedidos, ordenes, ncs }: EntradaPendientes): Pendiente[] {
  const { rol } = usuario;
  const obras = expedientes.filter((obra) => puedeVerExpediente(usuario, obra));
  const porId = new Map(obras.map((obra) => [obra.id, obra]));
  const visibles = reportes.filter((r) => porId.has(r.expedienteId) && r.fecha <= hoy && r.estado !== "rectificado");
  const pendientes: Pendiente[] = [];
  const agregar = ({ cantidad = 1, ...tarea }: Omit<Pendiente, "cantidad"> & { cantidad?: number }) => {
    if (rutaPermitida(rol, tarea.seccion)) pendientes.push({ ...tarea, cantidad });
  };

  if (rol === "jefe_obra" || rol === "supervisor_frente") {
    const asignaciones = opcionesReporte(usuario, obras);
    const propios = visibles.filter((r) => asignaciones.some((o) => o.expedienteId === r.expedienteId && o.frente === r.frente));
    for (const r of propios) {
      const enRevision = esperaRevisionJefe(r);
      const porRevisar = rol === "jefe_obra" && enRevision;
      const devuelto = !enRevision && (r.estado === "devuelto" || (rol === "supervisor_frente" && r.estado === "borrador" && r.notaJefe));
      if (!porRevisar && !devuelto) continue;
      agregar({
        id: `pendiente-${r.id}`,
        titulo: `${porRevisar ? "Reporte del supervisor" : "Reporte devuelto"} · día ${r.numero} · ${FRENTE[r.frente]}`,
        detalle: `${porId.get(r.expedienteId)?.codigo} · ${porRevisar ? "Revisa y envía al Líder" : r.notaJefe || r.observaciones || "Revisa las observaciones"}`,
        accion: porRevisar ? "Revisar" : "Corregir",
        hash: `#/reporte/${r.id}`,
        seccion: "reportes",
      });
    }
    for (const { expedienteId, frente } of asignaciones) {
      const delDia = propios.filter((r) => r.expedienteId === expedienteId && r.frente === frente && r.fecha === hoy);
      if (delDia.some((r) => r.estado !== "borrador" || esperaRevisionJefe(r) || (rol === "supervisor_frente" && r.notaJefe))) continue;
      const borrador = delDia[0];
      agregar({
        id: `hoy-${expedienteId}-${frente}`,
        titulo: `Reporte del día · ${FRENTE[frente]}`,
        detalle: `${porId.get(expedienteId)?.codigo} · ${borrador?.notaJefe || (borrador ? "Borrador guardado" : "Sin empezar")}`,
        accion: borrador ? "Continuar" : "Empezar",
        hash: borrador ? `#/reporte/${borrador.id}` : `#/reporte/nuevo/${expedienteId}/${frente}`,
        seccion: "reportes",
      });
    }
    const porEnviar = tareosPorAtender({ usuario, hoy, expedientes: obras, tareos, cuadrillas });
    for (const obra of obras) {
      for (const estado of ["devuelto", "borrador"]) {
        const grupo = porEnviar.filter((t) => t.expedienteId === obra.id && t.estado === estado);
        const cantidad = grupo.length;
        if (!cantidad) continue;
        const corregir = estado === "devuelto";
        agregar({
          id: `tareo-${estado}-${obra.id}`,
          titulo: corregir
            ? (cantidad === 1 ? "1 tareo devuelto" : `${cantidad} tareos devueltos`)
            : (cantidad === 1 ? "1 tareo sin enviar" : `${cantidad} tareos sin enviar`),
          detalle: `${obra.codigo} · ${corregir ? "Revisa las horas y reenvía" : "Marca asistencia y horas"}`,
          accion: corregir ? "Corregir" : "Registrar",
          hash: `#/tareo/${obra.id}` + (grupo[0].id ? `/${grupo[0].id}` : ""),
          seccion: "tareo", cantidad,
        });
      }
    }
  }

  if (rol === "lider_proyecto") {
    const porAprobar = visibles.filter((r) => r.estado === "enviado").length;
    if (porAprobar) agregar({ id: "validar", titulo: porAprobar === 1 ? "1 reporte por aprobar" : `${porAprobar} reportes por aprobar`,
      detalle: "Valida el avance antes de incorporarlo a la Curva S", accion: "Aprobar", hash: "#/validar", seccion: "validar", cantidad: porAprobar });
    const enviados = tareos.filter((t) => porId.has(t.expedienteId) && t.estado === "enviado" && t.fecha <= hoy).length;
    if (enviados) agregar({ id: "validar-tareos", titulo: enviados === 1 ? "1 tareo por validar" : `${enviados} tareos por validar`,
      detalle: "Verifica asistencia y horas por cuadrilla", accion: "Revisar", hash: "#/validar", seccion: "validar", cantidad: enviados });
    for (const obra of obras) {
      const materiales = pedidos.filter((p) => p.expedienteId === obra.id && p.estado === "pendiente").length;
      if (materiales) agregar({ id: `materiales-${obra.id}`, titulo: materiales === 1 ? "1 pedido de materiales por aprobar" : `${materiales} pedidos de materiales por aprobar`,
        detalle: obra.codigo, accion: "Ver pedidos", hash: `#/materiales/${obra.id}`, seccion: "materiales", cantidad: materiales });
      const sinRespuesta = ordenes.filter((o) => o.expedienteId === obra.id && o.estado === "registrada" && (o.afectaPlazo || o.afectaCosto)).length;
      if (sinRespuesta) agregar({ id: `ordenes-${obra.id}`, titulo: sinRespuesta === 1 ? "1 orden del cliente sin responder" : `${sinRespuesta} órdenes del cliente sin responder`,
        detalle: `${obra.codigo} · Afectan plazo o costo`, accion: "Responder", hash: `#/ordenes/${obra.id}`, seccion: "ordenes", cantidad: sinRespuesta });
    }
  }

  if (rutaPermitida(rol, "nc")) {
    for (const obra of obras) {
      const cantidad = ncs.filter((nc) => nc.expedienteId === obra.id && nc.estado !== "cerrada" && nc.fechaCompromiso && nc.fechaCompromiso < hoy).length;
      if (!cantidad) continue;
      agregar({ id: `nc-${obra.id}`, titulo: cantidad === 1 ? "1 no conformidad vencida" : `${cantidad} no conformidades vencidas`,
        detalle: `${obra.codigo} · Actualiza el plan de acción`, accion: "Actualizar", hash: `#/nc/${obra.id}`, seccion: "nc", cantidad });
    }
  }

  if (rol === "cliente") {
    for (const r of visibles.filter((r) => r.estado === "validado" && r.conformidadCliente?.estado === "pendiente").sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 5)) {
      agregar({ id: `conformidad-${r.id}`, titulo: `Reporte del día ${r.numero} · ${FRENTE[r.frente]}`,
        detalle: `${porId.get(r.expedienteId)?.codigo} · Validado, espera tu conformidad`, accion: "Revisar y firmar", hash: `#/reporte/${r.id}`, seccion: "cliente" });
    }
  }

  return pendientes;
}

export function contadoresMenu(pendientes: Pendiente[]): Record<string, number> {
  const contadores: Record<string, number> = {};
  for (const p of pendientes) contadores[p.seccion] = (contadores[p.seccion] ?? 0) + p.cantidad;
  return contadores;
}
