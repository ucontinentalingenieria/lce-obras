"use client";

/*
 * Bandeja «Por validar» del Jefe de Proyectos (8.5) y tareos pendientes.
 * Validar recalcula la Curva S; devolver deja el reporte en estado «Devuelto»
 * con las observaciones visibles para el supervisor (observación 5). La
 * rectificación (regla 13) se pide desde el reporte ya validado.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { filtroExpedientesPorRol } from "@/lib/pwa/domain/permisos";
import { fmtPct, fmtFecha, fmtNum } from "@/lib/pwa/format";
import { AlertaTexto, CabeceraPantalla, Cifra, EstadoChip, Tarjeta, Vacio, FilaDato } from "./bits";
import AsistenteIA from "./AsistenteIA";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Expediente, ReporteDiario, Tareo } from "@/lib/pwa/types";

export default function BandejaValidacion() {
  const { sesion, bump } = useApp();
  const [reportes, setReportes] = useState<ReporteDiario[]>([]);
  const [tareos, setTareos] = useState<Tareo[]>([]);
  const [expedientes, setExpedientes] = useState<Expediente[]>([]);
  const [comentarios, setComentarios] = useState<Record<string, string>>({});
  const editarComentario = (id: string, texto: string) => {
    setComentarios((actuales) => ({ ...actuales, [id]: texto }));
  };

  const cargar = async () => {
    setReportes(await repo.getReportes());
    setTareos(await repo.getTareos());
    setExpedientes(await repo.getExpedientes());
  };
  useEffect(() => {
    void (async () => {
      await cargar();
    })();
     
  }, []);

  const misIds = new Set(filtroExpedientesPorRol(sesion, expedientes).map((e) => e.id));
  const porValidarR = reportes.filter((r) => misIds.has(r.expedienteId) && r.estado === "enviado").sort((a, b) => a.numero - b.numero);
  const porValidarT = tareos.filter((t) => misIds.has(t.expedienteId) && t.estado === "enviado");

  /* cada acción informa si el repositorio la rechaza */
  const ejecutar = async (accion: () => Promise<void>) => {
    try {
      await accion();
      await cargar();
      bump();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo completar la acción");
    }
  };

  const validar = (r: ReporteDiario) => ejecutar(async () => {
    await repo.validarReporte(r, sesion);
    toast.success(`Reporte N.º ${r.numero} validado ●`);
  });

  const devolver = async (r: ReporteDiario) => {
    const comentario = (comentarios[r.id] ?? "").trim();
    if (!comentario) {
      toast.error("Escribe el comentario de la devolución");
      return;
    }
    /* Observación 5: el estado «Devuelto» es visible y filtrable, con las
       observaciones en el propio reporte. */
    await ejecutar(async () => {
      await repo.devolverReporte(r, comentario, sesion);
      editarComentario(r.id, "");
      toast.info(`Reporte N.º ${r.numero} devuelto`);
    });
  };

  const validarTareo = (t: Tareo) => ejecutar(async () => {
    await repo.validarTareo(t, sesion);
    toast.success("Tareo validado ●");
  });

  return (
    <div className="space-y-6">
      <CabeceraPantalla titulo="Por validar" detalle="Revisa reportes y tareos de tus obras. El avance se incorpora a la Curva S al validar el reporte." />
      <div className="grid grid-cols-2 gap-3">
        <Cifra etiqueta="Reportes por validar" valor={porValidarR.length} />
        <Cifra etiqueta="Tareos por validar" valor={porValidarT.length} />
      </div>

      {porValidarR.length === 0 && porValidarT.length === 0 && <Vacio>No hay envíos pendientes de revisión.</Vacio>}

      {porValidarR.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold flex items-center gap-2">
            <span className="punto" style={{ background: "#ffa64d" }} />
            Reportes diarios ({porValidarR.length})
          </h2>
          {porValidarR.map((r) => {
            const exp = expedientes.find((e) => e.id === r.expedienteId);
            return (
            <Tarjeta key={r.id} className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                    Reporte N.º {r.numero} — {r.frente === "civil" ? "Civil y montaje" : "Electromecánico"} · {fmtFecha(r.fecha)}
                    {/* Observación 3: identificar expediente y OC en cada ficha */}
                    <span className="estado estado-borrador text-[10px] font-semibold">{exp?.codigo ?? "—"}</span>
                    <span className="text-[10px] text-muted-foreground tnum">{exp?.adjudicacion.oc}</span>
                  </div>
                  <div className="text-xs text-muted-foreground tnum">
                    {exp?.nombre ?? ""} · Avance día {fmtPct(r.avanceDia, 3)} · acumulado {fmtPct(r.avanceAcumulado, 3)} · {fmtNum(r.personal.reduce((s, p) => s + p.horas, 0), 1)} HH · {r.evidencias.length} foto(s)
                  </div>
                </div>
                <EstadoChip estado={r.estado} />
              </div>
              {r.paralizaciones.length > 0 && (
                <AlertaTexto>
                  Con paralización: {r.paralizaciones.map((p) => `${p.inicio}–${p.fin} (${fmtNum(p.horas, 1)} h, ${p.motivo})`).join("; ")}
                </AlertaTexto>
              )}
              <div className="border-t border-border pt-2">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor={`devolucion-${r.id}`} className="text-xs text-muted-foreground">Motivo de devolución</label>
                  <AsistenteIA
                    compacto
                    tarea="devolucion"
                    contexto={{ numero: r.numero, frente: r.frente, fecha: r.fecha, avanceDia: r.avanceDia, paralizaciones: r.paralizaciones.length, evidencias: r.evidencias.length }}
                    onAplicar={(texto) => editarComentario(r.id, texto)}
                  />
                </div>
                <Textarea
                  className="min-h-16"
                  id={`devolucion-${r.id}`}
                  placeholder="Indica qué debe corregirse"
                  value={comentarios[r.id] ?? ""}
                  onChange={(e) => editarComentario(r.id, e.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" className="tap" asChild><a href={`#/reporte/${r.id}`}>Ver detalle</a></Button>
                <Button size="sm" variant="outline-danger" className="tap sm:ml-auto" onClick={() => devolver(r)}>Devolver</Button>
                <Button size="sm" variant="success" className="tap" onClick={() => validar(r)}>Validar</Button>
              </div>
            </Tarjeta>
            );
          })}
        </section>
      )}

      {porValidarT.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold flex items-center gap-2">
            <span className="punto" style={{ background: "#ffa64d" }} />
            Tareos ({porValidarT.length})
          </h2>
          {porValidarT.map((t) => (
            <Tarjeta key={t.id}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="font-semibold text-sm">
                    Tareo {fmtFecha(t.fecha)} — {t.cuadrillaId === "c-civil-1" ? "Cuadrilla Civil y Montaje" : "Cuadrilla Electromecánica"}
                  </div>
                  <FilaDato etiqueta="Registros">
                    {t.registros.filter((x) => x.estado === "presente" || x.estado === "reasignado").length} presente(s) ·{" "}
                    {fmtNum(t.registros.filter((x) => x.estado === "presente" || x.estado === "reasignado").reduce((s, x) => s + x.horasNormales + x.horasExtra, 0), 1)} HH
                  </FilaDato>
                </div>
                <div className="flex gap-2 items-center">
                  <EstadoChip estado={t.estado} />
                  <Button size="sm" variant="success" className="tap" onClick={() => validarTareo(t)}>Validar</Button>
                </div>
              </div>
            </Tarjeta>
          ))}
        </section>
      )}
    </div>
  );
}
