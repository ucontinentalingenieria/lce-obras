"use client";

import { useEffect, useState } from "react";
import { useApp } from "./AppRoot";
import styles from "./Dashboard.module.css";
import * as repo from "@/lib/pwa/repository";
import { construirCurvaS, estadoDelCronograma, lecturaCurvaAlCorte, type CurvaRes } from "@/lib/pwa/domain/curvaS";
import { calcularAlertas, etiquetaSeveridad } from "@/lib/pwa/domain/alertas";
import { reportesVigentes } from "@/lib/pwa/domain/rectificacion";
import { esperaRevisionJefe } from "@/lib/pwa/domain/revision";
import { costoPorPartida, totalSinIGV } from "@/lib/pwa/domain/costos";
import { opcionesReporte, puedeVerExpediente, puedeVerReporte, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { pendientesDe, type Pendiente } from "@/lib/pwa/domain/pendientes";
import { fmtPct, fmtNum, fmtUSD, fmtFecha, fmtFechaHora, ahoraHHMM, hhmmAHoras, hoyISO } from "@/lib/pwa/format";
import {
  ETIQUETA_ESTADO_EXP,
  type Alerta, type Expediente, type ExpedienteEstado,
  type LineaBase, type Partida, type Recurso, type ReporteDiario, type Tareo,
} from "@/lib/pwa/types";
import { BarraAvance, Bloque, Cifra, CurvaSGrafico, EstadoChip, Tarjeta, Vacio } from "./bits";
import {
  GraficoBarrasH, GraficoBarrasConMeta, GraficoDesvio, GraficoDonut,
  GraficoLineas, GraficoSeries, Sparkline,
} from "./charts";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import {
  Activity, ArrowRight, ArrowUpRight, BadgeCheck, Building2, CalendarDays,
  CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Clock3, FolderKanban, HardHat,
  LineChart, MapPin, Package, RefreshCcw, ShieldCheck, Stamp, Target,
  Timer, TriangleAlert, Wallet,
  type LucideIcon,
} from "lucide-react";

/* ---------- constantes de color del sistema ---------- */

const COLORES_REPORTE: Record<string, string> = {
  validado: "var(--chart-3)",
  enviado: "var(--chart-1)",
  borrador: "#6b7280",
  devuelto: "var(--chart-5)",
  rectificado: "#7c5cff",
};
const COLOR_SEVERIDAD: Record<Alerta["severidad"], string> = {
  alta: "var(--chart-5)",
  media: "var(--chart-4)",
  baja: "var(--chart-1)",
};
const VERDE = "var(--chart-3)";
const AMBAR = "var(--chart-4)";
const CORAL = "var(--chart-5)";
const GRIS = "#94a3b8";

const CLASE_ESTADO_EXP: Record<ExpedienteEstado, string> = {
  BORRADOR: "estado-borrador",
  LISTO_PARA_ASIGNAR: "estado-enviado",
  ASIGNADO: "estado-sincronizado",
  EN_EJECUCION: "estado-validado",
  PARALIZADO: "estado-conflicto",
  POR_CIERRE: "estado-enviado",
  CERRADO: "estado-validado",
};

/* ---------- tipos internos ---------- */

interface FilaCorporativa {
  exp: Expediente;
  curva: CurvaRes | null;
  lectura: ReturnType<typeof lecturaCurvaAlCorte> | null;
}

interface DatosPanel {
  visibles: Expediente[];
  activo: Expediente | null;
  usuarioId: string;
  lb: LineaBase | null;
  reportesActivo: ReporteDiario[];
  corporativo: FilaCorporativa[];
  alertas: Alerta[];
  pendientesHoy: Pendiente[];
  diasSinAccidentes: number | null;
  fechaUltimoAccidente: string | null;
  tareos: Tareo[];
  ultimaSync: string | null;
  partidasNivel2: Partida[];
  recursos: Recurso[];
}

/* ---------- utilidades ---------- */

function diasEntre(inicioISO: string, fechaISO: string): number {
  return Math.round((new Date(fechaISO + "T12:00:00Z").getTime() - new Date(inicioISO + "T12:00:00Z").getTime()) / 86400000);
}

function ppTexto(pp: number, dec = 2): string {
  return `${pp > 0 ? "+" : ""}${fmtNum(pp, dec)}`;
}

/** Semáforo de desvío: verde ≥ −umbral, ámbar ≥ −2·umbral, coral por debajo. */
function semaforoDesvio(pp: number | null, umbralPp: number): { color: string; etiqueta: string } {
  if (pp === null) return { color: GRIS, etiqueta: "Sin datos" };
  if (pp >= -umbralPp) return { color: VERDE, etiqueta: "En meta" };
  if (pp >= -2 * umbralPp) return { color: AMBAR, etiqueta: "En riesgo" };
  return { color: CORAL, etiqueta: "Crítico" };
}

/** Chip de estado de expediente (símbolo/etiqueta del dominio + clase Relate). */
function EstadoExpedientePill({ estado }: { estado: ExpedienteEstado }) {
  const m = ETIQUETA_ESTADO_EXP[estado] ?? ETIQUETA_ESTADO_EXP.BORRADOR;
  return (
    <span className={`estado ${CLASE_ESTADO_EXP[estado] ?? ""}`} role="status">
      <span aria-hidden="true">{m.simbolo}</span> {m.texto}
    </span>
  );
}

/** Tarjeta del portafolio multi-obra (sección C). */
function FilaObra({ fila, umbralPp }: { fila: FilaCorporativa; umbralPp: number }) {
  const { exp, curva, lectura } = fila;
  const pp = lectura?.desvioPp ?? null;
  const sem = semaforoDesvio(pp, umbralPp);
  const serie = curva ? curva.puntos.filter((p) => p.realAcum !== null).map((p) => (p.realAcum as number) * 100) : [];
  return (
    <Tarjeta enlace>
      <a href={`#/expediente/${exp.id}`} className="block space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground tnum">{exp.codigo}</div>
            <div className="truncate text-sm font-semibold" title={exp.nombre}>{exp.nombre}</div>
            <div className="truncate text-xs text-muted-foreground">{exp.adjudicacion.cliente} · {exp.adjudicacion.ubicacion}</div>
          </div>
          <EstadoExpedientePill estado={exp.estado} />
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: sem.color }} aria-hidden="true" />
          <span className="font-semibold tnum">
            {sem.etiqueta} {pp !== null && `· ${ppTexto(pp)} pp`}
          </span>
          <span className="text-muted-foreground tnum">· IDC {fmtNum(lectura?.idc)}</span>
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-2 text-xs tnum">
            <span className="font-semibold text-royal-signal">{fmtPct(curva?.realAcumUltimoValidado ?? null, 1)} avance</span>
            <span className="text-muted-foreground">Proyección: {curva?.proyeccionFecha ? fmtFecha(curva.proyeccionFecha) : "—"}</span>
          </div>
          <div className="mt-1.5">
            <BarraAvance frac={curva?.realAcumUltimoValidado ?? 0} />
          </div>
        </div>
        {serie.length >= 2 ? (
          <Sparkline valores={serie} color={VERDE} alto={26} />
        ) : (
          <div className="text-xs text-muted-foreground">Sin serie validada suficiente para tendencia</div>
        )}
      </a>
    </Tarjeta>
  );
}

function PendientesHoy({ pendientes, limite }: { pendientes: Pendiente[]; limite?: string }) {
  const [todos, setTodos] = useState(false);
  const lista = todos ? pendientes : pendientes.slice(0, 3);

  return (
    <section className={styles.tareas} aria-labelledby="pendientes-hoy-titulo">
      <div className={styles.titulo}>
        <h2 id="pendientes-hoy-titulo">Lo que te toca hoy</h2>
        <span className={styles.cantidad}>{pendientes.length}</span>
      </div>
      {lista.length === 0 ? (
        <p className="my-auto flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <CheckCircle2 className="size-5 text-success" aria-hidden="true" /> Estás al día con tus tareas.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {lista.map((pendiente) => {
            const urgente = pendiente.seccion === "nc" || pendiente.accion === "Corregir";
            const Icono = urgente ? TriangleAlert : pendiente.seccion === "materiales" ? Package : ClipboardList;
            return (
              <li key={pendiente.id}>
                <a className={styles.tarea} href={pendiente.hash} aria-label={pendiente.accion + ": " + pendiente.titulo}>
                  <span className={styles.icono} data-urgente={urgente}><Icono aria-hidden="true" /></span>
                  <span className="min-w-0">
                    <strong className="block text-[.8125rem] font-semibold leading-snug">{pendiente.titulo}</strong>
                    <span className="mt-1 block text-xs text-muted-foreground">{pendiente.detalle}</span>
                  </span>
                  <span className={styles.accion}>{pendiente.accion}<ChevronRight className="size-4" aria-hidden="true" /></span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {pendientes.length > 3 && (
        <Button variant="ghost" size="sm" onClick={() => setTodos(!todos)} aria-expanded={todos}>
          {todos ? "Ver menos" : "Ver las " + pendientes.length + " tareas"} <ChevronDown aria-hidden="true" />
        </Button>
      )}
      {limite && (
        <div className={styles.limite}>
          <Clock3 className="size-4" aria-hidden="true" /> Hora límite de envío <strong className="ml-auto tnum">{limite}</strong>
        </div>
      )}
    </section>
  );
}

function AvanceObra({ curva, obra, reportes, hoy }: {
  curva: CurvaRes | null; obra: Expediente; reportes: ReporteDiario[]; hoy: string;
}) {
  const [seleccion, setSeleccion] = useState<number>();
  const punto = curva?.puntos.find((p) => p.dia === seleccion);
  const fuentes = punto?.reportes.flatMap(({ id }) => reportes.filter((r) => r.id === id)) ?? [];
  return (
    <section className={styles.curva}>
      <div className={styles.titulo}>
        <h2>Avance acumulado</h2>
        {obra.estado !== "BORRADOR" && <a href={"#/curva-s/" + obra.id}>Ver Curva S <ArrowUpRight aria-hidden="true" /></a>}
      </div>
      {curva && curva.puntos.length ? (
        <>
          <CurvaSGrafico puntos={curva.puntos} mostrarProgramado={curva.programaComparable}
            alto={205} diaSeleccionado={seleccion ?? curva.diaUltimoValidado ?? undefined} onSeleccionarDia={setSeleccion} />
          {punto && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs" aria-live="polite">
              {fuentes.length === 0
                ? <span className="text-muted-foreground">{punto.fecha > hoy ? "Fecha posterior al corte." : "Sin reportes validados para este día."}</span>
                : fuentes.map((reporte) => (
                  <Button key={reporte.id} variant="outline" size="sm" asChild>
                    <a href={"#/reporte/" + reporte.id}>
                      {reporte.frente === "civil" ? "Civil y montaje" : "Electromecánico"} <ArrowUpRight aria-hidden="true" />
                    </a>
                  </Button>
                ))}
              <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setSeleccion(undefined)}>Cerrar detalle</Button>
            </div>
          )}
        </>
      ) : (
        <Vacio>La obra aún no tiene una línea base programada.</Vacio>
      )}
    </section>
  );
}

export default function Dashboard() {
  const { sesion, config, hoy, enLinea, estadoNube, pendientes, version, miExpediente, expedienteActual } = useApp();
  const [datos, setDatos] = useState<DatosPanel | null>(null);
  const [error, setError] = useState(false);
  const [intento, setIntento] = useState(0);
  const obraPedida = expedienteActual?.id ?? miExpediente?.id;
  const esSupervisor = sesion.rol === "supervisor_frente";
  const miFrente = esSupervisor ? sesion.frente : undefined;
  const puedeCostos = rutaPermitida(sesion.rol, "costos");
  const esCampo = sesion.rol === "jefe_obra" || esSupervisor;

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const [expeds, todosReportes, todosTareos, valorizaciones, incidentes, pedidos, ordenes, ncs, outbox, versiones, ultimaSync, cuadrillas] = await Promise.all([
          repo.getExpedientes(), repo.getReportes(), repo.getTareos(), puedeCostos ? repo.getValorizaciones() : [],
          repo.getIncidentes(), repo.getPedidos(), repo.getOrdenes(), repo.getNcs(), repo.getOutbox(),
          repo.getLineasBase(), repo.getUltimaSync(), repo.getCuadrillas(),
        ]);
        if (!vivo) return;

        const visibles = expeds.filter((e) => puedeVerExpediente(sesion, e));
        const activo =
          visibles.find((e) => e.id === obraPedida) ??
          visibles.find((e) => e.estado === "EN_EJECUCION") ??
          visibles.find((e) => e.estado !== "CERRADO") ??
          visibles[0] ?? null;
        const ids = new Set(visibles.map((e) => e.id));
        const reportes = todosReportes.filter((r) => ids.has(r.expedienteId) && r.fecha <= hoy && puedeVerReporte(sesion, r));
        const tareos = todosTareos.filter((t) => ids.has(t.expedienteId) && t.fecha <= hoy && (!esSupervisor ||
          cuadrillas.some((c) => c.id === t.cuadrillaId && c.expedienteId === t.expedienteId && c.frente === miFrente)));

        // La programación es de la obra completa. En supervisión se mide el avance del frente.
        const vigentes = versiones.filter((l) => l.vigente && ids.has(l.expedienteId)).sort((a, b) => b.version - a.version);
        const corporativo = visibles.map((exp) => {
          const linea = vigentes.find((l) => l.expedienteId === exp.id);
          if (!linea) return { exp, curva: null, lectura: null };
          const grupos = new Set(linea.grupos.filter((g) => g.frente === miFrente).map((g) => g.id));
          const partidasIds = esSupervisor ? linea.partidas.filter((p) => grupos.has(p.grupoId)).map((p) => p.id) : undefined;
          const curva = construirCurvaS(linea, reportes, { versiones, partidasIds, diasProyeccion: config.diasProyeccion, fechaCorte: hoy });
          const lectura = lecturaCurvaAlCorte(curva, hoy, puedeCostos ? linea.costoDirecto : undefined);
          return { exp, curva, lectura };
        });

        const lb = vigentes.find((l) => l.expedienteId === activo?.id) ?? null;
        const reportesActivo = reportes.filter((r) => r.expedienteId === activo?.id);
        let climaHoy: "despejado" | "nublado" | "lluvia" | "tormenta" | null = null;
        try {
          const cache = window.localStorage.getItem("clima-" + hoy);
          if (cache) climaHoy = (JSON.parse(cache) as { condicion: typeof climaHoy }).condicion ?? null;
        } catch {
          /* Con la caché de clima vacía, el resto de avisos sigue disponible. */
        }
        const alertas = calcularAlertas({
          sesion, hoy, ahoraHHMM: ahoraHHMM(), horaLimite: config.horaLimiteEnvio,
          expedientes: visibles, reportes, tareos, valorizaciones, pedidos, ordenes, ncs, outbox, cuadrillas,
          climaHoy,
        });
        const accidentes = incidentes.filter(
          (i) => (i.tipo === "accidente_leve" || i.tipo === "accidente_inc") && i.expedienteId === activo?.id && i.fecha <= hoy
        );
        const fechaUltimoAccidente = accidentes.map((i) => i.fecha).sort().at(-1) ?? null;
        const inicioSeguro = fechaUltimoAccidente ?? activo?.adjudicacion.fechaInicioPrevista;
        const diasSinAccidentes = inicioSeguro && inicioSeguro <= hoy ? diasEntre(inicioSeguro, hoy) : null;

        const [partidasNivel2, recursos] = await Promise.all([
          activo && puedeCostos ? repo.getPartidas(activo.id) : [],
          puedeCostos ? repo.getRecursos() : [],
        ]);
        if (!vivo) return;
        setError(false);
        setDatos({
          usuarioId: sesion.id, visibles, activo, lb, reportesActivo, corporativo, alertas,
          pendientesHoy: pendientesDe({ usuario: sesion, hoy, expedientes: visibles, reportes, tareos, pedidos, ordenes, ncs, cuadrillas }),
          diasSinAccidentes, fechaUltimoAccidente, tareos: tareos.filter((t) => t.expedienteId === activo?.id),
          ultimaSync, partidasNivel2, recursos,
        });
      } catch {
        if (vivo) setError(true);
      }
    })();
    return () => { vivo = false; };
  }, [sesion, config.horaLimiteEnvio, config.diasProyeccion, hoy, obraPedida, esSupervisor, miFrente, puedeCostos, version, intento]);

  /* ---------- estados de carga y vacío ---------- */

  if (error) {
    return <Vacio>
      No se pudo cargar el panel.{" "}
      <Button variant="outline" onClick={() => { setError(false); setIntento((i) => i + 1); }}>Reintentar</Button>
    </Vacio>;
  }
  if (esSupervisor && !miFrente) {
    return <Vacio>Solicita al Líder de Proyecto la asignación de tu frente de trabajo.</Vacio>;
  }
  if (!datos || datos.usuarioId !== sesion.id || (obraPedida && datos.activo?.id !== obraPedida && datos.visibles.some((e) => e.id === obraPedida))) {
    return (
      <div className="space-y-4" aria-busy="true" role="status">
        <span className="sr-only">Cargando panel…</span>
        <div className="h-9 w-2/3 rounded-lg bg-secondary animate-pulse" />
        <div className={styles.indicadores}>
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 rounded-xl bg-secondary/60 animate-pulse" />)}
        </div>
        <div className="h-72 rounded-xl bg-secondary/50 animate-pulse" />
      </div>
    );
  }
  if (!datos.activo) {
    return (
      <Vacio>
        Todavía no hay expedientes asignados.{" "}
        {sesion.rol === "lider_proyecto"
          ? <a href="#/expedientes" className="text-primary underline">Crear un expediente</a>
          : "Solicita la asignación al Líder de Proyecto."}
      </Vacio>
    );
  }

  const { activo, lb, corporativo, alertas, tareos, visibles, reportesActivo: delExp } = datos;
  const fila = corporativo.find((f) => f.exp.id === activo.id);
  const curva = fila?.curva ?? null;
  const lectura = fila?.lectura;
  const { plazoDias, fechaInicioPrevista, oc, cliente, ubicacion } = activo.adjudicacion;
  const diasDesdeInicio = fechaInicioPrevista ? diasEntre(fechaInicioPrevista, hoy) + 1 : 0;
  const diaActual = Math.min(plazoDias, Math.max(0, diasDesdeInicio));
  const desvioPp = lectura?.desvioPp ?? null;
  const semaforo = semaforoDesvio(desvioPp, config.umbralAtrasoPp);
  const cronograma = estadoDelCronograma(lectura?.idc ?? null);
  const vistaCorporativa = (sesion.rol === "gerencia" || sesion.rol === "lider_proyecto") && visibles.length > 1;
  const puedeDetalleObra = rutaPermitida(sesion.rol, "expediente");
  const puedeVerReportes = rutaPermitida(sesion.rol, "reportes");
  const puedeSincronizacion = rutaPermitida(sesion.rol, "outbox");
  const mostrarTareas = esCampo || sesion.rol === "lider_proyecto";
  const validados = delExp.filter((r) => r.estado === "validado");
  const donutDatos = (["validado", "enviado", "borrador", "devuelto", "rectificado"] as const).map((estado) => ({
    etiqueta: estado.charAt(0).toUpperCase() + estado.slice(1),
    valor: delExp.filter((r) => r.estado === estado && !esperaRevisionJefe(r)).length,
    color: COLORES_REPORTE[estado],
  }));
  const paraJefe = delExp.filter(esperaRevisionJefe).length;
  if (paraJefe) donutDatos.push({ etiqueta: "En Jefatura", valor: paraJefe, color: AMBAR });

  /* avance diario: real validado vs. programado (últimos 12 días transcurridos) */
  const diasRitmo = curva
    ? curva.puntos.filter((p) => p.dia <= Math.max(diaActual, curva.diaUltimoValidado ?? 0)).slice(-12)
    : [];
  const datosAvance = diasRitmo.map((p) => ({
    etiqueta: `D${p.dia}`,
    valor: p.realDia === null ? null : Math.round(p.realDia * 10000) / 100,
    meta: Math.round(p.programadoDia * 10000) / 100,
  }));
  const hayAvance = datosAvance.some((d) => d.valor !== null);

  /* desvío acumulado por día (pp) hasta el último día validado */
  const datosDesvio = curva
    ? curva.puntos
        .filter((p) => p.desvioPp !== null && p.dia <= (curva.diaUltimoValidado ?? 0))
        .slice(-12)
        .map((p) => ({ etiqueta: `D${p.dia}`, valor: Math.round((p.desvioPp ?? 0) * 10000) / 100 }))
    : [];

  /* Agrupar por fecha evita mezclar numeraciones de frentes o rectificaciones. */
  const hhPorFecha = new Map<string, number>();
  for (const r of validados) {
    const hh = r.personal.reduce((s, p) => s + p.horas, 0);
    hhPorFecha.set(r.fecha, (hhPorFecha.get(r.fecha) ?? 0) + hh);
  }
  const diasHH = [...hhPorFecha.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-12);
  const valoresHH = diasHH.map(([, v]) => Math.round(v * 10) / 10);
  const etiquetasHH = diasHH.map(([fecha]) => fmtFecha(fecha).slice(0, 5));

  /* partidas: desvío de costos (oficina) o avance físico (campo) */
  const costosPartida = puedeCostos && datos.partidasNivel2.length
    ? costoPorPartida(datos.partidasNivel2, delExp, tareos, datos.recursos)
    : [];
  const topDesvio = costosPartida
    .map((c) => {
      const p = datos.partidasNivel2.find((x) => x.id === c.partidaId);
      return {
        etiqueta: p ? `${p.codigo}. ${p.nombre}` : c.partidaId,
        valor: c.desvio,
        color: c.desvio > 0 ? CORAL : VERDE,
        sub: c.desvioPct !== null ? `${c.desvioPct > 0 ? "+" : ""}${fmtNum(c.desvioPct, 1)} %` : undefined,
      };
    })
    .filter((d) => Math.abs(d.valor) > 0.5)
    .sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor))
    .slice(0, 6);

  const ejecPorPartida = new Map<string, number>();
  for (const r of validados) for (const a of r.avances ?? []) ejecPorPartida.set(a.partidaId, (ejecPorPartida.get(a.partidaId) ?? 0) + a.metradoDia);
  const topAvancePartida = lb
    ? lb.partidas
        .map((p) => ({ etiqueta: `${p.codigo}. ${p.descripcion}`, valor: p.metrado > 0 ? Math.min(1, (ejecPorPartida.get(p.id) ?? 0) / p.metrado) : 0, color: "var(--chart-1)" }))
        .filter((d) => d.valor > 0)
        .sort((a, b) => b.valor - a.valor)
        .slice(0, 6)
    : [];

  /* ---------- bloque «Hoy» (campo) ---------- */

  const reportesHoy = reportesVigentes(delExp).filter((r) => r.fecha === hoy);
  const frentesAsignados = opcionesReporte(sesion, [activo]);
  const enviadoHoy = frentesAsignados.length > 0 && frentesAsignados.every(({ frente }) =>
    reportesHoy.some((r) => r.frente === frente && (r.estado === "enviado" || r.estado === "validado" || (esSupervisor && esperaRevisionJefe(r)))) &&
    !reportesHoy.some((r) => r.frente === frente && r.estado === "devuelto")
  );

  const tareosHoy = tareos.filter((t) => t.expedienteId === activo.id && t.fecha === hoy);
  const registrosHoy = tareosHoy.flatMap((t) => t.registros);
  const presenteHoy = registrosHoy.filter((r) => r.estado === "presente" || r.estado === "reasignado").length;
  const hhHoy = registrosHoy
    .filter((r) => r.estado === "presente" || r.estado === "reasignado")
    .reduce((s, r) => s + r.horasNormales + r.horasExtra, 0);
  const tareoEstado = tareosHoy.length
    ? tareosHoy.every((t) => t.estado === "validado")
      ? "validado"
      : tareosHoy.some((t) => t.estado === "enviado")
        ? "enviado"
        : "borrador"
    : null;

  const ahora = ahoraHHMM();
  const difMin = Math.round((hhmmAHoras(config.horaLimiteEnvio) - hhmmAHoras(ahora)) * 60);
  const avisoHora = enviadoHoy ? "Reporte entregado" : hoy !== hoyISO() ? "Corte de demostración"
    : difMin > 0 ? `Faltan ${difMin} min` : "Hora límite vencida";

  const horasParalizadaHoy = reportesHoy.reduce((s, r) => s + r.paralizaciones.reduce((s2, p) => s2 + p.horas, 0), 0);
  const incidentesHoy = reportesHoy.reduce((s, r) => s + r.seguridad.incidentes, 0);
  const charlaHoy = reportesHoy.some((r) => r.seguridad.charla5min);
  const evidenciasHoy = reportesHoy.reduce((s, r) => s + r.evidencias.length, 0);
  const ultClima = [...reportesHoy].sort((a, b) => b.numero - a.numero)[0]?.clima.condicion;

  const timeline = [...delExp].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero - a.numero).slice(0, 6);
  const pendientesDeEnvio = reportesHoy.filter((r) => r.estado === "borrador" && !esperaRevisionJefe(r));
  const verInforme = rutaPermitida(sesion.rol, "informe") && activo.estado !== "BORRADOR";

  interface Acceso { ruta: string; titulo: string; Icono: LucideIcon }
  const accesos: Acceso[] = [
    { ruta: "reportes", titulo: "Reportes", Icono: ClipboardList },
    { ruta: "tareo/" + activo.id, titulo: "Tareo", Icono: Timer },
    { ruta: "equipos/" + activo.id, titulo: "Equipos", Icono: HardHat },
    { ruta: "materiales/" + activo.id, titulo: "Materiales", Icono: Package },
    { ruta: "hse/" + activo.id, titulo: "Seguridad HSE", Icono: ShieldCheck },
    { ruta: "curva-s/" + activo.id, titulo: "Curva S", Icono: LineChart },
    { ruta: "expediente/" + activo.id, titulo: "Detalle de obra", Icono: FolderKanban },
    { ruta: "validar", titulo: "Aprobar reportes", Icono: BadgeCheck },
    { ruta: "costos/" + activo.id, titulo: "Costos", Icono: Wallet },
    { ruta: "nc/" + activo.id, titulo: "No conformidades", Icono: TriangleAlert },
    { ruta: "actas/" + activo.id, titulo: "Actas", Icono: Stamp },
    { ruta: "outbox", titulo: "Sincronización", Icono: RefreshCcw },
  ].filter(({ ruta }) => rutaPermitida(sesion.rol, ruta.split("/")[0]) &&
    !(activo.estado === "BORRADOR" && ruta.startsWith("curva-s/")));

  const estadosReporte = (
    <section className={styles.distribucion}>
      <div className={styles.titulo}>
        <h2>Reportes por estado</h2>
        {puedeVerReportes && <a href="#/reportes">Ver reportes <ArrowUpRight aria-hidden="true" /></a>}
      </div>
      <GraficoDonut datos={donutDatos} centroTitulo="Reportes" />
    </section>
  );

  return (
    <div className={styles.panel} key={activo.id}>
      <header className={styles.proyecto}>
        <div className="min-w-0">
          <div className={styles.identidad}>
            {visibles.length > 1 ? (
              <Select value={activo.id} onValueChange={(id) => { window.location.hash = "#/panel/" + id; }}>
                <SelectTrigger aria-label="Cambiar expediente" className="font-semibold">{activo.codigo}</SelectTrigger>
                <SelectContent>{visibles.map((obra) => (
                  <SelectItem key={obra.id} value={obra.id}>{obra.codigo} · {obra.nombre}</SelectItem>
                ))}</SelectContent>
              </Select>
            ) : <span className="font-semibold text-primary tnum">{activo.codigo}</span>}
            <span className="tnum">{oc}</span>
            <EstadoExpedientePill estado={activo.estado} />
          </div>
          <h1>{activo.nombre}</h1>
          <div className={styles.contexto}>
            <span><Building2 aria-hidden="true" />{cliente}</span>
            <span><MapPin aria-hidden="true" />{ubicacion}</span>
            {miFrente && <span><HardHat aria-hidden="true" />{miFrente === "civil" ? "Civil y montaje" : "Electromecánico"}</span>}
          </div>
        </div>
        <div className={styles.acciones}>
          {verInforme && <Button variant="outline" asChild><a aria-label="Abrir informe semanal" href={"#/informe/" + activo.id}>
            <CalendarDays aria-hidden="true" /> Informe semanal
          </a></Button>}
          {activo.estado !== "BORRADOR" && rutaPermitida(sesion.rol, "control") && (
            <Button asChild><a href={"#/control/" + activo.id} aria-label="Abrir control de obra">Control de obra <ArrowRight aria-hidden="true" /></a></Button>
          )}
        </div>
      </header>

      <div className={styles.plazo}>
        <span className="flex items-center gap-2 font-medium tnum">
          <CalendarDays aria-hidden="true" className="size-4" /> {config.fechaSimulada ? "Corte de demo" : "Corte"} {fmtFecha(hoy)}
        </span>
        <span>{lb ? "Línea base v" + lb.version : "Sin línea base"}</span>
        {lb && puedeCostos && <span>Total sin IGV {fmtUSD(totalSinIGV(lb))}</span>}
        {plazoDias > 0 && fechaInicioPrevista && (
          <div className={styles.progreso}>
            <span className="shrink-0">
              {diasDesdeInicio < 1 ? "Inicio " + fmtFecha(fechaInicioPrevista)
                : diasDesdeInicio > plazoDias ? "Plazo vencido · " + plazoDias + " días"
                : <>Día <strong>{diaActual}</strong> de {plazoDias}</>}
            </span>
            <progress max={plazoDias} value={diaActual} aria-label="Plazo transcurrido" />
          </div>
        )}
      </div>

      <div className={styles.indicadores}>
        <Cifra etiqueta={esSupervisor ? "Avance del frente" : "Avance validado"}
          tono="teal" icono={Activity} valor={fmtPct(lectura?.real, 2)}
          sub={lectura?.fechaUltimoReal ? "Validado al " + fmtFecha(lectura.fechaUltimoReal) : "Sin reportes validados"} />
        {esSupervisor ? (
          <Cifra etiqueta="Reportes validados" valor={validados.length} icono={ClipboardList}
            tono="lavanda" sub={delExp.length + " reportes del frente"} />
        ) : (
          <Cifra etiqueta="Avance programado" tono="lavanda" icono={CalendarDays} valor={fmtPct(lectura?.plan, 2)}
            sub={lectura?.plan == null ? "Sin programación" : "Plan al " + fmtFecha(hoy)} />
        )}
        {esSupervisor ? (
          <Cifra etiqueta="Horas-hombre" valor={fmtNum([...hhPorFecha.values()].reduce((sum, n) => sum + n, 0), 1)}
            icono={Timer} tono="violeta" sub="En reportes validados" />
        ) : (
          <Cifra etiqueta="Desvío al corte" icono={Target} tono={semaforo.color === CORAL ? "coral" : semaforo.color === AMBAR ? "ámbar" : "teal"}
            valor={desvioPp === null ? "—" : <span style={{ color: semaforo.color }}>{ppTexto(desvioPp)} pp</span>}
            sub={desvioPp === null ? "Falta avance o plan" : cronograma + " · IDC " + fmtNum(lectura?.idc)} />
        )}
        {puedeCostos ? (
          <Cifra etiqueta="Valor ganado" tono="violeta" icono={Wallet} valor={fmtUSD(lectura?.valorGanado, 0)}
            sub={lectura?.valorPlanificado == null ? "Sin programación" : "Plan " + fmtUSD(lectura.valorPlanificado, 0)} />
        ) : (
          <Cifra etiqueta="Días sin accidentes" tono="teal" icono={ShieldCheck} valor={datos.diasSinAccidentes ?? "—"}
            sub={datos.diasSinAccidentes === null ? "Obra sin iniciar" : <a className="hover:underline" href={"#/hse/" + activo.id}>
              Desde el {fmtFecha(datos.fechaUltimoAccidente ?? fechaInicioPrevista)}
            </a>} />
        )}
      </div>

      <div className={styles.resumen}>
        <AvanceObra curva={curva} obra={activo} reportes={delExp} hoy={hoy} />
        {mostrarTareas
          ? <PendientesHoy pendientes={datos.pendientesHoy} limite={esCampo && frentesAsignados.length ? config.horaLimiteEnvio : undefined} />
          : estadosReporte}
      </div>

      {esCampo && (
        <section className={styles.turno}>
          <div className={styles.titulo}>
            <h2>Hoy en obra</h2>
            <a href={"#/tareo/" + activo.id}>Ver tareo <ArrowUpRight aria-hidden="true" /></a>
          </div>
          <dl className={styles.turnoDatos}>
            <div>
              <dt>Reportes</dt>
              <dd>{reportesHoy.length}</dd>
              <dd>{pendientesDeEnvio.length ? pendientesDeEnvio.length + " en borrador" : frentesAsignados.length ? avisoHora : "Sin frente activo"}</dd>
            </div>
            <div>
              <dt>Personal presente</dt>
              <dd>{tareosHoy.length ? presenteHoy : "—"}</dd>
              <dd>{tareoEstado ? <>{fmtNum(hhHoy, 1)} HH · {tareoEstado}</> : "Sin tareo registrado"}</dd>
            </div>
            <div>
              <dt>Incidentes</dt><dd>{reportesHoy.length ? incidentesHoy : "—"}</dd>
              <dd>{charlaHoy ? "Charla realizada" : "Charla pendiente"}</dd>
            </div>
            <div>
              <dt>Paralizaciones</dt><dd>{reportesHoy.length ? fmtNum(horasParalizadaHoy, 1) + " h" : "—"}</dd>
              <dd>{evidenciasHoy} evidencias {ultClima && "· " + ultClima}</dd>
            </div>
          </dl>
        </section>
      )}

      <section className={styles.avisos}>
        <div className={styles.titulo}>
          <h2>Alertas destacadas</h2>
          <a href="#/alertas">Ver todas ({alertas.length}) <ArrowUpRight aria-hidden="true" /></a>
        </div>
        {alertas.length ? (
          <ul className={styles.listaAvisos}>
            {alertas.slice(0, 3).map((a) => {
              const destino = a.hash === "#/reporte/nuevo" && pendientesDeEnvio.length ? "#/reporte/" + pendientesDeEnvio[0].id : a.hash;
              return (
                <li key={a.id}>
                  <a href={destino} className="block rounded-lg p-3 hover:bg-secondary">
                    <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                      <span className="size-2 rounded-full" style={{ background: COLOR_SEVERIDAD[a.severidad] }} />
                      {etiquetaSeveridad(a.severidad)} <ChevronRight aria-hidden="true" className="ml-auto size-4" />
                    </span>
                    <strong className="mt-2 block text-sm font-semibold leading-snug">{a.titulo}</strong>
                    <span className="mt-1 block text-xs text-muted-foreground">{a.detalle}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        ) : <p className="py-3 text-sm text-muted-foreground">No hay alertas activas.</p>}
      </section>

      {/* C) vista corporativa multi-obra */}
      {vistaCorporativa && (
        <Bloque
          titulo="Portafolio multi-obra"
          desc={`${visibles.length} expedientes visibles · semáforo de desvío con umbral ${config.umbralAtrasoPp} pp`}
          accion={puedeDetalleObra ? (
            <Button asChild variant="outline" size="sm" className="tap">
              <a href="#/expedientes">Ver expedientes ›</a>
            </Button>
          ) : undefined}
        >
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {corporativo.map((f) => (
              <FilaObra key={f.exp.id} fila={f} umbralPp={config.umbralAtrasoPp} />
            ))}
          </div>
        </Bloque>
      )}

      <div className={styles.resumen}>
        <section className={styles.actividad}>
          <div className={styles.titulo}>
            <h2>Actividad reciente</h2>
            {puedeVerReportes && <a href="#/reportes">Todos los reportes <ArrowUpRight aria-hidden="true" /></a>}
          </div>
          {timeline.length > 0 ? (
            <ul className="divide-y divide-border">
              {timeline.map((r) => (
                <li key={r.id}>
                  <a className="flex flex-wrap items-center justify-between gap-2 rounded-md py-3 hover:bg-secondary"
                    href={"#/reporte/" + r.id}>
                    <span className="min-w-0">
                      <strong className="text-[.8125rem] font-semibold">Día {r.numero} · {r.frente === "civil" ? "Civil y montaje" : "Electromecánico"}</strong>
                      <span className="mt-1 block text-xs text-muted-foreground tnum">
                        {fmtFecha(r.fecha)} · Día {fmtPct(r.avanceDia, 2)} · Acumulado {fmtPct(r.avanceAcumulado, 2)}
                      </span>
                    </span>
                    {esperaRevisionJefe(r)
                      ? <span className="estado estado-enviado">En Jefatura</span>
                      : <EstadoChip estado={r.estado} />}
                    {r.estado === "devuelto" && r.observaciones && (
                      <span className="w-full text-xs text-destructive">{r.observaciones}</span>
                    )}
                  </a>
                </li>
              ))}
            </ul>
          ) : <Vacio>No hay reportes para esta obra.</Vacio>}
        </section>
        {mostrarTareas ? estadosReporte : (
          <section className={styles.distribucion}>
            <div className={styles.titulo}><h2>Seguimiento de obra</h2></div>
            <dl className="divide-y divide-border">
              <div className={styles.dato}><dt>Fin proyectado</dt><dd>{fmtFecha(curva?.proyeccionFecha)}</dd></div>
              <div className={styles.dato}><dt>Diferencia con el plazo</dt><dd>{curva?.diasAtraso == null ? "—" : ppTexto(curva.diasAtraso, 0) + " días"}</dd></div>
              <div className={styles.dato}><dt>Días sin accidentes</dt><dd>{datos.diasSinAccidentes ?? "—"}</dd></div>
              <div className={styles.dato}><dt>Último accidente</dt><dd>{fmtFecha(datos.fechaUltimoAccidente)}</dd></div>
            </dl>
          </section>
        )}
      </div>

      <details className={styles.detalles}>
        <summary>
          <span><LineChart aria-hidden="true" className="size-5 text-primary" />Análisis de rendimiento</span>
          <ChevronDown aria-hidden="true" className="size-5" />
        </summary>
        <div className="grid min-w-0 grid-cols-1 gap-5 pt-4 xl:grid-cols-2">
          <Bloque className="min-w-0" titulo={curva?.programaComparable ? "Avance diario y programado" : "Avance diario del frente"}>
            {hayAvance && curva?.programaComparable ? (
              <GraficoBarrasConMeta datos={datosAvance} nombreReal="Real validado" nombreMeta="Programado"
                alto={200} color={VERDE} formato={(v) => fmtNum(v, 1) + " %"} aria="Avance diario contra meta" />
            ) : hayAvance ? (
              <GraficoSeries etiquetas={datosAvance.map((d) => d.etiqueta)} alto={200} aria="Avance diario del frente"
                series={[{ nombre: "Real validado", tipo: "barra", valores: datosAvance.map((d) => d.valor), color: VERDE }]}
                formato={(v) => fmtNum(v, 1) + " %"} />
            ) : <Vacio>Faltan reportes validados en este periodo.</Vacio>}
          </Bloque>
          {!esSupervisor && (
            <Bloque className="min-w-0" titulo="Desvío acumulado por día">
              {datosDesvio.length ? (
                <GraficoDesvio datos={datosDesvio} umbral={config.umbralAtrasoPp} alto={200}
                  formato={(v) => fmtNum(v, 1) + " pp"} aria="Desvío acumulado por día" />
              ) : <Vacio>Faltan días validados para calcular el desvío.</Vacio>}
            </Bloque>
          )}
          <Bloque className="min-w-0" titulo="Horas-hombre por día">
            {valoresHH.length ? (
              <GraficoLineas etiquetas={etiquetasHH}
                series={[{ nombre: "HH en reportes validados", color: "var(--chart-1)", area: true, valores: valoresHH }]}
                alto={210} formato={(v) => fmtNum(v, 1)} aria="Horas-hombre por día validado" />
            ) : <Vacio>Sin horas de personal en reportes validados.</Vacio>}
          </Bloque>
          <Bloque className="min-w-0" titulo={puedeCostos ? "Mayor desvío de costo por partida" : "Avance por partida"}
            desc={puedeCostos ? "Costo real menos valor ganado en USD" : "Metrado validado respecto al total de cada partida"}>
            {puedeCostos && (topDesvio.length
              ? <GraficoBarrasH datos={topDesvio} formato={(v) => fmtUSD(v, 0)} aria="Desvío de costo por partida" />
              : <Vacio>Sin desvíos de costo relevantes.</Vacio>)}
            {!puedeCostos && (topAvancePartida.length
              ? <GraficoBarrasH datos={topAvancePartida} formato={(v) => fmtPct(v, 1)} aria="Avance por partida" />
              : <Vacio>Sin avance ejecutado en reportes validados.</Vacio>)}
          </Bloque>
        </div>
      </details>

      <Bloque titulo="Accesos rápidos">
        <div className={styles.accesos}>
          {accesos.map(({ ruta, titulo, Icono }) => (
            <Button key={ruta} asChild variant="outline" className="tap h-auto justify-start whitespace-normal text-left">
              <a href={"#/" + ruta}><Icono aria-hidden="true" />{titulo}</a>
            </Button>
          ))}
        </div>
      </Bloque>
      {puedeSincronizacion && (
        <a href="#/outbox" className="flex min-h-11 flex-wrap items-center gap-2 text-xs text-muted-foreground hover:text-primary">
          <RefreshCcw aria-hidden="true" className="size-4" />
          {!enLinea ? "Sin conexión" : estadoNube === "conectada" ? "En línea" : estadoNube === "sinAcceso" ? "Solo local" : "Conectando…"} · {pendientes ? pendientes + " en cola local" : "Cola local al día"}
          {datos.ultimaSync && <span>· Última consulta a Supabase {fmtFechaHora(datos.ultimaSync)}</span>}
        </a>
      )}
    </div>
  );
}
