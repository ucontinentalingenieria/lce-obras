/*
 * Motor de alertas inteligentes (v3) — determinista, 100 % local (offline-first).
 * Convierte el estado del sistema en acciones pendientes priorizadas por rol.
 */
import { puedeVerExpediente, puedeVerReporte, rutaPermitida } from "./permisos";
import { tareosPorAtender } from "./pendientes";
import type {
  Alerta, Cuadrilla, Expediente, NoConformidad, OrdenTrabajo, OutboxOp, PedidoMaterial,
  ReporteDiario, Tareo, Usuario, Valorizacion,
} from "../types";
import { ETIQUETA_ROL } from "../types";
import { fmtFecha } from "../format";

interface EntradaAlertas {
  sesion: Usuario;
  hoy: string;
  ahoraHHMM: string;
  horaLimite: string;
  expedientes: Expediente[];
  reportes: ReporteDiario[];
  tareos: Tareo[];
  cuadrillas?: Cuadrilla[];
  valorizaciones: Valorizacion[];
  pedidos: PedidoMaterial[];
  ordenes: OrdenTrabajo[];
  ncs: NoConformidad[];
  outbox: OutboxOp[];
  climaHoy?: "despejado" | "nublado" | "lluvia" | "tormenta" | null;
}

function horasEntre(isoA: string, isoB: string): number {
  return (new Date(isoB).getTime() - new Date(isoA).getTime()) / 3_600_000;
}

/** Calcula las alertas visibles para el usuario actual. */
export function calcularAlertas(d: EntradaAlertas): Alerta[] {
  const out: Alerta[] = [];
  const { sesion, hoy } = d;
  const rol = sesion.rol;
  const esCampo = rol === "jefe_obra" || rol === "supervisor_frente";
  const esOficina = rol === "lider_proyecto" || rol === "administrador" || rol === "gerencia";

  const expedientesVisibles = d.expedientes.filter((e) => puedeVerExpediente(sesion, e));
  const ids = new Set(expedientesVisibles.map((e) => e.id));
  const reportesVisibles = d.reportes.filter((r) => ids.has(r.expedienteId) && puedeVerReporte(sesion, r));

  /* --- 1. Reporte del día sin enviar (campo) --- */
  if (esCampo) {
    const borradoresHoy = reportesVisibles.filter((r) => r.fecha === hoy && r.estado === "borrador");
    if (borradoresHoy.length && d.ahoraHHMM < d.horaLimite) {
      const difMin = Math.max(0, (Number(d.horaLimite.slice(0, 2)) * 60 + Number(d.horaLimite.slice(3))) - (Number(d.ahoraHHMM.slice(0, 2)) * 60 + Number(d.ahoraHHMM.slice(3))));
      const aviso = difMin <= 60;
      out.push({
        id: "rep-hoy",
        severidad: aviso ? "alta" : "media",
        titulo: aviso ? `Envía el reporte del día — quedan ${difMin} min (límite ${d.horaLimite})` : "Reporte del día pendiente de envío",
        detalle: `${borradoresHoy.length} borrador(es) con guardado automático. El límite de envío es ${d.horaLimite}.`,
        hash: "#/reporte/nuevo",
        categoria: "plazo",
      });
    } else if (borradoresHoy.length) {
      out.push({
        id: "rep-hoy-vencido",
        severidad: "alta",
        titulo: `Pasó la hora límite (${d.horaLimite}) con el reporte sin enviar`,
        detalle: "Se registrará como envío fuera de jornada en la telemetría. Envíalo cuanto antes.",
        hash: "#/reporte/nuevo",
        categoria: "plazo",
      });
    } else if (!reportesVisibles.some((r) => r.fecha === hoy && r.estado !== "borrador")) {
      out.push({
        id: "rep-hoy-falta",
        severidad: "media",
        titulo: "Aún no empiezas el reporte del día",
        detalle: "Crea el reporte diario antes de terminar el turno.",
        hash: "#/reporte/nuevo",
        categoria: "plazo",
      });
    }
  }

  /* --- 2. Reportes devueltos sin corregir (campo) --- */
  const devueltos = reportesVisibles.filter((r) => r.estado === "devuelto");
  if (esCampo && devueltos.length) {
    out.push({
      id: "devueltos",
      severidad: "alta",
      titulo: `${devueltos.length} reporte(s) devuelto(s) sin corregir`,
      detalle: devueltos.slice(0, 3).map((r) => `Día ${r.numero} (${fmtFecha(r.fecha)}): ${r.observaciones ?? "sin comentario"}`).join(" · "),
      hash: "#/reportes",
      categoria: "validacion",
    });
  }

  /* --- 3. Enviados > 24 h sin validar (oficina) --- */
  if (esOficina) {
    const ahora = new Date().toISOString();
    const esperando = reportesVisibles.filter(
      (r) => r.estado === "enviado" && r.telemetria?.enviadoEn && horasEntre(r.telemetria.enviadoEn, ahora) > 24
    );
    if (esperando.length) {
      out.push({
        id: "validar-24h",
        severidad: "media",
        titulo: `${esperando.length} reporte(s) esperan validación hace más de 24 h`,
        detalle: `Días ${esperando.slice(0, 5).map((r) => r.numero).join(", ")} — la Curva S no avanza hasta validarlos.`,
        hash: "#/validar",
        categoria: "validacion",
      });
    }
  }

  /* --- 4. Tareos por corregir o enviar (campo) --- */
  if (esCampo) {
    const tareas = tareosPorAtender({ usuario: sesion, hoy, expedientes: expedientesVisibles, tareos: d.tareos, cuadrillas: d.cuadrillas });
    for (const t of tareas) {
      const corregir = t.estado === "devuelto";
      const cuadrilla = d.cuadrillas?.find((c) => c.id === t.cuadrillaId);
      out.push({
        id: `tareo-${t.id}`,
        severidad: corregir ? "alta" : "media",
        titulo: corregir ? "Tareo devuelto para corrección" : "Tareo pendiente de envío",
        detalle: `${fmtFecha(t.fecha)} · ${cuadrilla?.nombre ?? t.cuadrillaId}`,
        hash: `#/tareo/${t.expedienteId}/${t.id}`,
        categoria: corregir ? "validacion" : "plazo",
      });
    }
  }

  /* --- 5. Pedidos pendientes de aprobación (líder/admin) --- */
  if (rol === "lider_proyecto" || rol === "administrador" || rol === "gerencia") {
    const pendientes = d.pedidos.filter((p) => ids.has(p.expedienteId) && p.estado === "pendiente");
    const criticos = pendientes.filter((p) => p.urgencia !== "normal");
    if (pendientes.length) {
      out.push({
        id: "pedidos-pend",
        severidad: criticos.length ? "alta" : "baja",
        titulo: `${pendientes.length} pedido(s) de materiales por aprobar${criticos.length ? ` (${criticos.length} urgente(s))` : ""}`,
        detalle: `N.º ${pendientes.slice(0, 4).map((p) => p.numero).join(", ")} — el abastecimiento detiene la obra.`,
        hash: "#/materiales",
        categoria: "materiales",
      });
    }
  }

  /* --- 6. Órdenes del cliente sin responder --- */
  if (esOficina || esCampo) {
    const sinRespuesta = d.ordenes.filter((o) => ids.has(o.expedienteId) && o.estado === "registrada" && (o.afectaPlazo || o.afectaCosto));
    if (sinRespuesta.length) {
      out.push({
        id: "ordenes-sin-resp",
        severidad: "media",
        titulo: `${sinRespuesta.length} orden(es) con impacto en plazo/costo sin responder`,
        detalle: `Folios ${sinRespuesta.slice(0, 4).map((o) => o.numero).join(", ")} — documenta tu respuesta para el reclamo.`,
        hash: "#/ordenes",
        categoria: "calidad",
      });
    }
  }

  /* --- 7. No conformidades vencidas --- */
  if (rol !== "cliente") {
    const vencidas = d.ncs.filter((n) => ids.has(n.expedienteId) && n.estado !== "cerrada" && n.fechaCompromiso < hoy);
    const activas = d.ncs.filter((n) => ids.has(n.expedienteId) && n.estado !== "cerrada");
    if (vencidas.length) {
      out.push({
        id: "nc-vencidas",
        severidad: "alta",
        titulo: `${vencidas.length} no conformidad(es) con fecha de cierre vencida`,
        detalle: `N.º ${vencidas.slice(0, 4).map((n) => n.numero).join(", ")} — actualiza el plan de acción.`,
        hash: "#/nc",
        categoria: "calidad",
      });
    } else if (activas.length && esOficina) {
      out.push({
        id: "nc-activas",
        severidad: "baja",
        titulo: `${activas.length} no conformidad(es) en tratamiento`,
        detalle: `Compromisos vigentes hasta ${fmtFecha([...activas.map((n) => n.fechaCompromiso)].sort().reverse()[0] ?? "")}.`,
        hash: "#/nc",
        categoria: "calidad",
      });
    }
  }

  /* --- 8. Valorizaciones pendientes --- */
  if (rol === "cliente") {
    const pendientes = reportesVisibles.filter((r) => r.conformidadCliente.estado === "pendiente");
    if (pendientes.length) out.push({
      id: "reportes-conformidad", severidad: "media", titulo: `${pendientes.length} reportes esperan conformidad`,
      detalle: "Revisa los reportes validados en el portal de tus obras.", hash: "#/cliente", categoria: "validacion",
    });
  }
  if (rol === "lider_proyecto" || rol === "administrador") {
    const borrador = d.valorizaciones.filter((v) => ids.has(v.expedienteId) && v.estado === "borrador");
    if (borrador.length) {
      out.push({
        id: "valor-borrador",
        severidad: "baja",
        titulo: `${borrador.length} valorización(es) en borrador por presentar`,
        detalle: "Preséntalas antes del corte del periodo.",
        hash: "#/costos",
        categoria: "costos",
      });
    }
  }

  /* --- 9. Cola de sincronización con conflictos --- */
  const conflictos = d.outbox.length; // pendientes por enviar
  if (conflictos > 0) {
    out.push({
      id: "sync-pend",
      severidad: "baja",
      titulo: `${conflictos} operación(es) en la cola de sincronización`,
      detalle: "Se enviarán automáticamente al reconectar. Revisa el estado en Sincronización.",
      hash: "#/outbox",
      categoria: "sync",
    });
  }

  /* --- 10. Clima adverso hoy (Apurímac) --- */
  if (d.climaHoy === "lluvia" || d.climaHoy === "tormenta") {
    out.push({
      id: "clima-hoy",
      severidad: d.climaHoy === "tormenta" ? "alta" : "media",
      titulo: d.climaHoy === "tormenta" ? "Tormenta eléctrica prevista hoy en Apurímac" : "Lluvia prevista hoy en Apurímac",
      detalle: "Planifica trabajos en altura e izaje; documenta las paralizaciones por clima con hora exacta.",
      hash: "#/reporte/nuevo",
      categoria: "clima",
    });
  }

  const orden = { alta: 0, media: 1, baja: 2 } as const;
  return out
    .filter((a) => rutaPermitida(rol, a.hash.replace(/^#\//, "").split("/")[0]))
    .sort((a, b) => orden[a.severidad] - orden[b.severidad]);
}

/** Etiqueta corta de severidad para chips. */
export function etiquetaSeveridad(s: Alerta["severidad"]): string {
  return s === "alta" ? "Urgente" : s === "media" ? "Atención" : "Informativa";
}

void ETIQUETA_ROL;
