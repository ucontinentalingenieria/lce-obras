"use client";

/*
 * Pedidos de materiales desde campo: líneas dinámicas (recurso, cantidad,
 * comentario) con urgencia y nota (asistente IA, tarea «pedido»). El Líder o el
 * Administrador aprueban/rechazan con resolución y marcan la entrega. Estados:
 * pendiente → aprobado → entregado (o rechazado).
 */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { AlertaTexto, Bloque, Cifra, Tarjeta, Vacio } from "./bits";
import AsistenteIA, { type TareaIA } from "./AsistenteIA";
import * as repo from "@/lib/pwa/repository";
import { fmtFecha, fmtNum, fmtUSD, uuid } from "@/lib/pwa/format";
import type { PedidoMaterial, Recurso, Usuario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BadgeCheck, Coins, PackageSearch, Plus, Trash2 } from "lucide-react";

/* El backend /api/ia reconoce «pedido»; el cliente lo tipa como tarea del asistente. */
type TareaGestion = TareaIA | "pedido";
const tareaIA = (t: TareaGestion): TareaIA => t as TareaIA;

type Urgencia = PedidoMaterial["urgencia"];
type EstadoPedido = PedidoMaterial["estado"];

const URGENCIA: Record<Urgencia, { simbolo: string; texto: string; dot: string }> = {
  normal: { simbolo: "●", texto: "Normal", dot: "#6b7280" },
  alta: { simbolo: "◐", texto: "Alta", dot: "#ffa64d" },
  critica: { simbolo: "!", texto: "Crítica", dot: "#f26052" },
};

const ESTADO_PEDIDO: Record<EstadoPedido, { simbolo: string; texto: string; dot: string }> = {
  pendiente: { simbolo: "↻", texto: "Pendiente", dot: "#ffa64d" },
  aprobado: { simbolo: "●", texto: "Aprobado", dot: "#16ca2e" },
  rechazado: { simbolo: "!", texto: "Rechazado", dot: "#f26052" },
  entregado: { simbolo: "●", texto: "Entregado", dot: "#3b82f6" },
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

interface LineaForm {
  recursoId: string;
  cantidad: string;
  comentario: string;
}

const lineaVacia = (): LineaForm => ({ recursoId: "", cantidad: "", comentario: "" });

export default function PantallaMateriales() {
  const { sesion, hoy, bump, expedientes, expedienteActual } = useApp();

  const [expId, setExpId] = useState(() => expedienteActual?.id ?? expedientes[0]?.id ?? "");
  const [pedidos, setPedidos] = useState<PedidoMaterial[]>([]);
  const [materiales, setMateriales] = useState<Recurso[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);

  useEffect(() => {
    (async () => {
      const [ps, rs, us] = await Promise.all([repo.getPedidos(), repo.getRecursos(), repo.getUsuarios()]);
      setPedidos(ps);
      setMateriales(rs.filter((r) => r.tipo === "material"));
      setUsuarios(us);
    })();
  }, []);

  const nombreRecurso = (id: string) => materiales.find((r) => r.id === id)?.nombre ?? id;
  const nombreUsuario = (id: string | undefined) => usuarios.find((u) => u.id === id)?.nombre ?? id ?? "—";

  const puedePedir = ["jefe_obra", "supervisor_frente", "lider_proyecto", "administrador"].includes(sesion.rol);
  const puedeResolver = ["lider_proyecto", "administrador"].includes(sesion.rol);

  const delExpediente = useMemo(
    () => pedidos.filter((p) => p.expedienteId === expId).sort((a, b) => b.numero - a.numero),
    [pedidos, expId]
  );

  const montoPedido = (p: PedidoMaterial) =>
    p.lineas.reduce((s, l) => s + l.cantidad * (materiales.find((r) => r.id === l.recursoId)?.precio ?? 0), 0);

  const pendientes = delExpediente.filter((p) => p.estado === "pendiente");
  const aprobadosHoy = delExpediente.filter((p) => p.estado === "aprobado" && p.fecha === hoy).length;
  const montoPendiente = pendientes.reduce((s, p) => s + montoPedido(p), 0);
  const criticosPendientes = pendientes.filter((p) => p.urgencia === "critica").length;

  const siguienteNumero = delExpediente.reduce((m, p) => Math.max(m, p.numero), 0) + 1;
  const exp = expedientes.find((e) => e.id === expId);

  /* ---------- dialogo: nuevo pedido ---------- */
  const [dlgNuevo, setDlgNuevo] = useState(false);
  const [nDestino, setNDestino] = useState("");
  const [nUrgencia, setNUrgencia] = useState<Urgencia>("normal");
  const [nLineas, setNLineas] = useState<LineaForm[]>([lineaVacia()]);
  const [nNota, setNNota] = useState("");
  const [guardando, setGuardando] = useState(false);

  const abrirNuevo = () => {
    setNDestino("");
    setNUrgencia("normal");
    setNLineas([lineaVacia()]);
    setNNota("");
    setDlgNuevo(true);
  };

  const setLinea = (i: number, cambios: Partial<LineaForm>) => {
    setNLineas((ls) => ls.map((l, ix) => (ix === i ? { ...l, ...cambios } : l)));
  };

  const registrarPedido = async () => {
    if (!expId) {
      toast.error("Selecciona un expediente");
      return;
    }
    if (!nDestino.trim()) {
      toast.error("Indica el destino de entrega del pedido");
      return;
    }
    const lineas = nLineas
      .map((l) => ({ recursoId: l.recursoId, cantidad: parseFloat(l.cantidad), comentario: l.comentario.trim() }))
      .filter((l) => l.recursoId && !Number.isNaN(l.cantidad) && l.cantidad > 0);
    if (!lineas.length) {
      toast.error("Agrega al menos una línea con recurso y cantidad mayor a 0");
      return;
    }
    const omitidas = nLineas.filter((l) => {
      const cant = parseFloat(l.cantidad);
      return (!l.recursoId && l.cantidad.trim() !== "") || (l.recursoId && (Number.isNaN(cant) || cant <= 0));
    }).length;
    if (omitidas > 0) {
      toast.warning(`${omitidas} línea(s) incompleta(s) se omitieron del pedido`);
    }
    setGuardando(true);
    try {
      const pedido: PedidoMaterial = {
        id: uuid(),
        expedienteId: expId,
        numero: siguienteNumero,
        fecha: hoy,
        solicitanteId: sesion.id,
        destino: nDestino.trim(),
        lineas,
        urgencia: nUrgencia,
        nota: nNota.trim() || undefined,
        estado: "pendiente",
      };
      await repo.guardarPedido(pedido, sesion, `Pedido N.º ${pedido.numero} registrado — ${lineas.length} ítem(s) con urgencia ${URGENCIA[nUrgencia].texto.toLowerCase()}`);
      setPedidos(await repo.getPedidos());
      bump();
      setDlgNuevo(false);
      toast.success(`Pedido N.º ${pedido.numero} registrado (pendiente de aprobación)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo registrar el pedido");
    } finally {
      setGuardando(false);
    }
  };

  /* ---------- aprobación / rechazo / entrega ---------- */
  const resolver = async (p: PedidoMaterial, estado: Extract<EstadoPedido, "aprobado" | "rechazado" | "entregado">, resolucion?: string) => {
    try {
      const actualizado: PedidoMaterial = {
        ...p,
        estado,
        resueltoPorId: sesion.id,
        resolucion: resolucion ?? p.resolucion,
      };
      await repo.guardarPedido(
        actualizado,
        sesion,
        `Pedido N.º ${p.numero} → ${ESTADO_PEDIDO[estado].texto.toLowerCase()}${resolucion ? `: ${resolucion}` : ""}`
      );
      if (estado === "aprobado") await repo.registrarBitacora(sesion, "pedidos", p.id, "aprobar", `Pedido N.º ${p.numero} aprobado`);
      if (estado === "rechazado") await repo.registrarBitacora(sesion, "pedidos", p.id, "rechazar", `Pedido N.º ${p.numero} rechazado: ${resolucion ?? "sin resolución"}`);
      setPedidos(await repo.getPedidos());
      bump();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar el pedido");
    }
  };

  const aprobar = async (p: PedidoMaterial) => {
    if (!window.confirm(`¿Aprobar el pedido N.º ${p.numero} (${fmtUSD(montoPedido(p))} estimado)?`)) return;
    await resolver(p, "aprobado", p.resolucion ?? "Aprobado contra almacén central");
    toast.success(`Pedido N.º ${p.numero} aprobado`);
  };

  const entregar = async (p: PedidoMaterial) => {
    if (!window.confirm(`¿Marcar el pedido N.º ${p.numero} como entregado en ${p.destino}?`)) return;
    await resolver(p, "entregado");
    toast.success(`Pedido N.º ${p.numero} marcado como entregado`);
  };

  /* ---------- dialogo: rechazo con resolución ---------- */
  const [dlgRechazo, setDlgRechazo] = useState<PedidoMaterial | null>(null);
  const [resolucion, setResolucion] = useState("");

  const abrirRechazo = (p: PedidoMaterial) => {
    setDlgRechazo(p);
    setResolucion("");
  };

  const rechazar = async () => {
    if (!dlgRechazo) return;
    if (!resolucion.trim()) {
      toast.error("Escribe la resolución del rechazo");
      return;
    }
    await resolver(dlgRechazo, "rechazado", resolucion.trim());
    setDlgRechazo(null);
    toast.info(`Pedido N.º ${dlgRechazo.numero} rechazado`);
  };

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
          <Label htmlFor="pm-exp" className="text-xs">Expediente</Label>
          <Select value={expId} onValueChange={setExpId}>
            <SelectTrigger id="pm-exp" className="tap mt-1" aria-label="Expediente de los pedidos">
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
        {puedePedir && (
          <div className="flex items-end justify-start sm:justify-end">
            <Button className="tap" onClick={abrirNuevo}>
              Nuevo pedido
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Cifra etiqueta="Pedidos pendientes" valor={pendientes.length} sub={`Próximo N.º ${siguienteNumero}`} tono="ámbar" icono={PackageSearch} />
        <Cifra etiqueta="Aprobados hoy" valor={aprobadosHoy} sub={`Fecha ${fmtFecha(hoy)}`} tono="teal" icono={BadgeCheck} />
        <Cifra etiqueta="Monto estimado pendiente" valor={<span className="text-royal-signal" title={fmtUSD(montoPendiente)}>{fmtUSD(montoPendiente)}</span>} sub="Suma de cantidad × precio de lista" tono="violeta" icono={Coins} />
      </div>
      {criticosPendientes > 0 && (
        <AlertaTexto>
          {criticosPendientes} pedido(s) con urgencia crítica esperan aprobación — resuélvelos o escala al almacén central antes del próximo turno.
        </AlertaTexto>
      )}

      <Bloque titulo={`Pedidos del expediente (${delExpediente.length})`} desc={`Solicitudes de ${exp?.codigo ?? ""}: el Líder o el Administrador resuelve cada pedido.`}>
        {delExpediente.length === 0 ? (
          <Vacio>Sin pedidos de materiales en este expediente.</Vacio>
        ) : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto rounded-xl border border-border/80">
            <table className="tabla-monocroma min-w-[980px]" aria-label="Pedidos de materiales">
              <thead className="sticky top-0 bg-card">
                <tr>
                  <th>N.º</th>
                  <th>Fecha</th>
                  <th className="text-left">Solicitante</th>
                  <th className="text-left">Destino</th>
                  <th className="text-left">Ítems</th>
                  <th>Urgencia</th>
                  <th>Estado</th>
                  <th>Monto estimado</th>
                  {puedeResolver && <th className="text-right">Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {delExpediente.map((p) => (
                  <tr key={p.id}>
                    <td className="tnum font-semibold">{p.numero}</td>
                    <td className="tnum">{fmtFecha(p.fecha)}</td>
                    <td className="text-left">{nombreUsuario(p.solicitanteId)}</td>
                    <td className="text-left max-w-40 truncate" title={p.destino}>{p.destino}</td>
                    <td className="text-left max-w-56 truncate" title={p.lineas.map((l) => `${fmtNum(l.cantidad, 0)} × ${nombreRecurso(l.recursoId)}`).join(", ")}>
                      {p.lineas.map((l) => `${fmtNum(l.cantidad, 0)} × ${nombreRecurso(l.recursoId)}`).join(", ")}
                    </td>
                    <td><Chip mapa={URGENCIA} clave={p.urgencia} /></td>
                    <td><Chip mapa={ESTADO_PEDIDO} clave={p.estado} /></td>
                    <td className="tnum font-semibold">{fmtUSD(montoPedido(p))}</td>
                    {puedeResolver && (
                      <td className="text-right">
                        <div className="flex justify-end gap-1.5">
                          {p.estado === "pendiente" && (
                            <>
                              <Button size="sm" variant="success" className="tap" onClick={() => void aprobar(p)}>
                                Aprobar
                              </Button>
                              <Button size="sm" variant="outline-danger" className="tap" onClick={() => abrirRechazo(p)}>
                                Rechazar
                              </Button>
                            </>
                          )}
                          {p.estado === "aprobado" && (
                            <Button size="sm" variant="outline" className="tap" onClick={() => void entregar(p)}>
                              Marcar entregado
                            </Button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Bloque>

      {/* diálogo: nuevo pedido */}
      <Dialog open={dlgNuevo} onOpenChange={setDlgNuevo}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Nuevo pedido N.º {siguienteNumero}</DialogTitle>
            <DialogDescription>El pedido nace en estado pendiente; el Líder o el Administrador lo aprueba o lo rechaza con resolución.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="pm-destino" className="text-xs">Destino de entrega</Label>
                <Input id="pm-destino" className="tap mt-1" placeholder="Frente / ubicación (p. ej. Plataforma XP)" value={nDestino ?? ""} onChange={(e) => setNDestino(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="pm-urgencia" className="text-xs">Urgencia</Label>
                <Select value={nUrgencia} onValueChange={(v) => setNUrgencia(v as Urgencia)}>
                  <SelectTrigger id="pm-urgencia" className="tap mt-1" aria-label="Urgencia del pedido">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="normal">Normal</SelectItem>
                    <SelectItem value="alta">Alta</SelectItem>
                    <SelectItem value="critica">Crítica</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs">Líneas del pedido</Label>
              {nLineas.map((l, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1fr_110px_1fr_auto] items-center">
                  <Select value={l.recursoId} onValueChange={(v) => setLinea(i, { recursoId: v })}>
                    <SelectTrigger className="tap" aria-label={`Recurso de la línea ${i + 1}`}>
                      <SelectValue placeholder="Material" />
                    </SelectTrigger>
                    <SelectContent>
                      {materiales.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.nombre} ({r.unidad})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    inputMode="decimal"
                    className="tap tnum"
                    placeholder="Cant."
                    aria-label={`Cantidad de la línea ${i + 1}`}
                    value={l.cantidad ?? ""}
                    onChange={(e) => setLinea(i, { cantidad: e.target.value })}
                  />
                  <Input
                    className="tap"
                    placeholder="Comentario (opcional)"
                    aria-label={`Comentario de la línea ${i + 1}`}
                    value={l.comentario ?? ""}
                    onChange={(e) => setLinea(i, { comentario: e.target.value })}
                  />
                  <Button
                    variant="outline-danger"
                    size="sm"
                    className="tap"
                    aria-label={`Quitar línea ${i + 1}`}
                    disabled={nLineas.length === 1}
                    onClick={() => setNLineas((ls) => ls.filter((_, ix) => ix !== i))}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              ))}
              <Button variant="outline" size="sm" className="tap gap-1.5" onClick={() => setNLineas((ls) => [...ls, lineaVacia()])}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Agregar línea
              </Button>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <Label htmlFor="pm-nota" className="text-xs">Nota del pedido</Label>
                <AsistenteIA
                  tarea={tareaIA("pedido")}
                  titulo="Nota del pedido"
                  contexto={{
                    lineas: nLineas
                      .filter((l) => l.recursoId)
                      .map((l) => ({ material: nombreRecurso(l.recursoId), cantidad: l.cantidad, comentario: l.comentario })),
                    destino: nDestino,
                    urgencia: URGENCIA[nUrgencia].texto,
                    expediente: exp?.codigo ?? "",
                  }}
                  onAplicar={setNNota}
                />
              </div>
              <Textarea id="pm-nota" className="min-h-20 mt-1" placeholder="Propósito del pedido y consecuencia si no llega a tiempo" value={nNota ?? ""} onChange={(e) => setNNota(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="tap" onClick={() => setDlgNuevo(false)}>
              Cancelar
            </Button>
            <Button className="tap" onClick={registrarPedido} disabled={guardando}>
              {guardando ? "Guardando…" : "Registrar pedido"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* diálogo: rechazo con resolución */}
      <Dialog open={dlgRechazo !== null} onOpenChange={(o) => !o && setDlgRechazo(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rechazar pedido N.º {dlgRechazo?.numero}</DialogTitle>
            <DialogDescription>La resolución queda registrada en el pedido y en la bitácora.</DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="pm-resolucion" className="text-xs">Resolución</Label>
            <Textarea id="pm-resolucion" className="min-h-20 mt-1" placeholder="Motivo del rechazo e indicación al solicitante" value={resolucion ?? ""} onChange={(e) => setResolucion(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" className="tap" onClick={() => setDlgRechazo(null)}>
              Cancelar
            </Button>
            <Button variant="outline-danger" className="tap" onClick={rechazar}>
              Rechazar pedido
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
      <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--heading-ink)]">Pedidos de materiales</h1>
      <p className="text-sm text-muted-foreground">
        Solicitudes desde campo con líneas por recurso, urgencia y nota (asistente IA); aprobación del Líder y entrega por almacén.
      </p>
    </div>
  );
}
