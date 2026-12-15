"use client";

import { useEffect, useRef, useState } from "react";
import { BadgeCheck, ClipboardList, Clock3, FileSearch, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { hhTotales } from "@/lib/pwa/domain/tareo";
import { fmtPct, fmtFecha, fmtNum } from "@/lib/pwa/format";
import { AlertaTexto, CabeceraPantalla, EstadoChip, Tarjeta, Vacio } from "./bits";
import AsistenteIA from "./AsistenteIA";
import { useConfirmar } from "./Confirmacion";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Cuadrilla, Expediente, ReporteDiario, Tareo } from "@/lib/pwa/types";
import styles from "./Reportes.module.css";

function MetricasReporte({ reporte }: { reporte: ReporteDiario }) {
  return (
    <dl className={styles.metricas}>
      <div><dt>Avance del día</dt><dd>{fmtPct(reporte.avanceDia, 3)}</dd></div>
      <div><dt>Acumulado</dt><dd>{fmtPct(reporte.avanceAcumulado, 3)}</dd></div>
      <div><dt>Horas-hombre</dt><dd>{fmtNum(reporte.personal.reduce((s, p) => s + p.horas, 0), 1)} HH</dd></div>
      <div><dt>Fotos</dt><dd>{reporte.evidencias.length}</dd></div>
    </dl>
  );
}

export function DecisionReporte({ reporte, obra, alResolver }: {
  reporte: ReporteDiario;
  obra: Expediente;
  alResolver: () => void;
}) {
  const { sesion, bump } = useApp();
  const [decision, setDecision] = useState<"validar" | "devolver" | null>(null);
  const [comentario, setComentario] = useState("");
  const [guardando, setGuardando] = useState(false);
  const ocupado = useRef(false);
  if (sesion.rol !== "lider_proyecto" || sesion.id !== obra.liderId || reporte.estado !== "enviado") return null;
  const devolver = decision === "devolver";

  const confirmar = async () => {
    if (!decision || ocupado.current || (devolver && !comentario.trim())) return;
    ocupado.current = true;
    setGuardando(true);
    try {
      if (devolver) await repo.devolverReporte(reporte, comentario.trim(), sesion);
      else await repo.validarReporte(reporte, sesion);
      setDecision(null);
      setComentario("");
      toast.success(`Reporte N.º ${reporte.numero} ${devolver ? "devuelto" : "validado"}`);
      alResolver();
      bump();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo completar la revisión.");
    } finally {
      ocupado.current = false;
      setGuardando(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline-danger" size="sm" className="tap" onClick={() => setDecision("devolver")}>
        <RotateCcw aria-hidden="true" />Devolver
      </Button>
      <Button variant="success" size="sm" className="tap" onClick={() => setDecision("validar")}>
        <BadgeCheck aria-hidden="true" />Validar
      </Button>
      <Dialog open={decision !== null} onOpenChange={(abierto) => { if (!abierto && !guardando) setDecision(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto bg-card sm:max-w-xl" showCloseButton={!guardando}>
          <DialogHeader>
            <DialogTitle>{devolver ? "Devolver" : "Validar"} reporte N.º {reporte.numero}</DialogTitle>
            <DialogDescription>
              {obra.codigo} · {obra.adjudicacion.oc} · {fmtFecha(reporte.fecha)} · {reporte.frente === "civil" ? "Civil y montaje" : "Electromecánico"}
            </DialogDescription>
          </DialogHeader>
          <MetricasReporte reporte={reporte} />
          {devolver ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-semibold" htmlFor={`devolucion-${reporte.id}`}>Motivo de devolución</label>
                <AsistenteIA compacto tarea="devolucion"
                  contexto={{ numero: reporte.numero, frente: reporte.frente, fecha: reporte.fecha, avanceDia: reporte.avanceDia, paralizaciones: reporte.paralizaciones.length, evidencias: reporte.evidencias.length }}
                  onAplicar={setComentario} />
              </div>
              <Textarea id={`devolucion-${reporte.id}`} className="min-h-24" placeholder="Indica al equipo qué debe corregir"
                required disabled={guardando} value={comentario} onChange={(e) => setComentario(e.target.value)} />
            </div>
          ) : (
            <p className="rounded-lg bg-muted p-3 text-sm">
              {reporte.rectificadoDe ? "La corrección sustituirá al reporte original en la Curva S." : "El avance validado se incorporará a la Curva S de esta obra."}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" className="tap" disabled={guardando} onClick={() => setDecision(null)}>Cancelar</Button>
            <Button variant={devolver ? "destructive" : "success"} className="tap" disabled={guardando || (devolver && !comentario.trim())} onClick={confirmar}>
              {guardando ? "Guardando…" : devolver ? "Devolver con observaciones" : "Confirmar validación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TareoPendiente({ tareo, obra, cuadrilla }: { tareo: Tareo; obra: Expediente; cuadrilla: Cuadrilla }) {
  const { sesion, bump } = useApp();
  const confirmar = useConfirmar();
  const [guardando, setGuardando] = useState(false);
  const [validado, setValidado] = useState(false);
  const validar = async () => {
    if (guardando || validado) return;
    if (!await confirmar({
      titulo: "Validar tareo del " + fmtFecha(tareo.fecha),
      mensaje: obra.codigo + " · " + cuadrilla.nombre + " · " + fmtNum(hhTotales(tareo), 1) + " HH. Una vez validado, el registro quedará cerrado.",
      accion: "Validar tareo",
    })) return;
    setGuardando(true);
    try {
      await repo.validarTareo(tareo, sesion);
      setValidado(true);
      toast.success("Tareo validado");
      bump();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo validar el tareo.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Tarjeta className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">{cuadrilla.nombre} · {fmtFecha(tareo.fecha)}</h3>
        <p className="text-xs text-muted-foreground">{obra.codigo} · {obra.adjudicacion.oc} · Turno de {tareo.turno === "dia" ? "día" : "noche"}</p>
        <p className="text-sm tnum">{tareo.registros.filter((x) => x.estado === "presente" || x.estado === "reasignado").length} presentes · {fmtNum(hhTotales(tareo), 1)} HH</p>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" className="tap" asChild><a href={`#/tareo/${obra.id}/${tareo.id}`}>Ver tareo</a></Button>
        <Button size="sm" variant="success" className="tap" disabled={guardando || validado} onClick={validar}>
          <BadgeCheck aria-hidden="true" />{guardando ? "Guardando…" : "Validar tareo"}
        </Button>
      </div>
    </Tarjeta>
  );
}

export default function BandejaValidacion() {
  const { expedientes, version, hoy } = useApp();
  const [pendientes, setPendientes] = useState<{ reportes: ReporteDiario[]; tareos: Tareo[]; cuadrillas: Cuadrilla[] } | null>(null);
  const [error, setError] = useState(false);
  const [expediente, setExpediente] = useState("todos");
  const [tipo, setTipo] = useState("todos");

  useEffect(() => {
    let activo = true;
    Promise.all([repo.getReportes(), repo.getTareos(), repo.getCuadrillas()]).then(([reportes, tareos, cuadrillas]) => {
      if (!activo) return;
      setPendientes({ reportes, tareos, cuadrillas });
      setError(false);
    }).catch(() => { if (activo) setError(true); });
    return () => { activo = false; };
  }, [version]);

  if (error) return <Vacio>No se pudo cargar la bandeja. Vuelve a abrirla para reintentar.</Vacio>;
  if (!pendientes) return <p role="status">Cargando pendientes…</p>;
  const obras = new Map(expedientes.filter((e) => expediente === "todos" || e.id === expediente).map((e) => [e.id, e]));
  const reportes = pendientes.reportes.filter((r) => obras.has(r.expedienteId) && r.estado === "enviado")
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.frente.localeCompare(b.frente));
  const tareos = pendientes.tareos.flatMap((tareo) => {
    const obra = obras.get(tareo.expedienteId);
    const cuadrilla = pendientes.cuadrillas.find((c) => c.expedienteId === tareo.expedienteId && c.id === tareo.cuadrillaId);
    return obra && cuadrilla && tareo.estado === "enviado" ? [{ tareo, obra, cuadrilla }] : [];
  }).sort((a, b) => a.tareo.fecha.localeCompare(b.tareo.fecha));
  const mostrarReportes = tipo !== "tareos" && reportes.length > 0;
  const mostrarTareos = tipo !== "reportes" && tareos.length > 0;

  return (
    <div className="min-w-0 space-y-5">
      <CabeceraPantalla titulo="Por validar" detalle="Los envíos más antiguos aparecen primero."
        accion={expedientes.length > 1 && (
          <Select value={expediente} onValueChange={setExpediente}>
            <SelectTrigger aria-label="Filtrar por expediente" className="tap w-full sm:w-64"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos los expedientes</SelectItem>
              {expedientes.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.adjudicacion.oc}</SelectItem>)}
            </SelectContent>
          </Select>
        )} />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de envío">
        {[
          { id: "todos", nombre: "Todos", cantidad: reportes.length + tareos.length },
          { id: "reportes", nombre: "Reportes", cantidad: reportes.length },
          { id: "tareos", nombre: "Tareos", cantidad: tareos.length },
        ].map(({ id, nombre, cantidad }) => (
          <Button key={id} size="sm" className="tap" variant={tipo === id ? "default" : "outline"} aria-pressed={tipo === id} onClick={() => setTipo(id)}>
            {nombre} <span className="tnum">{cantidad}</span>
          </Button>
        ))}
      </div>
      {!mostrarReportes && !mostrarTareos && <Vacio>No hay envíos pendientes para esta selección.</Vacio>}
      {mostrarReportes && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 font-semibold"><ClipboardList className="size-4" aria-hidden="true" />Reportes diarios</h2>
          {reportes.map((r) => {
            const obra = obras.get(r.expedienteId)!;
            const desde = r.telemetria?.enviadoEn?.slice(0, 10) ?? r.fecha;
            const dias = Math.floor((Date.parse(hoy) - Date.parse(desde)) / 86400000);
            return (
              <Tarjeta key={r.id} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold">Reporte N.º {r.numero} · {r.frente === "civil" ? "Civil y montaje" : "Electromecánico"}</h3>
                    <p className="text-sm text-muted-foreground tnum">{fmtFecha(r.fecha)} · {obra.codigo} · {obra.adjudicacion.oc}</p>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    {dias > 0 && <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Clock3 aria-hidden="true" className="size-3.5" />Hace {dias} {dias === 1 ? "día" : "días"}</span>}
                    <EstadoChip estado={r.estado} />
                  </div>
                </div>
                <MetricasReporte reporte={r} />
                {r.paralizaciones.length > 0 && <AlertaTexto>
                  Paralización de labores · {r.paralizaciones.map((p) => `${p.inicio}–${p.fin} (${fmtNum(p.horas, 1)} h, ${p.motivo.replaceAll("_", " ")})`).join(" · ")}
                </AlertaTexto>}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <Button size="sm" variant="outline" className="tap" asChild><a href={`#/reporte/${r.id}`}><FileSearch aria-hidden="true" />Ver detalle</a></Button>
                  <DecisionReporte reporte={r} obra={obra} alResolver={() => setPendientes((previo) => previo && ({
                    ...previo, reportes: previo.reportes.filter((otro) => otro.id !== r.id),
                  }))} />
                </div>
              </Tarjeta>
            );
          })}
        </section>
      )}
      {mostrarTareos && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 font-semibold"><Clock3 aria-hidden="true" className="size-4" />Tareos</h2>
          {tareos.map(({ tareo, obra, cuadrilla }) => <TareoPendiente key={tareo.id} tareo={tareo} obra={obra} cuadrilla={cuadrilla} />)}
        </section>
      )}
    </div>
  );
}
