"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, CalendarDays, ChartColumn, ChartNoAxesCombined, Download, FileText, MoveVertical, RotateCcw, SlidersHorizontal, Target } from "lucide-react";
import { useApp } from "./AppRoot";
import { AlertaTexto, CabeceraPantalla, Cifra, CurvaSGrafico, EstadoChip, Tarjeta, Vacio } from "./bits";
import * as repo from "@/lib/pwa/repository";
import { construirCurvaS, estadoDelCronograma, lecturaCurvaAlCorte } from "@/lib/pwa/domain/curvaS";
import { filtroExpedientesPorRol, puedeVerReporte, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { descargar, fmtFecha, fmtNum, fmtPct, fmtUSD } from "@/lib/pwa/format";
import type { Expediente, Frente, LineaBase, PuntoCurva, ReporteDiario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { GraficoSeries } from "./charts";
import styles from "./Analitica.module.css";

const FRENTES: Record<Frente, string> = { civil: "Civil y montaje", electromecanico: "Electromecánico" };

type DatosCurva = { obras: Expediente[]; lineas: LineaBase[]; reportes: ReporteDiario[] };
type Carga = { estado: "cargando" | "error" } | { estado: "lista"; datos: DatosCurva };

function Variacion({ valor }: { valor: number | null }) {
  if (valor === null) return "—";
  return <span className={valor < 0 ? "text-destructive" : valor > 0 ? "text-success" : undefined}>{valor > 0 ? "+" : ""}{fmtNum(valor)} pp</span>;
}

function exportarCurva(codigo: string, version: number, corte: string, puntos: PuntoCurva[], plan: boolean, preliminar: boolean) {
  const numero = (valor: number | null) => valor === null ? "" : (valor * 100).toFixed(2);
  const estado = preliminar ? "preliminar" : "validado";
  const encabezado = ["Fecha", ...(plan ? ["Programa diario (%)", "Programado acumulado (%)"] : []),
    `Avance ${estado} diario (%)`, `Avance ${estado} acumulado (%)`, ...(plan ? ["Desvío (pp)", "IDC"] : [])];
  const filas = puntos.filter((punto) => punto.fecha <= corte).map((punto) => [
    punto.fecha,
    ...(plan ? [numero(punto.programadoDia), numero(punto.programadoAcum)] : []),
    numero(punto.realDia), numero(punto.realAcum),
    ...(plan ? [numero(punto.desvioPp), punto.idc?.toFixed(2) ?? ""] : []),
  ].join(","));
  descargar(`curva-${codigo}-v${version}-${corte}-${preliminar ? "preliminar" : "oficial"}.csv`, [encabezado.join(","), ...filas].join("\r\n"));
}

export default function CurvaSPantalla({ expedienteId }: { expedienteId?: string }) {
  const { sesion, hoy, config, version } = useApp();
  const esSupervisor = sesion.rol === "supervisor_frente";
  const frenteAsignado = esSupervisor ? sesion.frente : undefined;
  const verPendientes = sesion.rol !== "cliente";
  const verMontos = rutaPermitida(sesion.rol, "costos");
  const puedeAbrirExpediente = rutaPermitida(sesion.rol, "expediente");
  const [carga, setCarga] = useState<Carga>({ estado: "cargando" });
  const [reintento, setReintento] = useState(0);
  const [seleccion, setSeleccion] = useState<{ ruta?: string; obra: string }>();
  const [versionSel, setVersionSel] = useState<number>();
  const [frenteElegido, setFrenteElegido] = useState<Frente | "todos">("todos");
  const [grupo, setGrupo] = useState("todos");
  const [partida, setPartida] = useState("todos");
  const [fechaCorte, setFechaCorte] = useState("");
  const [verPreliminar, setVerPreliminar] = useState(false);
  const [diaElegido, setDiaElegido] = useState<number>();
  const [diario, setDiario] = useState(false);
  const tituloFuentes = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let activa = true;
    Promise.all([repo.getExpedientes(), repo.getLineasBase(), repo.getReportes()]).then(
      ([expedientes, lineas, reportes]) => {
        if (!activa) return;
        const obras = filtroExpedientesPorRol(sesion, expedientes).filter((obra) => obra.estado !== "BORRADOR");
        const ids = new Set(obras.map((obra) => obra.id));
        setCarga({
          estado: "lista",
          datos: {
            obras,
            lineas: lineas.filter((linea) => ids.has(linea.expedienteId)),
            reportes: reportes.filter((reporte) => ids.has(reporte.expedienteId) && puedeVerReporte(sesion, reporte)),
          },
        });
      },
      () => { if (activa) setCarga({ estado: "error" }); }
    );
    return () => { activa = false; };
  }, [sesion, version, reintento]);

  const datos = carga.estado === "lista" ? carga.datos : undefined;
  const idSolicitado = seleccion?.ruta === expedienteId ? seleccion?.obra ?? expedienteId : expedienteId;
  const obra = idSolicitado
    ? datos?.obras.find(({ id }) => id === idSolicitado)
    : datos?.obras.find(({ id }) => datos.lineas.some((linea) => linea.expedienteId === id)) ?? datos?.obras[0];
  const versiones = useMemo(() => datos?.lineas
    .filter(({ expedienteId: id }) => id === obra?.id)
    .sort((a, b) => b.version - a.version) ?? [], [datos, obra]);
  const vigente = versiones.find((linea) => linea.vigente) ?? versiones[0];
  const linea = versiones.find((linea) => linea.version === versionSel) ?? vigente;
  const frente = frenteAsignado ?? frenteElegido;
  const grupos = useMemo(() => linea?.grupos.filter((g) => frente === "todos" || g.frente === frente) ?? [], [linea, frente]);
  const grupoVisible = grupos.find(({ id }) => id === grupo);
  const gruposIds = useMemo(() => new Set(grupos.map(({ id }) => id)), [grupos]);
  const partidas = useMemo(() => linea?.partidas.filter((p) => gruposIds.has(p.grupoId) && (!grupoVisible || p.grupoId === grupoVisible.id)) ?? [], [linea, gruposIds, grupoVisible]);
  const partidaVisible = partidas.find(({ id }) => id === partida);
  const alcanceParcial = frente !== "todos" || !!grupoVisible || !!partidaVisible;
  const partidasIds = useMemo(() => {
    if (partidaVisible) return [partidaVisible.id];
    return alcanceParcial ? partidas.map(({ id }) => id) : undefined;
  }, [alcanceParcial, partidaVisible, partidas]);

  const corte = fechaCorte && fechaCorte <= hoy ? fechaCorte : hoy;
  const diasProyeccion = config.diasProyeccion >= 1 ? Math.floor(config.diasProyeccion) : 5;
  const preliminarActivo = verPendientes && verPreliminar;
  const curvas = useMemo(() => {
    if (!datos || !linea || (esSupervisor && !frenteAsignado)) return undefined;
    const reportes = datos.reportes.filter(({ expedienteId: id }) => id === linea.expedienteId);
    const opciones = { partidasIds, diasProyeccion, fechaCorte: corte, versiones };
    return {
      reportes,
      oficial: construirCurvaS(linea, reportes, opciones),
      preliminar: preliminarActivo ? construirCurvaS(linea, reportes, { ...opciones, incluirPendientes: true }) : undefined,
    };
  }, [datos, linea, esSupervisor, frenteAsignado, partidasIds, diasProyeccion, corte, versiones, preliminarActivo]);

  const cambiarObra = (id: string) => {
    if (id !== obra?.id) window.location.hash = "#/curva-s/" + id;
    setSeleccion({ ruta: expedienteId, obra: id });
    setVersionSel(undefined);
    setFrenteElegido("todos");
    setGrupo("todos");
    setPartida("todos");
    setDiaElegido(undefined);
  };

  const nombreAlcance = partidaVisible ? `${partidaVisible.codigo} · ${partidaVisible.descripcion}`
    : grupoVisible?.nombre ?? (frente === "todos" ? "Toda la obra" : FRENTES[frente]);
  const activa = curvas?.preliminar ?? curvas?.oficial;
  const puntoElegido = activa?.puntos.find((punto) => punto.dia === diaElegido)
    ?? activa?.puntos.findLast((punto) => punto.reportes.length > 0)
    ?? activa?.puntos.findLast((punto) => punto.fecha <= corte)
    ?? activa?.puntos[0];
  const reportesFuente = puntoElegido?.reportes.flatMap(({ id }) => {
    const reporte = curvas?.reportes.find((reporte) => reporte.id === id);
    return reporte ? [reporte] : [];
  }) ?? [];
  const lectura = curvas && linea ? lecturaCurvaAlCorte(curvas.oficial, corte, linea.costoDirecto) : undefined;
  const lecturaPreliminar = curvas?.preliminar ? lecturaCurvaAlCorte(curvas.preliminar, corte) : undefined;
  const hayFiltros = frenteElegido !== "todos" || !!grupoVisible || !!partidaVisible || corte !== hoy || linea !== vigente || preliminarActivo;
  const abrirFuentes = (dia: number) => {
    setDiaElegido(dia);
    tituloFuentes.current?.focus({ preventScroll: true });
    tituloFuentes.current?.scrollIntoView({ block: "center" });
  };

  return (
    <div className="space-y-5">
      <CabeceraPantalla
        titulo="Curva S y control de avance"
        detalle={obra ? `${obra.codigo} · ${obra.adjudicacion.oc} · ${obra.nombre}` : undefined}
        accion={obra && puedeAbrirExpediente && (
          <Button asChild variant="outline"><a href={`#/expediente/${obra.id}`}>Ver expediente <ArrowUpRight aria-hidden="true" /></a></Button>
        )}
      />

      {carga.estado === "cargando" && <div className="py-12 text-center text-sm text-muted-foreground" role="status">Cargando Curva S…</div>}
      {carga.estado === "error" && (
        <Vacio>No se pudo cargar el control de avance. <Button variant="outline" onClick={() => {
          setCarga({ estado: "cargando" });
          setReintento((intento) => intento + 1);
        }}>Reintentar</Button></Vacio>
      )}

      {datos && <>
        {datos.obras.length > 0 ? (
          <Tarjeta className="space-y-3 no-print">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 [&_[data-slot=select-trigger]]:w-full">
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="cs-exp">Expediente</Label>
                <Select value={obra?.id ?? ""} onValueChange={cambiarObra}>
                  <SelectTrigger id="cs-exp" className="tap"><SelectValue placeholder="Elige un expediente" /></SelectTrigger>
                  <SelectContent>{datos.obras.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.nombre}</SelectItem>)}</SelectContent>
                </Select>
              </div>

              {linea && <>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="cs-lb">Línea base</Label>
                  <Select value={String(linea.version)} onValueChange={(v) => {
                    setVersionSel(Number(v)); setGrupo("todos"); setPartida("todos"); setDiaElegido(undefined);
                  }}>
                    <SelectTrigger id="cs-lb" className="tap"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {versiones.map((l) => <SelectItem key={l.id} value={String(l.version)}>Versión {l.version}{l.vigente ? " · Vigente" : ""}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor={frenteAsignado ? undefined : "cs-frente"}>Alcance</Label>
                  {frenteAsignado ? <p className="flex h-9 items-center rounded-md border px-3 text-sm">{FRENTES[frenteAsignado]}</p> : (
                    <Select value={frente} onValueChange={(v: "todos" | Frente) => {
                      setFrenteElegido(v); setGrupo("todos"); setPartida("todos"); setDiaElegido(undefined);
                    }}>
                      <SelectTrigger id="cs-frente" className="tap"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Toda la obra</SelectItem>
                        <SelectItem value="civil">{FRENTES.civil}</SelectItem>
                        <SelectItem value="electromecanico">{FRENTES.electromecanico}</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </div>

                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="cs-corte">Fecha de corte</Label>
                  <Input id="cs-corte" type="date" max={hoy} className="tap w-full" value={corte} onChange={(e) => {
                    const valor = e.currentTarget.value;
                    if (!valor || valor <= hoy) { setFechaCorte(valor); setDiaElegido(undefined); }
                  }} />
                </div>
              </>}
            </div>

            {linea && (!esSupervisor || frenteAsignado) && (
              <div className="flex flex-wrap items-start justify-between gap-2 border-t border-border pt-2">
              <details className="min-w-0 flex-1 basis-52">
                <summary className={styles.filtro}>
                  <SlidersHorizontal size={15} aria-hidden="true" /> Grupo y partida
                  {(grupoVisible || partidaVisible) && <span className="truncate text-xs text-muted-foreground">{nombreAlcance}</span>}
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 [&_[data-slot=select-trigger]]:w-full">
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="cs-grupo">Grupo</Label>
                    <Select value={grupoVisible?.id ?? "todos"} onValueChange={(v) => {
                      setGrupo(v); setPartida("todos"); setDiaElegido(undefined);
                    }}>
                      <SelectTrigger id="cs-grupo" className="tap"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todos los grupos</SelectItem>
                        {grupos.map((g) => <SelectItem key={g.id} value={g.id}>{g.codigo} · {g.nombre}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="cs-partida">Partida</Label>
                    <Select value={partidaVisible?.id ?? "todos"} onValueChange={(v) => {
                      setPartida(v); setDiaElegido(undefined);
                    }}>
                      <SelectTrigger id="cs-partida" className="tap"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todas las partidas</SelectItem>
                        {partidas.map((p) => <SelectItem key={p.id} value={p.id}>{p.codigo} · {p.descripcion}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </details>
              {hayFiltros && (
                <Button type="button" variant="ghost" size="sm" onClick={() => {
                  if (obra) cambiarObra(obra.id);
                  setFechaCorte("");
                  setVerPreliminar(false);
                }}><RotateCcw aria-hidden="true" /> Restablecer filtros</Button>
              )}
              </div>
            )}
          </Tarjeta>
        ) : <Vacio>No hay expedientes disponibles para este perfil.</Vacio>}

        {datos.obras.length > 0 && !obra && <Vacio>El expediente del enlace no está disponible. Elige otro expediente visible.</Vacio>}
        {obra && !linea && <Vacio>Este expediente aún no tiene una línea base.</Vacio>}
        {obra && linea && esSupervisor && !frenteAsignado && <Vacio>Para consultar avances, tu usuario necesita un frente asignado.</Vacio>}
      </>}

      {linea && obra && curvas && activa && lectura && <>
        <section aria-label="Indicadores oficiales al corte" className={curvas.oficial.programaComparable ? "grid grid-cols-2 gap-3 lg:grid-cols-4" : "grid gap-3 sm:grid-cols-2"}>
          <Cifra etiqueta={alcanceParcial ? "Avance del alcance" : "Avance validado"} valor={fmtPct(lectura.real, 2)} sub={lectura.fechaUltimoReal ? `Último reporte · ${fmtFecha(lectura.fechaUltimoReal)}` : "Sin reportes validados al corte"} icono={ChartNoAxesCombined} tono="teal" />
          {!curvas.oficial.programaComparable && <Cifra etiqueta="Partidas consideradas" valor={partidasIds?.length ?? linea.partidas.length} sub={nombreAlcance} icono={SlidersHorizontal} />}
          {curvas.oficial.programaComparable && <>
            <Cifra etiqueta="Programado al corte" valor={fmtPct(lectura.plan, 2)} sub={fmtFecha(corte)} icono={CalendarDays} />
            <Cifra etiqueta="Desvío al corte" valor={<Variacion valor={lectura.desvioPp} />} sub="Avance validado menos plan" icono={MoveVertical} tono={lectura.desvioPp !== null && lectura.desvioPp < 0 ? "coral" : undefined} />
            <Cifra etiqueta="IDC al corte" valor={fmtNum(lectura.idc)} sub={estadoDelCronograma(lectura.idc)} icono={Target} tono={estadoDelCronograma(lectura.idc) === "Atrasado" ? "coral" : undefined} />
          </>}
        </section>

        <Tarjeta className="space-y-4 overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold">{diario ? "Avance diario" : "Avance acumulado"}</h2>
              <p className="break-words text-sm text-muted-foreground">{nombreAlcance} · Línea base v{linea.version} · Corte {fmtFecha(corte)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 no-print">
              <div className={styles.opciones} role="group" aria-label="Vista del avance">
                <button type="button" aria-pressed={!diario} onClick={() => setDiario(false)}><ChartNoAxesCombined aria-hidden="true" /> Acumulado</button>
                <button type="button" aria-pressed={diario} onClick={() => setDiario(true)}><ChartColumn aria-hidden="true" /> Diario</button>
              </div>
              <Button type="button" variant="outline" disabled={!activa.puntos.some((punto) => punto.fecha <= corte)}
                aria-label="Exportar datos al corte en CSV"
                onClick={() => exportarCurva(obra.codigo, linea.version, corte, activa.puntos, activa.programaComparable, preliminarActivo)}>
                <Download aria-hidden="true" /> Exportar CSV
              </Button>
            </div>
          </div>

          {verPendientes && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/40 px-3 py-2.5">
              <div className="flex min-h-9 items-center gap-2">
                <Switch id="cs-pend" checked={preliminarActivo} onCheckedChange={(v) => { setVerPreliminar(v); setDiaElegido(undefined); }} />
                <Label htmlFor="cs-pend">Incluir reportes pendientes en la gráfica</Label>
              </div>
              {lecturaPreliminar && <span className="text-sm tnum">Preliminar · {fmtPct(lecturaPreliminar.real, 2)}</span>}
            </div>
          )}

          {preliminarActivo && <AlertaTexto>La gráfica y el CSV muestran un escenario preliminar. Los indicadores superiores se calculan con reportes validados.</AlertaTexto>}
          {!activa.programaComparable && (
            <p className="text-sm text-muted-foreground">
              {alcanceParcial
                ? "El avance usa los metrados y pesos del alcance elegido. La línea base contiene programación a nivel de obra."
                : "Esta versión de línea base todavía no tiene días programados."}
            </p>
          )}
          {!activa.puntos.length ? <Vacio>No hay puntos para el alcance seleccionado.</Vacio> : diario ? (
            <GraficoSeries
              etiquetas={activa.puntos.map(({ dia }) => `D${dia}`)}
              aria="Avance diario de la obra"
              formato={(valor) => fmtPct(valor, 2)}
              descripcionIndice={(i) => `Día ${activa.puntos[i].dia} · ${fmtFecha(activa.puntos[i].fecha)}`}
              alto={280}
              seleccion={activa.puntos.findIndex((punto) => punto === puntoElegido)}
              series={[
                ...(activa.programaComparable ? [{ nombre: "Programado", tipo: "barra" as const, color: "var(--chart-1)", valores: activa.puntos.map((p) => p.programadoDia) }] : []),
                { nombre: preliminarActivo ? "Preliminar" : "Validado", tipo: "barra",
                  color: preliminarActivo ? "var(--chart-4)" : "var(--chart-3)", valores: activa.puntos.map((p) => p.realDia) },
              ]}
              onSeleccionar={(i) => setDiaElegido(activa.puntos[i].dia)}
              onVerDetalle={(i) => abrirFuentes(activa.puntos[i].dia)}
              textoSeleccionar="Ver reportes del día"
            />
          ) : (
            <CurvaSGrafico
              puntos={activa.puntos}
              alto={300}
              mostrarTabla
              mostrarProgramado={activa.programaComparable}
              etiquetaReal={preliminarActivo ? "Avance preliminar" : "Avance validado"}
              diaSeleccionado={puntoElegido?.dia}
              onSeleccionarDia={setDiaElegido}
              onVerDetalleDia={abrirFuentes}
            />
          )}
        </Tarjeta>

        <div className={curvas.oficial.programaComparable ? "grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]" : ""}>
          <Tarjeta className="min-w-0 space-y-3">
            <div>
              <h2 ref={tituloFuentes} tabIndex={-1} className="text-base font-semibold">Reportes del punto seleccionado</h2>
              <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">
                {puntoElegido
                  ? `Día ${puntoElegido.dia} · ${fmtFecha(puntoElegido.fecha)} · ${reportesFuente.length} ${reportesFuente.length === 1 ? "reporte" : "reportes"}`
                  : "Selecciona un punto de la gráfica para ver sus fuentes."}
              </p>
            </div>
            {reportesFuente.length > 0 ? (
              <ul className="divide-y divide-border/80">
                {reportesFuente.map((r) => (
                  <li key={r.id}>
                    <a className="flex min-h-12 flex-wrap items-center gap-2 rounded-md px-1 py-2 hover:bg-muted/60" href={`#/reporte/${r.id}`}>
                      <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
                      <span className="flex-1 text-sm font-medium">Reporte {r.numero} · {FRENTES[r.frente]}</span>
                      <EstadoChip estado={r.estado} />
                      <ArrowUpRight className="size-4 text-muted-foreground" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">{puntoElegido && puntoElegido.fecha > corte
              ? "La fecha seleccionada es posterior al corte. Solo se muestra el programa disponible."
              : "Sin reportes incorporados para este punto."}</p>}
          </Tarjeta>

          {curvas.oficial.programaComparable && (
            <Tarjeta className="space-y-3">
              <h2 className="text-base font-semibold">Previsión de término</h2>
              <dl className="grid gap-2 text-sm">
                <div className="flex items-baseline justify-between gap-3"><dt className="text-muted-foreground">Fecha estimada</dt><dd className="tnum font-semibold">{fmtFecha(curvas.oficial.proyeccionFecha)}</dd></div>
                <div className="flex items-baseline justify-between gap-3"><dt className="text-muted-foreground">Diferencia frente al plan</dt><dd className="tnum">{curvas.oficial.diasAtraso === null ? "—" : `${curvas.oficial.diasAtraso > 0 ? "+" : ""}${curvas.oficial.diasAtraso} días`}</dd></div>
                {verMontos && <>
                  <div className="flex items-baseline justify-between gap-3 border-t pt-2"><dt className="text-muted-foreground">Valor ganado al corte</dt><dd className="tnum">{fmtUSD(lectura.valorGanado)}</dd></div>
                  <div className="flex items-baseline justify-between gap-3"><dt className="text-muted-foreground">Valor planificado al corte</dt><dd className="tnum">{fmtUSD(lectura.valorPlanificado)}</dd></div>
                </>}
              </dl>
              <p className="text-xs text-muted-foreground">Ritmo de los últimos {diasProyeccion} días con avance validado disponible. {verMontos && "Valores sobre costo directo."}</p>
            </Tarjeta>
          )}
        </div>
      </>}
    </div>
  );
}
