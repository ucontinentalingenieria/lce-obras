"use client";

/*
 * Panel ejecutivo por roles (§C) — tablero premium multi-obra.
 * A) Cabecera con KPIs (sparkline de avance, desvío/IDC, valor ganado, HSE).
 * B) Top 3 de alertas inteligentes (mismo motor que el Centro de alertas).
 * C) Vista corporativa multi-obra (admin/gerencia/líder con >1 expediente).
 * D) Gráficos del expediente activo: estados, avance vs. meta, desvío y HH.
 * E) Bloque «Hoy» para roles de campo + accesos rápidos por permiso.
 * F) Gestión (líder/admin/gerencia) con accesos filtrados por rutaPermitida.
 * Diseño Relate (LCE): acento var(--chart-1), semáforo verde/ámbar/coral, sin emojis.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Cajetin } from "./Cajetin";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { construirCurvaS, type CurvaRes } from "@/lib/pwa/domain/curvaS";
import { calcularAlertas } from "@/lib/pwa/domain/alertas";
import { costoPorPartida, totalSinIGV } from "@/lib/pwa/domain/costos";
import { opcionesReporte, puedeVerExpediente, puedeVerReporte, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { pendientesDe, type Pendiente } from "@/lib/pwa/domain/pendientes";
import { fmtPct, fmtNum, fmtUSD, fmtFecha, fmtFechaHora, ahoraHHMM, hhmmAHoras } from "@/lib/pwa/format";
import {
  ETIQUETA_ESTADO_EXP,
  type Alerta, type Expediente, type ExpedienteEstado,
  type LineaBase, type Partida, type Recurso, type ReporteDiario, type Tareo,
} from "@/lib/pwa/types";
import { BarraAvance, Bloque, Cifra, CurvaSGrafico, EstadoChip, Tarjeta, Vacio } from "./bits";
import {
  GaugeIDC, GraficoBarrasH, GraficoBarrasConMeta, GraficoDesvio, GraficoDonut,
  GraficoLineas, Sparkline,
} from "./charts";
import { Button } from "@/components/ui/button";
import {
  Activity, BadgeCheck, Building2, ClipboardList, FolderKanban, HardHat,
  LineChart, Package, RefreshCcw, Settings2, ShieldAlert, Stamp, Target,
  Timer, TriangleAlert, UsersRound, Wallet,
  type LucideIcon,
} from "lucide-react";

/* ---------- constantes de color del sistema ---------- */

const COLORES_REPORTE: Record<string, string> = {
  validado: "var(--chart-3)",
  enviado: "#3b82f6",
  borrador: "#6b7280",
  devuelto: "var(--chart-5)",
  rectificado: "#7c5cff",
};
const COLORES_CONFORMIDAD: Record<string, string> = {
  conforme: "var(--chart-3)",
  observado: "var(--chart-5)",
  pendiente: "#94a3b8",
};
const COLOR_SEVERIDAD: Record<Alerta["severidad"], string> = {
  alta: "var(--chart-5)",
  media: "var(--chart-4)",
  baja: "#0fb5a6",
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
}

interface DatosPanel {
  visibles: Expediente[];
  activo: Expediente | null;
  lb: LineaBase | null;
  reportesActivo: ReporteDiario[];
  corporativo: FilaCorporativa[];
  alertas: Alerta[];
  pendientesHoy: Pendiente[];
  diasSinAccidentes: number | null;
  fechaUltimoAccidente: string | null;
  tareos: Tareo[];
  usuariosActivos: number;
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
function semaforoDesvio(curva: CurvaRes | null, umbralPp: number): { color: string; etiqueta: string } {
  if (!curva || curva.desvioPpActual === null) return { color: GRIS, etiqueta: "Sin datos" };
  const pp = curva.desvioPpActual * 100;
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

/** Píldora del sistema (conexión, sync, usuarios). */
function ChipSistema({ tono, simbolo, children }: { tono: "verde" | "ambar" | "coral" | "gris"; simbolo: string; children: ReactNode }) {
  const tinta = tono === "verde" ? "#0f7a1e" : tono === "ambar" ? "var(--chart-4)" : tono === "coral" ? "#b91c1c" : "#475569";
  const fondo = tono === "verde" ? "#eafaf0" : tono === "ambar" ? "#fff7ec" : tono === "coral" ? "#fff1ef" : "#eef2f7";
  const borde = tono === "verde" ? VERDE : tono === "ambar" ? AMBAR : tono === "coral" ? CORAL : GRIS;
  return (
    <span className="estado" style={{ borderColor: `${borde}55`, color: tinta, background: fondo }} role="status">
      <span aria-hidden="true" style={{ color: borde }}>{simbolo}</span> {children}
    </span>
  );
}

/** Tarjeta del portafolio multi-obra (sección C). */
function FilaObra({ fila, umbralPp }: { fila: FilaCorporativa; umbralPp: number }) {
  const { exp, curva } = fila;
  const sem = semaforoDesvio(curva, umbralPp);
  const serie = curva ? curva.puntos.filter((p) => p.realAcum !== null).map((p) => (p.realAcum as number) * 100) : [];
  const pp = curva && curva.desvioPpActual !== null ? Math.round(curva.desvioPpActual * 10000) / 100 : null;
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
          <span className="font-semibold tnum" style={{ color: pp === null ? undefined : pp < 0 ? CORAL : VERDE }}>
            {pp === null ? `Desvío: ${sem.etiqueta}` : `Desvío: ${ppTexto(pp)} pp`}
          </span>
          <span className="text-muted-foreground tnum">· IDC {curva?.idcActual?.toFixed(2) ?? "—"}</span>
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
          <Sparkline valores={serie} alto={26} />
        ) : (
          <div className="text-xs text-muted-foreground">Sin serie validada suficiente para tendencia</div>
        )}
      </a>
    </Tarjeta>
  );
}

function PendientesHoy({ pendientes, hoy }: { pendientes: Pendiente[]; hoy: string }) {
  return (
    <section aria-labelledby="pendientes-hoy-titulo">
      <Tarjeta className="border-l-4 border-l-primary">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          <h2 id="pendientes-hoy-titulo" className="text-lg font-semibold tracking-tight">Lo que te toca hoy</h2>
          <time dateTime={hoy} className="text-xs text-muted-foreground tnum">{fmtFecha(hoy)}</time>
        </div>
        {pendientes.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">No tienes acciones pendientes para hoy.</p>
        ) : (
          <ul className="divide-y divide-border">
            {pendientes.map((pendiente, indice) => (
              <li key={pendiente.id} className="flex items-center justify-between gap-3 py-2.5 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{pendiente.titulo}</p>
                  <p className="text-xs text-muted-foreground">{pendiente.detalle}</p>
                </div>
                <Button asChild variant={indice === 0 ? "default" : "outline"} size="sm" className="tap shrink-0">
                  <a href={pendiente.hash} aria-label={`${pendiente.accion}: ${pendiente.titulo}`}>{pendiente.accion}</a>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
    </section>
  );
}

/* =================== Dashboard =================== */

export default function Dashboard() {
  const { sesion, config, hoy, enLinea, pendientes, version, miExpediente } = useApp();
  const [datos, setDatos] = useState<DatosPanel | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const [expeds, reportes, tareos, valorizaciones, incidentes, pedidos, ordenes, ncs, outbox, usuarios, ultimaSync] = await Promise.all([
          repo.getExpedientes(), repo.getReportes(), repo.getTareos(), repo.getValorizaciones(),
          repo.getIncidentes(), repo.getPedidos(), repo.getOrdenes(), repo.getNcs(), repo.getOutbox(),
          repo.getUsuarios(), repo.getUltimaSync(),
        ]);
        if (!vivo) return;

        const visibles = expeds.filter((e) => puedeVerExpediente(sesion, e));
        const activo =
          miExpediente ??
          visibles.find((e) => e.estado === "EN_EJECUCION") ??
          visibles.find((e) => e.estado !== "CERRADO") ??
          visibles[0] ??
          null;

        /* vista corporativa: curva S de cada expediente visible */
        const lbs = await Promise.all(visibles.map((e) => repo.getLineaBaseVigente(e.id)));
        if (!vivo) return;
        const corporativo: FilaCorporativa[] = visibles.map((e, i) => {
          const lb = lbs[i] ?? null;
          const delExp = reportes.filter((r) => r.expedienteId === e.id);
          return { exp: e, curva: lb ? construirCurvaS(lb, delExp) : null };
        });

        const lb = activo ? lbs[visibles.findIndex((e) => e.id === activo.id)] ?? null : null;
        const reportesActivo = activo ? reportes.filter((r) => r.expedienteId === activo.id) : [];

        /* alertas inteligentes (mismo motor que el Centro de alertas) */
        let climaHoy: "despejado" | "nublado" | "lluvia" | "tormenta" | null = null;
        try {
          const cache = window.localStorage.getItem(`clima-${hoy}`);
          if (cache) climaHoy = (JSON.parse(cache) as { condicion: typeof climaHoy }).condicion ?? null;
        } catch {
          /* sin conexión: se calcula sin clima */
        }
        const alertas = calcularAlertas({
          sesion, hoy, ahoraHHMM: ahoraHHMM(), horaLimite: config.horaLimiteEnvio,
          expedientes: visibles, reportes, tareos, valorizaciones, pedidos, ordenes, ncs, outbox,
          climaHoy,
        });

        /* días sin accidentes: desde el último accidente, o desde el inicio de obra */
        const alcance = activo?.id;
        const accidentes = incidentes.filter(
          (i) => (i.tipo === "accidente_leve" || i.tipo === "accidente_inc") && (alcance ? i.expedienteId === alcance : true)
        );
        const fechaUltimoAccidente = accidentes.map((i) => i.fecha).sort((a, b) => b.localeCompare(a))[0] ?? null;
        const diasSinAccidentes = fechaUltimoAccidente
          ? Math.max(0, diasEntre(fechaUltimoAccidente, hoy))
          : activo
            ? Math.max(0, diasEntre(activo.adjudicacion.fechaInicioPrevista, hoy))
            : null;

        const [partidasNivel2, recursos] = await Promise.all([
          activo ? repo.getPartidas(activo.id) : Promise.resolve([] as Partida[]),
          repo.getRecursos(),
        ]);
        if (!vivo) return;

        setDatos({
          visibles, activo, lb, reportesActivo, corporativo, alertas,
          pendientesHoy: pendientesDe({ usuario: sesion, hoy, expedientes: visibles, reportes, tareos, pedidos, ordenes, ncs }),
          diasSinAccidentes, fechaUltimoAccidente, tareos,
          usuariosActivos: usuarios.filter((u) => u.activo).length,
          ultimaSync, partidasNivel2, recursos,
        });
      } catch (e) {
        console.error("PANEL:", e);
        if (vivo) toast.error("No se pudo cargar el panel ejecutivo");
      } finally {
        if (vivo) setCargando(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [sesion, config.horaLimiteEnvio, hoy, miExpediente, version]);

  /* ---------- estados de carga y vacío ---------- */

  if (cargando && !datos) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="h-9 w-72 rounded-lg bg-secondary animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="kpi h-36 rounded-xl bg-secondary/60 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-secondary/50 animate-pulse" />
      </div>
    );
  }
  if (!datos || !datos.activo) {
    return (
      <Vacio>
        No hay expedientes asignados todavía.{" "}
        {sesion.rol === "lider_proyecto" ? "Crea un expediente con el plan y la programación." : "Un Líder de Proyecto debe asignarte uno."}
      </Vacio>
    );
  }

  /* ---------- derivados del expediente activo ---------- */

  const { activo, lb, corporativo, alertas, tareos, visibles } = datos;
  const delExp = datos.reportesActivo;
  const curva = lb ? construirCurvaS(lb, delExp) : null;
  const diaActual = Math.min(activo.adjudicacion.plazoDias, Math.max(1, diasEntre(activo.adjudicacion.fechaInicioPrevista, hoy) + 1));
  const progActual = curva?.puntos.find((p) => p.dia === diaActual)?.programadoAcum ?? 0;
  const serieReal = curva ? curva.puntos.filter((p) => p.realAcum !== null).map((p) => (p.realAcum as number) * 100) : [];
  const desvioPp = curva && curva.desvioPpActual !== null ? Math.round(curva.desvioPpActual * 10000) / 100 : null;
  const tonoDesvio: "coral" | "teal" | "violeta" | "lavanda" =
    curva?.etiqueta === "Atrasado" ? "coral" : curva?.etiqueta === "Adelantado" ? "teal" : curva?.etiqueta === "En plazo" ? "violeta" : "lavanda";

  /* banderas de permiso (misma lógica que el resto de la app) */
  const puedeDetalleObra = rutaPermitida(sesion.rol, "expediente");
  const puedeSincronizacion = rutaPermitida(sesion.rol, "outbox");
  const puedeVerReportes = rutaPermitida(sesion.rol, "reportes");
  const puedeCostos = rutaPermitida(sesion.rol, "costos");
  const esCliente = sesion.rol === "cliente";
  const esCampo = sesion.rol === "jefe_obra" || sesion.rol === "supervisor_frente";
  const esGestion = sesion.rol === "lider_proyecto" || sesion.rol === "administrador" || sesion.rol === "gerencia";
  const vistaCorporativa = (sesion.rol === "administrador" || sesion.rol === "gerencia" || sesion.rol === "lider_proyecto") && visibles.length > 1;

  /* ---------- gráficos del expediente activo ---------- */

  const validados = delExp.filter((r) => r.estado === "validado");
  const donutDatos = esCliente
    ? (["conforme", "observado", "pendiente"] as const).map((e) => ({
        etiqueta: e === "conforme" ? "Conforme" : e === "observado" ? "Observado" : "Pendiente",
        valor: validados.filter((r) => r.conformidadCliente.estado === e).length,
        color: COLORES_CONFORMIDAD[e],
      }))
    : (["validado", "enviado", "borrador", "devuelto", "rectificado"] as const).map((e) => ({
        etiqueta: e.charAt(0).toUpperCase() + e.slice(1),
        valor: delExp.filter((r) => r.estado === e).length,
        color: COLORES_REPORTE[e],
      }));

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

  /* horas-hombre por día validado (Σ personal.horas de los reportes) */
  const hhPorDia = new Map<number, number>();
  for (const r of validados) {
    const hh = r.personal.reduce((s, p) => s + p.horas, 0);
    hhPorDia.set(r.numero, (hhPorDia.get(r.numero) ?? 0) + hh);
  }
  const diasHH = [...hhPorDia.entries()].sort((a, b) => a[0] - b[0]).slice(-12);
  const valoresHH = diasHH.map(([, v]) => Math.round(v * 10) / 10);
  const etiquetasHH = diasHH.map(([d]) => `D${d}`);
  const picoHH = valoresHH.length ? Math.max(...valoresHH) : 0;
  const planHH = valoresHH.length >= 2 && picoHH > 0 ? valoresHH.map(() => Math.round(picoHH * 10) / 10) : null;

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

  const reportesHoy = delExp.filter((r) => r.fecha === hoy && puedeVerReporte(sesion, r) && r.estado !== "rectificado");
  const miFrente = sesion.rol === "supervisor_frente" ? sesion.frente : undefined;
  const frentesAsignados = opcionesReporte(sesion, [activo]);
  const enviadoHoy = frentesAsignados.length > 0 && frentesAsignados.every(({ frente }) =>
    reportesHoy.some((r) => r.frente === frente && (r.estado === "enviado" || r.estado === "validado")) &&
    !reportesHoy.some((r) => r.frente === frente && r.estado === "devuelto")
  );
  const reporteHoy = [...reportesHoy].sort((a, b) => b.numero - a.numero)[0];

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
  const avisoHora = enviadoHoy
    ? "Todos los frentes reportados"
    : difMin > 60
      ? `Faltan ${difMin} min para el envío`
      : difMin > 0
        ? `Solo quedan ${difMin} min`
        : `Hora límite vencida hace ${Math.abs(difMin)} min`;

  const horasParalizadaHoy = reportesHoy.reduce((s, r) => s + r.paralizaciones.reduce((s2, p) => s2 + p.horas, 0), 0);
  const incidentesHoy = reportesHoy.reduce((s, r) => s + r.seguridad.incidentes, 0);
  const charlaHoy = reportesHoy.some((r) => r.seguridad.charla5min);
  const evidenciasHoy = reportesHoy.reduce((s, r) => s + r.evidencias.length, 0);
  const ultClima = [...reportesHoy].sort((a, b) => b.numero - a.numero)[0]?.clima.condicion;

  const timeline = [...delExp].sort((a, b) => b.numero - a.numero).slice(0, 6);
  const porValidar = delExp.filter((r) => r.estado === "enviado").length;

  /* ---------- accesos rápidos y gestión (filtrados por rutaPermitida) ---------- */

  interface Acceso { href: string; t: string; Icono: LucideIcon }
  const accesos: Acceso[] = [
    ...(esCliente ? [{ href: "#/cliente", t: "Portal del cliente", Icono: Building2 }] : []),
    ...(puedeVerReportes ? [{ href: "#/reportes", t: "Reportes", Icono: ClipboardList }] : []),
    ...(rutaPermitida(sesion.rol, "tareo") ? [{ href: "#/tareo", t: "Tareo", Icono: Timer }] : []),
    ...(rutaPermitida(sesion.rol, "equipos") ? [{ href: "#/equipos", t: "Equipos", Icono: HardHat }] : []),
    ...(rutaPermitida(sesion.rol, "materiales") ? [{ href: "#/materiales", t: "Materiales", Icono: Package }] : []),
    ...(rutaPermitida(sesion.rol, "hse") ? [{ href: "#/hse", t: "HSE", Icono: ShieldAlert }] : []),
    ...(rutaPermitida(sesion.rol, "curva-s") ? [{ href: "#/curva-s", t: "Curva S", Icono: LineChart }] : []),
    ...(puedeDetalleObra ? [{ href: `#/expediente/${activo.id}`, t: "Detalle de obra", Icono: FolderKanban }] : []),
    ...(puedeSincronizacion ? [{ href: "#/outbox", t: "Sincronización", Icono: RefreshCcw }] : []),
  ];

  interface AccesoGestion { href: string; t: string; d: string; Icono: LucideIcon; permitido: boolean }
  const gestion: AccesoGestion[] = [
    { href: "#/validar", t: "Aprobar reportes", d: sesion.rol === "lider_proyecto" ? `${porValidar} esperan validación` : "Bandeja de validación", Icono: BadgeCheck, permitido: rutaPermitida(sesion.rol, "validar") },
    { href: "#/materiales", t: "Materiales por aprobar", d: "Pedidos de campo", Icono: Package, permitido: rutaPermitida(sesion.rol, "materiales") },
    { href: "#/nc", t: "No conformidades", d: "Planes de acción", Icono: TriangleAlert, permitido: rutaPermitida(sesion.rol, "nc") },
    { href: "#/actas", t: "Actas", d: "Inicio, paralización y más", Icono: Stamp, permitido: rutaPermitida(sesion.rol, "actas") },
    { href: "#/usuarios", t: "Usuarios", d: "Roles y accesos", Icono: UsersRound, permitido: rutaPermitida(sesion.rol, "usuarios") },
    { href: "#/config", t: "Configuración", d: "Jornada y umbrales", Icono: Settings2, permitido: rutaPermitida(sesion.rol, "config") },
  ].filter((g) => g.permitido);

  /* =================== render =================== */

  return (
    <div className="space-y-6">
      {(esCampo || sesion.rol === "lider_proyecto") && <PendientesHoy pendientes={datos.pendientesHoy} hoy={hoy} />}
      {/* A) rótulo de la obra, como en un plano */}
      <Cajetin
        obra={activo.nombre}
        estado={<EstadoExpedientePill estado={activo.estado} />}
        dia={diaActual}
        plazoDias={activo.adjudicacion.plazoDias}
        datos={[
          ["Código", activo.codigo],
          ["Orden de compra", activo.adjudicacion.oc],
          ["Cliente", activo.adjudicacion.cliente],
          ["Ubicación", activo.adjudicacion.ubicacion],
          ["Fecha", fmtFecha(hoy)],
          ["Línea base", lb ? `Versión ${lb.version}` : "Sin congelar"],
          ...(lb && puedeCostos ? ([["Total sin IGV", `USD ${fmtNum(totalSinIGV(lb))}`]] as [string, string][]) : []),
        ]}
      />

      {/* franja estado del sistema */}
      <div className="flex flex-wrap items-center gap-2">
        <ChipSistema tono={enLinea ? "verde" : "coral"} simbolo={enLinea ? "●" : "◐"}>
          {enLinea ? "En línea" : "Sin conexión"}
        </ChipSistema>
        <ChipSistema tono={pendientes > 0 ? "ambar" : "verde"} simbolo={pendientes > 0 ? "↻" : "●"}>
          {pendientes > 0 ? `${pendientes} en cola local` : "Cola local al día"}
        </ChipSistema>
        {datos.ultimaSync && (
          <ChipSistema tono="gris" simbolo="◐">Última sincronización simulada {fmtFechaHora(datos.ultimaSync)}</ChipSistema>
        )}
        {sesion.rol === "administrador" && (
          <ChipSistema tono="gris" simbolo="●">{datos.usuariosActivos} usuarios activos</ChipSistema>
        )}
      </div>

      {/* fila de KPIs premium */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Cifra
          etiqueta="Avance validado"
          tono="lavanda"
          icono={Activity}
          valor={fmtPct(curva?.realAcumUltimoValidado ?? null, 2)}
          sub={
            <>
              <Sparkline valores={serieReal} alto={30} />
              <div className="tnum">
                Programado a hoy: {fmtPct(progActual, 1)} · Último validado: {curva?.diaUltimoValidado ? `D${curva.diaUltimoValidado}` : "—"}
              </div>
            </>
          }
        />
        <Cifra
          etiqueta="Desvío al último validado"
          tono={tonoDesvio}
          icono={Target}
          valor={
            desvioPp === null ? (
              "—"
            ) : (
              <span style={{ color: desvioPp < 0 ? CORAL : desvioPp > 0 ? VERDE : undefined }}>{ppTexto(desvioPp)} pp</span>
            )
          }
          sub={
            <>
              <div>
                {curva?.etiqueta ?? "Sin datos"} · IDC {curva?.idcActual?.toFixed(2) ?? "—"}
                {curva?.diasAtraso ? ` · +${curva.diasAtraso} días` : ""}
              </div>
              <div className="mt-1.5">
                <GaugeIDC idc={curva?.idcActual ?? null} />
              </div>
            </>
          }
        />
        {puedeCostos && <Cifra
          etiqueta="Valor ganado"
          tono="violeta"
          icono={Wallet}
          valor={curva && curva.valorGanado !== null ? fmtUSD(curva.valorGanado, 0) : "—"}
          sub={
            curva && curva.valorPlanificado !== null
              ? `de ${fmtUSD(curva.valorPlanificado, 0)} programado`
              : "Sin reportes validados aún"
          }
        />}
        <Cifra
          etiqueta="Días sin accidentes"
          tono="teal"
          icono={ShieldAlert}
          valor={datos.diasSinAccidentes === null ? "—" : datos.diasSinAccidentes}
          sub={
            datos.fechaUltimoAccidente
              ? <>Último accidente: {fmtFecha(datos.fechaUltimoAccidente)} · <a className="underline underline-offset-2" href="#/hse">HSE ›</a></>
              : activo
                ? <>Desde el inicio de obra ({fmtFecha(activo.adjudicacion.fechaInicioPrevista)})</>
                : "Sin registro de accidentes"
          }
        />
      </div>

      {/* B) alertas destacadas */}
      <Bloque
        titulo={`Alertas destacadas${alertas.length ? ` (${alertas.length})` : ""}`}
        desc="Top 3 por severidad según tu rol y la hora límite"
        accion={
          <Button asChild variant="outline" size="sm" className="tap">
            <a href="#/alertas">Ver centro de alertas ›</a>
          </Button>
        }
      >
        {alertas.length === 0 ? (
          <Vacio>Todo al día: no hay acciones pendientes detectadas para tu rol.</Vacio>
        ) : (
          <div className="grid gap-2 md:grid-cols-3">
            {alertas.slice(0, 3).map((a) => (
              <Tarjeta key={a.id} enlace>
                <a href={a.hash} className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLOR_SEVERIDAD[a.severidad] }} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold leading-snug">{a.titulo}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground line-clamp-2">{a.detalle}</span>
                  </span>
                  <span aria-hidden="true" className="ml-auto mt-0.5 shrink-0 text-muted-foreground">›</span>
                </a>
              </Tarjeta>
            ))}
          </div>
        )}
      </Bloque>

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

      {/* D) gráficos del expediente activo */}
      <div className="grid lg:grid-cols-3 gap-4">
        <Bloque
          titulo="Curva S — programado vs. real"
          desc="Toca un día para ver el detalle"
          accion={!esCliente ? (
            <Button asChild variant="outline" size="sm" className="tap">
              <a href="#/curva-s">Ver detalle ›</a>
            </Button>
          ) : undefined}
          className="lg:col-span-2"
        >
          <Tarjeta>
            {curva ? (
              <CurvaSGrafico puntos={curva.puntos} alto={240} compacto />
            ) : (
              <Vacio>Este expediente aún no tiene línea base con programación cargada.</Vacio>
            )}
          </Tarjeta>
        </Bloque>
        <Bloque
          titulo={esCliente ? "Conformidad de reportes" : "Reportes por estado"}
          desc={esCliente ? "Sobre reportes validados" : "Ciclo de vida del reporte diario"}
          accion={puedeVerReportes ? (
            <Button asChild variant="outline" size="sm" className="tap">
              <a href="#/reportes">Ver reportes ›</a>
            </Button>
          ) : undefined}
        >
          <Tarjeta>
            <GraficoDonut datos={donutDatos} centroTitulo={esCliente ? "Validados" : "Reportes"} />
          </Tarjeta>
        </Bloque>
      </div>

      {!esCliente && (
        <>
          <div className="grid lg:grid-cols-2 gap-4">
            <Bloque titulo="Avance diario vs. programado" desc="Barras: % real validado del día · meta del programa">
              <Tarjeta>
                {hayAvance ? (
                  <GraficoBarrasConMeta
                    datos={datosAvance}
                    nombreReal="Real validado"
                    nombreMeta="Programado"
                    alto={200}
                    formato={(v) => `${fmtNum(v, 1)} %`}
                    aria="Avance diario contra meta"
                  />
                ) : (
                  <Vacio>Sin reportes validados: la curva avanza cuando el Líder valida los envíos.</Vacio>
                )}
              </Tarjeta>
            </Bloque>
            <Bloque titulo="Desvío acumulado por día" desc={`En puntos porcentuales · umbral de atraso: ${config.umbralAtrasoPp} pp`}>
              <Tarjeta>
                {datosDesvio.length ? (
                  <GraficoDesvio
                    datos={datosDesvio}
                    umbral={config.umbralAtrasoPp}
                    alto={200}
                    formato={(v) => `${fmtNum(v, 1)} pp`}
                    aria="Desvío acumulado por día"
                  />
                ) : (
                  <Vacio>Aún no hay días validados para medir el desvío contra el programa.</Vacio>
                )}
              </Tarjeta>
            </Bloque>
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <Bloque titulo="Horas-hombre por día" desc="Suma de personal reportado en días validados">
              <Tarjeta>
                {valoresHH.length >= 2 ? (
                  <GraficoLineas
                    etiquetas={etiquetasHH}
                    series={[
                      { nombre: "HH reportadas", color: "var(--chart-1)", area: true, valores: valoresHH },
                      ...(planHH ? [{ nombre: "Plan (pico del periodo)", color: "#6b7280", discontinuo: true, valores: planHH }] : []),
                    ]}
                    alto={210}
                    formato={(v) => fmtNum(v, 0)}
                    aria="Horas hombre por día validado"
                  />
                ) : (
                  <Vacio>Se grafica cuando hay al menos dos días validados con personal reportado.</Vacio>
                )}
              </Tarjeta>
            </Bloque>
            <Bloque
              titulo={puedeCostos ? "Partidas con mayor desvío de costo" : "Avance por partida"}
              desc={puedeCostos ? "USD: coral = sobrecosto, verde = ahorro" : "Ejecutado sobre metrado (reportes validados)"}
            >
              <Tarjeta>
                {puedeCostos ? (
                  topDesvio.length ? (
                    <GraficoBarrasH datos={topDesvio} formato={(v) => fmtUSD(v, 0)} aria="Desvío de costo por partida" />
                  ) : (
                    <Vacio>Sin desvíos de costo relevantes en la línea base vigente.</Vacio>
                  )
                ) : topAvancePartida.length ? (
                  <GraficoBarrasH datos={topAvancePartida} formato={(v) => fmtPct(v, 1)} aria="Avance por partida" />
                ) : (
                  <Vacio>Sin avance ejecutado reportado todavía.</Vacio>
                )}
              </Tarjeta>
            </Bloque>
          </div>
        </>
      )}

      {/* E) bloque «Hoy» (roles de campo) */}
      {esCampo && (
        <Bloque
          titulo="Hoy en obra"
          desc={`Hora límite de envío: ${config.horaLimiteEnvio}${miFrente ? ` · tu frente: ${miFrente === "civil" ? "Civil y montaje" : "Electromecánico"}` : ""}`}
        >
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="kpi kpi-lavanda text-center">
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Reporte de hoy</div>
              <div className="mt-2">
                {reporteHoy ? <EstadoChip estado={reporteHoy.estado} /> : <span className="estado estado-borrador"><span aria-hidden="true">○</span> No iniciado</span>}
              </div>
              <div className="text-xs text-muted-foreground mt-1.5">{reporteHoy ? `Día ${reporteHoy.numero} de obra` : "Crea el reporte antes de salir"}</div>
            </div>
            <div className="kpi kpi-teal text-center">
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Tareo de hoy</div>
              <div className="mt-2">
                {tareoEstado ? <EstadoChip estado={tareoEstado} /> : <span className="estado estado-borrador"><span aria-hidden="true">○</span> Sin tareo aún</span>}
              </div>
              <div className="text-xs text-muted-foreground mt-1.5 tnum">
                {tareosHoy.length ? `${presenteHoy} presente(s) · ${fmtNum(hhHoy, 1)} HH` : "Registra la cuadrilla"}
              </div>
            </div>
            <div className="kpi kpi-ambar text-center">
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Hora límite</div>
              <div className="text-2xl font-semibold tnum mt-1">{config.horaLimiteEnvio}</div>
              <div className={`text-xs mt-1.5 font-medium ${!enviadoHoy && difMin <= 60 ? "text-[var(--chart-5)]" : "text-muted-foreground"}`}>{avisoHora}</div>
            </div>
            <div className="kpi kpi-coral text-center">
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Seguridad</div>
              <div className="text-2xl font-semibold tnum mt-1">{incidentesHoy}</div>
              <div className={`text-xs mt-1.5 font-medium ${charlaHoy ? "text-[var(--chart-3)]" : "text-[var(--chart-4)]"}`}>
                {charlaHoy ? "Charla 5 min realizada" : "Charla 5 min pendiente"}
              </div>
            </div>
            <div className="kpi kpi-violeta text-center col-span-2 lg:col-span-1">
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Operación</div>
              <div className="text-2xl font-semibold tnum mt-1">{fmtNum(horasParalizadaHoy, 1)} h</div>
              <div className="text-xs text-muted-foreground mt-1.5 tnum">
                {horasParalizadaHoy > 0 ? "Paralizadas · revisar causas" : "Sin paralizaciones"} · {evidenciasHoy} evidencia(s)
                {ultClima ? ` · ${ultClima === "lluvia" || ultClima === "tormenta" ? "☂" : ultClima === "nublado" ? "☁" : "○"} ${ultClima}` : ""}
              </div>
            </div>
          </div>
        </Bloque>
      )}

      {/* actividad reciente */}
      {puedeVerReportes && timeline.length > 0 && (
        <Bloque titulo="Actividad reciente" desc="Últimos reportes del expediente activo">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {timeline.map((r) => (
              <Tarjeta key={r.id} enlace>
                <a href={`#/reporte/${r.id}`} className="block space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-sm">Día {r.numero} — {r.frente === "civil" ? "Civil y montaje" : "Electromecánico"}</span>
                    <EstadoChip estado={r.estado} />
                  </div>
                  <div className="text-xs text-muted-foreground tnum">
                    {fmtFecha(r.fecha)} · avance del día {fmtPct(r.avanceDia, 2)} · acumulado {fmtPct(r.avanceAcumulado, 2)}
                  </div>
                  {r.estado === "devuelto" && r.observaciones && (
                    <div className="text-xs text-[var(--chart-5)]">Observaciones: {r.observaciones}</div>
                  )}
                </a>
              </Tarjeta>
            ))}
          </div>
        </Bloque>
      )}

      {/* accesos rápidos */}
      <Bloque titulo="Accesos rápidos" desc="Solo se muestran secciones permitidas para tu rol">
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2">
          {accesos.map((a) => {
            const Icono = a.Icono;
            return (
              <Button key={a.href} asChild variant="outline" className="tap justify-start">
                <a href={a.href}>
                  <Icono className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
                  {a.t}
                </a>
              </Button>
            );
          })}
        </div>
      </Bloque>

      {/* F) gestión */}
      {esGestion && gestion.length > 0 && (
        <Bloque titulo="Gestión" desc="Operación de oficina según tus permisos">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {gestion.map((g) => {
              const Icono = g.Icono;
              return (
              <Tarjeta key={g.href} enlace>
                <a href={g.href} className="flex items-start gap-3">
                  <span className="icono-kpi shrink-0" aria-hidden="true">
                    <Icono className="h-[18px] w-[18px]" strokeWidth={1.9} />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold text-sm">{g.t}</span>
                    <span className="block text-xs text-muted-foreground">{g.d}</span>
                  </span>
                  <span aria-hidden="true" className="ml-auto self-center text-muted-foreground">›</span>
                </a>
              </Tarjeta>
              );
            })}
          </div>
        </Bloque>
      )}
    </div>
  );
}
