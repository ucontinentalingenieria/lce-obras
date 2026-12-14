"use client";

/*
 * Lista de reportes diarios, filtrable por estado, frente, expediente y OC
 * (observaciones 3 y 5). Cada ficha identifica el expediente y la orden de
 * compra a la que pertenece, para no perder contexto en la vista de conjunto.
 */
import { useEffect, useMemo, useState } from "react";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { filtroExpedientesPorRol } from "@/lib/pwa/domain/permisos";
import { fmtPct, fmtFecha } from "@/lib/pwa/format";
import { CabeceraPantalla, EstadoChip, Tarjeta, Vacio } from "./bits";
import { ArrowUpRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Expediente, ReporteDiario } from "@/lib/pwa/types";

export default function ReportesLista() {
  const { sesion } = useApp();
  const [reportes, setReportes] = useState<ReporteDiario[]>([]);
  const [expedientes, setExpedientes] = useState<Expediente[]>([]);
  const [filtroEstado, setFiltroEstado] = useState("todos");
  const [filtroFrente, setFiltroFrente] = useState("todos");
  const [filtroExpediente, setFiltroExpediente] = useState("todos");
  const [filtroOC, setFiltroOC] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const esCampo = sesion.rol === "jefe_obra" || sesion.rol === "supervisor_frente";

  useEffect(() => {
    void (async () => {
      const mios = filtroExpedientesPorRol(sesion, await repo.getExpedientes());
      const ids = new Set(mios.map((e) => e.id));
      setExpedientes(mios);
      /* el supervisor solo ve su frente */
      setReportes((await repo.getReportes()).filter((r) => ids.has(r.expedienteId) && (!sesion.frente || r.frente === sesion.frente)));
    })();
  }, [sesion]);

  /* OCs distintas de los expedientes visibles (para el filtro) + mapa id → expediente */
  const mapaExps = useMemo(() => new Map(expedientes.map((e) => [e.id, e] as const)), [expedientes]);
  const ocs = useMemo(
    () => [...new Set(expedientes.map((e) => e.adjudicacion.oc).filter(Boolean))].sort(),
    [expedientes]
  );

  const lista = useMemo(() => {
    const expDe = (id: string) => mapaExps.get(id);
    return (
      reportes
        .filter((r) => filtroEstado === "todos" || r.estado === filtroEstado)
        .filter((r) => filtroFrente === "todos" || r.frente === filtroFrente)
        .filter((r) => filtroExpediente === "todos" || r.expedienteId === filtroExpediente)
        .filter((r) => filtroOC === "todos" || expDe(r.expedienteId)?.adjudicacion.oc === filtroOC)
        .filter((r) => {
          if (!busqueda.trim()) return true;
          const q = busqueda.toLowerCase();
          const exp = expDe(r.expedienteId);
          return (
            String(r.numero) === q ||
            r.id.toLowerCase().includes(q) ||
            (exp?.codigo ?? "").toLowerCase().includes(q) ||
            (exp?.nombre ?? "").toLowerCase().includes(q) ||
            (exp?.adjudicacion.oc ?? "").toLowerCase().includes(q)
          );
        })
        .sort((a, b) => b.numero - a.numero || a.frente.localeCompare(b.frente))
    );
  }, [reportes, filtroEstado, filtroFrente, filtroExpediente, filtroOC, busqueda, mapaExps]);

  const enExpedientes = sesion.rol !== "supervisor_frente";
  const filtrado = [filtroEstado, filtroFrente, filtroExpediente, filtroOC].some((filtro) => filtro !== "todos") || busqueda.trim() !== "";
  const limpiarFiltros = () => {
    setFiltroEstado("todos");
    setFiltroFrente("todos");
    setFiltroExpediente("todos");
    setFiltroOC("todos");
    setBusqueda("");
  };

  return (
    <div className="space-y-5">
      <CabeceraPantalla
        titulo="Reportes diarios"
        accion={esCampo && <Button asChild className="tap"><a href="#/reporte/nuevo"><Plus aria-hidden="true" />Nuevo reporte</a></Button>}
      />

      <Tarjeta className="space-y-3">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-3 2xl:grid-cols-5">
        <div className="min-w-0 [&_[data-slot=select-trigger]]:w-full">
          <label className="text-xs text-muted-foreground" htmlFor="fe">Estado</label>
          <Select value={filtroEstado} onValueChange={setFiltroEstado}>
            <SelectTrigger id="fe" className="tap"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="borrador">Borrador</SelectItem>
              <SelectItem value="enviado">Enviado</SelectItem>
              <SelectItem value="devuelto">Devuelto</SelectItem>
              <SelectItem value="validado">Validado</SelectItem>
              <SelectItem value="rectificado">Rectificado</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 [&_[data-slot=select-trigger]]:w-full">
          <label className="text-xs text-muted-foreground" htmlFor="ff">Frente</label>
          <Select value={filtroFrente} onValueChange={setFiltroFrente}>
            <SelectTrigger id="ff" className="tap"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="civil">Civil y montaje</SelectItem>
              <SelectItem value="electromecanico">Electromecánico</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {enExpedientes && (
          <>
            <div className="min-w-0 [&_[data-slot=select-trigger]]:w-full">
              <label className="text-xs text-muted-foreground" htmlFor="fxp">Expediente</label>
              <Select value={filtroExpediente} onValueChange={(v) => { setFiltroExpediente(v); setFiltroOC("todos"); }}>
                <SelectTrigger id="fxp" className="tap"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos los expedientes</SelectItem>
                  {expedientes.map((e) => (
                    <SelectItem key={e.id} value={e.id}>{e.codigo}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0 [&_[data-slot=select-trigger]]:w-full">
              <label className="text-xs text-muted-foreground" htmlFor="foc">Orden de compra (OC)</label>
              <Select value={filtroOC} onValueChange={setFiltroOC}>
                <SelectTrigger id="foc" className="tap"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todas las OC</SelectItem>
                  {ocs.map((oc) => <SelectItem key={oc} value={oc}>{oc}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </>
        )}
        <div className="col-span-2 min-w-0 2xl:col-span-1">
          <label className="text-xs text-muted-foreground" htmlFor="fb">Buscar</label>
          <Input id="fb" className="tap" placeholder="N.º, expediente u OC…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        </div>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border pt-2 text-sm text-muted-foreground">
          <span className="tnum" role="status">{lista.length} {lista.length === 1 ? "reporte" : "reportes"}</span>
          {filtrado && <Button variant="ghost" size="sm" className="tap" onClick={limpiarFiltros}>Limpiar filtros</Button>}
        </div>
      </Tarjeta>

      {lista.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {lista.map((r) => {
            const exp = mapaExps.get(r.expedienteId);
            return (
              <Tarjeta key={r.id} enlace>
                <a href={`#/reporte/${r.id}`} className="block space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold tnum">Reporte N.º {r.numero}<ArrowUpRight className="size-3.5 text-accent-foreground" aria-hidden="true" /></span>
                    <EstadoChip estado={r.estado} />
                  </div>
                  {/* Observación 3: la ficha identifica a qué expediente y OC pertenece */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="estado estado-borrador text-[10px] font-semibold">{exp?.codigo ?? "—"}</span>
                    <span className="text-[10px] text-muted-foreground tnum">{exp?.adjudicacion.oc ?? ""}</span>
                  </div>
                  {exp && <div className="text-xs text-muted-foreground line-clamp-1">{exp.nombre}</div>}
                  <div className="text-xs text-muted-foreground">
                    {fmtFecha(r.fecha)} · {r.frente === "civil" ? "Civil y montaje" : "Electromecánico"} · {r.clima.condicion}
                    {r.paralizaciones.length ? ` · ${fmtNum2(r.paralizaciones.reduce((s, p) => s + p.horas, 0))} h paralizado` : ""}
                  </div>
                  <div className="text-xs tnum">
                    Avance día {fmtPct(r.avanceDia, 2)} · acumulado {fmtPct(r.avanceAcumulado, 2)}
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {r.evidencias.length > 0 && (
                      <span className="inline-flex items-center gap-1.5 text-[10px] text-muted-foreground tnum">
                        <span className="punto" style={{ background: "#145aff" }} />
                        {r.evidencias.length} foto(s)
                      </span>
                    )}
                    {r.rectificadoDe && <span className="estado estado-conflicto text-[10px]">Rectificación</span>}
                    {r.estado === "devuelto" && r.observaciones && (
                      <span className="text-[10px] text-[#b91c1c] line-clamp-1">Observado: {r.observaciones}</span>
                    )}
                  </div>
                </a>
              </Tarjeta>
            );
          })}
        </div>
      ) : (
        <Vacio>No hay reportes con ese filtro.</Vacio>
      )}
    </div>
  );
}

function fmtNum2(n: number) {
  return n.toLocaleString("en-US", { maximumFractionDigits: 1 });
}
