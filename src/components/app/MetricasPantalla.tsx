"use client";

/*
 * Indicadores del sistema (solo Administrador / Líder / Gerencia)
 * con exportación a CSV de indicadores, eventos y cuestionarios.
 */
import { useEffect, useState } from "react";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { resumenSincronizacion, calcularMetricas, getEventos, puntajeSUS } from "@/lib/pwa/telemetry";
import { costoPorPartida, totalesCosto } from "@/lib/pwa/domain/costos";
import { crearCsv } from "./datosOficina";
import { puedeVerExpediente } from "@/lib/pwa/domain/permisos";
import { Download, Clock, Timer, BadgeCheck, ChartLine, Camera, ClipboardCheck, ClipboardPen, Wallet } from "lucide-react";
import { descargar, fmtNum, fmtFechaHora } from "@/lib/pwa/format";
import { CabeceraPantalla, Cifra, Bloque, BarraAvance, FilaDato, Tarjeta, Vacio } from "./bits";
import { GraficoDonut } from "./charts";
import { Button } from "@/components/ui/button";
import type { MetricaEvento, ConfigApp } from "@/lib/pwa/types";

export default function MetricasPantalla() {
  const { sesion } = useApp();
  const [m, setM] = useState<ReturnType<typeof calcularMetricas> | null>(null);
  const [eventos, setEventos] = useState<MetricaEvento[]>([]);
  const [config, setConfig] = useState<ConfigApp | null>(null);
  const [puedeVer, setPuedeVer] = useState(true);

  useEffect(() => {
    (async () => {
      if (!["administrador", "lider_proyecto", "gerencia"].includes(sesion.rol)) {
        setPuedeVer(false);
        return;
      }
      const [reportes, tareos, obras, rc, cfg, eventosEquipo] = await Promise.all([
        repo.getReportes(), repo.getTareos(), repo.getExpedientes(), repo.getRecursos(), repo.getConfig(), getEventos(),
      ]);
      const exps = obras.filter((e) => puedeVerExpediente(sesion, e));
      const ids = new Set(exps.map((e) => e.id));
      const rs = reportes.filter((r) => ids.has(r.expedienteId));
      const ts = tareos.filter((t) => ids.has(t.expedienteId));
      const ev = eventosEquipo.filter((e) => sesion.rol !== "lider_proyecto" || e.tipo === "sync_op" ||
        rs.some((r) => r.id === e.datos.reporteId));
      const costos = (
        await Promise.all(
          exps.map(async (e) =>
            costoPorPartida(
              await repo.getPartidas(e.id),
              rs.filter((r) => r.expedienteId === e.id),
              ts.filter((t) => t.expedienteId === e.id),
              rc
            )
          )
        )
      ).flat();
      const cuadrillas = await repo.getCuadrillas();
      setM(calcularMetricas(rs, ts, totalesCosto(costos).desvioPct, resumenSincronizacion(ev), cuadrillas));
      setEventos(ev);
      setConfig(cfg);
    })();
  }, [sesion]);

  if (!puedeVer) return <Vacío />;

  const sus = config?.susRespuestas ? puntajeSUS(config.susRespuestas) : null;

  /* distribución de eventos de telemetría por tipo */
  const PALETA = ["var(--chart-1)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--chart-2)", "var(--muted-foreground)"];
  const etiqueta = (tipo: string) => tipo === "sync_op" ? "Sincronización" : tipo === "envio_reporte" ? "Envío de reporte" : tipo.replaceAll("_", " ");
  const porTipo = new Map<string, number>();
  for (const e of eventos) porTipo.set(e.tipo, (porTipo.get(e.tipo) ?? 0) + 1);
  const donutEventos = [...porTipo.entries()].sort((a, b) => b[1] - a[1]).map(([tipo, n], i) => ({ etiqueta: etiqueta(tipo), valor: n, color: PALETA[i % PALETA.length] }));

  const exportarMetricas = () => {
    const filas = [
      ["Indicador", "Valor"].join(","),
      ["Tiempo de elaboración del reporte (min)", m?.tiempoMedioElaboracionMin ?? ""].join(","),
      ["% reportes dentro de jornada", m?.pctDentroJornada ?? ""].join(","),
      ["Desvío avance enviado vs. validado (pp)", m?.desvioAvanceMedioPp ?? ""].join(","),
      ["Errores de consolidación (rectificaciones)", m?.erroresConsolidacion ?? ""].join(","),
      ["% partidas con evidencia", m?.pctPartidasConEvidencia ?? ""].join(","),
      ["Exactitud de HH (%)", m?.exactitudHHPct ?? ""].join(","),
      ["Tiempo de cierre de tareo (min)", m?.tiempoCierreTareoMin ?? ""].join(","),
      ["Desvío de costos (%)", m?.desvioCostosPct !== null && m?.desvioCostosPct !== undefined ? m.desvioCostosPct.toFixed(1) : ""].join(","),
      ["Puntaje SUS (0-100)", sus ?? ""].join(","),
    ].join("\n");
    descargar("metricas-tesis.csv", filas);
  };

  const exportarEventos = () => {
    descargar("telemetria-eventos.csv", crearCsv([
      ["Fecha", "Tipo", "Datos"],
      ...eventos.map((e) => [e.fecha, etiqueta(e.tipo), JSON.stringify(e.datos)]),
    ]));
  };

  return (
    <div className="space-y-5">
      <CabeceraPantalla titulo="Indicadores del sistema" detalle="Resultados de las obras visibles y actividad de sincronización de este equipo."
        accion={<div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={exportarMetricas} disabled={!m}><Download aria-hidden />Indicadores CSV</Button>
          <Button size="sm" variant="outline" onClick={exportarEventos} disabled={!eventos.length}><Download aria-hidden />Eventos CSV</Button>
        </div>} />
      {!m ? (
        <div className="py-16 text-center text-sm text-muted-foreground animate-pulse">Calculando métricas…</div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Cifra icono={Clock} etiqueta="Tiempo de elaboración" valor={m.tiempoMedioElaboracionMin == null ? "—" : fmtNum(m.tiempoMedioElaboracionMin, 1) + " min"} sub="promedio activo" />
            <Cifra icono={BadgeCheck} etiqueta="Dentro de jornada" valor={m.pctDentroJornada !== null ? `${fmtNum(m.pctDentroJornada, 1)} %` : "—"} sub="envío antes de la hora límite" />
            <Cifra icono={ChartLine} etiqueta="Desvío enviado vs. validado" valor={m.desvioAvanceMedioPp !== null ? `${fmtNum(m.desvioAvanceMedioPp, 2)} pp` : "—"} />
            <Cifra icono={ClipboardPen} etiqueta="Errores de consolidación" valor={m.erroresConsolidacion} sub="rectificaciones" />
            <Cifra icono={Camera} etiqueta="Partidas con evidencia" valor={m.pctPartidasConEvidencia !== null ? `${fmtNum(m.pctPartidasConEvidencia, 1)} %` : "—"} sub="fotos con fecha y autor" />
            <Cifra icono={ClipboardCheck} etiqueta="Exactitud de HH" valor={m.exactitudHHPct !== null ? `${fmtNum(m.exactitudHHPct, 1)} %` : "—"} sub="tareo vs. reporte" />
            <Cifra icono={Timer} etiqueta="Cierre de tareo" valor={m.tiempoCierreTareoMin == null ? "—" : fmtNum(m.tiempoCierreTareoMin, 0) + " min"} sub="validado − enviado" />
            <Cifra icono={Wallet} etiqueta="Desvío de costos" valor={m.desvioCostosPct !== null ? `${m.desvioCostosPct > 0 ? "+" : ""}${fmtNum(m.desvioCostosPct, 1)} %` : "—"} />
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <Bloque titulo="Actividad registrada" desc="Distribución de eventos por tipo">
              <Tarjeta>
                <GraficoDonut datos={donutEventos} centroTitulo="Eventos" />
              </Tarjeta>
            </Bloque>
            <Bloque titulo="Usabilidad y sincronización" desc="Cuestionario SUS y operaciones locales">
              <Tarjeta className="space-y-4">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-muted-foreground">Escala de usabilidad SUS · Referencia de 68 sobre 100</span>
                    <span className="tnum font-semibold">{sus ?? "—"}</span>
                  </div>
                  <BarraAvance frac={sus !== null ? sus / 100 : 0} />
                  {sus === null && <p className="text-xs text-muted-foreground mt-1"><a className="text-primary underline" href="#/acerca">Completar el cuestionario de usabilidad</a></p>}
                </div>
                <FilaDato etiqueta="Interpretación">{sus !== null ? (sus >= 68 ? "Aceptable" : "Por mejorar") : "—"}</FilaDato>
                <FilaDato etiqueta="Operaciones sin conflicto">{m.opsSinConflictoPct !== null ? `${fmtNum(m.opsSinConflictoPct, 1)} %` : "— (ver Sincronización)"}</FilaDato>
                <FilaDato etiqueta="Reportes registrados">{m.totalReportes}</FilaDato>
              </Tarjeta>
            </Bloque>
          </div>

          <Tarjeta>
            <div className="font-semibold text-sm mb-2">Actividad reciente</div>
            {eventos.length === 0 ? (
              <p className="text-xs text-muted-foreground">Aún no hay eventos (crea o envía un reporte para generarlos).</p>
            ) : (
              <div className="max-h-64 overflow-y-auto">
                {[...eventos].reverse().slice(0, 20).map((e) => (
                  <FilaDato key={e.id} etiqueta={etiqueta(e.tipo) + " · " + fmtFechaHora(e.fecha)}>
                    {e.tipo === "sync_op" ? (e.datos.conflicto ? "Con conflicto" : "Sin conflicto")
                      : e.tipo === "envio_reporte" ? (e.datos.dentroDeJornada ? "En horario" : "Fuera del horario") : "Registrado"}
                  </FilaDato>
                ))}
              </div>
            )}
          </Tarjeta>
        </>
      )}
    </div>
  );
}

function Vacío() {
  return <Vacio>Tu perfil no tiene acceso a los indicadores.</Vacio>;
}
