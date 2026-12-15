"use client";

/*
 * Control de obra: cronograma por partida, calendario, causas de paralización,
 * horas-hombre y curva de costos. Cada marca abre los reportes que la explican.
 */
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, CalendarCheck, ChartNoAxesCombined, ChevronRight, CirclePause, ClockAlert, Search, Users, CircleCheck, CloudLightning, CloudRain, Minus, PencilLine, Send, TriangleAlert, X } from "lucide-react";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { calendarioObra, paretoParalizaciones, serieCostos, ventanasPartidas, type DiaCosto, type FilaGantt } from "@/lib/pwa/domain/control";
import { manoDeObraPorPartida } from "@/lib/pwa/domain/manoDeObra";
import { puedeVerReporte, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { reportesVigentes } from "@/lib/pwa/domain/rectificacion";
import { fmtFecha, fmtNum, fmtUSD } from "@/lib/pwa/format";
import { Bloque, CabeceraPantalla, Cifra, Tarjeta, Vacio } from "./bits";
import { GraficoSeries } from "./charts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import styles from "./Analitica.module.css";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { LineaBase, Partida, Recurso, ReporteDiario, Tareo } from "@/lib/pwa/types";

interface Detalle {
  titulo: string;
  nota: string;
  reportes: { r: ReporteDiario; extra?: string }[];
}

const MOTIVOS: Record<string, string> = {
  tormenta_electrica: "Tormenta eléctrica",
  lluvia: "Lluvia",
  coordinacion_cliente: "Coordinación con el cliente",
  falta_permiso: "Falta de permiso",
  otros: "Otros",
};

const ESTADO_PARTIDA: Record<FilaGantt["estado"], { texto: string; color: string }> = {
  terminada: { texto: "Terminada", color: "var(--chart-3)" },
  atrasada: { texto: "Atrasada", color: "var(--chart-5)" },
  en_plazo: { texto: "En plazo", color: "var(--chart-3)" },
  pendiente: { texto: "Por iniciar", color: "var(--chart-axis)" },
  sin_programa: { texto: "Sin fechas", color: "var(--chart-4)" },
};

const ESTADO_DIA = {
  validado: { icono: CircleCheck, texto: "Validado", clase: "bg-[color-mix(in_srgb,var(--chart-3)_18%,var(--card))]" },
  enviado: { icono: Send, texto: "Enviado, sin validar", clase: "bg-[color-mix(in_srgb,var(--chart-1)_18%,var(--card))]" },
  borrador: { icono: PencilLine, texto: "Sin enviar", clase: "bg-[color-mix(in_srgb,var(--chart-4)_20%,var(--card))]" },
  sin_reporte: { icono: Minus, texto: "Sin reporte", clase: "bg-card" },
} as const;

const pct = (n: number) => `${fmtNum(n * 100, 0)} %`;
const normalizar = (texto: string) => texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export default function ControlPantalla({ expedienteId, partidaId }: { expedienteId?: string; partidaId?: string }) {
  const { sesion, expedientes, version, hoy, config } = useApp();
  const obras = useMemo(() => expedientes.filter((e) => e.estado !== "BORRADOR"), [expedientes]);
  const expSel = expedienteId ?? "";
  const [partidaPedida, setPartidaPedida] = useState(partidaId ?? "");
  const [datos, setDatos] = useState<{ expId: string; lb?: LineaBase; partidas: Partida[]; reportes: ReporteDiario[]; tareos: Tareo[]; recursos: Recurso[] } | null>(null);
  const [error, setError] = useState(false);
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [todasHH, setTodasHH] = useState(false);
  const [estado, setEstado] = useState("todos");
  const [texto, setTexto] = useState("");
  const [reintento, setReintento] = useState(0);
  const obra = expSel ? obras.find((e) => e.id === expSel) : obras[0];
  const expId = obra?.id;
  const frente = sesion.rol === "supervisor_frente" ? sesion.frente : undefined;
  const conDinero = rutaPermitida(sesion.rol, "costos");

  useEffect(() => {
    if (!expId || (sesion.rol === "supervisor_frente" && !frente)) return;
    let activo = true;
    (async () => {
      const [lb, partidas, reportes, tareos, cuadrillas, recursos] = await Promise.all([
        repo.getLineaBaseVigente(expId), repo.getPartidas(expId), repo.getReportes(), repo.getTareos(),
        frente ? repo.getCuadrillas() : [], conDinero ? repo.getRecursos() : [],
      ]);
      if (!activo) return;
      const mias = frente ? partidas.filter((p) => p.frente === frente) : partidas;
      const ids = new Set(mias.map((p) => p.id));
      setDatos({
        expId,
        lb: lb && { ...lb, partidas: lb.partidas.filter((p) => ids.has(p.id)) },
        partidas: mias,
        reportes: reportesVigentes(reportes.filter((r) => r.expedienteId === expId && r.fecha <= hoy && puedeVerReporte(sesion, r))),
        tareos: tareos.filter((t) => t.expedienteId === expId && t.fecha <= hoy &&
          (!frente || cuadrillas.some((c) => c.id === t.cuadrillaId && c.frente === frente && c.expedienteId === expId))),
        recursos,
      });
    })().catch(() => { if (activo) setError(true); });
    return () => { activo = false; };
  }, [expId, version, sesion, frente, conDinero, hoy, reintento]);

  if (!obras.length) return <Vacio>No tienes obras iniciadas para controlar.</Vacio>;
  if (!obra) return <Vacio>No tienes acceso a esa obra. <a className="font-semibold underline" href="#/control">Ver mis obras</a></Vacio>;
  if (sesion.rol === "supervisor_frente" && !frente) return <Vacio>Selecciona una cuenta con un frente asignado.</Vacio>;
  if (error) return <Vacio>No se pudo cargar el control de obra. <Button variant="outline" onClick={() => {
    setError(false);
    setReintento((n) => n + 1);
  }}>Reintentar</Button></Vacio>;
  if (!datos || datos.expId !== expId) return <p role="status" className="text-sm text-muted-foreground">Cargando datos de la obra…</p>;
  const { lb, partidas, reportes, tareos, recursos } = datos;
  if (!lb) return (
    <Vacio>
      Esta obra todavía no tiene línea base congelada.
      {obras.length > 1 && <div className="mt-2 flex flex-wrap justify-center gap-2">
        {obras.filter((otra) => otra.id !== obra.id).map((otra) => (
          <Button key={otra.id} asChild variant="outline"><a href={`#/control/${otra.id}`}>Ver {otra.codigo}</a></Button>
        ))}
      </div>}
    </Vacio>
  );

  const plazo = lb.programado.length;
  const diaHoy = lb.programado.findLast((p) => p.fecha <= hoy)?.dia ?? 0;
  const diaPorFecha = new Map(lb.programado.map((punto) => [punto.fecha, punto.dia]));
  const filas = ventanasPartidas(lb, reportes.map((r) => ({ ...r, numero: diaPorFecha.get(r.fecha) ?? r.numero })), diaHoy);
  const consulta = normalizar(texto.trim());
  const visibles = filas.filter((f) => (estado === "todos" || f.estado === estado) && normalizar(`${f.codigo} ${f.descripcion}`).includes(consulta));
  const paso = Math.max(1, Math.ceil(plazo / 5));
  const marcas = lb.programado.filter(({ dia }) => dia === 1 || dia === plazo || (dia % paso === 0 && plazo - dia >= paso / 2));
  const posicion = ({ ini, fin }: { ini: number; fin: number }) => ({
    left: `${((ini - 1) / Math.max(1, plazo)) * 100}%`,
    width: `${((fin - ini + 1) / Math.max(1, plazo)) * 100}%`,
  });
  const dias = calendarioObra(lb.programado, reportes);
  const causas = paretoParalizaciones(reportes);
  const hh = manoDeObraPorPartida(partidas, reportes, tareos);
  const hhFilas = filas.map((f) => ({ f, hh: hh[f.id] ?? 0 })).filter((x) => x.hh > 0).sort((a, b) => b.hh - a.hh);
  const hhTotal = hhFilas.reduce((s, x) => s + x.hh, 0);
  const atrasadas = filas.filter((f) => f.estado === "atrasada").length;
  const horasParadas = causas.reduce((s, c) => s + c.horas, 0);

  const abrirPartida = (f: FilaGantt) => {
    setPartidaPedida("");
    setDetalle(detallePartida(f));
  };
  const detallePartida = (f: FilaGantt): Detalle => ({
      titulo: `${f.codigo} ${f.descripcion}`,
      nota: [`Validado ${pct(f.avance)}`, f.esperado !== null && `Previsto ${pct(f.esperado)}`, f.plan && `Días ${f.plan.ini}–${f.plan.fin}`].filter(Boolean).join(" · "),
      reportes: reportes
        .filter((r) => r.estado === "validado")
        .flatMap((r) => r.avances.filter((a) => a.partidaId === f.id && a.metradoDia > 0).map((a) => ({ r, extra: `metrado ${fmtNum(a.metradoDia, 2)}` })))
        .sort((a, b) => b.r.fecha.localeCompare(a.r.fecha)),
  });
  const pedida = partidaPedida ? filas.find((f) => f.id === partidaPedida) : undefined;
  const visible = detalle ?? (pedida ? detallePartida(pedida) : null);
  const abrirDia = (dia: number) => {
    const d = dias.find((punto) => punto.dia === dia);
    if (!d) return;
    setDetalle({
      titulo: `Día ${d.dia} · ${fmtFecha(d.fecha)}`,
      nota: `${ESTADO_DIA[d.estado].texto}${d.horasParadas ? ` · ${fmtNum(d.horasParadas, 1)} h paralizadas` : ""}`,
      reportes: d.reportes.map((r) => ({ r })),
    });
  };

  return (
    <div className="space-y-5 min-w-0">
      <CabeceraPantalla titulo="Control de obra" detalle={`${obra.codigo} · ${obra.adjudicacion.oc} · Corte ${fmtFecha(hoy)}`}
        accion={<Button asChild variant="outline"><a href={`#/curva-s/${obra.id}`}><ChartNoAxesCombined aria-hidden="true" /> Ver Curva S</a></Button>}
      />
      <Tarjeta className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64 space-y-1.5">
          <Label htmlFor="ctl-exp">Expediente</Label>
          <Select value={expId} onValueChange={(v) => {
            setDetalle(null);
            setPartidaPedida("");
            setEstado("todos");
            setTexto("");
            setTodasHH(false);
            window.location.hash = "#/control/" + v;
          }}>
            <SelectTrigger id="ctl-exp" className="tap w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {obras.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <p className="text-sm text-muted-foreground sm:pb-3">Línea base v{lb.version} · {diaHoy ? `Día ${diaHoy} de ${plazo}` : plazo ? "Por iniciar" : "Sin programación"}</p>
      </Tarjeta>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Cifra etiqueta="Partidas atrasadas" valor={`${atrasadas} de ${filas.length}`} icono={ClockAlert} tono={atrasadas ? "coral" : "teal"} sub={`${filas.filter((f) => f.estado === "terminada").length} terminadas`} />
        <Cifra etiqueta="Días validados" valor={`${dias.filter((d) => d.estado === "validado").length} de ${dias.filter((d) => d.fecha <= hoy).length}`} sub="Días del plan al corte" icono={CalendarCheck} tono="teal" />
        <Cifra etiqueta="Horas paralizadas" valor={`${fmtNum(horasParadas, 1)} h`} sub="Enviadas y validadas" icono={CirclePause} tono="ámbar" />
        <Cifra etiqueta="Horas-hombre" valor={fmtNum(hhTotal, 1)} icono={Users} sub="Asignadas a partidas" />
      </div>

      <Tarjeta className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Cronograma por partida</h2>
            <p role="status" className="mt-0.5 text-xs text-muted-foreground">{visibles.length} de {filas.length} partidas · Selecciona una para ver sus reportes</p>
          </div>
          <div className="flex w-full items-end flex-wrap gap-3 no-print">
            <div className="campo-form flex-1 basis-52">
              <Label htmlFor="ctl-buscar">Buscar partida</Label>
              <div className="relative">
              <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input id="ctl-buscar" type="search" placeholder="Código o descripción" value={texto} onChange={(e) => setTexto(e.target.value)} className="pl-9" />
            </div>
            </div>
            <div className="campo-form flex-1 basis-48">
              <Label htmlFor="ctl-estado">Estado de la partida</Label>
              <Select value={estado} onValueChange={setEstado}>
              <SelectTrigger id="ctl-estado"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos los estados</SelectItem>
                <SelectItem value="atrasada">Atrasadas ({atrasadas})</SelectItem>
                <SelectItem value="en_plazo">En plazo</SelectItem>
                <SelectItem value="terminada">Terminadas</SelectItem>
                <SelectItem value="pendiente">Por iniciar</SelectItem>
                <SelectItem value="sin_programa">Sin fechas</SelectItem>
              </SelectContent>
              </Select>
            </div>
            {(texto || estado !== "todos") && <Button variant="ghost" onClick={() => { setEstado("todos"); setTexto(""); }}><X aria-hidden /> Limpiar filtros</Button>}
          </div>
        </div>
        {!visibles.length ? (
          <Vacio>
            {filas.length ? <>Sin coincidencias. <Button variant="link" onClick={() => { setEstado("todos"); setTexto(""); }}>Limpiar filtros</Button></> : "Sin partidas disponibles."}
          </Vacio>
        ) : (
          <>
            <div className={styles.leyenda}>
              {filas.some((f) => f.plan) && <span><i className={styles.muestraPlan} /> Programado</span>}
              <span><i className={styles.muestraReal} /> Ejecución validada</span>
              {diaHoy > 0 && <span><i className={styles.muestraCorte} /> Corte al día {diaHoy}</span>}
            </div>
            <div className={styles.cronograma}>
              <div className={styles.filaCabecera} aria-hidden="true">
                <span>Partida</span>
                <span className="relative block h-4">
                  {marcas.map(({ dia }) => (
                    <span key={dia} className="absolute top-0 -translate-x-1/2" style={{ left: `${((dia - 0.5) / plazo) * 100}%` }}>D{dia}</span>
                  ))}
                </span>
                <span>Estado y avance</span>
              </div>
              <ul className="divide-y divide-border">
                {visibles.map((f) => {
                  const categoria = ESTADO_PARTIDA[f.estado];
                  return (
                    <li key={f.id}>
                      <button type="button" onClick={() => abrirPartida(f)} className={styles.fila}>
                        <span className="min-w-0 truncate text-sm" title={f.descripcion}>
                          <span className="mr-2 font-semibold text-muted-foreground tnum">{f.codigo}</span>{f.descripcion}
                        </span>
                        <span className={styles.ventanas} aria-hidden="true" style={{ backgroundSize: `${100 / Math.max(1, plazo)}% 100%` }}>
                          {f.plan && <span className={styles.plan} style={posicion(f.plan)} />}
                          {f.real && <span className={styles.real} style={{ ...posicion(f.real), background: categoria.color }} />}
                          {diaHoy > 0 && <span className={styles.corte} style={{ left: `${(diaHoy / plazo) * 100}%` }} />}
                        </span>
                        <span className={styles.estadoPartida}>
                          <span className={styles.indicador} style={{ color: categoria.color }}>{categoria.texto}</span>
                          <strong className="ml-auto tnum">{pct(f.avance)}</strong>
                          <ChevronRight size={14} className="text-muted-foreground" aria-hidden="true" />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <p className="text-xs text-muted-foreground">
              {filas.some((f) => f.plan) ? "Fechas del cronograma de demostración." : "Esta línea base carece de fechas por partida."} La ejecución abarca desde el primer hasta el último avance validado.
            </p>
          </>
        )}
      </Tarjeta>

      <Bloque titulo="Calendario de la obra" desc="Estado del reporte de cada día, clima y horas paralizadas.">
        <Tarjeta>
          <div className="grid gap-1.5 grid-cols-[repeat(auto-fill,minmax(4.25rem,1fr))]">
            {dias.map((d) => {
              const e = ESTADO_DIA[d.estado];
              const futuro = d.fecha > hoy;
              const alerta = !futuro && d.horasParadas >= config.umbralParalizacionHoras;
              return (
                <button key={d.dia} type="button" onClick={() => abrirDia(d.dia)} disabled={futuro} title={`Día ${d.dia} · ${futuro ? "Programado" : e.texto}`}
                  className={`min-h-16 rounded-lg border px-2 py-1.5 text-left enabled:hover:border-primary disabled:bg-muted/50 disabled:text-muted-foreground ${e.clase} ${d.fecha === hoy ? "border-2 border-primary" : "border-border"}`}>
                  <span className="flex justify-between text-sm font-semibold tnum"><span>{d.dia}</span>{!futuro && <e.icono className="size-3.5" aria-label={e.texto} />}</span>
                  <span className="block text-[11px] text-muted-foreground tnum">{fmtFecha(d.fecha).slice(0, 5)}</span>
                  <span className="flex items-center gap-1 text-[11px] tnum">
                    {d.clima === "tormenta" ? <CloudLightning className="size-3" aria-label="Tormenta" /> : d.clima === "lluvia" ? <CloudRain className="size-3" aria-label="Lluvia" /> : null}
                    {d.horasParadas > 0 && <span className={alerta ? "font-bold text-destructive" : ""}>{fmtNum(d.horasParadas, 1)} h</span>}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground mt-4">
            {Object.values(ESTADO_DIA).map(({ texto, icono: Icono }) => <span key={texto} className="flex items-center gap-1"><Icono className="size-3.5" aria-hidden />{texto}</span>)}
            <span className="flex items-center gap-1"><CloudRain className="size-3.5" aria-hidden />Lluvia</span>
            <span className="flex items-center gap-1"><CloudLightning className="size-3.5" aria-hidden />Tormenta</span>
          </div>
          {dias.some((d) => d.fecha <= hoy && d.horasParadas >= config.umbralParalizacionHoras) && (
            <p className="flex items-center gap-2 text-sm text-destructive mt-3"><TriangleAlert aria-hidden className="size-4 shrink-0" />Las horas en rojo alcanzan el umbral de paralización de {config.umbralParalizacionHoras} h.</p>
          )}
        </Tarjeta>
      </Bloque>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start *:min-w-0">
        <Bloque titulo="Causas de paralización" desc="Horas perdidas por causa, de mayor a menor, con el porcentaje acumulado.">
          <Tarjeta>
            {!causas.length && <p className="text-sm text-muted-foreground">No hay paralizaciones registradas.</p>}
            <ul className="space-y-3">
              {causas.map((c) => (
                <li key={c.motivo}>
                  <button type="button" className={styles.filaBarra} onClick={() => setDetalle({ titulo: MOTIVOS[c.motivo] ?? c.motivo, nota: `${fmtNum(c.horas, 1)} h paralizadas`, reportes: [...new Set(c.reportes)].map((r) => ({ r })) })}>
                    <span className="flex justify-between text-sm gap-2"><span>{MOTIVOS[c.motivo] ?? c.motivo}</span><span className="tnum text-muted-foreground">{fmtNum(c.horas, 1)} h · acum. {pct(c.acumulado)}</span></span>
                    <span className="block h-2 mt-1.5 rounded bg-[var(--chart-track)]"><span className="block h-full rounded bg-[var(--chart-4)]" style={{ width: horasParadas ? `${(c.horas / horasParadas) * 100}%` : 0 }} /></span>
                  </button>
                </li>
              ))}
            </ul>
          </Tarjeta>
        </Bloque>

        <Bloque titulo="Horas-hombre por partida" desc="Horas de tareo y de reportes validados, ordenadas de mayor a menor.">
          <Tarjeta>
            {!hhFilas.length && <p className="text-sm text-muted-foreground">Todavía no hay horas en reportes validados.</p>}
            <ul className="space-y-2">
              {(todasHH ? hhFilas : hhFilas.slice(0, 8)).map(({ f, hh: horas }) => (
                <li key={f.id}>
                  <button type="button" className={styles.filaBarra} onClick={() => abrirPartida(f)}>
                    <span className="flex justify-between text-sm gap-2"><span className="min-w-0 truncate">{f.codigo} {f.descripcion}</span><span className="tnum text-muted-foreground shrink-0">{fmtNum(horas, 0)} h · {pct(f.avance)}</span></span>
                    <span className="block h-2 mt-1.5 rounded bg-[var(--chart-track)]"><span className="block h-full rounded bg-[var(--chart-3)]" style={{ width: `${(horas / hhFilas[0].hh) * 100}%` }} /></span>
                  </button>
                </li>
              ))}
            </ul>
            {hhFilas.length > 8 && (
              <button type="button" className="tap text-xs underline text-muted-foreground" onClick={() => setTodasHH((v) => !v)}>
                {todasHH ? "Ver solo las 8 mayores" : `Ver las ${hhFilas.length} partidas`}
              </button>
            )}
          </Tarjeta>
        </Bloque>
      </div>

      {conDinero && (
        <Bloque titulo="Curva de costos" desc="Planificado, valor ganado y costo real acumulados, con tarifas referenciales.">
          <Tarjeta>
            <CurvaCostos serie={serieCostos(partidas, reportes, tareos, recursos, lb.programado)} onDia={abrirDia} />
          </Tarjeta>
        </Bloque>
      )}

      <Dialog open={visible !== null} onOpenChange={(v) => { if (!v) { setDetalle(null); setPartidaPedida(""); } }}>
        <DialogContent className="sm:max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">{visible?.titulo}</DialogTitle>
            <DialogDescription>{visible?.nota}</DialogDescription>
          </DialogHeader>
          {!visible?.reportes.length && <p className="text-sm text-muted-foreground">No hay reportes para mostrar.</p>}
          <ul className="divide-y divide-border">
            {visible?.reportes.map(({ r, extra }, i) => (
              <li key={`${r.id}-${i}`}>
                <a href={`#/reporte/${r.id}`} className="tap flex items-center justify-between gap-3 rounded-md px-2 py-2 text-sm hover:bg-muted">
                  <span className="min-w-0"><strong className="block">{fmtFecha(r.fecha)} · Reporte {r.numero}</strong>{r.frente === "civil" ? "Civil y montaje" : "Electromecánico"}</span>
                  <span className="ml-auto text-xs text-muted-foreground shrink-0">{extra ?? r.estado}</span>
                  <ArrowUpRight className="size-4 shrink-0 text-primary" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CurvaCostos({ serie, onDia }: { serie: DiaCosto[]; onDia: (dia: number) => void }) {
  return (
    <GraficoSeries
      aria="Curva de costos acumulados"
      etiquetas={serie.map((punto) => `Día ${punto.dia}`)}
      series={[
        { nombre: "Planificado", color: "var(--chart-1)", discontinuo: true, valores: serie.map((punto) => punto.planificado) },
        { nombre: "Valor ganado", color: "var(--chart-3)", area: true, valores: serie.map((punto) => punto.ganado) },
        { nombre: "Costo real", color: "var(--chart-4)", valores: serie.map((punto) => punto.real) },
      ]}
      formato={(valor) => fmtUSD(valor, 0)}
      descripcionIndice={(indice) => fmtFecha(serie[indice].fecha)}
      onVerDetalle={(indice) => onDia(serie[indice].dia)}
      textoSeleccionar="Ver reportes del día"
    />
  );
}
