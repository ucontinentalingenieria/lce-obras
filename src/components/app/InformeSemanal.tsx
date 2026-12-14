"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, CalendarDays, ChartNoAxesCombined, ClipboardCheck, Download, Printer, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { resumirSemana, semanasDeObra } from "@/lib/pwa/domain/informeSemanal";
import { filtroExpedientesPorRol, puedeVerReporte } from "@/lib/pwa/domain/permisos";
import { descargar, fmtFecha, fmtNum, fmtPct } from "@/lib/pwa/format";
import * as repo from "@/lib/pwa/repository";
import type { LineaBase, ReporteDiario, Tareo } from "@/lib/pwa/types";
import { useApp } from "./AppRoot";
import { Bloque, CabeceraPantalla, Cifra, Tarjeta, Vacio } from "./bits";
import { GraficoBarrasDuales } from "./charts";
import { crearCsv } from "./datosOficina";

type Datos = { obra: string; lineas: LineaBase[]; reportes: ReporteDiario[]; tareos: Tareo[] };
const MOTIVOS: Record<string, string> = {
  tormenta_electrica: "Tormenta eléctrica", lluvia: "Lluvia", coordinacion_cliente: "Coordinación con el cliente",
  falta_permiso: "Falta de permiso", otros: "Otros",
};
const valorCsv = (valor: number | null) => valor === null ? null : Number((valor * 100).toFixed(2));

export default function InformeSemanal({ expedienteId }: { expedienteId?: string } = {}) {
  const { expedientes, sesion, version, hoy } = useApp();
  const verHoras = sesion.rol !== "cliente";
  const obras = useMemo(() => filtroExpedientesPorRol(sesion, expedientes).filter((e) => e.estado !== "BORRADOR"), [expedientes, sesion]);
  const [obraElegida, setObraElegida] = useState(expedienteId ?? "");
  const [semanaElegida, setSemanaElegida] = useState("");
  const [datos, setDatos] = useState<Datos>();
  const [error, setError] = useState("");
  const [reintento, setReintento] = useState(0);
  const obra = obras.find((e) => e.id === obraElegida) ?? obras[0];
  const obraId = obra?.id;

  useEffect(() => {
    if (!obraId) return;
    let vigente = true;
    void Promise.all([repo.getLineasBase(), repo.getReportes(), verHoras ? repo.getTareos() : Promise.resolve([])]).then(
      ([lineas, reportes, tareos]) => {
        if (!vigente) return;
        setDatos({ obra: obraId, lineas: lineas.filter((l) => l.expedienteId === obraId),
          reportes: reportes.filter((r) => r.expedienteId === obraId && puedeVerReporte(sesion, r)),
          tareos: tareos.filter((t) => t.expedienteId === obraId),
        });
        setError("");
      },
      () => { if (vigente) setError(obraId); },
    );
    return () => { vigente = false; };
  }, [obraId, version, sesion, verHoras, reintento]);

  const actual = datos?.obra === obraId ? datos : undefined;
  const linea = actual?.lineas.filter((l) => l.vigente).sort((a, b) => b.version - a.version)[0];
  const semanas = linea && actual ? semanasDeObra(linea.programado, actual.reportes.filter((r) => r.estado === "validado" && r.fecha <= hoy)).filter((s) => s.inicio <= hoy) : [];
  const semana = semanas.find((s) => String(s.numero) === semanaElegida) ?? semanas[semanas.length - 1];
  const informe = linea && actual && semana ? resumirSemana(linea, actual.lineas, actual.reportes, actual.tareos, semana, hoy) : undefined;
  const rango = semana ? `${fmtFecha(semana.inicio)} al ${fmtFecha(semana.fin)}` : "";

  const exportar = () => {
    if (!informe || !obra || !semana) return;
    descargar(`informe-${obra.codigo}-semana-${semana.numero}.csv`, crearCsv([
      ["Expediente", "Fecha", "Avance diario programado (%)", "Avance diario validado (%)", "Reportes validados", ...(verHoras ? ["Horas de tareo validado"] : [])],
      ...informe.filas.map((fila) => [obra.codigo, fila.fecha, valorCsv(fila.programado), valorCsv(fila.validado), fila.reportes.length, ...(verHoras ? [fila.horas] : [])]),
    ]));
  };

  return (
    <div className="space-y-5">
      <div className="no-print">
        <CabeceraPantalla titulo="Informe semanal" detalle="Compara el avance con la línea base y revisa los trabajos validados de la semana de obra."
          accion={informe && <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={exportar}><Download aria-hidden="true" /> Descargar CSV</Button>
            <Button onClick={() => window.print()}><Printer aria-hidden="true" /> Imprimir / guardar PDF</Button>
          </div>} />
      </div>

      {!obra ? <Vacio>No hay obras iniciadas para informar.</Vacio> : <>
        <Tarjeta className="no-print grid gap-3 sm:grid-cols-2 [&_[data-slot=select-trigger]]:w-full">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="informe-expediente">Expediente</Label>
            <Select value={obra.id} onValueChange={(id) => { setObraElegida(id); setSemanaElegida(""); }}>
              <SelectTrigger id="informe-expediente"><SelectValue /></SelectTrigger>
              <SelectContent>{obras.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.nombre}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {semana && <div className="min-w-0 space-y-1.5">
            <Label htmlFor="informe-semana">Semana de obra</Label>
            <Select value={String(semana.numero)} onValueChange={setSemanaElegida}>
              <SelectTrigger id="informe-semana"><SelectValue /></SelectTrigger>
              <SelectContent>{semanas.map((s) => <SelectItem key={s.numero} value={String(s.numero)}>Semana {s.numero} · {fmtFecha(s.inicio)} al {fmtFecha(s.fin)}</SelectItem>)}</SelectContent>
            </Select>
          </div>}
        </Tarjeta>

        {error === obra.id ? <Vacio>No se pudo abrir el informe. <Button variant="outline" onClick={() => { setError(""); setReintento((n) => n + 1); }}>Reintentar</Button></Vacio>
          : !actual ? <p className="py-10 text-center text-sm text-muted-foreground" role="status">Preparando el informe semanal…</p>
          : !linea ? <Vacio>La obra todavía no tiene una línea base vigente.</Vacio>
          : !informe || !semana ? <Vacio>Aún no hay semanas de obra para el corte {fmtFecha(hoy)}.</Vacio>
          : <article className="print-area space-y-5">
            <Tarjeta className="space-y-4">
              <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold">Semana {semana.numero} · {obra.nombre}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{obra.codigo} · {obra.adjudicacion.oc} · Línea base v{linea.version}</p>
                </div>
                <p className="inline-flex items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-xs font-semibold"><CalendarDays size={15} aria-hidden="true" />{rango}</p>
              </header>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Cifra etiqueta="Avance al inicio" valor={fmtPct(informe.inicio)} icono={Target} />
                <Cifra etiqueta="Avance validado al corte" valor={fmtPct(informe.avance)} icono={ChartNoAxesCombined} />
                <Cifra etiqueta="Programado al corte" valor={fmtPct(informe.programado)} icono={CalendarDays} />
                <Cifra etiqueta="Reportes validados" valor={informe.reportes} sub={`${informe.diasConReporte} días con reporte`} icono={ClipboardCheck} />
              </div>
              <p className="text-xs text-muted-foreground">Corte {fmtFecha(informe.corte)}{informe.desvioPp !== null ? ` · Desvío acumulado: ${informe.desvioPp > 0 ? "+" : ""}${fmtNum(informe.desvioPp, 1)} pp` : ""}{verHoras && informe.horas !== null ? ` · ${fmtNum(informe.horas, 1)} HH de tareo validado` : ""}</p>
            </Tarjeta>

            <Tarjeta className="space-y-3">
              <Bloque titulo="Avance diario de la semana" desc="Comparación de los incrementos diarios. El guion indica un día sin avance validado.">
                <div className="no-print">
                  <GraficoBarrasDuales aria="Avance diario programado frente al validado" alto={220}
                    nombreA="Programado" nombreB="Validado" formato={(v) => fmtPct(v, 1)}
                    datos={informe.filas.map((fila) => ({ etiqueta: fmtFecha(fila.fecha).slice(0, 5), a: fila.programado, b: fila.validado }))} />
                </div>
                <div className="overflow-auto rounded-lg border border-border">
                  <table className="tabla-monocroma print-table min-w-[22rem]" aria-label="Avance y reportes por día">
                    <thead><tr><th scope="col">Día</th><th scope="col">Programa</th><th scope="col">Validado</th><th scope="col">Reportes</th>{verHoras && <th scope="col">HH</th>}</tr></thead>
                    <tbody>{informe.filas.map((fila) => <tr key={fila.fecha}>
                      <td className="tnum whitespace-nowrap">{fmtFecha(fila.fecha)}</td><td className="tnum">{fmtPct(fila.programado)}</td><td className="tnum">{fmtPct(fila.validado)}</td>
                      <td className="tnum">{fila.reportes.length}</td>{verHoras && <td className="tnum">{fmtNum(fila.horas, 1)}</td>}
                    </tr>)}</tbody>
                  </table>
                </div>
              </Bloque>
            </Tarjeta>

            <Tarjeta>
              <Bloque titulo="Trabajos ejecutados">
                {!informe.partidas.length ? <p className="text-sm text-muted-foreground">Esta semana aún no tiene metrados validados.</p> :
                  <div className="overflow-auto rounded-lg border border-border">
                    <table className="tabla-monocroma print-table min-w-[21rem]" aria-label="Metrados de trabajos ejecutados">
                      <thead><tr><th scope="col">Partida</th><th scope="col">Descripción</th><th scope="col">Metrado</th><th scope="col">Unidad</th></tr></thead>
                      <tbody>{informe.partidas.map((p) => <tr key={p.codigo}><td>{p.codigo}</td><td>{p.descripcion}</td><td className="tnum">{fmtNum(p.metrado)}</td><td>{p.unidad}</td></tr>)}</tbody>
                    </table>
                  </div>}
              </Bloque>
            </Tarjeta>

            <div className="grid gap-4 lg:grid-cols-2">
              <Tarjeta><Bloque titulo="Paralizaciones">
                {!informe.paradas.length ? <p className="text-sm text-muted-foreground">No hay paralizaciones en los reportes validados.</p> :
                  <ul className="divide-y divide-border">{informe.paradas.map((p) => <li key={p.motivo} className="flex justify-between gap-2 py-2 text-sm"><span>{MOTIVOS[p.motivo] ?? p.motivo}</span><span className="tnum font-semibold">{fmtNum(p.horas, 1)} h</span></li>)}</ul>}
              </Bloque></Tarjeta>
              <Tarjeta><Bloque titulo="Evidencia fotográfica">
                {!informe.fotos.length ? <p className="text-sm text-muted-foreground">No hay fotografías en los reportes validados.</p> :
                  <ul className="divide-y divide-border">{informe.fotos.map((foto) => <li key={`${foto.reporteId}-${foto.id}`} className="py-2 text-sm">
                    <a href={`#/reporte/${foto.reporteId}`} className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline">{foto.pie || "Evidencia de obra"} <ArrowUpRight size={14} className="no-print shrink-0" aria-hidden="true" /></a>
                    <p className="text-xs text-muted-foreground">{fmtFecha(foto.fecha)}</p>
                  </li>)}</ul>}
              </Bloque></Tarjeta>
            </div>
          </article>}
      </>}
    </div>
  );
}
