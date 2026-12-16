"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, CircleX, Clock3, Coins, Eye, PackageCheck, PackageSearch, Plus, Send, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { useConfirmar } from "./Confirmacion";
import { AlertaTexto, CabeceraPantalla, Cifra, Tarjeta, Vacio } from "./bits";
import AsistenteIA from "./AsistenteIA";
import * as repo from "@/lib/pwa/repository";
import { rutaPermitida } from "@/lib/pwa/domain/permisos";
import { fmtFecha, fmtUSD, uuid } from "@/lib/pwa/format";
import type { PedidoMaterial, Recurso, Usuario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Urgencia = PedidoMaterial["urgencia"];
type EstadoPedido = PedidoMaterial["estado"];

const URGENCIA = {
  normal: { texto: "Normal", clase: "estado-borrador" },
  alta: { texto: "Alta", clase: "estado-pendiente" },
  critica: { texto: "Crítica", clase: "estado-conflicto" },
};
const ESTADO = {
  pendiente: { texto: "Pendiente", clase: "estado-pendiente", icono: Clock3 },
  aprobado: { texto: "Aprobado", clase: "estado-validado", icono: BadgeCheck },
  rechazado: { texto: "Rechazado", clase: "estado-conflicto", icono: CircleX },
  entregado: { texto: "Entregado", clase: "estado-enviado", icono: PackageCheck },
};

function Estado({ valor }: { valor: EstadoPedido }) {
  const { icono: Icono, texto, clase } = ESTADO[valor];
  return <span className={`estado ${clase}`}><Icono className="size-3.5" aria-hidden /> {texto}</span>;
}

interface LineaForm {
  recursoId: string;
  cantidad: string;
  comentario: string;
}
const lineaVacia = (): LineaForm => ({ recursoId: "", cantidad: "", comentario: "" });
const numero = (valor: string) => /^\d+(?:[.,]\d+)?$/.test(valor.trim()) ? Number(valor.replace(",", ".")) : NaN;
const cantidadValida = (valor: string) => Number.isFinite(numero(valor)) && numero(valor) > 0;

export default function PantallaMateriales() {
  const confirmar = useConfirmar();
  const { sesion, hoy, bump, expedientes, expedienteActual } = useApp();
  const exp = expedienteActual ?? expedientes[0];
  const expId = exp?.id ?? "";
  const [pedidos, setPedidos] = useState<PedidoMaterial[]>([]);
  const [materiales, setMateriales] = useState<Recurso[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [carga, setCarga] = useState<"espera" | "lista" | "error">("espera");
  const [intento, setIntento] = useState(0);
  const [filtro, setFiltro] = useState("todos");
  const [detalle, setDetalle] = useState<PedidoMaterial | null>(null);
  const [rechazando, setRechazando] = useState(false);
  const [resolucion, setResolucion] = useState("");
  const [dlgNuevo, setDlgNuevo] = useState(false);
  const [nDestino, setNDestino] = useState("");
  const [nUrgencia, setNUrgencia] = useState<Urgencia>("normal");
  const [nLineas, setNLineas] = useState<LineaForm[]>([lineaVacia()]);
  const [nNota, setNNota] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [validar, setValidar] = useState(false);

  useEffect(() => {
    let vigente = true;
    Promise.all([repo.getPedidos(), repo.getRecursos(expId), repo.getUsuarios()]).then(([ps, rs, us]) => {
      if (!vigente) return;
      setPedidos(ps);
      setMateriales(rs.filter((r) => r.tipo === "material"));
      setUsuarios(us);
      setCarga("lista");
    }).catch(() => { if (vigente) setCarga("error"); });
    return () => { vigente = false; };
  }, [intento, expId]);

  const recurso = (id: string) => materiales.find((r) => r.id === id);
  const nombreUsuario = (id?: string | null) => usuarios.find((u) => u.id === id)?.nombre ?? id ?? "—";
  const puedePedir = ["jefe_obra", "supervisor_frente", "lider_proyecto"].includes(sesion.rol);
  const puedeResolver = sesion.rol === "lider_proyecto" && exp?.liderId === sesion.id;
  const verCosto = rutaPermitida(sesion.rol, "costos");

  const delExpediente = pedidos.filter((p) => p.expedienteId === expId).sort((a, b) => b.numero - a.numero);
  const visibles = delExpediente.filter((p) => filtro === "todos" || p.estado === filtro);
  const montoPedido = (p: PedidoMaterial) => p.lineas.reduce((s, l) => s + l.cantidad * (recurso(l.recursoId)?.precio ?? 0), 0);
  const pendientes = delExpediente.filter((p) => p.estado === "pendiente");
  const aprobados = delExpediente.filter((p) => p.estado === "aprobado").length;
  const entregados = delExpediente.filter((p) => p.estado === "entregado").length;
  const criticos = pendientes.filter((p) => p.urgencia === "critica").length;
  const siguienteNumero = (delExpediente[0]?.numero ?? 0) + 1;
  const abrirNuevo = () => {
    setNDestino("");
    setNUrgencia("normal");
    setNLineas([lineaVacia()]);
    setNNota("");
    setValidar(false);
    setDlgNuevo(true);
  };

  const setLinea = (i: number, cambios: Partial<LineaForm>) => {
    setNLineas((ls) => ls.map((l, ix) => (ix === i ? { ...l, ...cambios } : l)));
  };
  const registrarPedido = async () => {
    if (guardando || !puedePedir || !expId) return;
    setValidar(true);
    const incompleta = nLineas.findIndex((l) => !l.recursoId || !cantidadValida(l.cantidad));
    if (!nDestino.trim() || incompleta >= 0) {
      const id = !nDestino.trim() ? "pm-destino" : !nLineas[incompleta].recursoId ? "pm-material-" + incompleta : "pm-cantidad-" + incompleta;
      document.getElementById(id)?.focus();
      toast.error("Completa el destino y todas las líneas antes de registrar el pedido.");
      return;
    }
    const lineas = nLineas.map((l) => ({ recursoId: l.recursoId, cantidad: numero(l.cantidad), comentario: l.comentario.trim() }));
    setGuardando(true);
    try {
      const actuales = await repo.getPedidos();
      const numeroActual = actuales.filter((p) => p.expedienteId === expId).reduce((m, p) => Math.max(m, p.numero), 0) + 1;
      const pedido: PedidoMaterial = {
        id: uuid(), expedienteId: expId, numero: numeroActual, fecha: hoy, solicitanteId: sesion.id,
        destino: nDestino.trim(), lineas, urgencia: nUrgencia, nota: nNota.trim() || undefined, estado: "pendiente",
      };
      const registrado = await repo.guardarPedido(pedido, sesion, `Pedido N.º ${pedido.numero} · Prioridad ${URGENCIA[nUrgencia].texto.toLowerCase()}`);
      setPedidos([...actuales, registrado]);
      setFiltro("todos");
      bump();
      setDlgNuevo(false);
      toast.success(`Pedido N.º ${pedido.numero} registrado y pendiente de aprobación`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo registrar el pedido");
    } finally {
      setGuardando(false);
    }
  };

  const resolver = async (p: PedidoMaterial, estado: Exclude<EstadoPedido, "pendiente">) => {
    if (!puedeResolver || guardando || p.expedienteId !== expId) return;
    if (estado === "rechazado" && !resolucion.trim()) {
      document.getElementById("pm-resolucion")?.focus();
      toast.error("Escribe el motivo del rechazo.");
      return;
    }
    if (estado !== "rechazado" && !await confirmar({
      titulo: estado === "aprobado" ? "Aprobar pedido" : "Confirmar entrega",
      mensaje: `Pedido N.º ${p.numero} · ${p.destino}${verCosto ? " · " + fmtUSD(montoPedido(p)) + " estimados" : ""}`,
      accion: estado === "aprobado" ? "Aprobar" : "Marcar como entregado",
    })) return;

    setGuardando(true);
    try {
      const solicitudes = await repo.getPedidos();
      const actual = solicitudes.find((x) => x.id === p.id && x.expedienteId === expId);
      if (!actual || actual.versionLocal !== p.versionLocal || actual.estado !== (estado === "entregado" ? "aprobado" : "pendiente")) {
        setPedidos(solicitudes);
        setDetalle(null);
        bump();
        toast.error("Este pedido ya cambió. Revisa el estado actualizado.");
        return;
      }
      const actualizado = await repo.guardarPedido({
        ...actual, estado, resueltoPorId: sesion.id,
        resolucion: estado === "rechazado" ? resolucion.trim() : actual.resolucion,
      }, sesion, `Pedido N.º ${p.numero} · ${ESTADO[estado].texto}`);
      setPedidos(solicitudes.map((x) => x.id === p.id ? actualizado : x));
      setDetalle(null);
      bump();
      if (estado !== "entregado") {
        await repo.registrarBitacora(sesion, "pedidos", p.id, estado === "aprobado" ? "aprobar" : "rechazar",
          `Pedido N.º ${p.numero} ${ESTADO[estado].texto.toLowerCase()}${estado === "rechazado" ? " · " + resolucion.trim() : ""}`
        ).catch(() => toast.warning("Se guardó la decisión, pero falló la anotación adicional en bitácora."));
      }
      toast.success(`Pedido N.º ${p.numero} ${ESTADO[estado].texto.toLowerCase()}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar el pedido");
    } finally {
      setGuardando(false);
    }
  };

  if (!exp) return <Vacio>No hay expedientes disponibles.</Vacio>;
  if (carga === "espera") return <p role="status">Cargando los pedidos…</p>;
  if (carga === "error") return <AlertaTexto>No se pudieron cargar los pedidos. <Button variant="outline" onClick={() => { setCarga("espera"); setIntento((n) => n + 1); }}>Reintentar</Button></AlertaTexto>;

  return (
    <div className="space-y-5">
      <CabeceraPantalla titulo="Pedidos de materiales" detalle="Consulta qué se pidió, el destino de cada entrega y la decisión del Líder de Proyecto."
        accion={puedePedir && <Button onClick={abrirNuevo}><Plus aria-hidden />Nuevo pedido</Button>} />

      <Tarjeta className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="pm-exp">Expediente</Label>
          <Select value={expId} onValueChange={(id) => { window.location.hash = "#/materiales/" + id; }}>
            <SelectTrigger id="pm-exp" className="tap w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{expedientes.map((e) => (
              <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.nombre}</SelectItem>
            ))}</SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="pm-filtro">Estado del pedido</Label>
          <Select value={filtro} onValueChange={setFiltro}>
            <SelectTrigger id="pm-filtro" className="tap w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos los estados</SelectItem>
              {Object.entries(ESTADO).map(([k, valor]) => <SelectItem value={k} key={k}>{valor.texto}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </Tarjeta>

      <div className="grid gap-3 sm:grid-cols-3">
        <Cifra etiqueta="Por aprobar" valor={pendientes.length} sub={`${delExpediente.length} pedidos en la obra`} tono="ámbar" icono={PackageSearch} />
        <Cifra etiqueta="Por entregar" valor={aprobados} sub="Pedidos ya aprobados" tono="teal" icono={BadgeCheck} />
        {verCosto ? (
          <Cifra etiqueta="Pendiente estimado" valor={fmtUSD(pendientes.reduce((s, p) => s + montoPedido(p), 0))} sub="Según precios de lista" icono={Coins} />
        ) : (
          <Cifra etiqueta="Entregados" valor={entregados} sub="Entregas confirmadas" icono={PackageCheck} />
        )}
      </div>
      {criticos > 0 && <AlertaTexto>{criticos === 1 ? "Un pedido crítico espera aprobación." : `${criticos} pedidos críticos esperan aprobación.`}</AlertaTexto>}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Pedidos de {exp.codigo} · {visibles.length}</h2>
        {!visibles.length ? <Vacio>{delExpediente.length ? "No hay pedidos en este estado." : "Aún no se han registrado pedidos en esta obra."}</Vacio> : (
          <div className="max-h-[32rem] overflow-auto rounded-xl border bg-card">
            <table className="tabla-monocroma w-full min-w-[700px]" aria-label="Pedidos de materiales">
              <thead><tr>
                <th>Pedido</th><th className="text-left">Destino y solicitante</th>
                <th>Urgencia</th><th>Estado</th>{verCosto && <th>Estimado</th>}<th>Acciones</th>
              </tr></thead>
              <tbody>{visibles.map((p) => (
                <tr key={p.id}>
                  <td className="tnum"><strong className="block">N.º {p.numero}</strong><span className="text-xs text-muted-foreground">{fmtFecha(p.fecha)}</span></td>
                  <td className="max-w-xs whitespace-normal text-left">
                    <strong className="block">{p.destino}</strong><span className="text-xs text-muted-foreground">{nombreUsuario(p.solicitanteId)}</span>
                  </td>
                  <td><span className={`estado ${URGENCIA[p.urgencia].clase}`}>{p.urgencia === "critica" && <TriangleAlert aria-hidden className="size-3.5" />}{URGENCIA[p.urgencia].texto}</span></td>
                  <td><Estado valor={p.estado} /></td>
                  {verCosto && <td className="tnum font-medium">{fmtUSD(montoPedido(p))}</td>}
                  <td>
                    <Button size="sm" variant="outline" onClick={() => { setDetalle(p); setRechazando(false); setResolucion(""); }}>
                      <Eye aria-hidden />{puedeResolver && ["pendiente", "aprobado"].includes(p.estado) ? "Revisar" : "Ver detalle"}
                      <span className="sr-only">pedido {p.numero}</span>
                    </Button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      <Dialog open={!!detalle} onOpenChange={(o) => { if (!o && !guardando) setDetalle(null); }}>
        {detalle && <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Pedido N.º {detalle.numero} · {exp.codigo}</DialogTitle>
            <DialogDescription>{fmtFecha(detalle.fecha)} · {nombreUsuario(detalle.solicitanteId)}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Estado valor={detalle.estado} />
            <span className={`estado ${URGENCIA[detalle.urgencia].clase}`}>Urgencia {URGENCIA[detalle.urgencia].texto.toLowerCase()}</span>
          </div>
          <section className="min-w-0 space-y-2 break-words text-sm">
            <h3 className="font-semibold">Destino de entrega</h3>
            <p>{detalle.destino}</p>
            <h3 className="pt-1 font-semibold">Materiales solicitados</h3>
            <ul className="divide-y rounded-lg border">
              {detalle.lineas.map((linea, i) => {
                const material = recurso(linea.recursoId);
                return (
                  <li className="flex flex-wrap items-baseline justify-between gap-2 p-3" key={i}>
                    <div className="min-w-0">
                      <strong>{material?.nombre ?? linea.recursoId}</strong>
                      <p className="tnum">{linea.cantidad} {material?.unidad}</p>
                      {linea.comentario && <p className="text-muted-foreground">{linea.comentario}</p>}
                    </div>
                    {verCosto && <span className="tnum">{fmtUSD((material?.precio ?? 0) * linea.cantidad)}</span>}
                  </li>
                );
              })}
            </ul>
            {verCosto && <p className="tnum text-right font-semibold">Total estimado · {fmtUSD(montoPedido(detalle))}</p>}
            {detalle.nota && <p className="whitespace-pre-wrap rounded-lg bg-muted p-3">{detalle.nota}</p>}
            {detalle.resueltoPorId && <p className="text-muted-foreground">Revisado por {nombreUsuario(detalle.resueltoPorId)}</p>}
            {detalle.resolucion && <p className="whitespace-pre-wrap">{detalle.resolucion}</p>}
          </section>
          {rechazando && <div className="space-y-1.5">
            <Label htmlFor="pm-resolucion">Motivo del rechazo</Label>
            <Textarea autoFocus id="pm-resolucion" className="min-h-24" placeholder="Indica qué debe corregir el solicitante."
              value={resolucion} onChange={(e) => setResolucion(e.target.value)} disabled={guardando} />
          </div>}
          <DialogFooter className="flex-wrap">
            <Button variant="outline" onClick={() => { if (rechazando) setRechazando(false); else setDetalle(null); }} disabled={guardando}>{rechazando ? "Cancelar" : "Cerrar"}</Button>
            {puedeResolver && detalle.estado === "pendiente" && <>
              <Button variant={rechazando ? "destructive" : "outline-danger"} disabled={guardando}
                onClick={() => { if (rechazando) void resolver(detalle, "rechazado"); else setRechazando(true); }}>
                <CircleX aria-hidden />{rechazando ? "Rechazar pedido" : "Rechazar"}
              </Button>
              {!rechazando && <Button variant="success" onClick={() => resolver(detalle, "aprobado")} disabled={guardando}>
                <BadgeCheck aria-hidden />Aprobar
              </Button>}
            </>}
            {puedeResolver && detalle.estado === "aprobado" && (
              <Button onClick={() => resolver(detalle, "entregado")} disabled={guardando}><PackageCheck aria-hidden />Marcar entregado</Button>
            )}
          </DialogFooter>
        </DialogContent>}
      </Dialog>

      <Dialog open={dlgNuevo} onOpenChange={(o) => { if (!guardando) setDlgNuevo(o); }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Nuevo pedido N.º {siguienteNumero}</DialogTitle>
            <DialogDescription>{exp.codigo} · {exp.adjudicacion.oc} · {fmtFecha(hoy)}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="pm-destino">Destino de entrega</Label>
              <Input id="pm-destino" className="tap" placeholder="Ej. Almacén de la plataforma XP" value={nDestino}
                onChange={(e) => setNDestino(e.target.value)} disabled={guardando} aria-invalid={validar && !nDestino.trim()} />
              {validar && !nDestino.trim() && <p className="text-xs text-destructive">Indica dónde recibir los materiales.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pm-urgencia">Urgencia</Label>
              <Select value={nUrgencia} onValueChange={(v) => setNUrgencia(v as Urgencia)} disabled={guardando}>
                <SelectTrigger id="pm-urgencia" className="tap w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(URGENCIA).map(([k, v]) => <SelectItem key={k} value={k}>{v.texto}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="min-w-0 space-y-3">
            {nLineas.map((l, i) => {
              const material = recurso(l.recursoId);
              const errorCantidad = (validar || !!l.cantidad) && !cantidadValida(l.cantidad);
              return (
                <fieldset key={i} disabled={guardando} className="min-w-0 space-y-3 rounded-xl border bg-muted/30 p-3">
                  <legend className="sr-only">Línea {i + 1}</legend>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">Línea {i + 1}</h3>
                    {verCosto && material && cantidadValida(l.cantidad) && (
                      <span className="tnum text-sm font-medium">Estimado · {fmtUSD((material.precio ?? 0) * numero(l.cantidad))}</span>
                    )}
                    {nLineas.length > 1 && <Button variant="outline-danger" size="sm" aria-label={`Quitar línea ${i + 1}`}
                      onClick={() => setNLineas((ls) => ls.filter((_, ix) => ix !== i))}><Trash2 aria-hidden />Quitar</Button>}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor={`pm-material-${i}`}>Material</Label>
                      <Select value={l.recursoId} onValueChange={(v) => setLinea(i, { recursoId: v })} disabled={guardando}>
                        <SelectTrigger id={`pm-material-${i}`} className="tap w-full bg-card" aria-invalid={validar && !l.recursoId}>
                          <SelectValue placeholder="Selecciona un material" />
                        </SelectTrigger>
                        <SelectContent>{materiales.map((r) => (
                          <SelectItem key={r.id} value={r.id}>{r.nombre} ({r.unidad})</SelectItem>
                        ))}</SelectContent>
                      </Select>
                      {validar && !l.recursoId && <p className="text-xs text-destructive">Selecciona un material.</p>}
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor={`pm-cantidad-${i}`}>Cantidad{material && ` (${material.unidad})`}</Label>
                      <Input id={`pm-cantidad-${i}`} inputMode="decimal" className="tap tnum bg-card" placeholder="0.00"
                        value={l.cantidad} onChange={(e) => setLinea(i, { cantidad: e.target.value })} aria-invalid={errorCantidad} />
                      {errorCantidad && <p className="text-xs text-destructive">Debe ser mayor que cero.</p>}
                    </div>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor={`pm-comentario-${i}`}>Comentario (opcional)</Label>
                    <Input id={`pm-comentario-${i}`} className="tap bg-card" placeholder="Especificación o uso previsto"
                      value={l.comentario} onChange={(e) => setLinea(i, { comentario: e.target.value })} />
                  </div>
                </fieldset>
              );
            })}
            <Button variant="outline" size="sm" disabled={guardando} onClick={() => {
              setNLineas((ls) => [...ls, lineaVacia()]);
              requestAnimationFrame(() => document.getElementById("pm-material-" + nLineas.length)?.focus());
            }}><Plus aria-hidden />Agregar línea</Button>
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="pm-nota">Nota del pedido (opcional)</Label>
              <AsistenteIA tarea="pedido" titulo="Nota del pedido"
                contexto={{
                  lineas: nLineas.filter((l) => l.recursoId).map((l) => ({
                    material: recurso(l.recursoId)?.nombre, cantidad: l.cantidad, comentario: l.comentario,
                  })),
                  destino: nDestino, urgencia: URGENCIA[nUrgencia].texto, expediente: exp.codigo,
                }} onAplicar={setNNota} />
            </div>
            <Textarea id="pm-nota" className="min-h-20" placeholder="Explica el propósito del pedido y cuándo se necesita."
              value={nNota} onChange={(e) => setNNota(e.target.value)} disabled={guardando} />
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={guardando} onClick={() => setDlgNuevo(false)}>Cancelar</Button>
            <Button onClick={registrarPedido} disabled={guardando}><Send aria-hidden />{guardando ? "Guardando…" : "Registrar pedido"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
