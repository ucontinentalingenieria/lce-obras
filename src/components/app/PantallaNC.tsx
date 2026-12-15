"use client";

/*
 * No conformidades: observación → plan de acción → cierre con nota. Folio
 * secuencial (N.º = máximo + 1), gravedad (menor/mayor/crítica), responsable con
 * fecha de compromiso; las vencidas se resaltan. El asistente IA propone la
 * descripción de la NC (tarea «nc»). La asignación se limita a integrantes activos de la obra.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { AlertaTexto, Bloque, CabeceraPantalla, Cifra, Tarjeta, Vacio } from "./bits";
import AsistenteIA from "./AsistenteIA";
import { GraficoDonut } from "./charts";
import * as repo from "@/lib/pwa/repository";
import { fmtFecha, sumarDias, uuid } from "@/lib/pwa/format";
import { puedeVerExpediente, rutaPermitida } from "@/lib/pwa/domain/permisos";
import type { NoConformidad, Usuario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlarmClock, CircleCheck, ClipboardCheck, Pencil, Play, Plus, Save, TriangleAlert } from "lucide-react";


type Gravedad = NoConformidad["gravedad"];
type EstadoNC = NoConformidad["estado"];
type OrigenNC = NoConformidad["origen"];

const GRAVEDAD = {
  menor: { texto: "Menor", clase: "estado-borrador", dot: "#0d9488" },
  mayor: { texto: "Mayor", clase: "estado-pendiente", dot: "#d97706" },
  critica: { texto: "Crítica", clase: "estado-conflicto", dot: "#ce3848" },
};
const ESTADO_NC: Record<EstadoNC, { texto: string; clase: string }> = {
  abierta: { texto: "Abierta", clase: "estado-pendiente" },
  tratamiento: { texto: "En tratamiento", clase: "estado-enviado" },
  cerrada: { texto: "Cerrada", clase: "estado-validado" },
};

const ORIGEN: Record<OrigenNC, string> = {
  reporte: "Reporte diario",
  valorizacion: "Valorización",
  libre: "Observación libre",
};

export default function PantallaNC() {
  const { sesion, hoy, bump, expedientes, expedienteActual } = useApp();

  const expId = expedienteActual?.id ?? expedientes[0]?.id ?? "";
  const [ncs, setNcs] = useState<NoConformidad[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);

  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState(false);
  const [intento, setIntento] = useState(0);
  const [filtro, setFiltro] = useState("todas");
  const [error, setError] = useState("");
  const ocupado = useRef(false);
  useEffect(() => {
    let activo = true;
    Promise.all([repo.getNcs(), repo.getUsuarios()]).then(([ns, us]) => {
      if (!activo) return;
      setNcs(ns);
      setUsuarios(us);
      setErrorCarga(false);
    }).catch(() => { if (activo) setErrorCarga(true); })
      .finally(() => { if (activo) setCargando(false); });
    return () => { activo = false; };
  }, [intento]);

  const nombreUsuario = (id?: string) => usuarios.find((u) => u.id === id)?.nombre ?? (id ? "Cuenta histórica · " + id : "Sin asignar");
  const puedeAbrir = rutaPermitida(sesion.rol, "nc") && ["lider_proyecto", "jefe_obra"].includes(sesion.rol);

  const delExpediente = useMemo(
    () => ncs.filter((n) => n.expedienteId === expId).sort((a, b) => b.numero - a.numero),
    [ncs, expId]
  );
  const abiertas = delExpediente.filter((n) => n.estado !== "cerrada");
  const vencidas = abiertas.filter((n) => n.fechaCompromiso < hoy);
  const siguienteNumero = delExpediente.reduce((m, n) => Math.max(m, n.numero), 0) + 1;
  const exp = expedientes.find((e) => e.id === expId);

  const esVencida = (n: NoConformidad) => n.fechaCompromiso < hoy && n.estado !== "cerrada";

  /* El filtro solo afecta el listado, los indicadores corresponden a la obra. */
  const visibles = delExpediente.filter((n) => filtro === "todas" || n.estado === filtro || (filtro === "vencidas" && esVencida(n)));
  const responsables = usuarios.filter((u) => u.activo && exp && puedeVerExpediente(u, exp)
    && ["jefe_obra", "supervisor_frente", "lider_proyecto"].includes(u.rol));
  const [edicion, setEdicion] = useState<NoConformidad | null>(null);
  const [dlgNueva, setDlgNueva] = useState(false);
  const [nOrigen, setNOrigen] = useState<OrigenNC>("libre");
  const [nGravedad, setNGravedad] = useState<Gravedad>("menor");
  const [nDescripcion, setNDescripcion] = useState("");
  const [nPlan, setNPlan] = useState("");
  const [nResponsable, setNResponsable] = useState("");
  const [nCompromiso, setNCompromiso] = useState(sumarDias(hoy, 7));
  const [guardando, setGuardando] = useState(false);

  const [dlgCierre, setDlgCierre] = useState<NoConformidad | null>(null);
  const [cierreNota, setCierreNota] = useState("");

  function abrirFormulario(n?: NoConformidad) {
    setEdicion(n ?? null);
    setError("");
    setNOrigen(n?.origen ?? "libre");
    setNGravedad(n?.gravedad ?? "menor");
    setNDescripcion(n?.descripcion ?? "");
    setNPlan(n?.planAccion ?? "");
    setNResponsable(responsables.find((u) => u.id === n?.responsableId)?.id ?? "");
    setNCompromiso(n?.fechaCompromiso ?? sumarDias(hoy, 7));
    setDlgNueva(true);
  }

  async function guardar(n: NoConformidad, mensaje: string, previa?: NoConformidad) {
    if (ocupado.current || !puedeAbrir || !exp || n.expedienteId !== exp.id) return;
    ocupado.current = true;
    setGuardando(true);
    setError("");
    try {
      const actuales = await repo.getNcs();
      if (previa) {
        const vigente = actuales.find((v) => v.id === previa.id && v.expedienteId === exp.id);
        if (!vigente || vigente.estado === "cerrada" || vigente.estado !== previa.estado || vigente.versionLocal !== previa.versionLocal) {
          setNcs(actuales);
          throw new Error("Esta no conformidad cambió. Revisa el registro actual antes de continuar.");
        }
      } else if (actuales.some((v) => v.expedienteId === exp.id && v.numero === n.numero)) {
        setNcs(actuales);
        throw new Error("Ese número ya está en uso. Revisa el nuevo número y vuelve a guardar.");
      }
      const registrada = await repo.guardarNC(n, sesion, mensaje);
      setNcs([registrada, ...actuales.filter((v) => v.id !== registrada.id)]);
      setDlgCierre(null);
      setDlgNueva(false);
      setFiltro("todas");
      bump();
      toast.success(mensaje);
    } catch (e) {
      const texto = e instanceof Error ? e.message : "No se pudo guardar la no conformidad.";
      if (dlgNueva || dlgCierre) setError(texto);
      else toast.error(texto);
    } finally {
      ocupado.current = false;
      setGuardando(false);
    }
  }

  function guardarPlan() {
    if (!nDescripcion.trim()) return setError("Describe la no conformidad.");
    if (!nPlan.trim()) return setError("Indica las acciones correctivas y cómo se verificarán.");
    if (!responsables.some((u) => u.id === nResponsable)) return setError("Elige un responsable del equipo de obra.");
    if (!nCompromiso || nCompromiso < hoy) return setError("Elige un compromiso a partir del " + fmtFecha(hoy) + ".");
    const datos = { planAccion: nPlan.trim(), responsableId: nResponsable, fechaCompromiso: nCompromiso };
    const n: NoConformidad = edicion ? { ...edicion, ...datos } : {
      ...datos, id: uuid(), expedienteId: expId, numero: siguienteNumero, fecha: hoy, origen: nOrigen,
      descripcion: nDescripcion.trim(), gravedad: nGravedad, estado: "abierta", porId: sesion.id,
    };
    void guardar(n, "NC N.º " + n.numero + (edicion ? " · Plan actualizado" : " abierta") + " · Compromiso " + fmtFecha(nCompromiso), edicion ?? undefined);
  }

  function confirmarCierre() {
    if (!dlgCierre || dlgCierre.estado !== "tratamiento") return;
    if (!cierreNota.trim()) return setError("Describe la evidencia del tratamiento antes de cerrar.");
    void guardar({ ...dlgCierre, cierreNota: cierreNota.trim(), estado: "cerrada" }, "NC N.º " + dlgCierre.numero + " cerrada", dlgCierre);
  }

  /* ---------- donut por gravedad (NC abiertas) ---------- */
  const datosDonut = [
    { etiqueta: "Menor", valor: abiertas.filter((n) => n.gravedad === "menor").length, color: GRAVEDAD.menor.dot },
    { etiqueta: "Mayor", valor: abiertas.filter((n) => n.gravedad === "mayor").length, color: GRAVEDAD.mayor.dot },
    { etiqueta: "Crítica", valor: abiertas.filter((n) => n.gravedad === "critica").length, color: GRAVEDAD.critica.dot },
  ];

  const cabecera = <CabeceraPantalla titulo="No conformidades"
    detalle="Asigna responsables, revisa los plazos y registra la evidencia de cada corrección."
    accion={puedeAbrir && exp && !cargando && !errorCarga &&
      <Button onClick={() => abrirFormulario()} disabled={guardando}><Plus aria-hidden="true" /> Abrir NC</Button>}
  />;
  if (!exp) return <div className="space-y-5">{cabecera}<Vacio>No tienes expedientes asignados.</Vacio></div>;
  if (cargando) return <p role="status">Cargando no conformidades…</p>;
  if (errorCarga) return <Vacio>No se pudieron cargar las no conformidades. <Button variant="outline" onClick={() => setIntento(intento + 1)}>Reintentar</Button></Vacio>;

  return (
    <div className="space-y-5">
      {cabecera}
      <Tarjeta className="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,30%)]">
        <div className="campo-form">
          <Label htmlFor="nc-exp">Expediente de obra</Label>
          <Select value={expId} onValueChange={(id) => { window.location.hash = "#/nc/" + id; }}>
            <SelectTrigger id="nc-exp" className="w-full min-w-0"><SelectValue placeholder="Selecciona un expediente" /></SelectTrigger>
            <SelectContent>
              {expedientes.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="campo-form">
          <Label htmlFor="nc-estado">Estado</Label>
          <Select value={filtro} onValueChange={setFiltro}>
            <SelectTrigger id="nc-estado" className="w-full min-w-0"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todos los estados</SelectItem>
              <SelectItem value="abierta">Abiertas</SelectItem>
              <SelectItem value="tratamiento">En tratamiento</SelectItem>
              <SelectItem value="cerrada">Cerradas</SelectItem>
              <SelectItem value="vencidas">Vencidas</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Tarjeta>

      {/* KPIs + donut */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Cifra etiqueta="Sin cerrar" valor={abiertas.length} sub={`De ${delExpediente.length} registradas`} tono="violeta" icono={TriangleAlert} />
            <Cifra etiqueta="Vencidas" valor={vencidas.length} sub={`Compromiso anterior a ${fmtFecha(hoy)}`} tono="coral" icono={AlarmClock} />
          </div>
          {vencidas.length > 0 && (
            <AlertaTexto>
              <p>El plazo venció para {vencidas.length === 1 ? "la NC" : "las NC"} N.º {vencidas.map((n) => n.numero).join(", ")}. Actualiza el compromiso o registra el cierre.</p>
              <Button className="mt-2" size="sm" variant="outline" onClick={() => setFiltro(filtro === "vencidas" ? "todas" : "vencidas")}>
                <AlarmClock aria-hidden="true" /> {filtro === "vencidas" ? "Ver todas" : "Ver vencidas"}
              </Button>
            </AlertaTexto>
          )}
        </div>
        <Tarjeta>
          <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-[0.07em] mb-3">Casos sin cerrar por gravedad</div>
          {abiertas.length ? <GraficoDonut datos={datosDonut} centroTitulo="Sin cerrar" /> : <Vacio>Sin casos pendientes.</Vacio>}
        </Tarjeta>
      </div>

      <Bloque titulo={"Registro de " + exp.codigo} desc={visibles.length + " de " + delExpediente.length + " no conformidades"}>
        {visibles.length === 0 ? (
          <Vacio>{delExpediente.length ? "No hay casos con este estado." : "Este expediente aún no tiene no conformidades."}</Vacio>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {visibles.map((n) => (
              <Tarjeta key={n.id} className="space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm">
                      N.º {n.numero} · {fmtFecha(n.fecha)} · {ORIGEN[n.origen]}
                    </div>
                    <div className="text-xs text-muted-foreground">Abierta por {nombreUsuario(n.porId)}</div>
                  </div>
                  <div className="flex gap-1.5 flex-wrap">
                    <span className={"estado " + GRAVEDAD[n.gravedad].clase}>{GRAVEDAD[n.gravedad].texto}</span>
                    <span className={"estado " + ESTADO_NC[n.estado].clase}>{ESTADO_NC[n.estado].texto}</span>
                  </div>
                </div>

                <p className="text-sm whitespace-pre-wrap">{n.descripcion}</p>

                {n.planAccion && (
                  <div className="rounded-xl bg-muted px-3 py-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">Plan de acción</div>
                    <p className="text-sm mt-1 whitespace-pre-wrap">{n.planAccion}</p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <div className="text-[11px] text-muted-foreground">Responsable</div>
                    <div>{nombreUsuario(n.responsableId)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">Compromiso</div>
                    <div className={`tnum ${esVencida(n) ? "text-destructive font-semibold" : ""}`}>{fmtFecha(n.fechaCompromiso)}{esVencida(n) && " · Vencida"}</div>
                  </div>
                </div>

                {n.cierreNota && (
                  <div className="rounded-xl border border-border/80 px-3 py-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground flex items-center gap-1.5">
                      <CircleCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> Cierre
                    </div>
                    <p className="text-sm mt-1 whitespace-pre-wrap">{n.cierreNota}</p>
                  </div>
                )}

                {puedeAbrir && n.estado !== "cerrada" && (
                  <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-border">
                    <Button size="sm" variant="outline" onClick={() => abrirFormulario(n)} disabled={guardando}><Pencil aria-hidden="true" /> Actualizar plan</Button>
                    {n.estado === "abierta" && (
                      <Button size="sm" disabled={guardando} onClick={() => void guardar({ ...n, estado: "tratamiento" }, "NC N.º " + n.numero + " en tratamiento", n)}>
                        <Play aria-hidden="true" /> Iniciar tratamiento
                      </Button>
                    )}
                    {n.estado === "tratamiento" && (
                      <Button size="sm" variant="success" disabled={guardando} onClick={() => { setError(""); setCierreNota(""); setDlgCierre(n); }}>
                        <CircleCheck aria-hidden="true" /> Cerrar NC
                      </Button>
                    )}
                  </div>
                )}
              </Tarjeta>
            ))}
          </div>
        )}
      </Bloque>

      <Dialog open={dlgNueva} onOpenChange={(valor) => !guardando && setDlgNueva(valor)}>
        <DialogContent className="sm:max-w-2xl" showCloseButton={!guardando}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ClipboardCheck className="size-5 text-primary" aria-hidden="true" />
              {edicion ? "Actualizar plan de la NC N.º " + edicion.numero : "Abrir no conformidad N.º " + siguienteNumero}
            </DialogTitle>
            <DialogDescription>{exp.codigo} · {edicion ? "Revisa las medidas correctivas y el plazo acordado." : "Describe el hallazgo y asigna un plan de acción."}</DialogDescription>
          </DialogHeader>
          <form className="grid gap-4" aria-busy={guardando} onSubmit={(evento) => { evento.preventDefault(); guardarPlan(); }}>
            {edicion ? (
              <div className="rounded-lg bg-muted p-3 text-sm [overflow-wrap:anywhere]">
                <p>{edicion.descripcion}</p>
                <p className="mt-2 text-xs text-muted-foreground">Compromiso anterior · {fmtFecha(edicion.fechaCompromiso)}</p>
              </div>
            ) : <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="campo-form">
                  <Label htmlFor="nc-origen">Origen</Label>
                  <Select value={nOrigen} onValueChange={(v) => setNOrigen(v as OrigenNC)}>
                    <SelectTrigger id="nc-origen" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(ORIGEN).map(([clave, texto]) => <SelectItem key={clave} value={clave}>{texto}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="campo-form">
                  <Label htmlFor="nc-gravedad">Gravedad</Label>
                  <Select value={nGravedad} onValueChange={(v) => setNGravedad(v as Gravedad)}>
                    <SelectTrigger id="nc-gravedad" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(GRAVEDAD).map(([clave, g]) => <SelectItem key={clave} value={clave}>{g.texto}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="campo-form">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <Label htmlFor="nc-desc">Descripción del hallazgo</Label>
                  <AsistenteIA
                    tarea="nc"
                    titulo="Descripción y plan de la NC"
                    contexto={{ descripcion: nDescripcion, gravedad: GRAVEDAD[nGravedad].texto, origen: ORIGEN[nOrigen], expediente: exp?.codigo ?? "" }}
                    onAplicar={setNDescripcion}
                  />
                </div>
                <Textarea id="nc-desc" required className="min-h-20" placeholder="Describe el incumplimiento y su impacto." value={nDescripcion} onChange={(e) => setNDescripcion(e.target.value)} />
              </div>
            </>}
            <div className="campo-form">
              <Label htmlFor="nc-plan">Plan de acción</Label>
              <Textarea id="nc-plan" required className="min-h-24" placeholder="Indica las acciones correctivas y cómo se verificarán." value={nPlan} onChange={(e) => setNPlan(e.target.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="campo-form">
                <Label htmlFor="nc-resp">Responsable</Label>
                <Select value={nResponsable} onValueChange={setNResponsable}>
                  <SelectTrigger id="nc-resp" className="w-full min-w-0"><SelectValue placeholder="Selecciona un responsable" /></SelectTrigger>
                  <SelectContent>
                    {responsables.map((u) => <SelectItem key={u.id} value={u.id}>{u.nombre}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="campo-form">
                <Label htmlFor="nc-comp">Fecha de compromiso</Label>
                <Input id="nc-comp" required type="date" min={hoy} value={nCompromiso} onChange={(e) => setNCompromiso(e.target.value)} />
                {nCompromiso && nCompromiso < hoy && <p>Elige una fecha a partir del {fmtFecha(hoy)}.</p>}
              </div>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={guardando} onClick={() => setDlgNueva(false)}>Cancelar</Button>
              <Button type="submit" disabled={guardando}><Save aria-hidden="true" />{guardando ? "Guardando…" : edicion ? "Guardar plan" : "Abrir NC"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={dlgCierre !== null} onOpenChange={(o) => !o && !guardando && setDlgCierre(null)}>
        <DialogContent showCloseButton={!guardando}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><CircleCheck className="size-5 text-primary" aria-hidden="true" /> Cerrar NC N.º {dlgCierre?.numero}</DialogTitle>
            <DialogDescription>{exp.codigo} · Confirma que se cumplió el plan de acción.</DialogDescription>
          </DialogHeader>
          <p className="rounded-lg bg-muted p-3 text-sm [overflow-wrap:anywhere]">{dlgCierre?.planAccion}</p>
          <form className="grid gap-4" aria-busy={guardando} onSubmit={(evento) => { evento.preventDefault(); confirmarCierre(); }}>
            <div className="campo-form">
              <Label htmlFor="nc-cierre">Nota de cierre</Label>
              <Textarea id="nc-cierre" required className="min-h-24" placeholder="Describe la verificación y las evidencias disponibles." value={cierreNota} onChange={(e) => setCierreNota(e.target.value)} />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={guardando} onClick={() => setDlgCierre(null)}>Cancelar</Button>
              <Button type="submit" variant="success" disabled={guardando}><CircleCheck aria-hidden="true" />{guardando ? "Guardando…" : "Cerrar NC"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
