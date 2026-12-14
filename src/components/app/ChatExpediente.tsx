"use client";

/*
 * Chat de consulta del expediente (v3) — el usuario pregunta en lenguaje natural
 * ("¿cuántas horas de paralización llevamos?") y el asistente responde con los
 * datos LOCALES del expediente. En línea usa la IA del servidor con el contexto
 * compacto; sin conexión responde el motor heurístico local.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import * as repo from "@/lib/pwa/repository";
import { reportesVigentes } from "@/lib/pwa/domain/rectificacion";
import { construirCurvaS, resumenCurva } from "@/lib/pwa/domain/curvaS";
import { calcularIndicesEVM } from "@/lib/pwa/domain/evm";
import { horasParalizacion } from "@/lib/pwa/domain/avance";
import { useApp } from "./AppRoot";
import { fmtFecha, fmtNum, fmtPct } from "@/lib/pwa/format";
import type { Expediente } from "@/lib/pwa/types";

interface Mensaje {
  rol: "usuario" | "ia";
  texto: string;
}

interface Props {
  abierto: boolean;
  onCerrar: () => void;
  expediente: Expediente;
}

const SUGERIDAS = [
  "¿Cómo va el avance de la obra?",
  "¿Cuántas horas de paralización llevamos?",
  "¿Qué reportes están pendientes?",
  "¿Hay hallazgos de seguridad o no conformidades?",
];

export default function ChatExpediente({ abierto, onCerrar, expediente }: Props) {
  const { hoy } = useApp();
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [pregunta, setPregunta] = useState("");
  const [cargando, setCargando] = useState(false);
  const [ctx, setCtx] = useState<Record<string, unknown> | null>(null);
  const finRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    (async () => {
      const [lb, reportes, ncs, ordenes, tareos, recursos] = await Promise.all([
        repo.getLineaBaseVigente(expediente.id),
        repo.getReportes(),
        repo.getNcs(),
        repo.getOrdenes(),
        repo.getTareos(),
        repo.getRecursos(),
      ]);
      const propios = reportes.filter((r) => r.expedienteId === expediente.id).sort((a, b) => b.numero - a.numero);
      const validados = propios.filter((r) => r.estado === "validado");
      const curva = lb ? construirCurvaS(lb, propios) : null;
      const resumen = curva ? resumenCurva(curva, hoy) : null;
      /* mismos índices que «Costos y valorización», para no dar dos cifras */
      const evm = lb ? calcularIndicesEVM(lb, propios, tareos, recursos) : null;
      const hhTotales = validados.reduce((s, r) => s + r.personal.reduce((x, p) => x + p.horas, 0), 0);
      const horasParal = reportesVigentes(propios).reduce((s, r) => s + r.paralizaciones.reduce((x, p) => x + p.horas, 0), 0);
      setCtx({
        expediente: {
          codigo: expediente.codigo,
          nombre: expediente.nombre,
          estado: expediente.estado,
          cliente: expediente.adjudicacion?.cliente ?? null,
        },
        curva: curva && resumen
          ? {
              avanceRealAcumulado: curva.realAcumUltimoValidado !== null ? fmtPct(curva.realAcumUltimoValidado) : "sin datos",
              programadoHoy: fmtPct(resumen.programadoHoy),
              desvioPp: resumen.desvioPp,
              idc: curva.idcActual,
              etiqueta: curva.etiqueta,
              proyeccionFecha: curva.proyeccionFecha,
              diasAtraso: curva.diasAtraso,
            }
          : null,
        evm: evm ? { spi: evm.spi, cpi: evm.cpi, proyeccionCostoUsd: evm.eac, totalParalizacionHoras: horasParalizacion(validados) } : null,
        reportes: {
          total: propios.length,
          validados: validados.length,
          enviadosPendientes: propios.filter((r) => r.estado === "enviado").length,
          devueltos: propios.filter((r) => r.estado === "devuelto").length,
          borradores: propios.filter((r) => r.estado === "borrador").length,
          ultimo: propios[0]
            ? { numero: propios[0].numero, fecha: fmtFecha(propios[0].fecha), estado: propios[0].estado, avanceDia: fmtPct(propios[0].avanceDia) }
            : null,
          hhValidadasAcumuladas: Math.round(hhTotales * 10) / 10,
          horasParalizacionAcumuladas: Math.round(horasParal * 10) / 10,
        },
        hse: {
          ncsAbiertas: ncs.filter((n) => n.expedienteId === expediente.id && n.estado !== "cerrada").length,
          ncsCerradas: ncs.filter((n) => n.expedienteId === expediente.id && n.estado === "cerrada").length,
          ordenesRegistradas: ordenes.filter((o) => o.expedienteId === expediente.id).length,
        },
      });
    })();
  }, [abierto, expediente, hoy]);

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [mensajes, cargando]);

  type CtxTipo = {
    curva?: { avanceRealAcumulado: string; programadoHoy: string; desvioPp: number | null; idc: number | null; etiqueta: string } | null;
    evm?: { spi: number | null; cpi: number | null; proyeccionCostoUsd: number | null; totalParalizacionHoras: number } | null;
    reportes?: { enviadosPendientes: number; devueltos: number; borradores: number; horasParalizacionAcumuladas: number; hhValidadasAcumuladas: number } | null;
    hse?: { ncsAbiertas: number; ncsCerradas: number; ordenesRegistradas: number } | null;
  };

  const responderLocal = (p: string): string => {
    const c = (ctx ?? {}) as CtxTipo;
    const q = p.toLowerCase();
    if (q.includes("avance") || q.includes("curva") || q.includes("avanz") || q.includes("atras") || q.includes("adelant")) {
      return c.curva
        ? `Estado: ${c.curva.etiqueta}. Avance acumulado real ${c.curva.avanceRealAcumulado} frente al programado de ${c.curva.programadoHoy} (desvío ${c.curva.desvioPp !== null ? `${fmtNum(c.curva.desvioPp, 1)} pp` : "sin datos"}). IDC actual: ${c.curva.idc ?? "—"}.`
        : "Este expediente aún no tiene línea base vigente, así que no hay curva de avance calculada.";
    }
    if (q.includes("paraliz") || q.includes("lluvia") || q.includes("clima")) {
      return `Llevamos ${fmtNum(c.evm?.totalParalizacionHoras ?? 0, 1)} h de paralización acumuladas en reportes validados. El detalle por día (hora inicio/fin y motivo) está en cada reporte.`;
    }
    if (q.includes("pendiente") || q.includes("validar") || q.includes("devuelto") || q.includes("reporte")) {
      return `Reportes: ${c.reportes?.enviadosPendientes ?? 0} enviado(s) por validar, ${c.reportes?.devueltos ?? 0} devuelto(s) por corregir y ${c.reportes?.borradores ?? 0} borrador(es). HH validadas acumuladas: ${c.reportes?.hhValidadasAcumuladas ?? 0}.`;
    }
    if (q.includes("seguridad") || q.includes("hse") || q.includes("conformidad") || q.includes("hallazg") || q.includes("nc")) {
      return `Calidad y seguridad: ${c.hse?.ncsAbiertas ?? 0} no conformidad(es) abierta(s) y ${c.hse?.ncsCerradas ?? 0} cerrada(s). Los hallazgos del IPERC diario están en el paso Seguridad de cada reporte.`;
    }
    if (q.includes("costo") || q.includes("spi") || q.includes("cpi") || q.includes("evm") || q.includes("valoriz")) {
      return c.evm?.spi !== null && c.evm
        ? `SPI actual: ${fmtNum(c.evm.spi ?? 0, 2)} (${(c.evm.spi ?? 0) < 1 ? "ritmo bajo el programa" : "ritmo dentro del programa"}). Proyección de costo directo: ${c.evm.proyeccionCostoUsd !== null ? `USD ${fmtNum(c.evm.proyeccionCostoUsd, 0)}` : "sin datos"}.`
        : "Sin datos EVM todavía: se calculan cuando hay reportes validados sobre la línea base.";
    }
    return "Puedo responder sobre avance (Curva S), paralizaciones, estado de reportes, seguridad/no conformidades y costos (SPI). Pregunta por cualquiera de esos temas.";
  };

  const enviar = async (texto?: string) => {
    const p = (texto ?? pregunta).trim();
    if (!p || cargando) return;
    setMensajes((m) => [...m, { rol: "usuario", texto: p }]);
    setPregunta("");
    setCargando(true);
    try {
      let respuesta: string;
      if (navigator.onLine && ctx) {
        try {
          const res = await fetch("/api/ia", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tarea: "chat-expediente", contexto: { ...ctx, pregunta: p } }),
          });
          const data = (await res.json()) as { opciones?: string[]; error?: string };
          respuesta = data.opciones?.[0] ?? responderLocal(p);
        } catch {
          respuesta = responderLocal(p);
        }
      } else {
        respuesta = responderLocal(p);
      }
      setMensajes((m) => [...m, { rol: "ia", texto: respuesta }]);
    } finally {
      setCargando(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={(v) => (!v ? onCerrar() : undefined)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <span aria-hidden="true" className="text-royal-signal">✦</span>
            Consulta IA del expediente
          </DialogTitle>
          <DialogDescription>
            Pregunta sobre avance, paralizaciones, reportes o seguridad de <strong>{expediente.codigo}</strong>. Las respuestas usan los datos locales del sistema.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border border-border bg-secondary/50 p-3 max-h-72 overflow-y-auto space-y-3" aria-live="polite">
          {mensajes.length === 0 && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Preguntas sugeridas:</p>
              <div className="flex flex-wrap gap-2">
                {SUGERIDAS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => enviar(s)}
                    className="tap rounded-full border border-royal-signal/40 bg-card px-3 py-1.5 text-xs font-medium text-royal-deep hover:bg-lavender-wash transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {mensajes.map((m, i) => (
            <div key={i} className={m.rol === "usuario" ? "flex justify-end" : "flex justify-start"}>
              <div
                className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.rol === "usuario" ? "bg-royal-signal text-white rounded-br-sm" : "bg-card border border-border rounded-bl-sm"}`}
              >
                {m.texto}
              </div>
            </div>
          ))}
          {cargando && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
              <span className="h-3.5 w-3.5 rounded-full border-2 border-royal-signal/30 border-t-royal-signal animate-spin" aria-hidden="true" />
              Consultando los datos del expediente…
            </div>
          )}
          <div ref={finRef} />
        </div>

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void enviar();
          }}
        >
          <Input
            value={pregunta}
            onChange={(e) => setPregunta(e.target.value)}
            placeholder="Escribe tu pregunta…"
            aria-label="Pregunta para el asistente"
            className="tap"
          />
          <Button type="submit" size="sm" className="tap px-4" disabled={!pregunta.trim() || cargando}>
            Enviar
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          Sin conexión responde el motor local con los últimos datos guardados en el dispositivo.
        </p>
      </DialogContent>
    </Dialog>
  );
}
