"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, ArrowRight, ArrowUpRight, CalendarDays, Camera,
  ClipboardCheck, FileCheck2, MapPin, Target, X,
} from "lucide-react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { construirCurvaS, estadoDelCronograma, lecturaCurvaAlCorte } from "@/lib/pwa/domain/curvaS";
import { filtroExpedientesPorRol, puedeVerReporte } from "@/lib/pwa/domain/permisos";
import { fmtFecha, fmtNum, fmtPct } from "@/lib/pwa/format";
import * as repo from "@/lib/pwa/repository";
import { ETIQUETA_ESTADO_EXP, type Expediente, type Frente, type LineaBase, type ReporteDiario } from "@/lib/pwa/types";
import { useApp } from "./AppRoot";
import { BarraAvance, CabeceraPantalla, Cifra, CurvaSGrafico, EstadoChip, Tarjeta, Vacio } from "./bits";
import { GraficoDonut } from "./charts";
import panel from "./Dashboard.module.css";
import styles from "./PortalCliente.module.css";

type Estado = ReporteDiario["conformidadCliente"]["estado"];
type Datos = { versiones: LineaBase[]; validados: ReporteDiario[] };
const FRENTES: Record<Frente, string> = { civil: "Civil y montaje", electromecanico: "Electromecánico" };
const ESTADOS = [
  { estado: "pendiente", etiqueta: "Pendiente", color: "var(--chart-4)" },
  { estado: "conforme", etiqueta: "Conforme", color: "var(--chart-3)" },
  { estado: "observado", etiqueta: "Observado", color: "var(--chart-5)" },
] as const;
const POR_PAGINA = 8;

function conformidad(reporte: ReporteDiario) {
  return reporte.conformidadCliente?.estado ?? "pendiente";
}

export default function PortalCliente() {
  const { sesion, expedientes, expedienteActual } = useApp();
  const obras = filtroExpedientesPorRol(sesion, expedientes);
  const obra = obras.find((e) => e.id === expedienteActual?.id) ?? obras[0];

  if (!obra) {
    return (
      <div className="space-y-4">
        <CabeceraPantalla titulo="Mis obras" />
        <Vacio>Todavía no se han compartido obras con tu cuenta.</Vacio>
      </div>
    );
  }
  return <ObraCliente key={sesion.id + "/" + obra.id} obra={obra} obras={obras} />;
}

function ObraCliente({ obra, obras }: { obra: Expediente; obras: Expediente[] }) {
  const { sesion, hoy, version, config } = useApp();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState(false);
  const [intento, setIntento] = useState(0);
  const [estado, setEstado] = useState<Estado | "todos">("todos");
  const [frente, setFrente] = useState<Frente | "todos">("todos");
  const [fecha, setFecha] = useState("");
  const [pagina, setPagina] = useState(1);
  const [dia, setDia] = useState<number>();
  const listado = useRef<HTMLElement>(null);

  useEffect(() => {
    let activo = true;
    Promise.all([repo.getLineasBase(), repo.getReportes()]).then(([lineas, reportes]) => {
      if (!activo) return;
      const versiones = lineas.filter((l) => l.expedienteId === obra.id).sort((a, b) => b.version - a.version);
      const validados = reportes
        .filter((r) => r.expedienteId === obra.id && r.fecha <= hoy && r.estado === "validado" && puedeVerReporte(sesion, r))
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.frente.localeCompare(b.frente) || b.numero - a.numero);
      setDatos({ versiones, validados });
      setError(false);
    }).catch(() => { if (activo) setError(true); });
    return () => { activo = false; };
  }, [obra.id, sesion, hoy, version, intento]);

  const linea = datos?.versiones.find((l) => l.vigente);
  const curvas = useMemo(() => {
    if (!datos || !linea) return undefined;
    const { versiones, validados } = datos;
    const opciones = { versiones, diasProyeccion: config.diasProyeccion, fechaCorte: hoy };
    const obra = construirCurvaS(linea, validados, opciones);
    const frentes = [...new Set(linea.grupos.map((g) => g.frente))].map((id) => {
      const grupos = new Set(linea.grupos.filter((g) => g.frente === id).map((g) => g.id));
      const partidasIds = linea.partidas.filter((p) => grupos.has(p.grupoId)).map((p) => p.id);
      const reportes = validados.filter((r) => r.frente === id);
      const curva = construirCurvaS(linea, reportes, { ...opciones, partidasIds });
      return { id, avance: curva.realAcumUltimoValidado, ultimaFecha: curva.fechaUltimoValidado };
    });
    return { obra, frentes, lectura: lecturaCurvaAlCorte(obra, hoy) };
  }, [datos, linea, hoy, config.diasProyeccion]);

  const verReportes = (nuevoEstado: Estado | "todos", nuevoFrente: Frente | "todos", nuevaFecha = "") => {
    setEstado(nuevoEstado);
    setFrente(nuevoFrente);
    setFecha(nuevaFecha);
    setPagina(1);
    listado.current?.focus({ preventScroll: true });
    listado.current?.scrollIntoView({ block: "start" });
  };

  if (error) {
    return (
      <Vacio>
        No se pudo cargar la obra.{" "}
        <Button variant="outline" onClick={() => { setError(false); setIntento((n) => n + 1); }}>Reintentar</Button>
      </Vacio>
    );
  }
  if (!datos) return <p role="status" className="text-sm text-muted-foreground">Cargando avance de obra…</p>;

  const { validados } = datos;
  const lectura = curvas?.lectura;
  const desvio = lectura?.desvioPp;
  const estadoObra = ETIQUETA_ESTADO_EXP[obra.estado];
  const distribucion = ESTADOS.map(({ estado, etiqueta, color }) => ({
    etiqueta, color, valor: validados.filter((r) => conformidad(r) === estado).length,
  }));
  const pendientes = validados.filter((r) => conformidad(r) === "pendiente").length;
  const filtrados = validados.filter((r) =>
    (estado === "todos" || estado === conformidad(r)) &&
    (frente === "todos" || frente === r.frente) && (!fecha || r.fecha === fecha)
  );
  const paginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  const actual = Math.min(paginas, pagina);
  const inicio = (actual - 1) * POR_PAGINA;
  const hayFiltros = estado !== "todos" || frente !== "todos" || !!fecha;
  const cambiarPagina = (n: number) => {
    setPagina(n);
    listado.current?.focus({ preventScroll: true });
    listado.current?.scrollIntoView({ block: "start" });
  };

  return (
    <div className={panel.panel}>
      <header className={panel.proyecto}>
        <div className="min-w-0">
          <div className={panel.identidad}>
            {obras.length > 1 ? (
              <Select value={obra.id} onValueChange={(id) => { window.location.hash = "#/cliente/" + id; }}>
                <SelectTrigger aria-label="Cambiar obra">{obra.codigo}</SelectTrigger>
                <SelectContent>
                  {obras.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.nombre}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : <span className="text-primary font-semibold">{obra.codigo}</span>}
            <span className="tnum">{obra.adjudicacion.oc}</span>
            <span className={"estado " + (obra.estado === "PARALIZADO" ? "estado-conflicto" : "estado-validado")}>
              <span aria-hidden="true">{estadoObra.simbolo}</span> {estadoObra.texto}
            </span>
          </div>
          <h1>{obra.nombre}</h1>
          <div className={panel.contexto}>
            <span><MapPin aria-hidden="true" />{obra.adjudicacion.ubicacion}</span>
            <span><CalendarDays aria-hidden="true" />Corte {fmtFecha(hoy)}</span>
            <span>{linea ? "Línea base v" + linea.version : "Sin línea base vigente"}</span>
          </div>
        </div>
        <div className={panel.acciones}>
          <Button variant="outline" asChild>
            <a href={"#/informe/" + obra.id} aria-label="Abrir informe semanal"><CalendarDays aria-hidden="true" />Informe semanal</a>
          </Button>
          {pendientes > 0 && (
            <Button onClick={() => verReportes("pendiente", "todos")}>Revisar pendientes <ArrowRight aria-hidden="true" /></Button>
          )}
        </div>
      </header>

      <div className={panel.indicadores}>
        <Cifra etiqueta="Avance validado" tono="teal" icono={Activity} valor={fmtPct(lectura?.real, 2)}
          sub={lectura?.fechaUltimoReal ? "Validado al " + fmtFecha(lectura.fechaUltimoReal) : "Sin avance validado"} />
        <Cifra etiqueta="Avance programado" tono="lavanda" icono={CalendarDays} valor={fmtPct(lectura?.plan, 2)}
          sub={lectura?.plan == null ? "Sin programación" : "Plan al " + fmtFecha(hoy)} />
        <Cifra etiqueta="Desvío al corte" tono={desvio != null && desvio < 0 ? "coral" : "teal"} icono={Target}
          valor={desvio == null ? "—" : <span className={desvio < 0 ? "text-destructive" : "text-success"}>
            {desvio > 0 ? "+" : ""}{fmtNum(desvio)} pp
          </span>}
          sub={desvio == null ? "Falta avance o plan" : estadoDelCronograma(lectura?.idc ?? null) + " · IDC " + fmtNum(lectura?.idc)} />
        <Cifra etiqueta="Reportes validados" tono="violeta" icono={ClipboardCheck} valor={validados.length}
          sub={pendientes === 1 ? "1 pendiente de revisión" : pendientes + " pendientes de revisión"} />
      </div>

      <div className={panel.resumen}>
        <section className={panel.curva}>
          <div className={panel.titulo}>
            <h2>Avance acumulado</h2>
            <a href={"#/curva-s/" + obra.id}>Abrir Curva S <ArrowUpRight aria-hidden="true" /></a>
          </div>
          {curvas?.obra.puntos.length ? (
            <CurvaSGrafico puntos={curvas.obra.puntos} alto={205}
              mostrarProgramado={curvas.obra.programaComparable}
              diaSeleccionado={dia ?? curvas.obra.diaUltimoValidado ?? undefined}
              onSeleccionarDia={setDia}
              onVerDetalleDia={(dia) => {
                const punto = curvas.obra.puntos.find((p) => p.dia === dia);
                if (punto) verReportes("todos", "todos", punto.fecha);
              }} />
          ) : <Vacio>Sin programación ni avance de obra para el corte seleccionado.</Vacio>}
        </section>
        <section className={panel.distribucion}>
          <div className={panel.titulo}><h2>Conformidad de reportes</h2></div>
          {validados.length > 0
            ? <GraficoDonut datos={distribucion} centroTitulo="Validados" />
            : <Vacio>Todavía no hay reportes para revisar.</Vacio>}
        </section>
      </div>

      {curvas && curvas.frentes.length > 0 && (
        <section className={panel.turno}>
          <div className={panel.titulo}><h2>Avance validado por frente</h2></div>
          <div className="grid gap-3 sm:grid-cols-2">
            {curvas.frentes.map((f) => (
              <button key={f.id} className={styles.frente} onClick={() => verReportes("todos", f.id)}>
                <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                  {FRENTES[f.id]}
                  <span className="tnum">{fmtPct(f.avance, 2)}</span>
                </span>
                {f.avance !== null && <BarraAvance frac={f.avance} />}
                <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  {f.ultimaFecha ? "Validado al " + fmtFecha(f.ultimaFecha) : "Sin avance validado"}
                  <span className="flex items-center gap-1 text-primary">Ver reportes <ArrowRight aria-hidden="true" className="size-3.5" /></span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section ref={listado} tabIndex={-1} aria-labelledby="reportes-cliente" className={styles.listado}>
        <Tarjeta>
          <div className={panel.titulo}>
            <h2 id="reportes-cliente">Reportes validados</h2>
            <span className="text-xs font-medium text-muted-foreground tnum" role="status">
              {filtrados.length} de {validados.length} reportes
            </span>
          </div>
          <div className={styles.filtros}>
            <div className="campo-form">
            <Label htmlFor="portal-estado">Conformidad</Label>
            <Select value={estado} onValueChange={(v: Estado | "todos") => { setEstado(v); setPagina(1); }}>
              <SelectTrigger id="portal-estado"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos los estados</SelectItem>
                {ESTADOS.map((e) => <SelectItem key={e.estado} value={e.estado}>{e.etiqueta}</SelectItem>)}
              </SelectContent>
            </Select>
            </div>
            <div className="campo-form">
            <Label htmlFor="portal-frente">Frente de trabajo</Label>
            <Select value={frente} onValueChange={(v: Frente | "todos") => { setFrente(v); setPagina(1); }}>
              <SelectTrigger id="portal-frente"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos los frentes</SelectItem>
                {Object.entries(FRENTES).map(([id, nombre]) => <SelectItem key={id} value={id}>{nombre}</SelectItem>)}
              </SelectContent>
            </Select>
            </div>
            {fecha && <Button variant="outline" onClick={() => { setFecha(""); setPagina(1); }} aria-label="Quitar filtro de fecha">
              {fmtFecha(fecha)} <X aria-hidden="true" />
            </Button>}
            {hayFiltros && <Button variant="ghost" onClick={() => verReportes("todos", "todos")}>Limpiar filtros</Button>}
          </div>
          {!filtrados.length && <Vacio>{validados.length ? "Sin reportes validados para estos filtros." : "Aún no hay reportes validados."}</Vacio>}
          <ul className="divide-y divide-border">
            {filtrados.slice(inicio, inicio + POR_PAGINA).map((r) => (
              <li key={r.id}>
                <a href={"#/reporte/" + r.id} className={styles.reporte}>
                  <span className="min-w-0">
                    <strong className="block font-semibold">{FRENTES[r.frente]}</strong>
                    <span className="text-xs text-muted-foreground">N.º {r.numero} · {fmtFecha(r.fecha)}</span>
                  </span>
                  <span className="text-xs tnum text-muted-foreground">
                    Día {fmtPct(r.avanceDia, 2)} · Acumulado {fmtPct(r.avanceAcumulado, 2)}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Camera className="size-4" aria-hidden="true" />
                    {r.evidencias.length} {r.evidencias.length === 1 ? "foto" : "fotos"}
                  </span>
                  <EstadoChip estado={conformidad(r)} />
                  <ArrowUpRight className="size-4 text-primary" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
          {paginas > 1 && (
            <nav aria-label="Páginas de reportes" className={styles.paginas}>
              <Button size="sm" variant="outline" disabled={actual === 1} onClick={() => cambiarPagina(actual - 1)}>Anterior</Button>
              <span className="text-xs text-muted-foreground tnum" aria-live="polite">Página {actual} de {paginas}</span>
              <Button size="sm" variant="outline" disabled={actual === paginas} onClick={() => cambiarPagina(actual + 1)}>Siguiente</Button>
            </nav>
          )}
        </Tarjeta>
      </section>

      <section className={panel.actividad}>
        <div className={panel.titulo}><h2>Entregables de liberación</h2></div>
        {!obra.entregables.length && <Vacio>No hay entregables registrados.</Vacio>}
        <ul className="divide-y divide-border">
          {obra.entregables.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <FileCheck2 aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">{e.nombre}</span>
              {e.estado === "entregado" ? <span className="estado estado-validado">Entregado</span>
                : e.estado === "en_revision" ? <span className="estado estado-enviado">En revisión</span>
                : <EstadoChip estado="pendiente" />}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
