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
import { Tarjeta, Vacio, Cifra, Bloque } from "./bits";

const ICONO_CATEGORIA: Record<Alerta["categoria"], string> = {
  plazo: "⏱", validacion: "✔", materiales: "▣", hse: "⚠",
  sync: "↻", calidad: "❖", costos: "USD", clima: "☁",
};

const COLOR_SEV: Record<Alerta["severidad"], { borde: string; fondo: string; tinta: string }> = {
  alta: { borde: "#f26052", fondo: "#fff1ef", tinta: "#b91c1c" },
  media: { borde: "#ffa64d", fondo: "#fff7ec", tinta: "#b45309" },
  baja: { borde: "#0fb5a6", fondo: "#eafaf8", tinta: "#0f766e" },
};

export default function CentroAlertas() {
  const { sesion, hoy, config, bump } = useApp();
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
      const [expedientes, reportes, tareos, valorizaciones, pedidos, ordenes, ncs, outbox] = await Promise.all([
        repo.getExpedientes(),
        repo.getReportes(),
        repo.getTareos(),
        repo.getValorizaciones(),
        repo.getPedidos(),
        repo.getOrdenes(),
        repo.getNcs(),
        repo.getOutbox(),
      ]);
      setAlertas(
        calcularAlertas({
          sesion, hoy, ahoraHHMM: ahoraHHMM(), horaLimite: config.horaLimiteEnvio,
          expedientes, reportes, tareos, valorizaciones, pedidos, ordenes, ncs, outbox,
          climaHoy: clima,
        })
      );
      setCargando(false);
    })();
  }, [sesion.id, hoy, config.horaLimiteEnvio, bump]);

  const porSev = useMemo(() => ({
    alta: alertas.filter((a) => a.severidad === "alta").length,
    media: alertas.filter((a) => a.severidad === "media").length,
    baja: alertas.filter((a) => a.severidad === "baja").length,
  }), [alertas]);

  if (cargando) return <div className="py-16 text-center text-sm text-muted-foreground animate-pulse">Calculando alertas…</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--heading-ink)]">Centro de alertas</h1>
        <p className="text-sm text-muted-foreground">
          Acciones pendientes detectadas automáticamente según tu rol, la hora límite y el estado del sistema. Se recalcula al entrar.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Cifra etiqueta="Urgentes" valor={porSev.alta} tono={porSev.alta ? "coral" : "teal"} />
        <Cifra etiqueta="Atención" valor={porSev.media} tono="ámbar" />
        <Cifra etiqueta="Informativas" valor={porSev.baja} tono="lavanda" />
      </div>

      {alertas.length === 0 ? (
        <Vacio>
          Todo al día — no hay acciones pendientes para tu rol ({sesion.nombre.split(" ")[0]}).
        </Vacio>
      ) : (
        <Bloque titulo={`Acciones pendientes (${alertas.length})`} desc="Ordenadas por severidad. Haz clic para ir a la pantalla correspondiente.">
          <div className="space-y-2.5">
            {alertas.map((a) => {
              const c = COLOR_SEV[a.severidad];
              return (
                <Tarjeta key={a.id} className="!p-0 overflow-hidden">
                  <a href={a.hash} className="flex items-start gap-3 p-4 transition-colors hover:bg-secondary/50">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-base font-bold"
                      style={{ background: c.fondo, color: c.tinta }}
                      aria-hidden="true"
                    >
                      {ICONO_CATEGORIA[a.categoria] ?? "●"}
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
                    <span aria-hidden="true" className="mt-1 shrink-0 text-muted-foreground">›</span>
                  </a>
                </Tarjeta>
              );
            })}
          </div>
        </Bloque>
      )}

      <p className="text-xs text-muted-foreground">
        {climaHoy ? `☁ Clima de hoy en Apurímac: ${climaHoy}. Las alertas se recalculan automáticamente al entrar y cuando cambia el estado del sistema.` : "Las alertas se recalculan automáticamente al entrar y cuando cambia el estado del sistema."}
      </p>
    </div>
  );
}
