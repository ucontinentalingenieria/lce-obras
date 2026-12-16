"use client";

import { esCampo } from "@/lib/pwa/entorno";

import { useEffect, useId, useState } from "react";
import { ArrowDownToLine, CircleCheck, Cloud, CloudOff, Clock3, GitCompare, Merge, RefreshCw, Save, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { useConfirmar } from "./Confirmacion";
import * as repo from "@/lib/pwa/repository";
import { puedeEditarReporte } from "@/lib/pwa/domain/revision";
import { descargar, fmtFecha, fmtFechaHora, fmtPct } from "@/lib/pwa/format";
import { AlertaTexto, CabeceraPantalla, Cifra, Tarjeta, FilaDato } from "./bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Conflicto, OutboxOp, ReporteDiario } from "@/lib/pwa/types";

const frente = (r: ReporteDiario) => r.frente === "civil" ? "Civil y montaje" : "Electromecánico";
const titulo = (r: ReporteDiario) => `Reporte N.º ${r.numero} · ${frente(r)} · ${fmtFecha(r.fecha)}`;

export default function OutboxPantalla() {
  const { enLinea, estadoNube, simOffline, setSimOffline, pendientes, sesion, bump, expedientes, version, ejecutarSync } = useApp();
  const confirmar = useConfirmar();
  const campo = sesion.rol === "jefe_obra" || sesion.rol === "supervisor_frente";
  const [ops, setOps] = useState<OutboxOp[]>([]);
  const [conflictos, setConflictos] = useState<Conflicto[]>([]);
  const [ultimaSync, setUltimaSync] = useState<string | null>(null);
  const [reportes, setReportes] = useState<ReporteDiario[]>([]);
  const [seleccion, setSeleccion] = useState("");
  const [ocupada, setOcupada] = useState(false);
  const [carga, setCarga] = useState<"espera" | "lista" | "error">("espera");

  useEffect(() => {
    let vigente = true;
    Promise.all([
      repo.getOutbox(), repo.getUltimaSync(), repo.getConflictos(), campo ? repo.getReportes() : [],
    ]).then(([cola, ultima, casos, registros]) => {
      if (!vigente) return;
      setOps(cola);
      setUltimaSync(ultima);
      setConflictos(casos);
      setReportes(registros);
      setCarga("lista");
    }).catch(() => { if (vigente) setCarga("error"); });
    return () => { vigente = false; };
  }, [campo, pendientes, version]);

  const propios = reportes.filter((r) => {
    const obra = expedientes.find((e) => e.id === r.expedienteId);
    return obra && r.estado === "borrador" && !r.revisionJefe && (r.autorId ?? r.creadoPor) === sesion.id &&
      puedeEditarReporte(sesion, obra, r);
  });
  const disponibles = propios.filter((r) => r.syncEstado !== "pending" && r.syncEstado !== "conflict");
  const elegido = disponibles.find((r) => r.id === seleccion);
  const visibles = conflictos.flatMap((c) => {
    const actual = propios.find((r) => r.id === c.entidadId && r.syncEstado === "conflict");
    return c.revisionNube === undefined && c.entidad === "reportes" && actual ? [{ c, actual }] : [];
  });
  const versiones = conflictos.filter(c => c.revisionNube !== undefined && c.autor === sesion.id);
  const conciliar = async (c: Conflicto, conservar: boolean) => {
    if (ocupada || !await confirmar({
      titulo: conservar ? "¿Enviar la versión de este equipo?" : "¿Usar la versión de Supabase?",
      mensaje: conservar ? "El registro local reemplazará la versión compartida si sigue vigente." :
        "Se descartará este envío local. Antes puedes descargar una copia de ambas versiones.",
      accion: conservar ? "Enviar mi versión" : "Usar versión compartida", destructiva: true,
    })) return;
    setOcupada(true);
    try {
      await repo.resolverEnNube(c, conservar, sesion.id);
      bump();
      await ejecutarSync();
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo resolver la diferencia."); }
    finally { setOcupada(false); }
  };

  const simular = async () => {
    if (!elegido || !enLinea || ocupada) return;
    if (!await confirmar({
      titulo: "¿Simular un conflicto de versiones?",
      mensaje: `${titulo(elegido)}. Se generará una segunda versión de prueba para que elijas qué avance conservar.`,
      accion: "Simular conflicto",
    })) return;
    setOcupada(true);
    try {
      await repo.simularConflicto(elegido.id, sesion);
      setSeleccion("");
      toast.info("Al sincronizar se mostrarán las dos versiones del borrador.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo simular el conflicto.");
    } finally {
      setOcupada(false);
      bump();
    }
  };

  const sincronizar = async () => {
    setOcupada(true);
    try { await ejecutarSync(); } finally { setOcupada(false); }
  };

  const proximo = ops.map((o) => o.siguienteIntento).filter((s): s is string => !!s).sort()[0];
  return (
    <div className="space-y-5">
      <CabeceraPantalla titulo="Sincronización" detalle="Los envíos incluyen las fotos y firmas del reporte. Los borradores automáticos se conservan en este equipo." />
      {carga === "espera" ? <p role="status">Consultando operaciones…</p> : carga === "error" ? (
        <AlertaTexto>No se pudo consultar el estado. <Button variant="outline" onClick={bump}>Reintentar</Button></AlertaTexto>
      ) : <>
        <div className="grid gap-3 md:grid-cols-3">
          <Cifra etiqueta="Supabase" valor={!enLinea ? "Sin conexión" : estadoNube === "conectada" ? "Conectado" : estadoNube === "consultando" ? "Consultando…" : "Solo local"} tono={enLinea && estadoNube === "conectada" ? "teal" : "ámbar"} icono={enLinea && estadoNube === "conectada" ? Cloud : CloudOff} />
          <Cifra etiqueta="Pendientes del equipo" valor={pendientes} tono={pendientes ? "ámbar" : "teal"} icono={RefreshCw} />
          <Cifra etiqueta="Última sincronización" valor={ultimaSync ? fmtFechaHora(ultimaSync) : "Sin registros"} icono={Clock3} />
        </div>

        <Tarjeta className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1.5">
              <h2 className="flex items-center gap-2 font-semibold">
                {pendientes || visibles.length ? <Clock3 className="size-5" aria-hidden /> : <CircleCheck className="size-5 text-primary" aria-hidden />}
                {pendientes ? "Envíos pendientes" : visibles.length ? "Revisión necesaria" : "Sin envíos pendientes"}
              </h2>
              <p className="text-sm text-muted-foreground">
                {pendientes ? enLinea ? "Cada perfil envía únicamente sus propias operaciones." : "El envío se reanudará cuando recuperes la conexión."
                  : visibles.length ? "Compara las versiones antes de continuar." : "Puedes consultar los últimos cambios de tu equipo de obra."}
              </p>
              {pendientes > ops.length && <p className="text-sm text-muted-foreground">Actividad de tu cuenta por enviar · {pendientes - ops.length}</p>}
              {proximo && <p className="text-sm text-muted-foreground">Próximo reintento · {fmtFechaHora(proximo)}</p>}
            </div>
            <Button onClick={sincronizar} disabled={ocupada || !enLinea}>
              <RefreshCw aria-hidden />Sincronizar ahora
            </Button>
          </div>
          {!esCampo() && campo && <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <div className="space-y-1">
              <Label htmlFor="sim-off">Simular sin conexión</Label>
              <p className="text-xs text-muted-foreground">Prueba el registro en campo sin acceso a la red.</p>
            </div>
            <Switch checked={simOffline} onCheckedChange={setSimOffline} id="sim-off" />
          </div>}
          {ops.length > 0 && <ul className="divide-y border-t">
            {ops.map((o, i) => {
              const propio = o.entidad === "reportes" && propios.find((r) => r.id === o.entidadId);
              return <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span>{o.autor === sesion.id ? propio ? titulo(propio) : o.entidad + " · " + o.entidadId : `Operación ${i + 1}`} · {fmtFechaHora(o.fechaEncolada)}</span>
                <span className="text-muted-foreground">{!o.autor ? "Pendiente de la versión local anterior" :
                  o.autor !== sesion.id ? "Requiere el perfil que registró el cambio" : o.anterior ? "Espera otro envío" :
                  o.error === "conflicto" ? "Revisa las dos versiones" : o.error ?? "En espera"}</span>
              </li>;
            })}
          </ul>}
        </Tarjeta>

        {versiones.map(c => <Tarjeta key={c.id} className="space-y-3">
          <h2 className="font-semibold">Dos versiones de {c.entidad} · {c.entidadId}</h2>
          <p className="text-sm text-muted-foreground">Otro equipo guardó cambios. Compara los datos antes de elegir la versión que se compartirá.</p>
          <div className="grid gap-3 md:grid-cols-2">{[["Este equipo", c.local],["Supabase", c.servidor]].map(([origen, registro]) =>
            <details key={String(origen)} className="min-w-0 rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">{String(origen)}</summary>
              <pre className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(registro ?? "Registro eliminado",null,2)}</pre>
            </details>)}</div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => descargar("versiones.json",JSON.stringify(c,null,2),"application/json")}>Descargar ambas</Button>
            <Button variant="outline" disabled={ocupada || !enLinea} onClick={() => conciliar(c, false)}>Usar versión de Supabase</Button>
            <Button disabled={ocupada || !enLinea} onClick={() => conciliar(c, true)}>Enviar mi versión</Button>
          </div>
        </Tarjeta>)}
        {campo && visibles.length > 0 && (
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <TriangleAlert aria-hidden className="size-5 text-destructive" />Conflictos por resolver · {visibles.length}
            </h2>
            {visibles.map(({ c, actual }) => <ConflictoCard key={c.id} c={c} local={actual} />)}
          </section>
        )}
        {!esCampo() && campo && (
          <Tarjeta className="space-y-3">
            <h2 className="font-semibold">Prueba de conflicto de versiones</h2>
            {!disponibles.length ? (
              <p className="text-sm text-muted-foreground">
                Necesitas un borrador propio sin envíos o revisiones pendientes. <a href="#/reportes" className="font-semibold underline">Abrir reportes</a>
              </p>
            ) : (
              <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="sim-reporte">Borrador de campo</Label>
                  <Select value={elegido?.id ?? ""} onValueChange={setSeleccion} disabled={ocupada}>
                    <SelectTrigger className="tap w-full" id="sim-reporte"><SelectValue placeholder="Selecciona uno de tus borradores" /></SelectTrigger>
                    <SelectContent>{disponibles.map((r) => (
                      <SelectItem key={r.id} value={r.id}>{expedientes.find((e) => e.id === r.expedienteId)?.codigo} · {titulo(r)}</SelectItem>
                    ))}</SelectContent>
                  </Select>
                </div>
                <Button variant="outline" className="tap" onClick={simular} disabled={!elegido || ocupada || !enLinea}>
                  <GitCompare aria-hidden />Simular conflicto
                </Button>
              </div>
            )}
            {!enLinea && <p className="text-sm text-muted-foreground">Recupera la conexión para iniciar la simulación.</p>}
          </Tarjeta>
        )}
      </>}
    </div>
  );
}

function ConflictoCard({ c, local }: { c: Conflicto; local: ReporteDiario }) {
  const { sesion, bump } = useApp();
  const confirmar = useConfirmar();
  const id = useId();
  const servidor = c.servidor as ReporteDiario;
  const [valor, setValor] = useState(String(Number((local.avanceDia * 100).toFixed(4))));
  const [guardando, setGuardando] = useState(false);
  const porcentaje = /^\d+(?:[.,]\d+)?$/.test(valor.trim()) ? Number(valor.replace(",", ".")) : NaN;
  const valido = Number.isFinite(porcentaje) && porcentaje >= 0 && porcentaje <= 100;
  const resolver = async (modo: "mia" | "otra" | "combinado") => {
    if (guardando || (modo === "combinado" && !valido)) return;
    const avanceDia = modo === "mia" ? local.avanceDia : modo === "otra" ? servidor.avanceDia : porcentaje / 100;
    if (!await confirmar({
      titulo: "¿Resolver el conflicto?",
      mensaje: `${titulo(local)}. El borrador conservará un avance diario de ${fmtPct(avanceDia, 4)}. Se mantendrán los demás campos locales.`,
      accion: "Confirmar avance",
    })) return;
    setGuardando(true);
    try {
      await repo.resolverConflicto(c, modo, { avanceDia }, sesion);
      toast.success("Conflicto resuelto. El reporte continúa como borrador.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo resolver el conflicto.");
    } finally {
      setGuardando(false);
      bump();
    }
  };

  return (
    <Tarjeta className="space-y-4">
      <h3 className="font-semibold">{titulo(local)}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {[local, servidor].map((r, i) => (
          <div className="space-y-2 rounded-xl border bg-muted/40 p-3" key={i}>
            <h4 className="text-sm font-semibold">{i ? "Servidor simulado" : "Versión local"}</h4>
            <FilaDato etiqueta="Avance del día">{fmtPct(r.avanceDia, 3)}</FilaDato>
            <FilaDato etiqueta="Versión">{r.versionLocal ?? 1}</FilaDato>
            <Button variant="outline" disabled={guardando} onClick={() => resolver(i ? "otra" : "mia")}>
              {i ? <ArrowDownToLine aria-hidden /> : <Save aria-hidden />}{i ? "Usar avance del servidor" : "Conservar avance local"}
            </Button>
          </div>
        ))}
      </div>
      <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="space-y-1.5">
          <Label htmlFor={id}>Avance diario combinado (%)</Label>
          <Input id={id} inputMode="decimal" className="tap tnum" value={valor} onChange={(e) => setValor(e.target.value)}
            aria-invalid={!valido} aria-describedby={id + "-ayuda"} disabled={guardando} />
        </div>
        <Button className="tap" disabled={!valido || guardando} onClick={() => resolver("combinado")}><Merge aria-hidden />Aplicar porcentaje</Button>
      </div>
      <p id={id + "-ayuda"} className={`text-sm ${valido ? "text-muted-foreground" : "text-destructive"}`}>Introduce un porcentaje entre 0 y 100. Por ejemplo, 2,5 equivale a 2,5 %.</p>
    </Tarjeta>
  );
}
