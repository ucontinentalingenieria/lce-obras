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
import { descargar, fmtNum } from "@/lib/pwa/format";
import { Cifra, Bloque, BarraAvance, FilaDato, Tarjeta, Vacio } from "./bits";
import { GraficoDonut } from "./charts";
import { Button } from "@/components/ui/button";
import type { MetricaEvento, Partida, Recurso, ReporteDiario, Tareo, ConfigApp } from "@/lib/pwa/types";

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
      const [rs, ts, exps, rc, cfg, ev] = await Promise.all([
        repo.getReportes(), repo.getTareos(), repo.getExpedientes(), repo.getRecursos(), repo.getConfig(), getEventos(),
      ]);
      /* desvío de todas las obras: cada una con sus reportes y tareos */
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
  }, [sesion.rol]);

  if (!puedeVer) return <Vacío />;

  const sus = config?.susRespuestas ? puntajeSUS(config.susRespuestas) : null;

  /* distribución de eventos de telemetría por tipo */
  const PALETA = ["#145aff", "#3b82f6", "#16ca2e", "#ffa64d", "#f26052", "#94a3b8"];
  const porTipo = new Map<string, number>();
  for (const e of eventos) porTipo.set(e.tipo, (porTipo.get(e.tipo) ?? 0) + 1);
  const donutEventos = [...porTipo.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([tipo, n], i) => ({ etiqueta: tipo, valor: n, color: PALETA[i % PALETA.length] }));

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
    const filas = [
      ["Fecha", "Tipo", "Datos"].join(","),
      ...eventos.map((e) => [e.fecha, e.tipo, `"${JSON.stringify(e.datos).slice(0, 180)}"`].join(",")),
    ].join("\n");
    descargar("telemetria-eventos.csv", filas);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight">Panel de métricas de tesis</h1>
          <p className="text-sm text-muted-foreground">Indicadores registrados de forma silenciosa durante el uso del prototipo.</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" className="tap" onClick={exportarMetricas} disabled={!m}>CSV de indicadores</Button>
          <Button size="sm" variant="outline" className="tap" onClick={exportarEventos} disabled={!eventos.length}>CSV de eventos</Button>
        </div>
      </div>

      {!m ? (
        <div className="py-16 text-center text-sm text-muted-foreground animate-pulse">Calculando métricas…</div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Cifra etiqueta="Tiempo de elaboración" valor={`${fmtNum(m.tiempoMedioElaboracionMin ?? 0, 1)} min`} sub="promedio activo" />
            <Cifra etiqueta="Dentro de jornada" valor={m.pctDentroJornada !== null ? `${fmtNum(m.pctDentroJornada, 1)} %` : "—"} sub="envío antes de la hora límite" />
            <Cifra etiqueta="Desvío enviado vs. validado" valor={m.desvioAvanceMedioPp !== null ? `${fmtNum(m.desvioAvanceMedioPp, 2)} pp` : "—"} />
            <Cifra etiqueta="Errores de consolidación" valor={m.erroresConsolidacion} sub="rectificaciones" />
            <Cifra etiqueta="Partidas con evidencia" valor={m.pctPartidasConEvidencia !== null ? `${fmtNum(m.pctPartidasConEvidencia, 1)} %` : "—"} sub="fotos con fecha y autor" />
            <Cifra etiqueta="Exactitud de HH" valor={m.exactitudHHPct !== null ? `${fmtNum(m.exactitudHHPct, 1)} %` : "—"} sub="tareo vs. reporte" />
            <Cifra etiqueta="Cierre de tareo" valor={`${fmtNum(m.tiempoCierreTareoMin ?? 0, 0)} min`} sub="validado − enviado" />
            <Cifra etiqueta="Desvío de costos" valor={m.desvioCostosPct !== null ? `${m.desvioCostosPct > 0 ? "+" : ""}${fmtNum(m.desvioCostosPct, 1)} %` : "—"} />
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <Bloque titulo="Eventos de telemetría por tipo" desc="Registro silencioso del prototipo">
              <Tarjeta>
                <GraficoDonut datos={donutEventos} centroTitulo="Eventos" />
              </Tarjeta>
            </Bloque>
            <Bloque titulo="Usabilidad y sincronización" desc="Cuestionario SUS y calidad de la cola">
              <Tarjeta className="space-y-4">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-muted-foreground">SUS — Sistema de Escala de Usabilidad (umbral aceptable: 68)</span>
                    <span className="tnum font-semibold">{sus ?? "—"}</span>
                  </div>
                  <BarraAvance frac={sus !== null ? sus / 100 : 0} />
                  {sus === null && <p className="text-xs text-muted-foreground mt-1">Sin respuestas del cuestionario todavía.</p>}
                </div>
                <FilaDato etiqueta="Interpretación">{sus !== null ? (sus >= 68 ? "Aceptable" : "Por mejorar") : "—"}</FilaDato>
                <FilaDato etiqueta="Operaciones sin conflicto">{m.opsSinConflictoPct !== null ? `${fmtNum(m.opsSinConflictoPct, 1)} %` : "— (ver Sincronización)"}</FilaDato>
                <FilaDato etiqueta="Reportes registrados">{m.totalReportes}</FilaDato>
              </Tarjeta>
            </Bloque>
          </div>

          <Tarjeta>
            <div className="font-semibold text-sm mb-2">Últimos eventos de telemetría</div>
            {eventos.length === 0 ? (
              <p className="text-xs text-muted-foreground">Aún no hay eventos (crea o envía un reporte para generarlos).</p>
            ) : (
              <div className="max-h-64 overflow-y-auto">
                {[...eventos].reverse().slice(0, 20).map((e) => (
                  <FilaDato key={e.id} etiqueta={`${e.tipo} · ${e.fecha.slice(0, 19).replace("T", " ")}`}>
                    {JSON.stringify(e.datos).slice(0, 60)}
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
  return <Vacio>Panel restringido a los roles de Administrador y Jefe de Proyectos.</Vacio>;
}
