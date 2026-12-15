"use client";

/*
 * Centro de alertas inteligentes (v3) — página completa del motor de alertas.
 * La campana del encabezado muestra un resumen; aquí está el detalle navegable.
 */
import { useEffect, useMemo, useState } from "react";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { calcularAlertas, etiquetaSeveridad } from "@/lib/pwa/domain/alertas";
import type { Alerta } from "@/lib/pwa/types";
import { ahoraHHMM } from "@/lib/pwa/format";
import { Tarjeta, Vacio, CabeceraPantalla } from "./bits";
import { BadgeCheck, Banknote, Box, ChevronRight, CircleAlert, Clock3, Cloud, Info, RefreshCw, ShieldAlert, TriangleAlert, type LucideIcon } from "lucide-react";

const ICONO_CATEGORIA: Record<Alerta["categoria"], LucideIcon> = {
  plazo: Clock3, validacion: BadgeCheck, materiales: Box, hse: ShieldAlert,
  sync: RefreshCw, calidad: BadgeCheck, costos: Banknote, clima: Cloud,
};

const COLOR_SEV: Record<Alerta["severidad"], { borde: string; fondo: string; tinta: string }> = {
  alta: { borde: "#f26052", fondo: "#fff1ef", tinta: "#b91c1c" },
  media: { borde: "#ffa64d", fondo: "#fff7ec", tinta: "#b45309" },
  baja: { borde: "#0fb5a6", fondo: "#eafaf8", tinta: "#0f766e" },
};

export default function CentroAlertas() {
  const { sesion, hoy, config, version } = useApp();
  const [filtro, setFiltro] = useState<Alerta["severidad"] | "todas">("todas");
  const [alertas, setAlertas] = useState<Alerta[]>([]);
  const [cargando, setCargando] = useState(true);
  const [climaHoy, setClimaHoy] = useState<"despejado" | "nublado" | "lluvia" | "tormenta" | null>(null);

  useEffect(() => {
    (async () => {
      let clima: "despejado" | "nublado" | "lluvia" | "tormenta" | null = null;
      try {
        const cache = window.localStorage.getItem(`clima-${hoy}`);
        if (cache) {
          clima = (JSON.parse(cache) as { condicion: typeof clima }).condicion ?? null;
        } else if (config.modoOscuro !== undefined) {
          const res = await fetch(`/api/clima?fecha=${hoy}`);
          if (res.ok) {
            const data = (await res.json()) as { condicion: typeof clima };
            clima = data.condicion;
            window.localStorage.setItem(`clima-${hoy}`, JSON.stringify(data));
          }
        }
      } catch {
        /* offline: sin clima */
      }
      setClimaHoy(clima);
      const [expedientes, reportes, tareos, valorizaciones, pedidos, ordenes, ncs, outbox, cuadrillas] = await Promise.all([
        repo.getExpedientes(),
        repo.getReportes(),
        repo.getTareos(),
        repo.getValorizaciones(),
        repo.getPedidos(),
        repo.getOrdenes(),
        repo.getNcs(),
        repo.getOutbox(), repo.getCuadrillas(),
      ]);
      setAlertas(
        calcularAlertas({
          sesion, hoy, ahoraHHMM: ahoraHHMM(), horaLimite: config.horaLimiteEnvio,
          expedientes, reportes, tareos, valorizaciones, pedidos, ordenes, ncs, outbox, cuadrillas,
          climaHoy: clima,
        })
      );
      setCargando(false);
    })();
  }, [sesion.id, hoy, config.horaLimiteEnvio, version]);

  const porSev = useMemo(() => ({
    alta: alertas.filter((a) => a.severidad === "alta").length,
    media: alertas.filter((a) => a.severidad === "media").length,
    baja: alertas.filter((a) => a.severidad === "baja").length,
  }), [alertas]);

  if (cargando) return <div className="py-16 text-center text-sm text-muted-foreground animate-pulse">Calculando alertas…</div>;

  const visibles = alertas.filter((item) => filtro === "todas" || item.severidad === filtro);
  return (
    <div className="space-y-5">
      <CabeceraPantalla titulo="Centro de alertas" detalle="Filtra por prioridad y abre una alerta para atenderla en el módulo correspondiente." />
      <div role="group" aria-label="Filtrar por prioridad" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([
          ["todas", "Todas", alertas.length, BadgeCheck, "var(--primary)"],
          ["alta", "Urgentes", porSev.alta, CircleAlert, "var(--chart-5)"],
          ["media", "Atención", porSev.media, TriangleAlert, "var(--chart-4)"],
          ["baja", "Informativas", porSev.baja, Info, "var(--chart-3)"],
        ] as const).map(([id, titulo, cuenta, Icono, color]) => (
          <button type="button" key={id} aria-pressed={filtro === id} onClick={() => setFiltro(id)}
            className="superficie bg-card border rounded-xl p-4 text-left hover:border-primary/60 aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary">
            <span className="flex items-center gap-2 text-sm font-medium"><Icono className="size-4" style={{color}} aria-hidden />{titulo}</span>
            <strong className="block text-2xl mt-1.5 tnum">{cuenta}</strong>
          </button>
        ))}
      </div>
      <h2 className="text-base font-semibold" aria-live="polite">Acciones pendientes ({visibles.length})</h2>
      {!visibles.length ? (
        <Vacio>{alertas.length ? "No hay alertas de esta prioridad." : "Estás al día. No tienes acciones pendientes."}</Vacio>
      ) : (
          <div className="space-y-2.5">
            {visibles.map((a) => {
              const Icono = ICONO_CATEGORIA[a.categoria];
              const c = COLOR_SEV[a.severidad];
              return (
                <Tarjeta key={a.id} className="!p-0 overflow-hidden">
                  <a href={a.hash} className="flex items-start gap-3 p-4 transition-colors hover:bg-secondary/50">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-base font-bold"
                      style={{ background: c.fondo, color: c.tinta }}
                      aria-hidden="true"
                    >
                      <Icono className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{a.titulo}</span>
                        <span
                          className="estado"
                          style={{ borderColor: `${c.borde}55`, color: c.tinta, background: c.fondo }}
                        >
                          <span aria-hidden="true" style={{ color: c.borde }}>●</span> {etiquetaSeveridad(a.severidad)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{a.detalle}</p>
                    </div>
                    <ChevronRight aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
                  </a>
                </Tarjeta>
              );
            })}
          </div>

      )}

      <p className="text-xs text-muted-foreground">
        {climaHoy ? `Clima de hoy en Apurímac · ${climaHoy}. Las alertas se recalculan automáticamente al entrar y cuando cambia el estado del sistema.` : "Las alertas se recalculan automáticamente al entrar y cuando cambia el estado del sistema."}
      </p>
    </div>
  );
}
