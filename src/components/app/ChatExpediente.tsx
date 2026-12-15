"use client";

import { useEffect, useRef, useState } from "react";
import { Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import * as repo from "@/lib/pwa/repository";
import { estadoDelCronograma, type lecturaCurvaAlCorte } from "@/lib/pwa/domain/curvaS";
import { calcularIndicesEVM } from "@/lib/pwa/domain/evm";
import { horasParalizacion } from "@/lib/pwa/domain/avance";
import { rutaPermitida } from "@/lib/pwa/domain/permisos";
import { esperaRevisionJefe } from "@/lib/pwa/domain/revision";
import { useApp } from "./AppRoot";
import { fmtFecha, fmtNum, fmtPct, fmtUSD } from "@/lib/pwa/format";
import type { Expediente, LineaBase, ReporteDiario, Rol } from "@/lib/pwa/types";

interface Mensaje {
  rol: "usuario" | "ia" | "local";
  texto: string;
}

interface DatosConsulta {
  expediente: Expediente;
  lb: LineaBase;
  reportes: ReporteDiario[];
  lectura: ReturnType<typeof lecturaCurvaAlCorte>;
}

// Se reutilizan la lectura y los reportes visibles del resumen. Solo se consulta
// información complementaria cuando el perfil dispone del módulo correspondiente.
async function resumir({ expediente, lb, reportes, lectura }: DatosConsulta, rol: Rol, hoy: string) {
  const verMontos = rutaPermitida(rol, "costos");
  const [tareos, recursos, ncs, incidentes] = await Promise.all([
    verMontos ? repo.getTareos() : [],
    verMontos ? repo.getRecursos() : [],
    rutaPermitida(rol, "nc") ? repo.getNcs() : [],
    rutaPermitida(rol, "hse") ? repo.getIncidentes() : [],
  ]);
  const alCorte = (registro: { expedienteId: string; fecha: string }) =>
    registro.expedienteId === expediente.id && registro.fecha <= hoy;
  const propios = reportes.filter(alCorte);
  const validados = propios.filter((r) => r.estado === "validado");
  const hh = validados.reduce((s, r) => s + r.personal.reduce((x, p) => x + p.horas, 0), 0);
  const pendientes = propios.filter((r) => !esperaRevisionJefe(r));
  const evm = verMontos ? calcularIndicesEVM(lb, propios, tareos.filter(alCorte), recursos) : null;
  const calidad = ncs.filter(alCorte);
  return {
    expediente: { codigo: expediente.codigo, nombre: expediente.nombre, estado: expediente.estado },
    fechaCorte: fmtFecha(hoy),
    versionLineaBase: lb.version,
    curva: {
      avanceValidado: fmtPct(lectura.real, 2),
      programado: fmtPct(lectura.plan, 2),
      desvioPp: lectura.desvioPp === null ? null : Number(lectura.desvioPp.toFixed(2)),
      idc: lectura.idc,
      estado: estadoDelCronograma(lectura.idc),
    },
    reportes: {
      validados: validados.length,
      porValidar: propios.filter((r) => r.estado === "enviado").length,
      enRevisionJefe: propios.filter(esperaRevisionJefe).length,
      devueltos: pendientes.filter((r) => r.estado === "devuelto" || (r.estado === "borrador" && r.notaJefe)).length,
      borradores: pendientes.filter((r) => r.estado === "borrador" && !r.notaJefe).length,
      hhValidadas: Math.round(hh * 10) / 10,
      horasParalizacionValidadas: horasParalizacion(validados),
    },
    evm: evm ? { spi: evm.spi, cpi: evm.cpi, proyeccionCostoUsd: evm.eac } : undefined,
    calidad: rutaPermitida(rol, "nc") ? {
      abiertas: calidad.filter((n) => n.estado !== "cerrada").length,
      cerradas: calidad.filter((n) => n.estado === "cerrada").length,
    } : undefined,
    hse: rutaPermitida(rol, "hse") ? {
      registrosAbiertos: incidentes.filter((i) => alCorte(i) && i.estado === "abierto").length,
    } : undefined,
  };
}

type Contexto = Awaited<ReturnType<typeof resumir>>;
const TEMA_COSTOS = /costo|precio|presupuesto|\bspi\b|\bcpi\b|\bevm\b|valoriz|monto|utilidad/i;
const TEMA_CALIDAD = /seguridad|hse|conformidad|hallazg|\bnc\b/i;

function responderLocal(p: string, c: Contexto): string {
  const q = p.toLowerCase();
  const { curva, reportes, evm, hse, calidad } = c;
  if (TEMA_COSTOS.test(q)) {
    if (!evm) return "El perfil actual no tiene acceso a los costos de la obra.";
    return `Al último reporte validado, el SPI es ${fmtNum(evm.spi)} y el CPI es ${fmtNum(evm.cpi)}. ${evm.proyeccionCostoUsd === null ? "Aún no hay una proyección de costo." : `El costo directo estimado al término es ${fmtUSD(evm.proyeccionCostoUsd)}.`}`;
  }
  if (/avance|curva|avanz|atras|adelant|idc|programad|desvío/.test(q)) {
    if (curva.avanceValidado === "—") return "No hay reportes validados al corte para calcular el avance.";
    if (curva.programado === "—") return `El avance validado es ${curva.avanceValidado}. No hay un programa comparable.`;
    return `Al ${c.fechaCorte}, el avance validado es ${curva.avanceValidado} frente al ${curva.programado} programado. La diferencia es de ${fmtNum(curva.desvioPp)} pp. IDC ${fmtNum(curva.idc)} · ${curva.estado}.`;
  }
  if (/paraliz|lluvia|clima/.test(q)) {
    return `Los reportes validados suman ${fmtNum(reportes.horasParalizacionValidadas)} h de paralización. En cada reporte puedes consultar los horarios y el motivo.`;
  }
  if (TEMA_CALIDAD.test(q)) {
    if (!calidad || !hse) return "El perfil actual no tiene acceso al registro de calidad y seguridad.";
    return `Hay ${calidad.abiertas} no conformidades abiertas y ${calidad.cerradas} cerradas. Seguridad tiene ${hse.registrosAbiertos} registros abiertos.`;
  }
  if (/pendiente|validar|devuelto|reporte|horas|personal|hh/.test(q)) {
    return `Hay ${reportes.porValidar} reportes por validar, ${reportes.enRevisionJefe} en revisión del jefe, ${reportes.devueltos} devueltos y ${reportes.borradores} borradores. Los ${reportes.validados} reportes validados suman ${fmtNum(reportes.hhValidadas, 1)} horas-hombre.`;
  }
  return "Puedes consultar el avance, las paralizaciones y el estado de los reportes.";
}

export default function ChatExpediente({ expediente, lb, reportes, lectura, onCerrar }: DatosConsulta & { onCerrar: () => void }) {
  const { hoy, sesion, enLinea } = useApp();
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [pregunta, setPregunta] = useState("");
  const [cargando, setCargando] = useState(false);
  const [ctx, setCtx] = useState<Contexto>();
  const [error, setError] = useState(false);
  const finRef = useRef<HTMLDivElement>(null);
  const sugeridas = [
    "¿Cómo va el avance de la obra?",
    "¿Cuántas horas de paralización llevamos?",
    "¿Qué reportes están pendientes?",
    ...(ctx?.calidad && ctx.hse ? ["¿Qué hallazgos de seguridad y calidad siguen abiertos?"] : []),
    ...(ctx?.evm ? ["¿Cuál es la proyección de costo directo?"] : []),
  ];

  useEffect(() => {
    let activo = true;
    resumir({ expediente, lb, reportes, lectura }, sesion.rol, hoy).then((resumen) => {
      if (activo) { setCtx(resumen); setError(false); }
    }).catch(() => { if (activo) setError(true); });
    return () => { activo = false; };
  }, [expediente, lb, reportes, lectura, sesion.rol, hoy]);

  useEffect(() => {
    finRef.current?.scrollIntoView({ block: "end" });
  }, [mensajes, cargando]);

  const enviar = async (texto?: string) => {
    const p = (texto ?? pregunta).trim();
    if (!p || cargando || !ctx || error) return;
    setMensajes((m) => [...m, { rol: "usuario", texto: p }]);
    setPregunta("");
    setCargando(true);
    const local = responderLocal(p, ctx);
    const restringido = (!ctx.evm && TEMA_COSTOS.test(p)) || (!ctx.calidad && TEMA_CALIDAD.test(p));
    let respuesta: string | undefined;
    try {
      if (enLinea && !sugeridas.includes(p) && !restringido) {
        const res = await fetch("/api/ia", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tarea: "chat-expediente", contexto: { ...ctx, pregunta: p } }),
          signal: AbortSignal.timeout(12000),
        });
        if (res.ok) respuesta = (await res.json()).opciones?.[0];
      }
    } catch {
      // Sin servicio de IA se conserva la consulta de los indicadores locales.
    } finally {
      setMensajes((m) => [...m, { rol: respuesta ? "ia" : "local", texto: respuesta || local }]);
      setCargando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onCerrar(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles aria-hidden="true" className="size-5 text-primary" />
            Consulta del expediente
          </DialogTitle>
          <DialogDescription>{expediente.codigo} · Línea base v{lb.version} · Corte {fmtFecha(hoy)}</DialogDescription>
        </DialogHeader>

        <div className="max-h-72 space-y-3 overflow-y-auto rounded-xl border bg-secondary/50 p-3" aria-live="polite">
          {error ? <p role="alert">No se pudo leer la obra. Cierra la consulta e inténtalo nuevamente.</p>
            : !ctx ? <p role="status">Leyendo la obra…</p> : !mensajes.length && (
              <div className="grid gap-2">
                <p className="text-sm text-muted-foreground">Consultas rápidas con datos del expediente</p>
                {sugeridas.map((s) => (
                  <button
                    key={s} type="button" onClick={() => enviar(s)}
                    className="tap rounded-lg border bg-card px-3 py-2 text-left text-sm font-medium hover:border-primary hover:text-primary"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          {mensajes.map((m, i) => (
            <div key={i} className={m.rol === "usuario" ? "flex justify-end" : "flex justify-start"}>
              <div className={`max-w-[90%] rounded-xl px-3 py-2 text-sm break-words ${m.rol === "usuario" ? "bg-primary text-primary-foreground rounded-br-sm" : "bg-card border rounded-bl-sm"}`}>
                {m.rol !== "usuario" && <p className="mb-1 text-xs font-medium text-muted-foreground">{m.rol === "local" ? "Datos del expediente" : "Respuesta de IA"}</p>}
                {m.texto}
              </div>
            </div>
          ))}
          {cargando && <p className="text-sm text-muted-foreground" role="status">Consultando el expediente…</p>}
          <div ref={finRef} />
        </div>

        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
          <Input
            value={pregunta} onChange={(e) => setPregunta(e.target.value)}
            placeholder="Escribe tu pregunta…" aria-label="Pregunta para el asistente"
            className="tap min-w-0" disabled={error || !ctx}
          />
          <Button type="submit" disabled={!pregunta.trim() || cargando || error || !ctx}>
            <Send aria-hidden="true" />Enviar
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          {enLinea ? "Las preguntas escritas pueden enviarse al asistente de IA junto con el resumen de tu obra." : "Sin conexión, las respuestas usan los datos guardados en este dispositivo."}
        </p>
      </DialogContent>
    </Dialog>
  );
}
