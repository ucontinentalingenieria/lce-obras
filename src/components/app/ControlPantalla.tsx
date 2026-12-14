"use client";

/*
 * Control de obra: cronograma por partida, calendario, causas de paralización,
 * horas-hombre y curva de costos. Cada marca abre los reportes que la explican.
 */
import { useEffect, useMemo, useState } from "react";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { calendarioObra, paretoParalizaciones, serieCostos, ventanasPartidas, type DiaCosto, type FilaGantt } from "@/lib/pwa/domain/control";
import { manoDeObraPorPartida } from "@/lib/pwa/domain/manoDeObra";
import { puedeVerReporte, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { fmtFecha, fmtNum, fmtUSD } from "@/lib/pwa/format";
import { Bloque, CabeceraPantalla, Cifra, Tarjeta, Vacio } from "./bits";
import { GraficoSeries } from "./charts";
import { Button } from "@/components/ui/button";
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
  terminada: { texto: "✓ Terminada", color: "var(--chart-3)" },
  atrasada: { texto: "▲ Atrasada", color: "var(--chart-5)" },
  en_plazo: { texto: "● En plazo", color: "var(--chart-1)" },
  pendiente: { texto: "○ Aún no inicia", color: "var(--chart-axis)" },
  sin_programa: { texto: "Sin fechas", color: "var(--chart-1)" },
};

const ESTADO_DIA = {
  validado: { simbolo: "✓", texto: "Validado", clase: "bg-[color-mix(in_srgb,var(--chart-3)_18%,var(--card))]" },
  enviado: { simbolo: "↑", texto: "Enviado, sin validar", clase: "bg-[color-mix(in_srgb,var(--chart-1)_18%,var(--card))]" },
  borrador: { simbolo: "✎", texto: "Sin enviar", clase: "bg-[color-mix(in_srgb,var(--chart-4)_20%,var(--card))]" },
  sin_reporte: { simbolo: "—", texto: "Sin reporte", clase: "bg-card" },
} as const;

const pct = (n: number) => `${fmtNum(n * 100, 0)} %`;

export default function ControlPantalla({ expedienteId, partidaId }: { expedienteId?: string; partidaId?: string }) {
  const { sesion, expedientes, version, hoy } = useApp();
  const obras = useMemo(() => expedientes.filter((e) => e.estado !== "BORRADOR"), [expedientes]);
  const [expSel, setExpSel] = useState(expedienteId ?? "");
  const [partidaPedida, setPartidaPedida] = useState(partidaId ?? "");
  const [datos, setDatos] = useState<{ expId: string; lb?: LineaBase; partidas: Partida[]; reportes: ReporteDiario[]; tareos: Tareo[]; recursos: Recurso[] } | null>(null);
  const [error, setError] = useState(false);
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [todasHH, setTodasHH] = useState(false);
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
        reportes: reportes.filter((r) => r.expedienteId === expId && r.fecha <= hoy && puedeVerReporte(sesion, r)),
        tareos: tareos.filter((t) => t.expedienteId === expId && t.fecha <= hoy &&
          (!frente || cuadrillas.some((c) => c.id === t.cuadrillaId && c.frente === frente && c.expedienteId === expId))),
        recursos,
      });
    })().catch(() => { if (activo) setError(true); });
    return () => { activo = false; };
  }, [expId, version, sesion, frente, conDinero, hoy]);

  if (!obras.length) return <Vacio>No tienes obras iniciadas para controlar.</Vacio>;
  if (!obra) return <Vacio>No tienes acceso a esa obra. <a className="font-semibold underline" href="#/control">Ver mis obras</a></Vacio>;
  if (sesion.rol === "supervisor_frente" && !frente) return <Vacio>Selecciona una cuenta con un frente asignado.</Vacio>;
  if (error) return <Vacio>No se pudo cargar el control de obra. Vuelve a abrir el módulo para reintentar.</Vacio>;
  if (!datos || datos.expId !== expId) return <p role="status" className="text-sm text-muted-foreground">Cargando datos de la obra…</p>;
  const { lb, partidas, reportes, tareos, recursos } = datos;
  if (!lb) return <Vacio>Esta obra todavía no tiene línea base congelada.</Vacio>;

  const plazo = lb.programado.length;
  const diaHoy = lb.programado.filter((p) => p.fecha <= hoy).at(-1)?.dia ?? 0;
  const diaCorte = diaHoy;
  const filas = ventanasPartidas(lb, reportes, diaCorte);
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
      nota: `Avance validado ${pct(f.avance)}${f.plan ? ` · programada del día ${f.plan.ini} al ${f.plan.fin}` : ""}`,
      reportes: reportes
        .filter((r) => r.estado === "validado")
        .flatMap((r) => r.avances.filter((a) => a.partidaId === f.id && a.metradoDia > 0).map((a) => ({ r, extra: `metrado ${fmtNum(a.metradoDia, 2)}` })))
        .sort((a, b) => a.r.numero - b.r.numero),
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
    <div className="space-y-8 min-w-0">
      <CabeceraPantalla titulo="Control de obra" detalle={`${obra.codigo} · ${obra.adjudicacion.oc} · Corte ${fmtFecha(hoy)}`}
        accion={<Button asChild variant="outline"><a href={`#/curva-s/${obra.id}`}>Ver Curva S</a></Button>}
      />
      <Tarjeta className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full space-y-1 sm:w-80">
          <label className="text-xs text-muted-foreground" htmlFor="ctl-exp">Expediente</label>
          <Select value={expId} onValueChange={(v) => { setDetalle(null); setPartidaPedida(""); setError(false); setExpSel(v); }}>
            <SelectTrigger id="ctl-exp" className="tap w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {obras.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.adjudicacion.oc}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <p className="text-sm text-muted-foreground">Selecciona una partida, un día o una causa para consultar sus reportes.</p>
      </Tarjeta>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Cifra etiqueta="Partidas atrasadas" valor={`${atrasadas} de ${filas.length}`} />
        <Cifra etiqueta="Días con reporte validado" valor={`${dias.filter((d) => d.estado === "validado").length} de ${plazo}`} />
        <Cifra etiqueta="Horas paralizadas" valor={`${fmtNum(horasParadas, 1)} h`} />
        <Cifra etiqueta="Horas-hombre usadas" valor={fmtNum(hhTotal, 0)} />
      </div>

      <Bloque titulo="Cronograma por partida" desc={`Franja clara: programado. Barra: días con avance validado. Corte al día ${diaCorte || "—"}.`}>
        <Tarjeta>
          {!filas.length && <Vacio>No hay partidas para el alcance seleccionado.</Vacio>}
          {filas.length > 0 && filas.every((f) => !f.plan) && (
            <p className="text-xs text-muted-foreground mb-3">Esta línea base no trae fechas por partida; solo se muestra lo ejecutado.</p>
          )}
          {filas.some((f) => f.plan) && (
            <p className="text-xs text-muted-foreground mb-3">Las fechas por partida corresponden al cronograma de demostración.</p>
          )}
          <ul className="divide-y divide-border">
            {filas.map((f) => {
              const e = ESTADO_PARTIDA[f.estado];
              const pos = (r: { ini: number; fin: number }) => ({ left: `${((r.ini - 1) / Math.max(1, plazo)) * 100}%`, width: `${((r.fin - r.ini + 1) / Math.max(1, plazo)) * 100}%` });
              return (
                <li key={f.id}>
                  <button type="button" onClick={() => abrirPartida(f)} className="w-full text-left grid grid-cols-[minmax(0,1fr)] gap-x-3 gap-y-1 py-2 sm:grid-cols-[15rem_1fr_8.5rem] sm:items-center hover:bg-secondary">
                    <span className="text-sm truncate" title={f.descripcion}><strong className="tnum">{f.codigo}</strong> {f.descripcion}</span>
                    <span className="relative block h-5" aria-hidden="true">
                      {f.plan && <span className="absolute inset-y-0 bg-[var(--chart-track)] border border-border" style={pos(f.plan)} />}
                      {f.real && <span className="absolute top-1.5 bottom-1.5" style={{ ...pos(f.real), background: e.color }} />}
                      {diaHoy > 0 && <span className="absolute inset-y-[-4px] w-px bg-[var(--foreground)] opacity-60" style={{ left: `${(diaHoy / plazo) * 100}%` }} />}
                    </span>
                    <span className="text-xs text-muted-foreground tnum"><span style={{ color: e.color }} aria-hidden="true">{e.texto.slice(0, 1)}</span>{e.texto.slice(1)} · {pct(f.avance)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted-foreground mt-2">Línea vertical: hoy (día {diaHoy} de {plazo}).</p>
        </Tarjeta>
      </Bloque>

      <Bloque titulo="Calendario de la obra" desc="Estado del reporte de cada día, clima y horas paralizadas.">
        <Tarjeta>
          <div className="grid gap-1 grid-cols-[repeat(auto-fill,minmax(4rem,1fr))]">
            {dias.map((d) => {
              const e = ESTADO_DIA[d.estado];
              return (
                <button key={d.dia} type="button" onClick={() => abrirDia(d.dia)} title={`Día ${d.dia}: ${e.texto}`}
                  className={`min-h-16 rounded-md border p-1.5 text-left ${e.clase} ${d.dia === diaHoy ? "border-2 border-primary" : "border-border"}`}>
                  <span className="flex justify-between text-sm font-semibold tnum"><span>{d.dia}</span><span aria-label={e.texto}>{e.simbolo}</span></span>
                  <span className="block text-[11px] text-muted-foreground tnum">{fmtFecha(d.fecha).slice(0, 5)}</span>
                  <span className="block text-[11px] tnum">{d.clima === "tormenta" ? "⚡ " : d.clima === "lluvia" ? "☂ " : ""}{d.horasParadas ? `${fmtNum(d.horasParadas, 1)} h` : ""}</span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground mt-3">✓ validado · ↑ enviado · ✎ sin enviar · — sin reporte · ☂ lluvia · ⚡ tormenta · borde grueso: hoy</p>
        </Tarjeta>
      </Bloque>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start *:min-w-0">
        <Bloque titulo="Causas de paralización" desc="Horas perdidas por causa, de mayor a menor, con el porcentaje acumulado.">
          <Tarjeta>
            {!causas.length && <p className="text-sm text-muted-foreground">No hay paralizaciones registradas.</p>}
            <ul className="space-y-3">
              {causas.map((c) => (
                <li key={c.motivo}>
                  <button type="button" className="w-full text-left" onClick={() => setDetalle({ titulo: MOTIVOS[c.motivo] ?? c.motivo, nota: `${fmtNum(c.horas, 1)} h paralizadas`, reportes: [...new Set(c.reportes)].map((r) => ({ r })) })}>
                    <span className="flex justify-between text-sm gap-2"><span>{MOTIVOS[c.motivo] ?? c.motivo}</span><span className="tnum text-muted-foreground">{fmtNum(c.horas, 1)} h · acum. {pct(c.acumulado)}</span></span>
                    <span className="block h-3 mt-1 bg-[var(--chart-track)]"><span className="block h-full rounded-r-sm bg-[var(--chart-1)]" style={{ width: `${(c.horas / causas[0].horas) * 100}%` }} /></span>
                  </button>
                </li>
              ))}
            </ul>
          </Tarjeta>
        </Bloque>

        <Bloque titulo="Horas-hombre por partida" desc="Horas usadas en lo validado. La línea base no trae horas previstas para compararlas.">
          <Tarjeta>
            {!hhFilas.length && <p className="text-sm text-muted-foreground">Todavía no hay horas en reportes validados.</p>}
            <ul className="space-y-2">
              {(todasHH ? hhFilas : hhFilas.slice(0, 8)).map(({ f, hh: horas }) => (
                <li key={f.id}>
                  <button type="button" className="w-full text-left" onClick={() => abrirPartida(f)}>
                    <span className="flex justify-between text-sm gap-2"><span className="min-w-0 truncate">{f.codigo} {f.descripcion}</span><span className="tnum text-muted-foreground shrink-0">{fmtNum(horas, 0)} h · {pct(f.avance)}</span></span>
                    <span className="block h-2 mt-1 bg-[var(--chart-track)]"><span className="block h-full rounded-r-sm bg-[var(--chart-1)]" style={{ width: `${(horas / hhFilas[0].hh) * 100}%` }} /></span>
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
                <a href={`#/reporte/${r.id}`} className="tap flex items-center justify-between gap-3 py-2 text-sm underline-offset-2 hover:underline">
                  <span>Reporte del día {r.numero} · {r.frente === "civil" ? "Civil y montaje" : "Electromecánico"}</span>
                  <span className="text-xs text-muted-foreground shrink-0">{extra ?? r.estado}</span>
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
        { nombre: "Planificado", color: "var(--chart-axis)", discontinuo: true, valores: serie.map((punto) => punto.planificado) },
        { nombre: "Valor ganado", color: "var(--chart-1)", valores: serie.map((punto) => punto.ganado) },
        { nombre: "Costo real", color: "var(--chart-4)", valores: serie.map((punto) => punto.real) },
      ]}
      formato={(valor) => fmtUSD(valor, 0)}
      descripcionIndice={(indice) => fmtFecha(serie[indice].fecha)}
      onSeleccionar={(indice) => onDia(serie[indice].dia)}
      textoSeleccionar="Ver reportes del día"
    />
  );
}
