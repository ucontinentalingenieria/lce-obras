"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, CalendarDays, ChartNoAxesCombined, ChevronLeft, ChevronRight, ClipboardCheck, Download, Printer, Target } from "lucide-react";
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
import { GraficoSeries } from "./charts";
import { crearCsv } from "./datosOficina";
import styles from "./Analitica.module.css";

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
  const [fechaElegida, setFechaElegida] = useState("");
  const [datos, setDatos] = useState<Datos>();
  const [error, setError] = useState("");
  const [reintento, setReintento] = useState(0);
  const obra = obraElegida ? obras.find((e) => e.id === obraElegida) : obras[0];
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
  const dia = informe?.filas.find((fila) => fila.fecha === fechaElegida)
    ?? informe?.filas.findLast((fila) => fila.reportes.length)
    ?? informe?.filas.at(-1);
  const fuentes = actual?.reportes.filter((r) => dia?.reportes.includes(r.id)) ?? [];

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

      {!obra ? <Vacio>{obraElegida
        ? <>El expediente solicitado no está disponible. <a className="font-medium text-primary underline" href="#/informe">Ver mis informes</a></>
        : "No hay obras iniciadas para informar."}</Vacio> : <>
        <Tarjeta className="no-print grid gap-3 items-end lg:grid-cols-2 [&_[data-slot=select-trigger]]:w-full">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="informe-expediente">Expediente</Label>
            <Select value={obra.id} onValueChange={(id) => { window.location.hash = "#/informe/" + id; setObraElegida(id); setSemanaElegida(""); setFechaElegida(""); }}>
              <SelectTrigger id="informe-expediente"><SelectValue /></SelectTrigger>
              <SelectContent>{obras.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.nombre}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {semana && <div className="min-w-0 space-y-1.5">
            <Label htmlFor="informe-semana">Semana de obra</Label>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="icon" aria-label="Semana anterior" disabled={semana.numero === 1}
                onClick={() => setSemanaElegida(String(semana.numero - 1))}><ChevronLeft aria-hidden="true" /></Button>
              <Select value={String(semana.numero)} onValueChange={setSemanaElegida}>
                <SelectTrigger id="informe-semana" className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                <SelectContent>{semanas.map((s) => <SelectItem key={s.numero} value={String(s.numero)}>Semana {s.numero} · {fmtFecha(s.inicio)} al {fmtFecha(s.fin)}</SelectItem>)}</SelectContent>
              </Select>
              <Button variant="outline" size="icon" aria-label="Semana siguiente" disabled={semana.numero === semanas.length}
                onClick={() => setSemanaElegida(String(semana.numero + 1))}><ChevronRight aria-hidden="true" /></Button>
            </div>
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
                <Cifra etiqueta="Avance validado al corte" valor={fmtPct(informe.avance)} icono={ChartNoAxesCombined} tono="teal" />
                <Cifra etiqueta="Programado al corte" valor={fmtPct(informe.programado)} icono={CalendarDays} />
                <Cifra etiqueta="Reportes validados" valor={informe.reportes} sub={`${informe.diasConReporte} de ${informe.filas.length} días con reporte`} icono={ClipboardCheck} />
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-muted-foreground tnum">
                <span>Corte {fmtFecha(informe.corte)}</span>
                {informe.desvioPp !== null && <span>Desvío acumulado <strong className={informe.desvioPp < 0 ? "text-destructive" : "text-success"}>
                  {informe.desvioPp > 0 ? "+" : ""}{fmtNum(informe.desvioPp, 1)} pp
                </strong></span>}
                {verHoras && informe.horas !== null && <span>{fmtNum(informe.horas, 1)} HH de tareo validado</span>}
              </div>
            </Tarjeta>

            <Tarjeta className="space-y-3">
              <Bloque titulo="Avance diario de la semana" desc="Cada barra muestra el avance de un día. El guion indica que falta el dato.">
                <div className={styles.comparativo}>
                  <GraficoSeries aria="Avance diario programado frente al validado" alto={214}
                    etiquetas={informe.filas.map((fila) => fmtFecha(fila.fecha).slice(0, 5))}
                    series={[
                      { nombre: "Programado", tipo: "barra", color: "var(--chart-1)", valores: informe.filas.map((fila) => fila.programado) },
                      { nombre: "Validado", tipo: "barra", color: "var(--chart-3)", valores: informe.filas.map((fila) => fila.validado) },
                    ]}
                    formato={(v) => fmtPct(v, 1)} tabla={false}
                    seleccion={informe.filas.findIndex((fila) => fila === dia)}
                    onSeleccionar={(i) => setFechaElegida(informe.filas[i].fecha)}
                    textoSeleccionar="" />
                <div className="overflow-auto self-start rounded-lg border border-border">
                  <table className={`tabla-monocroma print-table min-w-[22rem] ${styles.datosSemana}`} aria-label="Avance y reportes por día">
                    <thead><tr><th scope="col">Día</th><th scope="col">Programa</th><th scope="col">Validado</th><th scope="col">Reportes</th>{verHoras && <th scope="col">HH</th>}</tr></thead>
                    <tbody>{informe.filas.map((fila) => <tr key={fila.fecha} data-activo={dia === fila}>
                      <td className="tnum whitespace-nowrap">
                        <button type="button" aria-pressed={dia === fila} onClick={() => setFechaElegida(fila.fecha)}>{fmtFecha(fila.fecha)}</button>
                      </td>
                      <td>{fmtPct(fila.programado)}</td><td>{fmtPct(fila.validado)}</td>
                      <td className="tnum">{fila.reportes.length}</td>{verHoras && <td className="tnum">{fmtNum(fila.horas, 1)}</td>}
                    </tr>)}</tbody>
                  </table>
                </div>
                </div>
                {dia && <div className="no-print flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3 text-sm" aria-live="polite">
                  <strong>Reportes del {fmtFecha(dia.fecha)}</strong>
                  {fuentes.length ? fuentes.map((r) => (
                    <a key={r.id} href={`#/reporte/${r.id}`} className="inline-flex min-h-9 items-center gap-1 font-medium text-primary hover:underline">
                      {r.frente === "civil" ? "Civil y montaje" : "Electromecánico"} <ArrowUpRight size={15} aria-hidden="true" />
                    </a>
                  )) : <span className="text-muted-foreground">Sin reportes validados.</span>}
                </div>}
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
