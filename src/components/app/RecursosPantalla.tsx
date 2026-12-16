"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Download, Search } from "lucide-react";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { puedeVerReporte, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { descargar, fmtFecha, fmtNum, fmtUSD } from "@/lib/pwa/format";
import { AlertaTexto, Bloque, CabeceraPantalla, Cifra, Tarjeta, Vacio } from "./bits";
import { GraficoBarrasH } from "./charts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Recurso, ReporteDiario } from "@/lib/pwa/types";
import { crearCsv } from "./datosOficina";

const ETIQUETA: Record<Recurso["tipo"], string> = { material: "Material", equipo: "Equipo", subcontrata: "Subcontrata" };

type Movimiento = {
  reporteId: string;
  expedienteId: string;
  fecha: string;
  numero: number;
  cantidad: number;
};

export default function RecursosPantalla({ expedienteId }: { expedienteId?: string } = {}) {
  const { sesion, expedientes, version } = useApp();
  const puedeVerMontos = rutaPermitida(sesion.rol, "costos");
  const [recursos, setRecursos] = useState<Recurso[]>([]);
  const [reportes, setReportes] = useState<ReporteDiario[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [tipo, setTipo] = useState("todos");
  const expSel = expedienteId ?? "todos";
  const [soloUsados, setSoloUsados] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);
  const codigoPorObra = useMemo(() => new Map(expedientes.map((exp) => [exp.id, exp.codigo])), [expedientes]);
  const filtroExp = codigoPorObra.has(expSel) ? expSel : "todos";

  useEffect(() => {
    let vigente = true;
    void Promise.all([repo.getRecursos(), repo.getReportes()]).then(([catalogo, todos]) => {
      if (!vigente) return;
      setRecursos(catalogo);
      setReportes(todos);
      setError(false);
    }).catch(() => { if (vigente) setError(true); }).finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [version]);

  const consumo = useMemo(() => {
    const porRecurso = new Map<string, Movimiento[]>();
    for (const r of reportes) {
      if (r.estado !== "validado" || !puedeVerReporte(sesion, r) || !codigoPorObra.has(r.expedienteId) || (filtroExp !== "todos" && r.expedienteId !== filtroExp)) continue;
      const porReporte = new Map<string, number>();
      for (const m of r.recursos?.materiales ?? []) porReporte.set(m.recursoId, (porReporte.get(m.recursoId) ?? 0) + m.cantidad);
      for (const e of r.recursos?.equipos ?? []) porReporte.set(e.recursoId, (porReporte.get(e.recursoId) ?? 0) + e.horas);
      for (const [id, cantidad] of porReporte) {
        if (!cantidad) continue;
        const movimientos = porRecurso.get(id) ?? [];
        movimientos.push({ reporteId: r.id, expedienteId: r.expedienteId, fecha: r.fecha, numero: r.numero, cantidad });
        porRecurso.set(id, movimientos);
      }
    }
    return porRecurso;
  }, [reportes, sesion, codigoPorObra, filtroExp]);

  const q = busqueda.trim().toLocaleLowerCase();
  const lista = recursos.flatMap((recurso) => {
    if (recurso.expedienteId && (!codigoPorObra.has(recurso.expedienteId) || (filtroExp !== "todos" && recurso.expedienteId !== filtroExp))) return [];
    const movimientos = consumo.get(recurso.id) ?? [];
    if ((tipo !== "todos" && recurso.tipo !== tipo) || !recurso.nombre.toLocaleLowerCase().includes(q) || (soloUsados && !movimientos.length)) return [];
    const cantidad = movimientos.reduce((suma, movimiento) => suma + movimiento.cantidad, 0);
    const costo = recurso.precio == null ? null : cantidad * recurso.precio;
    return [{ recurso, movimientos, cantidad, costo }];
  });
  const registrados = lista.filter((r) => r.movimientos.length > 0);
  const reportesFuente = new Set(registrados.flatMap((r) => r.movimientos.map((m) => m.reporteId))).size;
  const costoTotal = registrados.reduce((suma, r) => suma + (r.costo ?? 0), 0);
  const sinTarifa = registrados.filter((r) => r.costo === null).length;
  const ranking = registrados
    .map((r) => ({ etiqueta: r.recurso.nombre, valor: puedeVerMontos ? r.costo ?? 0 : r.movimientos.length }))
    .filter((d) => d.valor > 0).sort((a, b) => b.valor - a.valor).slice(0, 7);

  const exportar = () => {
    if (!rutaPermitida(sesion.rol, "recursos") || !lista.length) return;
    descargar(`recursos-${codigoPorObra.get(filtroExp) ?? "obras-visibles"}.csv`, crearCsv([
      ["Recurso", "Tipo", "Unidad", "Cantidad validada", "Reportes fuente", ...(puedeVerMontos ? ["Tarifa referencial (USD)", "Costo referencial (USD)"] : [])],
      ...lista.map(({ recurso, cantidad, costo, movimientos }) => [recurso.nombre, ETIQUETA[recurso.tipo], recurso.unidad, cantidad, movimientos.length, ...(puedeVerMontos ? [recurso.precio, costo] : [])]),
    ]));
  };

  return (
    <div className="space-y-5">
      <CabeceraPantalla titulo="Recursos" detalle="Consulta el catálogo y rastrea el consumo hasta los reportes diarios validados." accion={lista.length > 0 && <Button type="button" variant="outline" onClick={exportar}><Download aria-hidden="true" /> Descargar CSV</Button>} />
      <Tarjeta className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="min-w-0">
            <Label htmlFor="rec-exp">Expediente</Label>
            <Select value={filtroExp} onValueChange={(id) => { window.location.hash = id === "todos" ? "#/recursos" : "#/recursos/" + id; }}>
              <SelectTrigger id="rec-exp" className="tap mt-1 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todas las obras visibles</SelectItem>
                {expedientes.map((exp) => <SelectItem key={exp.id} value={exp.id}>{exp.codigo} · {exp.adjudicacion.oc}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="rec-tipo">Tipo de recurso</Label>
            <Select value={tipo} onValueChange={setTipo}>
              <SelectTrigger id="rec-tipo" className="tap mt-1 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos los tipos</SelectItem>
                {Object.entries(ETIQUETA).map(([valor, etiqueta]) => <SelectItem key={valor} value={valor}>{etiqueta}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="rec-busqueda">Buscar</Label>
            <div className="relative mt-1"><Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input id="rec-busqueda" className="tap ps-9" placeholder="Nombre del recurso" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} /></div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
          <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={soloUsados} onChange={(e) => setSoloUsados(e.target.checked)} /> Solo con consumo validado</label>
          {filtroExp !== "todos" && rutaPermitida(sesion.rol, "expediente") && <Button asChild variant="ghost" size="sm"><a href={`#/expediente/${filtroExp}`}>Abrir expediente <ArrowUpRight aria-hidden="true" /></a></Button>}
        </div>
      </Tarjeta>

      {error ? <AlertaTexto>No se pudo cargar el catálogo de recursos.</AlertaTexto> : cargando ? <Vacio>Cargando recursos…</Vacio> : !lista.length ? <Vacio>No hay recursos que coincidan con los filtros.</Vacio> : <>
        <div className="grid gap-3 sm:grid-cols-3">
          <Cifra etiqueta="Recursos en la vista" valor={lista.length} sub={`${registrados.length} con consumo validado`} />
          <Cifra etiqueta="Reportes fuente" valor={reportesFuente} sub={codigoPorObra.get(filtroExp) ?? "Todas las obras visibles"} />
          {puedeVerMontos && <Cifra etiqueta="Costo referencial" valor={registrados.length > sinTarifa ? fmtUSD(costoTotal) : "—"} sub={sinTarifa > 0 ? `${sinTarifa} recursos sin tarifa` : "USD · según el catálogo"} />}
        </div>

        {ranking.length > 0 && <Bloque titulo={puedeVerMontos ? "Recursos de mayor costo referencial" : "Recursos con más reportes de consumo"}>
          <Tarjeta><GraficoBarrasH datos={ranking} formato={puedeVerMontos ? fmtUSD : (n) => `${n} ${n === 1 ? "reporte" : "reportes"}`} aria={puedeVerMontos ? "Costo referencial por recurso" : "Cantidad de reportes por recurso"} /></Tarjeta>
        </Bloque>}

        <Bloque titulo="Catálogo y trazabilidad">
          <div className="grid gap-3 xl:grid-cols-2">
            {lista.map(({ recurso, cantidad, movimientos, costo }) => (
              <Tarjeta key={recurso.id} className="flex min-w-0 flex-col gap-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><h3 className="font-semibold">{recurso.nombre}</h3><p className="text-xs text-muted-foreground">{ETIQUETA[recurso.tipo]} · {recurso.unidad}</p></div>
                  <div className="text-right"><p className="font-semibold tnum">{fmtNum(cantidad)} {recurso.unidad}</p><p className="text-xs text-muted-foreground">Consumo validado</p></div>
                </div>
                {puedeVerMontos && <p className="text-xs text-muted-foreground">Tarifa {fmtUSD(recurso.precio)} · Costo {fmtUSD(costo)}</p>}
                {movimientos.length > 0 ? (
                  <details className="border-t">
                    <summary className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium text-accent-foreground">Ver {movimientos.length} {movimientos.length === 1 ? "reporte fuente" : "reportes fuente"}</summary>
                    <ul className="divide-y">
                      {[...movimientos].sort((a, b) => b.fecha.localeCompare(a.fecha)).map((m) => (
                        <li key={m.reporteId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                          <a href={`#/reporte/${m.reporteId}`} className="inline-flex items-center gap-1 font-medium text-accent-foreground underline-offset-4 hover:underline">
                            {codigoPorObra.get(m.expedienteId)} · Reporte {m.numero} <ArrowUpRight className="size-3.5" aria-hidden="true" />
                          </a>
                          <span className="tnum text-muted-foreground">{fmtFecha(m.fecha)} · {fmtNum(m.cantidad)} {recurso.unidad}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : <p className="mt-auto border-t pt-2 text-xs text-muted-foreground">Sin consumo en esta selección.</p>}
              </Tarjeta>
            ))}
          </div>
        </Bloque>
      </>}
    </div>
  );
}
