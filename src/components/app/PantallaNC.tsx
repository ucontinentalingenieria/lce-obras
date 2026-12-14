"use client";

/*
 * No conformidades: observación → plan de acción → cierre con nota. Folio
 * secuencial (N.º = máximo + 1), gravedad (menor/mayor/crítica), responsable con
 * fecha de compromiso; las vencidas se resaltan. El asistente IA propone la
 * descripción de la NC (tarea «nc»). El cliente consulta en solo lectura.
 */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { AlertaTexto, Bloque, Cifra, Tarjeta, Vacio } from "./bits";
import AsistenteIA, { type TareaIA } from "./AsistenteIA";
import { GraficoDonut } from "./charts";
import * as repo from "@/lib/pwa/repository";
import { fmtFecha, sumarDias, uuid } from "@/lib/pwa/format";
import type { NoConformidad, Usuario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlarmClock, CircleCheck, TriangleAlert } from "lucide-react";

/* El backend /api/ia reconoce «nc»; el cliente lo tipa como tarea del asistente. */
type TareaGestion = TareaIA | "nc";
const tareaIA = (t: TareaGestion): TareaIA => t as TareaIA;

type Gravedad = NoConformidad["gravedad"];
type EstadoNC = NoConformidad["estado"];
type OrigenNC = NoConformidad["origen"];

const GRAVEDAD: Record<Gravedad, { simbolo: string; texto: string; dot: string }> = {
  menor: { simbolo: "●", texto: "Menor", dot: "#14b8a6" },
  mayor: { simbolo: "◐", texto: "Mayor", dot: "#ffa64d" },
  critica: { simbolo: "!", texto: "Crítica", dot: "#f26052" },
};

const ESTADO_NC: Record<EstadoNC, { simbolo: string; texto: string; dot: string }> = {
  abierta: { simbolo: "↻", texto: "Abierta", dot: "#ffa64d" },
  tratamiento: { simbolo: "◐", texto: "En tratamiento", dot: "#3b82f6" },
  cerrada: { simbolo: "●", texto: "Cerrada", dot: "#16ca2e" },
};

const ORIGEN: Record<OrigenNC, string> = {
  reporte: "Reporte diario",
  valorizacion: "Valorización",
  libre: "Observación libre",
};

function Chip({ mapa, clave }: { mapa: Record<string, { simbolo: string; texto: string; dot: string }>; clave: string }) {
  const m = mapa[clave];
  if (!m) return null;
  return (
    <span className="estado" role="status" style={{ "--dot": m.dot } as CSSProperties}>
      <span aria-hidden="true">{m.simbolo}</span> {m.texto}
    </span>
  );
}

export default function PantallaNC() {
  const { sesion, hoy, bump, expedientes, expedienteActual } = useApp();

  const [expId, setExpId] = useState(() => expedienteActual?.id ?? expedientes[0]?.id ?? "");
  const [ncs, setNcs] = useState<NoConformidad[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);

  useEffect(() => {
    (async () => {
      const [ns, us] = await Promise.all([repo.getNcs(), repo.getUsuarios()]);
      setNcs(ns);
      setUsuarios(us);
    })();
  }, []);

  const nombreUsuario = (id: string | undefined) => usuarios.find((u) => u.id === id)?.nombre ?? id ?? "Sin asignar";

  const soloLectura = sesion.rol === "cliente";
  const puedeAbrir = ["lider_proyecto", "administrador", "jefe_obra"].includes(sesion.rol);

  const delExpediente = useMemo(
    () => ncs.filter((n) => n.expedienteId === expId).sort((a, b) => b.numero - a.numero),
    [ncs, expId]
  );
  const abiertas = delExpediente.filter((n) => n.estado !== "cerrada");
  const vencidas = abiertas.filter((n) => n.fechaCompromiso < hoy);
  const siguienteNumero = delExpediente.reduce((m, n) => Math.max(m, n.numero), 0) + 1;
  const exp = expedientes.find((e) => e.id === expId);

  const esVencida = (n: NoConformidad) => n.fechaCompromiso < hoy && n.estado !== "cerrada";

  /* ---------- dialogo: abrir NC ---------- */
  const [dlgNueva, setDlgNueva] = useState(false);
  const [nOrigen, setNOrigen] = useState<OrigenNC>("libre");
  const [nGravedad, setNGravedad] = useState<Gravedad>("menor");
  const [nDescripcion, setNDescripcion] = useState("");
  const [nPlan, setNPlan] = useState("");
  const [nResponsable, setNResponsable] = useState("");
  const [nCompromiso, setNCompromiso] = useState(sumarDias(hoy, 7));
  const [guardando, setGuardando] = useState(false);

  const abrirNueva = () => {
    setNOrigen("libre");
    setNGravedad("menor");
    setNDescripcion("");
    setNPlan("");
    setNResponsable("");
    setNCompromiso(sumarDias(hoy, 7));
    setDlgNueva(true);
  };

  const abrirNC = async () => {
    if (!expId) {
      toast.error("Selecciona un expediente");
      return;
    }
    if (!nDescripcion.trim()) {
      toast.error("Describe la no conformidad");
      return;
    }
    if (!nPlan.trim()) {
      toast.error("Define el plan de acción");
      return;
    }
    if (!nResponsable) {
      toast.error("Asigna un responsable del plan de acción");
      return;
    }
    if (!nCompromiso) {
      toast.error("Fija la fecha de compromiso");
      return;
    }
    setGuardando(true);
    try {
      const nc: NoConformidad = {
        id: uuid(),
        expedienteId: expId,
        numero: siguienteNumero,
        fecha: hoy,
        origen: nOrigen,
        descripcion: nDescripcion.trim(),
        gravedad: nGravedad,
        planAccion: nPlan.trim(),
        responsableId: nResponsable,
        fechaCompromiso: nCompromiso,
        estado: "abierta",
        porId: sesion.id,
      };
      await repo.guardarNC(nc, sesion, `NC N.º ${nc.numero} abierta — gravedad ${GRAVEDAD[nGravedad].texto.toLowerCase()}, compromiso ${fmtFecha(nCompromiso)}`);
      setNcs(await repo.getNcs());
      bump();
      setDlgNueva(false);
      toast.success(`NC N.º ${nc.numero} abierta`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo abrir la no conformidad");
    } finally {
      setGuardando(false);
    }
  };

  /* ---------- flujo: iniciar tratamiento / cerrar ---------- */
  const iniciarTratamiento = async (n: NoConformidad) => {
    try {
      await repo.guardarNC({ ...n, estado: "tratamiento" }, sesion, `NC N.º ${n.numero} en tratamiento`);
      setNcs(await repo.getNcs());
      bump();
      toast.success(`NC N.º ${n.numero} en tratamiento`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar la NC");
    }
  };

  const cerrarNC = async (n: NoConformidad) => {
    try {
      await repo.guardarNC({ ...n, estado: "cerrada", cierreNota: n.cierreNota }, sesion, `NC N.º ${n.numero} cerrada`);
      setNcs(await repo.getNcs());
      bump();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cerrar la NC");
    }
  };

  /* ---------- dialogo: cierre con nota ---------- */
  const [dlgCierre, setDlgCierre] = useState<NoConformidad | null>(null);
  const [cierreNota, setCierreNota] = useState("");

  const abrirCierre = (n: NoConformidad) => {
    setDlgCierre(n);
    setCierreNota("");
  };

  const confirmarCierre = async () => {
    if (!dlgCierre) return;
    if (!cierreNota.trim()) {
      toast.error("Escribe la nota de cierre con la evidencia del tratamiento");
      return;
    }
    await cerrarNC({ ...dlgCierre, cierreNota: cierreNota.trim() });
    toast.success(`NC N.º ${dlgCierre.numero} cerrada`);
    setDlgCierre(null);
  };

  /* ---------- donut por gravedad (NC abiertas) ---------- */
  const datosDonut = [
    { etiqueta: "Menor", valor: abiertas.filter((n) => n.gravedad === "menor").length, color: GRAVEDAD.menor.dot },
    { etiqueta: "Mayor", valor: abiertas.filter((n) => n.gravedad === "mayor").length, color: GRAVEDAD.mayor.dot },
    { etiqueta: "Crítica", valor: abiertas.filter((n) => n.gravedad === "critica").length, color: GRAVEDAD.critica.dot },
  ];

  if (!expedientes.length) {
    return (
      <div className="space-y-4">
        <Encabezado />
        <Vacio>No hay expedientes registrados todavía.</Vacio>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Encabezado />

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="nc-exp" className="text-xs">Expediente</Label>
          <Select value={expId} onValueChange={setExpId}>
            <SelectTrigger id="nc-exp" className="tap mt-1" aria-label="Expediente de las no conformidades">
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
        {puedeAbrir && (
          <div className="flex items-end justify-start sm:justify-end">
            <Button className="tap" onClick={abrirNueva}>
              Abrir NC
            </Button>
          </div>
        )}
      </div>

      {/* KPIs + donut */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Cifra etiqueta="NC abiertas" valor={abiertas.length} sub={`De ${delExpediente.length} registradas`} tono="violeta" icono={TriangleAlert} />
            <Cifra etiqueta="Vencidas" valor={vencidas.length} sub={`Compromiso anterior a ${fmtFecha(hoy)}`} tono="coral" icono={AlarmClock} />
          </div>
          {vencidas.length > 0 && (
            <AlertaTexto>
              {vencidas.length} no conformidad(es) vencida(s): N.º {vencidas.map((n) => n.numero).join(", N.º ")} — reprograma el compromiso o cierra con evidencia.
            </AlertaTexto>
          )}
        </div>
        <Tarjeta>
          <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-[0.07em] mb-3">NC abiertas por gravedad</div>
          <GraficoDonut datos={datosDonut} centroTitulo="Abiertas" />
        </Tarjeta>
      </div>

      <Bloque titulo={`No conformidades (${delExpediente.length})`} desc={`Flujo abierta → tratamiento → cerrada en ${exp?.codigo ?? ""}. Las fechas de compromiso vencidas se resaltan.`}>
        {delExpediente.length === 0 ? (
          <Vacio>Sin no conformidades registradas en este expediente.</Vacio>
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {delExpediente.map((n) => (
              <Tarjeta key={n.id} className="space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm">
                      N.º {n.numero} · {fmtFecha(n.fecha)} · {ORIGEN[n.origen]}
                    </div>
                    <div className="text-xs text-muted-foreground">Abierta por {nombreUsuario(n.porId)}</div>
                  </div>
                  <div className="flex gap-1.5 flex-wrap">
                    <Chip mapa={GRAVEDAD} clave={n.gravedad} />
                    <Chip mapa={ESTADO_NC} clave={n.estado} />
                  </div>
                </div>

                <p className="text-sm whitespace-pre-wrap">{n.descripcion}</p>

                {n.planAccion && (
                  <div className="rounded-xl bg-lavender-wash px-3 py-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">Plan de acción</div>
                    <p className="text-sm mt-1 whitespace-pre-wrap">{n.planAccion}</p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <div className="text-[11px] text-muted-foreground">Responsable</div>
                    <div className="truncate">{nombreUsuario(n.responsableId)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">Compromiso</div>
                    <div className={`tnum ${esVencida(n) ? "text-[#f26052] font-semibold" : ""}`}>{fmtFecha(n.fechaCompromiso)}</div>
                  </div>
                </div>

                {n.cierreNota && (
                  <div className="rounded-xl border border-border/80 px-3 py-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground flex items-center gap-1.5">
                      <CircleCheck className="h-3.5 w-3.5 text-[#16ca2e]" aria-hidden="true" /> Cierre
                    </div>
                    <p className="text-sm mt-1 whitespace-pre-wrap">{n.cierreNota}</p>
                  </div>
                )}

                {puedeAbrir && n.estado !== "cerrada" && (
                  <div className="flex justify-end gap-1.5 pt-1 border-t border-dashed border-border">
                    {n.estado === "abierta" && (
                      <Button size="sm" variant="outline" className="tap" onClick={() => void iniciarTratamiento(n)}>
                        Iniciar tratamiento
                      </Button>
                    )}
                    {n.estado === "tratamiento" && (
                      <Button size="sm" variant="success" className="tap" onClick={() => abrirCierre(n)}>
                        Cerrar NC
                      </Button>
                    )}
                  </div>
                )}
              </Tarjeta>
            ))}
          </div>
        )}
      </Bloque>

      {/* diálogo: abrir NC */}
      <Dialog open={dlgNueva} onOpenChange={setDlgNueva}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Abrir no conformidad N.º {siguienteNumero}</DialogTitle>
            <DialogDescription>
              Describe el apartamiento de la especificación y su plan de acción; el asistente IA propone la redacción con el expediente como contexto.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="nc-origen" className="text-xs">Origen</Label>
                <Select value={nOrigen} onValueChange={(v) => setNOrigen(v as OrigenNC)}>
                  <SelectTrigger id="nc-origen" className="tap mt-1" aria-label="Origen de la no conformidad">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="libre">Observación libre</SelectItem>
                    <SelectItem value="reporte">Reporte diario</SelectItem>
                    <SelectItem value="valorizacion">Valorización</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="nc-gravedad" className="text-xs">Gravedad</Label>
                <Select value={nGravedad} onValueChange={(v) => setNGravedad(v as Gravedad)}>
                  <SelectTrigger id="nc-gravedad" className="tap mt-1" aria-label="Gravedad de la no conformidad">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="menor">Menor</SelectItem>
                    <SelectItem value="mayor">Mayor</SelectItem>
                    <SelectItem value="critica">Crítica</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <Label htmlFor="nc-desc" className="text-xs">Descripción</Label>
                <AsistenteIA
                  tarea={tareaIA("nc")}
                  titulo="Descripción y plan de la NC"
                  contexto={{ descripcion: nDescripcion, gravedad: GRAVEDAD[nGravedad].texto, origen: ORIGEN[nOrigen], expediente: exp?.codigo ?? "" }}
                  onAplicar={setNDescripcion}
                />
              </div>
              <Textarea id="nc-desc" className="min-h-24 mt-1" placeholder="Qué se apartó de la especificación y su impacto" value={nDescripcion ?? ""} onChange={(e) => setNDescripcion(e.target.value)} />
            </div>

            <div>
              <Label htmlFor="nc-plan" className="text-xs">Plan de acción</Label>
              <Textarea id="nc-plan" className="min-h-20 mt-1" placeholder="Acción correctiva, verificación y criterio de cierre" value={nPlan ?? ""} onChange={(e) => setNPlan(e.target.value)} />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="nc-resp" className="text-xs">Responsable</Label>
                <Select value={nResponsable} onValueChange={setNResponsable}>
                  <SelectTrigger id="nc-resp" className="tap mt-1" aria-label="Responsable de la no conformidad">
                    <SelectValue placeholder="Selecciona responsable" />
                  </SelectTrigger>
                  <SelectContent>
                    {usuarios
                      .filter((u) => u.activo)
                      .map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.nombre}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="nc-comp" className="text-xs">Fecha de compromiso</Label>
                <Input id="nc-comp" type="date" className="tap tnum mt-1" value={nCompromiso ?? ""} onChange={(e) => setNCompromiso(e.target.value)} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="tap" onClick={() => setDlgNueva(false)}>
              Cancelar
            </Button>
            <Button className="tap" onClick={abrirNC} disabled={guardando}>
              {guardando ? "Guardando…" : "Abrir NC"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* diálogo: cierre con nota */}
      <Dialog open={dlgCierre !== null} onOpenChange={(o) => !o && setDlgCierre(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cerrar NC N.º {dlgCierre?.numero}</DialogTitle>
            <DialogDescription>Registra la evidencia del tratamiento cumplido; la NC queda cerrada con esta nota.</DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="nc-cierre" className="text-xs">Nota de cierre</Label>
            <Textarea id="nc-cierre" className="min-h-20 mt-1" placeholder="Acción ejecutada, verificación y evidencia" value={cierreNota ?? ""} onChange={(e) => setCierreNota(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" className="tap" onClick={() => setDlgCierre(null)}>
              Cancelar
            </Button>
            <Button variant="success" className="tap" onClick={confirmarCierre}>
              Cerrar NC
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Encabezado() {
  return (
    <div>
      <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--heading-ink)]">No conformidades</h1>
      <p className="text-sm text-muted-foreground">
        Observaciones con plan de acción, responsable y fecha de compromiso; el cierre exige nota con evidencia. Funciona sin conexión.
      </p>
    </div>
  );
}
