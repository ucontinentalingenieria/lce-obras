"use client";

import { useConfirmar } from "./Confirmacion";

/*
 * Libro de órdenes: instrucciones del cliente o gerencia con folio secuencial
 * (N.º = máximo + 1), impacto en plazo/costo y flujo registrada → respondida →
 * cerrada. El asistente IA redacta la RESPUESTA (tarea «orden»); la instrucción
 * se transcribe tal cual la dicta quien instruye.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { Bloque, CabeceraPantalla, Cifra, Tarjeta, Vacio } from "./bits";
import AsistenteIA from "./AsistenteIA";
import * as repo from "@/lib/pwa/repository";
import { rutaPermitida, esSoloLectura } from "@/lib/pwa/domain/permisos";
import { ahoraHHMM, fmtFecha, fmtFechaHora, uuid } from "@/lib/pwa/format";
import type { OrdenTrabajo, Usuario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CalendarClock, CircleCheck, Coins, Inbox, NotebookPen, Plus, Reply, Send } from "lucide-react";


const ESTADO_ORDEN = {
  registrada: { texto: "Sin responder", clase: "estado-pendiente", icono: Inbox },
  respondida: { texto: "Respondida", clase: "estado-enviado", icono: Reply },
  cerrada: { texto: "Cerrada", clase: "estado-validado", icono: CircleCheck },
};

function ChipEstadoOrden({ estado }: { estado: OrdenTrabajo["estado"] }) {
  const { texto, clase, icono: Icono } = ESTADO_ORDEN[estado];
  return <span className={"estado " + clase}><Icono className="size-3.5" aria-hidden="true" />{texto}</span>;
}

function Impacto({ orden }: { orden: OrdenTrabajo }) {
  return (
    <div className="flex flex-wrap gap-2">
      {orden.afectaPlazo && <span className="estado estado-pendiente"><CalendarClock className="size-3.5" aria-hidden="true" /> Afecta el plazo</span>}
      {orden.afectaCosto && <span className="estado estado-pendiente"><Coins className="size-3.5" aria-hidden="true" /> Afecta el costo</span>}
      {!orden.afectaPlazo && !orden.afectaCosto && <span className="text-xs text-muted-foreground">Sin impacto declarado</span>}
    </div>
  );
}

export default function PantallaOrdenes() {
  const confirmar = useConfirmar();
  const { sesion, hoy, bump, expedientes, expedienteActual } = useApp();

  const expId = expedienteActual?.id ?? expedientes[0]?.id ?? "";
  const [ordenes, setOrdenes] = useState<OrdenTrabajo[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);

  const [filtro, setFiltro] = useState("todas");
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState(false);
  const [intento, setIntento] = useState(0);
  const [error, setError] = useState("");
  const ocupado = useRef(false);
  useEffect(() => {
    let activo = true;
    Promise.all([repo.getOrdenes(), repo.getUsuarios()]).then(([os, us]) => {
      if (!activo) return;
      setOrdenes(os);
      setUsuarios(us);
      setErrorCarga(false);
    }).catch(() => { if (activo) setErrorCarga(true); })
      .finally(() => { if (activo) setCargando(false); });
    return () => { activo = false; };
  }, [intento]);

  const nombreUsuario = (id: string | undefined) => usuarios.find((u) => u.id === id)?.nombre ?? id ?? "—";

  const puedeRegistrar = rutaPermitida(sesion.rol, "ordenes") && !esSoloLectura(sesion.rol);
  const puedeResponder = puedeRegistrar && ["lider_proyecto", "jefe_obra"].includes(sesion.rol);

  const delExpediente = useMemo(
    () => ordenes.filter((o) => o.expedienteId === expId).sort((a, b) => b.numero - a.numero),
    [ordenes, expId]
  );
  const visibles = delExpediente.filter((orden) => filtro === "todas" || orden.estado === filtro);
  const siguienteNumero = delExpediente.reduce((m, o) => Math.max(m, o.numero), 0) + 1;
  const sinResponder = delExpediente.filter((o) => o.estado === "registrada").length;
  const cerradas = delExpediente.filter((o) => o.estado === "cerrada").length;

  const exp = expedientes.find((e) => e.id === expId);

  /* ---------- dialogo: registrar orden ---------- */
  const [dlgNueva, setDlgNueva] = useState(false);
  const [nFecha, setNFecha] = useState(hoy);
  const [nHora, setNHora] = useState(ahoraHHMM());
  const [nInstruye, setNInstruye] = useState("");
  const [nInstruccion, setNInstruccion] = useState("");
  const [nAfectaPlazo, setNAfectaPlazo] = useState(false);
  const [nAfectaCosto, setNAfectaCosto] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const abrirNueva = () => {
    setError("");
    setNFecha(hoy);
    setNHora(ahoraHHMM());
    setNInstruye("");
    setNInstruccion("");
    setNAfectaPlazo(false);
    setNAfectaCosto(false);
    setDlgNueva(true);
  };

  async function guardar(orden: OrdenTrabajo, detalle: string, previa?: OrdenTrabajo) {
    if (ocupado.current || !puedeRegistrar || !exp || orden.expedienteId !== exp.id) return;
    ocupado.current = true;
    setGuardando(true);
    setError("");
    try {
      const actuales = await repo.getOrdenes();
      if (previa) {
        const vigente = actuales.find((o) => o.id === previa.id && o.expedienteId === exp.id);
        if (!puedeResponder || !vigente || vigente.estado !== previa.estado || vigente.versionLocal !== previa.versionLocal) {
          setOrdenes(actuales);
          throw new Error("Esta orden cambió. Revisa el estado actual antes de continuar.");
        }
      } else if (actuales.some((o) => o.expedienteId === exp.id && o.numero === orden.numero)) {
        setOrdenes(actuales);
        throw new Error("Ya se asignó este folio. Revisa el nuevo número y vuelve a guardar.");
      }
      const guardada = await repo.guardarOrden(orden, sesion, detalle);
      setOrdenes([guardada, ...actuales.filter((o) => o.id !== guardada.id)]);
      bump();
      setFiltro("todas");
      setDlgNueva(false);
      setDlgResp(false);
      toast.success(detalle);
    } catch (e) {
      const mensaje = e instanceof Error ? e.message : "No se pudo guardar la orden.";
      if (orden.estado === "cerrada") toast.error(mensaje);
      else setError(mensaje);
    } finally {
      ocupado.current = false;
      setGuardando(false);
    }
  }

  function registrar() {
    if (!nFecha || nFecha > hoy) return setError("Indica una fecha hasta el " + fmtFecha(hoy) + ".");
    if (!nInstruye.trim()) return setError("Indica quién emitió la orden.");
    if (!nInstruccion.trim()) return setError("Transcribe la instrucción recibida.");
    void guardar({
      id: uuid(), expedienteId: expId, numero: siguienteNumero, fecha: nFecha, hora: nHora || undefined,
      instruye: nInstruye.trim(), instruccion: nInstruccion.trim(), afectaPlazo: nAfectaPlazo,
      afectaCosto: nAfectaCosto, estado: "registrada", registradaPorId: sesion.id,
    }, "Orden N.º " + siguienteNumero + " registrada por indicación de " + nInstruye.trim());
  }

  /* ---------- dialogo: responder orden ---------- */
  const [ordenResp, setOrdenResp] = useState<OrdenTrabajo | null>(null);
  const [respuesta, setRespuesta] = useState("");
  const [dlgResp, setDlgResp] = useState(false);

  const abrirRespuesta = (o: OrdenTrabajo) => {
    setError("");
    setOrdenResp(o);
    setRespuesta("");
    setDlgResp(true);
  };

  function responder() {
    if (!ordenResp || ordenResp.estado !== "registrada") return;
    if (!respuesta.trim()) return setError("Escribe la respuesta del contratista.");
    void guardar({ ...ordenResp, respuesta: respuesta.trim(), estado: "respondida" },
      "Respuesta registrada en la orden N.º " + ordenResp.numero, ordenResp);
  }

  async function cerrarOrden(o: OrdenTrabajo) {
    if (o.estado !== "respondida" || !puedeResponder) return;
    const acepta = await confirmar({
      titulo: "Cerrar orden N.º " + o.numero,
      mensaje: "La respuesta quedará registrada y ya no se podrá modificar esta orden.",
      accion: "Cerrar orden",
    });
    if (acepta) await guardar({ ...o, estado: "cerrada" }, "Orden N.º " + o.numero + " cerrada", o);
  }

  const cabecera = <CabeceraPantalla titulo="Libro de órdenes"
    detalle="Registra las instrucciones del cliente o de gerencia y revisa las respuestas del contratista."
    accion={puedeRegistrar && exp && !cargando && !errorCarga &&
      <Button onClick={abrirNueva} disabled={guardando}><Plus aria-hidden="true" /> Registrar orden</Button>}
  />;
  if (!exp) return <div className="space-y-5">{cabecera}<Vacio>No tienes expedientes asignados.</Vacio></div>;
  if (cargando) return <p role="status">Cargando órdenes…</p>;
  if (errorCarga) return <Vacio>No se pudieron cargar las órdenes. <Button variant="outline" onClick={() => setIntento(intento + 1)}>Reintentar</Button></Vacio>;

  return (
    <div className="space-y-5">
      {cabecera}
      <Tarjeta className="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,30%)]">
        <div className="campo-form">
          <Label htmlFor="or-exp">Expediente de obra</Label>
          <Select value={expId} onValueChange={(id) => { window.location.hash = "#/ordenes/" + id; }}>
            <SelectTrigger id="or-exp" className="w-full min-w-0"><SelectValue placeholder="Selecciona un expediente" /></SelectTrigger>
            <SelectContent>
              {expedientes.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="campo-form">
          <Label htmlFor="or-estado">Estado</Label>
          <Select value={filtro} onValueChange={setFiltro}>
            <SelectTrigger id="or-estado" className="w-full min-w-0"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todos los estados</SelectItem>
              <SelectItem value="registrada">Sin responder</SelectItem>
              <SelectItem value="respondida">Respondida</SelectItem>
              <SelectItem value="cerrada">Cerrada</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Tarjeta>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Cifra etiqueta="Órdenes del expediente" valor={delExpediente.length} sub={`Próximo folio N.º ${siguienteNumero}`} tono="lavanda" icono={NotebookPen} />
        <Cifra etiqueta="Sin responder" valor={sinResponder} sub="Registradas a la espera de respuesta" tono="ámbar" icono={Inbox} />
        <Cifra etiqueta="Cerradas" valor={cerradas} sub="Con respuesta y cierre del folio" tono="teal" icono={CircleCheck} />
      </div>

      <Bloque titulo={"Órdenes de " + exp.codigo} desc={visibles.length + " de " + delExpediente.length + " órdenes"}>
        {visibles.length === 0 ? (
          <Vacio>{delExpediente.length ? "No hay órdenes con este estado." : "Este expediente aún no tiene órdenes."}</Vacio>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {visibles.map((o) => (
              <Tarjeta key={o.id} className="space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm">
                      N.º {o.numero} · {fmtFecha(o.fecha)}
                      {o.hora ? ` · ${o.hora}` : ""}
                    </div>
                    <div className="text-xs text-muted-foreground">Emitida por {o.instruye}</div>
                  </div>
                  <ChipEstadoOrden estado={o.estado} />
                </div>

                <p className="text-sm whitespace-pre-wrap">{o.instruccion}</p>

                <Impacto orden={o} />

                {o.respuesta && (
                  <div className="rounded-xl bg-muted px-3 py-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">Respuesta del contratista</div>
                    <p className="text-sm mt-1 whitespace-pre-wrap">{o.respuesta}</p>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 flex-wrap pt-3 border-t border-border">
                  <span className="text-[11px] text-muted-foreground tnum">
                    Registrada por {nombreUsuario(o.registradaPorId)} {o.actualizadoEn ? `· ${fmtFechaHora(o.actualizadoEn)}` : ""}
                  </span>
                  {puedeResponder && (
                    <div className="flex gap-1.5">
                      {o.estado === "registrada" && (
                        <Button size="sm" variant="outline" className="tap" onClick={() => abrirRespuesta(o)} disabled={guardando}>
                          <Reply aria-hidden="true" /> Responder
                        </Button>
                      )}
                      {o.estado === "respondida" && (
                        <Button size="sm" variant="success" className="tap" onClick={() => void cerrarOrden(o)} disabled={guardando}>
                          <CircleCheck aria-hidden="true" /> Cerrar orden
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </Tarjeta>
            ))}
          </div>
        )}
      </Bloque>

      {/* diálogo: registrar orden */}
      <Dialog open={dlgNueva} onOpenChange={(abierto) => !guardando && setDlgNueva(abierto)}>
        <DialogContent className="sm:max-w-xl" showCloseButton={!guardando}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><NotebookPen className="size-5 text-primary" aria-hidden="true" /> Registrar orden N.º {siguienteNumero}</DialogTitle>
            <DialogDescription>{exp.codigo} · Transcribe la instrucción tal como fue recibida.</DialogDescription>
          </DialogHeader>
          <form className="grid min-w-0 gap-4" aria-busy={guardando} onSubmit={(evento) => { evento.preventDefault(); registrar(); }}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="campo-form">
                <Label htmlFor="or-fecha">Fecha de emisión</Label>
                <Input id="or-fecha" type="date" required max={hoy} value={nFecha} onChange={(e) => setNFecha(e.target.value)} />
              </div>
              <div className="campo-form">
                <Label htmlFor="or-hora">Hora (opcional)</Label>
                <Input id="or-hora" type="time" value={nHora} onChange={(e) => setNHora(e.target.value)} />
              </div>
            </div>
            <div className="campo-form">
              <Label htmlFor="or-instruye">Persona o área que emite la orden</Label>
              <Input id="or-instruye" required placeholder="Ej. Supervisión del cliente" value={nInstruye} onChange={(e) => setNInstruye(e.target.value)} />
            </div>
            <div className="campo-form">
              <Label htmlFor="or-instruccion">Instrucción recibida</Label>
              <Textarea id="or-instruccion" required className="min-h-24" placeholder="Transcribe la indicación original." value={nInstruccion} onChange={(e) => setNInstruccion(e.target.value)} />
            </div>
            <fieldset className="min-w-0">
              <legend className="mb-2 text-sm font-medium">Impacto previsto (opcional)</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Label htmlFor="or-plazo" className="cursor-pointer rounded-lg border p-3 has-[[data-state=checked]]:border-primary">
                  <Checkbox id="or-plazo" checked={nAfectaPlazo} onCheckedChange={(v) => setNAfectaPlazo(v === true)} />
                  Afecta el plazo
                </Label>
                <Label htmlFor="or-costo" className="cursor-pointer rounded-lg border p-3 has-[[data-state=checked]]:border-primary">
                  <Checkbox id="or-costo" checked={nAfectaCosto} onCheckedChange={(v) => setNAfectaCosto(v === true)} />
                  Afecta el costo
                </Label>
              </div>
            </fieldset>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDlgNueva(false)} disabled={guardando}>Cancelar</Button>
              <Button type="submit" disabled={guardando}><NotebookPen aria-hidden="true" />{guardando ? "Guardando…" : "Registrar orden"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* diálogo: responder orden (aquí actúa el asistente IA) */}
      <Dialog open={dlgResp} onOpenChange={(abierto) => !guardando && setDlgResp(abierto)}>
        <DialogContent className="sm:max-w-xl" showCloseButton={!guardando}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Reply className="size-5 text-primary" aria-hidden="true" /> Responder orden N.º {ordenResp?.numero}</DialogTitle>
            <DialogDescription>{exp.codigo} · Revisa la instrucción antes de registrar la respuesta.</DialogDescription>
          </DialogHeader>
          <form className="grid min-w-0 gap-4" aria-busy={guardando} onSubmit={(evento) => { evento.preventDefault(); responder(); }}>
            {ordenResp && (
              <div className="rounded-xl border border-border/80 px-3 py-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">Instrucción</div>
                <p className="text-sm mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{ordenResp.instruccion}</p>
                <div className="mt-2"><Impacto orden={ordenResp} /></div>
              </div>
            )}
            <div className="campo-form">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <Label htmlFor="or-resp">Respuesta del contratista</Label>
                {ordenResp && (
                  <AsistenteIA
                    tarea="orden"
                    titulo="Respuesta a la orden"
                    contexto={{
                      instruccion: ordenResp.instruccion,
                      instruye: ordenResp.instruye,
                      afectaPlazo: ordenResp.afectaPlazo,
                      afectaCosto: ordenResp.afectaCosto,
                      expediente: exp?.codigo ?? "",
                    }}
                    onAplicar={setRespuesta}
                  />
                )}
              </div>
              <Textarea id="or-resp" required className="min-h-28" placeholder="Indica acciones, plazo e impacto previsto." value={respuesta} onChange={(e) => setRespuesta(e.target.value)} />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDlgResp(false)} disabled={guardando}>Cancelar</Button>
              <Button type="submit" disabled={guardando}><Send aria-hidden="true" />{guardando ? "Guardando…" : "Registrar respuesta"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
