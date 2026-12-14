"use client";

/*
 * Libro de órdenes: instrucciones del cliente o gerencia con folio secuencial
 * (N.º = máximo + 1), impacto en plazo/costo y flujo registrada → respondida →
 * cerrada. El asistente IA redacta la RESPUESTA (tarea «orden»); la instrucción
 * se transcribe tal cual la dicta quien instruye.
 */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { Bloque, Cifra, Tarjeta, Vacio } from "./bits";
import AsistenteIA, { type TareaIA } from "./AsistenteIA";
import * as repo from "@/lib/pwa/repository";
import { esSoloLectura } from "@/lib/pwa/domain/permisos";
import { ahoraHHMM, fmtFecha, fmtFechaHora, uuid } from "@/lib/pwa/format";
import type { OrdenTrabajo, Usuario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Inbox, NotebookPen, ScanSearch } from "lucide-react";

/* El backend /api/ia reconoce «orden»; el cliente lo tipa como tarea del asistente. */
type TareaGestion = TareaIA | "orden";
const tareaIA = (t: TareaGestion): TareaIA => t as TareaIA;

const ESTADO_ORDEN: Record<OrdenTrabajo["estado"], { simbolo: string; texto: string; dot: string }> = {
  registrada: { simbolo: "↻", texto: "Registrada", dot: "#ffa64d" },
  respondida: { simbolo: "◐", texto: "Respondida", dot: "#3b82f6" },
  cerrada: { simbolo: "●", texto: "Cerrada", dot: "#16ca2e" },
};

function ChipEstadoOrden({ estado }: { estado: OrdenTrabajo["estado"] }) {
  const m = ESTADO_ORDEN[estado];
  return (
    <span className="estado" role="status" style={{ "--dot": m.dot } as CSSProperties}>
      <span aria-hidden="true">{m.simbolo}</span> {m.texto}
    </span>
  );
}

function ChipImpacto({ texto, dot }: { texto: string; dot: string }) {
  return (
    <span className="estado" role="status" style={{ "--dot": dot } as CSSProperties}>
      <span aria-hidden="true">●</span> {texto}
    </span>
  );
}

export default function PantallaOrdenes() {
  const { sesion, hoy, bump, expedientes, expedienteActual } = useApp();

  const [expId, setExpId] = useState(() => expedienteActual?.id ?? expedientes[0]?.id ?? "");
  const [ordenes, setOrdenes] = useState<OrdenTrabajo[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);

  useEffect(() => {
    (async () => {
      const [os, us] = await Promise.all([repo.getOrdenes(), repo.getUsuarios()]);
      setOrdenes(os);
      setUsuarios(us);
    })();
  }, []);

  const nombreUsuario = (id: string | undefined) => usuarios.find((u) => u.id === id)?.nombre ?? id ?? "—";

  const puedeRegistrar = !esSoloLectura(sesion.rol);
  const puedeResponder = ["lider_proyecto", "administrador", "jefe_obra"].includes(sesion.rol);

  const delExpediente = useMemo(
    () => ordenes.filter((o) => o.expedienteId === expId).sort((a, b) => b.numero - a.numero),
    [ordenes, expId]
  );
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
    setNFecha(hoy);
    setNHora(ahoraHHMM());
    setNInstruye("");
    setNInstruccion("");
    setNAfectaPlazo(false);
    setNAfectaCosto(false);
    setDlgNueva(true);
  };

  const registrar = async () => {
    if (!expId) {
      toast.error("Selecciona un expediente");
      return;
    }
    if (!nInstruye.trim()) {
      toast.error("Indica quién instruye la orden");
      return;
    }
    if (!nInstruccion.trim()) {
      toast.error("Escribe la instrucción de la orden");
      return;
    }
    setGuardando(true);
    try {
      const orden: OrdenTrabajo = {
        id: uuid(),
        expedienteId: expId,
        numero: siguienteNumero,
        fecha: nFecha || hoy,
        hora: nHora || undefined,
        instruye: nInstruye.trim(),
        instruccion: nInstruccion.trim(),
        afectaPlazo: nAfectaPlazo,
        afectaCosto: nAfectaCosto,
        estado: "registrada",
        registradaPorId: sesion.id,
      };
      await repo.guardarOrden(orden, sesion, `Orden N.º ${orden.numero} registrada — ${orden.instruye}`);
      setOrdenes(await repo.getOrdenes());
      bump();
      setDlgNueva(false);
      toast.success(`Orden N.º ${orden.numero} registrada (folio del libro)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo registrar la orden");
    } finally {
      setGuardando(false);
    }
  };

  /* ---------- dialogo: responder orden ---------- */
  const [ordenResp, setOrdenResp] = useState<OrdenTrabajo | null>(null);
  const [respuesta, setRespuesta] = useState("");
  const [dlgResp, setDlgResp] = useState(false);

  const abrirRespuesta = (o: OrdenTrabajo) => {
    setOrdenResp(o);
    setRespuesta("");
    setDlgResp(true);
  };

  const responder = async () => {
    if (!ordenResp) return;
    if (!respuesta.trim()) {
      toast.error("Redacta la respuesta antes de enviarla");
      return;
    }
    setGuardando(true);
    try {
      await repo.guardarOrden(
        { ...ordenResp, respuesta: respuesta.trim(), estado: "respondida" },
        sesion,
        `Orden N.º ${ordenResp.numero} respondida`
      );
      setOrdenes(await repo.getOrdenes());
      bump();
      setDlgResp(false);
      toast.success(`Respuesta registrada en la orden N.º ${ordenResp.numero}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo registrar la respuesta");
    } finally {
      setGuardando(false);
    }
  };

  const cerrarOrden = async (o: OrdenTrabajo) => {
    if (!window.confirm(`¿Cerrar la orden N.º ${o.numero}? El folio queda como cerrado con la respuesta registrada.`)) return;
    try {
      await repo.guardarOrden({ ...o, estado: "cerrada" }, sesion, `Orden N.º ${o.numero} cerrada`);
      setOrdenes(await repo.getOrdenes());
      bump();
      toast.success(`Orden N.º ${o.numero} cerrada`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cerrar la orden");
    }
  };

  if (!expedientes.length) {
    return (
      <div className="space-y-4">
        <Encabezado soloLectura={sesion.rol === "cliente"} />
        <Vacio>No hay expedientes registrados todavía.</Vacio>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Encabezado soloLectura={sesion.rol === "cliente"} />

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="or-exp" className="text-xs">Expediente</Label>
          <Select value={expId} onValueChange={setExpId}>
            <SelectTrigger id="or-exp" className="tap mt-1" aria-label="Expediente del libro de órdenes">
              <SelectValue placeholder="Selecciona expediente" />
            </SelectTrigger>
            <SelectContent>
              {expedientes.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.codigo} — {e.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {puedeRegistrar && (
          <div className="flex items-end justify-start sm:justify-end">
            <Button className="tap" onClick={abrirNueva}>
              Registrar orden
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Cifra etiqueta="Órdenes del expediente" valor={delExpediente.length} sub={`Próximo folio N.º ${siguienteNumero}`} tono="lavanda" icono={NotebookPen} />
        <Cifra etiqueta="Sin responder" valor={sinResponder} sub="Registradas a la espera de respuesta" tono="ámbar" icono={Inbox} />
        <Cifra etiqueta="Cerradas" valor={cerradas} sub="Con respuesta y cierre del folio" tono="teal" icono={ScanSearch} />
      </div>

      <Bloque titulo={`Libro de órdenes (${delExpediente.length})`} desc={`Folio secuencial del expediente ${exp?.codigo ?? ""}. El asistente IA solo redacta la respuesta del contratista.`}>
        {delExpediente.length === 0 ? (
          <Vacio>Sin órdenes registradas en este expediente.</Vacio>
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {delExpediente.map((o) => (
              <Tarjeta key={o.id} className="space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm">
                      N.º {o.numero} · {fmtFecha(o.fecha)}
                      {o.hora ? ` · ${o.hora}` : ""}
                    </div>
                    <div className="text-xs text-muted-foreground">Instruye: {o.instruye}</div>
                  </div>
                  <ChipEstadoOrden estado={o.estado} />
                </div>

                <p className="text-sm whitespace-pre-wrap">{o.instruccion}</p>

                <div className="flex flex-wrap gap-1.5">
                  {o.afectaPlazo && <ChipImpacto texto="Impacto: plazo" dot="#f26052" />}
                  {o.afectaCosto && <ChipImpacto texto="Impacto: costo" dot="#ffa64d" />}
                  {!o.afectaPlazo && !o.afectaCosto && <span className="text-xs text-muted-foreground">Sin impacto declarado</span>}
                </div>

                {o.respuesta && (
                  <div className="rounded-xl bg-lavender-wash px-3 py-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">Respuesta del contratista</div>
                    <p className="text-sm mt-1 whitespace-pre-wrap">{o.respuesta}</p>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-dashed border-border">
                  <span className="text-[11px] text-muted-foreground tnum">
                    Registrada por {nombreUsuario(o.registradaPorId)} {o.actualizadoEn ? `· ${fmtFechaHora(o.actualizadoEn)}` : ""}
                  </span>
                  {puedeResponder && (
                    <div className="flex gap-1.5">
                      {o.estado === "registrada" && (
                        <Button size="sm" variant="outline" className="tap" onClick={() => abrirRespuesta(o)}>
                          Responder
                        </Button>
                      )}
                      {o.estado === "respondida" && (
                        <Button size="sm" variant="success" className="tap" onClick={() => void cerrarOrden(o)}>
                          Cerrar orden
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
      <Dialog open={dlgNueva} onOpenChange={setDlgNueva}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Registrar orden N.º {siguienteNumero}</DialogTitle>
            <DialogDescription>Folio secuencial del expediente {exp?.codigo ?? ""}. Transcribe la instrucción tal como fue dictada.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="or-fecha" className="text-xs">Fecha</Label>
                <Input id="or-fecha" type="date" className="tap tnum mt-1" value={nFecha ?? ""} onChange={(e) => setNFecha(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="or-hora" className="text-xs">Hora</Label>
                <Input id="or-hora" type="time" className="tap tnum mt-1" value={nHora ?? ""} onChange={(e) => setNHora(e.target.value)} />
              </div>
            </div>
            <div>
              <Label htmlFor="or-instruye" className="text-xs">Instruye</Label>
              <Input id="or-instruye" className="tap mt-1" placeholder="Quién dicta la orden (p. ej. Supervisión del Cliente)" value={nInstruye ?? ""} onChange={(e) => setNInstruye(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="or-instruccion" className="text-xs">Instrucción</Label>
              <Textarea id="or-instruccion" className="min-h-24 mt-1" placeholder="Texto de la instrucción recibida en campo" value={nInstruccion ?? ""} onChange={(e) => setNInstruccion(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-6">
              <div className="flex items-center gap-2.5">
                <Checkbox id="or-plazo" checked={nAfectaPlazo} onCheckedChange={(v) => setNAfectaPlazo(v === true)} />
                <Label htmlFor="or-plazo" className="text-sm">Afecta plazo</Label>
              </div>
              <div className="flex items-center gap-2.5">
                <Checkbox id="or-costo" checked={nAfectaCosto} onCheckedChange={(v) => setNAfectaCosto(v === true)} />
                <Label htmlFor="or-costo" className="text-sm">Afecta costo</Label>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="tap" onClick={() => setDlgNueva(false)}>
              Cancelar
            </Button>
            <Button className="tap" onClick={registrar} disabled={guardando}>
              {guardando ? "Guardando…" : "Registrar orden"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* diálogo: responder orden (aquí actúa el asistente IA) */}
      <Dialog open={dlgResp} onOpenChange={setDlgResp}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Responder orden N.º {ordenResp?.numero}</DialogTitle>
            <DialogDescription>Redacta la respuesta formal del contratista; el asistente IA la prepara con el contexto del folio.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {ordenResp && (
              <div className="rounded-xl border border-border/80 px-3 py-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">Instrucción</div>
                <p className="text-sm mt-1 whitespace-pre-wrap">{ordenResp.instruccion}</p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {ordenResp.afectaPlazo && <ChipImpacto texto="Impacto: plazo" dot="#f26052" />}
                  {ordenResp.afectaCosto && <ChipImpacto texto="Impacto: costo" dot="#ffa64d" />}
                </div>
              </div>
            )}
            <div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <Label htmlFor="or-resp" className="text-xs">Respuesta del contratista</Label>
                {ordenResp && (
                  <AsistenteIA
                    tarea={tareaIA("orden")}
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
              <Textarea id="or-resp" className="min-h-28 mt-1" placeholder="Qué se hará, plazo estimado e impacto en costo/plazo" value={respuesta ?? ""} onChange={(e) => setRespuesta(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="tap" onClick={() => setDlgResp(false)}>
              Cancelar
            </Button>
            <Button className="tap" onClick={responder} disabled={guardando}>
              {guardando ? "Guardando…" : "Enviar respuesta"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Encabezado({ soloLectura }: { soloLectura: boolean }) {
  return (
    <div>
      <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--heading-ink)]">Libro de órdenes</h1>
      <p className="text-sm text-muted-foreground">
        {soloLectura
          ? "Consulta de las órdenes de trabajo del expediente y sus respuestas (solo lectura)."
          : "Instrucciones del cliente o gerencia con folio secuencial; registra, responde y cierra cada orden."}
      </p>
    </div>
  );
}
