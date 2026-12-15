"use client";

import { useEffect, useState } from "react";
import { ArrowDownWideNarrow, Camera, ChevronRight, Plus, Search, ListFilter, RotateCcw } from "lucide-react";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { opcionesReporte, puedeVerReporte } from "@/lib/pwa/domain/permisos";
import { esperaRevisionJefe, puedeEditarReporte } from "@/lib/pwa/domain/revision";
import { fmtPct, fmtFecha, fmtNum } from "@/lib/pwa/format";
import { CabeceraPantalla, EstadoChip, Tarjeta, Vacio } from "./bits";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ReporteDiario } from "@/lib/pwa/types";
import styles from "./Reportes.module.css";

const ESTADOS = {
  todos: "Todos",
  borrador: "Borrador",
  revision_jefe: "En revisión del Jefe",
  devuelto: "Devuelto",
  enviado: "Enviado",
  validado: "Validado",
  rectificado: "Rectificado",
};

function estadoVisible(r: ReporteDiario) {
  if (esperaRevisionJefe(r)) return "revision_jefe";
  if (r.estado === "borrador" && r.notaJefe) return "devuelto";
  return r.estado;
}

const normalizar = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function ReportesLista() {
  const { sesion, expedientes, expedienteActual, version } = useApp();
  const [reportes, setReportes] = useState<ReporteDiario[] | null>(null);
  const [error, setError] = useState(false);
  const [filtroEstado, setFiltroEstado] = useState("todos");
  const [filtroFrente, setFiltroFrente] = useState("todos");
  const [filtroExpediente, setFiltroExpediente] = useState(expedienteActual?.id ?? "todos");
  const [filtroOC, setFiltroOC] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const [prioridad, setPrioridad] = useState(sesion.rol !== "gerencia");
  const esSupervisor = sesion.rol === "supervisor_frente";
  const esLider = sesion.rol === "lider_proyecto";
  const opciones = opcionesReporte(sesion, expedientes).filter(({ expedienteId, frente }) =>
    (filtroExpediente === "todos" || expedienteId === filtroExpediente) &&
    (filtroFrente === "todos" || frente === filtroFrente) &&
    (filtroOC === "todos" || expedientes.some((e) => e.id === expedienteId && e.adjudicacion.oc === filtroOC))
  );
  const nuevo = opciones.length === 1
    ? `#/reporte/nuevo/${opciones[0].expedienteId}/${opciones[0].frente}`
    : opciones.length && opciones.every((o) => o.expedienteId === opciones[0].expedienteId) ? `#/reporte/nuevo/${opciones[0].expedienteId}` : "#/reporte/nuevo";

  useEffect(() => {
    let activo = true;
    repo.getReportes().then((datos) => {
      if (!activo) return;
      setReportes(datos);
      setError(false);
    }).catch(() => { if (activo) setError(true); });
    return () => { activo = false; };
  }, [sesion, version]);

  const porId = new Map(expedientes.map((e) => [e.id, e]));
  const ocs = [...new Set(expedientes.map((e) => e.adjudicacion.oc).filter(Boolean))].sort();
  const palabras = normalizar(busqueda.trim()).split(/\s+/).filter(Boolean);
  const coincidencias = (reportes ?? []).flatMap((r) => {
    const obra = porId.get(r.expedienteId);
    if (!obra || !puedeVerReporte(sesion, r)) return [];
    if (filtroFrente !== "todos" && r.frente !== filtroFrente) return [];
    if (filtroExpediente !== "todos" && obra.id !== filtroExpediente) return [];
    if (filtroOC !== "todos" && obra.adjudicacion.oc !== filtroOC) return [];
    const estado = estadoVisible(r);
    const frente = r.frente === "civil" ? "Civil y montaje" : "Electromecánico";
    const texto = normalizar([r.id, r.fecha, fmtFecha(r.fecha), obra.codigo, obra.nombre, obra.adjudicacion.oc, frente, ESTADOS[estado]].join(" "));
    const porNumero = palabras.length === 1 && /^\d{1,2}$/.test(palabras[0]);
    if (porNumero ? Number(palabras[0]) !== r.numero : !palabras.every((p) => p === String(r.numero) || texto.includes(p))) return [];
    const editable = puedeEditarReporte(sesion, obra, r);
    const requiereRevision = (editable && (estado === "revision_jefe" || estado === "devuelto")) || (esLider && estado === "enviado");
    return [{ r, obra, estado, frente, editable, requiereRevision }];
  });

  const lista = coincidencias.filter(({ estado }) => filtroEstado === "todos" || estado === filtroEstado)
    .sort((a, b) => {
      if (prioridad && a.requiereRevision !== b.requiereRevision) return a.requiereRevision ? -1 : 1;
      return b.r.fecha.localeCompare(a.r.fecha) || a.frente.localeCompare(b.frente);
    });
  const opcionesEstado = Object.entries(ESTADOS).map(([id, etiqueta]) => ({
    id, etiqueta, cantidad: id === "todos" ? coincidencias.length : coincidencias.filter(({ estado }) => estado === id).length,
  }));
  const filtrado = [filtroEstado, filtroFrente, filtroExpediente, filtroOC].some((v) => v !== "todos") || palabras.length > 0;
  const limpiarFiltros = () => {
    setFiltroEstado("todos");
    setFiltroFrente("todos");
    setFiltroExpediente("todos");
    setFiltroOC("todos");
    setBusqueda("");
  };

  return (
    <div className="min-w-0 space-y-5">
      <CabeceraPantalla
        titulo="Reportes diarios"
        detalle={filtroExpediente === "todos" ? "Consulta el historial y retoma los reportes pendientes." : porId.get(filtroExpediente)?.nombre}
        accion={opciones.length > 0 ? <Button asChild className="tap"><a href={nuevo}><Plus aria-hidden="true" />Nuevo reporte</a></Button>
          : esLider && <Button asChild className="tap"><a href="#/validar">Ir a validación<ChevronRight aria-hidden="true" /></a></Button>}
      />
      {esSupervisor && !sesion.frente ? <Vacio>Solicita al responsable del proyecto que te asigne un frente para registrar reportes.</Vacio> : (
        <>
          <Tarjeta className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold"><ListFilter className="size-4 text-primary" aria-hidden="true" />Filtros de reportes</h2>
              {filtrado && <Button variant="ghost" size="sm" onClick={limpiarFiltros}><RotateCcw aria-hidden="true" />Limpiar filtros</Button>}
            </div>
            <div className={styles.filtros} data-supervisor={esSupervisor}>
              <div className={styles.busqueda}>
                <Label htmlFor="fb">Buscar reportes</Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input id="fb" type="search" className="tap pl-9" placeholder="Número, fecha, obra u OC" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
                </div>
              </div>
              {!esSupervisor && (
                <>
                  <div>
                    <Label htmlFor="ff">Frente</Label>
                    <Select value={filtroFrente} onValueChange={setFiltroFrente}>
                      <SelectTrigger id="ff" className="tap w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todos</SelectItem>
                        <SelectItem value="civil">Civil y montaje</SelectItem>
                        <SelectItem value="electromecanico">Electromecánico</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="fxp">Expediente</Label>
                    <Select value={filtroExpediente} onValueChange={(v) => { setFiltroExpediente(v); setFiltroOC("todos"); }}>
                      <SelectTrigger id="fxp" className="tap w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todos</SelectItem>
                        {expedientes.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="foc">Orden de compra</Label>
                    <Select value={filtroOC} onValueChange={(v) => {
                      setFiltroOC(v);
                      if (v !== "todos" && porId.get(filtroExpediente)?.adjudicacion.oc !== v) setFiltroExpediente("todos");
                    }}>
                      <SelectTrigger id="foc" className="tap w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todas</SelectItem>
                        {ocs.map((oc) => <SelectItem key={oc} value={oc}>{oc}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}
              <div className={styles.estadoMovil}>
                <Label htmlFor="fe">Estado</Label>
                <Select value={filtroEstado} onValueChange={setFiltroEstado}>
                  <SelectTrigger id="fe" className="tap w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {opcionesEstado.map(({ id, etiqueta, cantidad }) => <SelectItem key={id} value={id}>{etiqueta} ({cantidad})</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div role="group" aria-label="Filtrar por estado" className={styles.estados}>
              {opcionesEstado.map(({ id, etiqueta, cantidad }) => (
                <button type="button" key={id} aria-pressed={filtroEstado === id} onClick={() => setFiltroEstado(id)}>
                  {etiqueta} <span className="tnum">{cantidad}</span>
                </button>
              ))}
            </div>
          </Tarjeta>

          <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm text-muted-foreground">
            <span className="tnum" role="status">{reportes && !error && `${lista.length} ${lista.length === 1 ? "reporte" : "reportes"}`}</span>
            {sesion.rol !== "gerencia" && <Button variant="outline" size="sm" className="tap" onClick={() => setPrioridad(!prioridad)} aria-pressed={prioridad}>
              <ArrowDownWideNarrow aria-hidden="true" />{prioridad ? "Pendientes primero" : "Más recientes"}
            </Button>}
          </div>

          {error ? <Vacio>No se pudieron leer los reportes. Vuelve a abrir la lista.</Vacio>
            : !reportes ? <p role="status">Cargando reportes…</p>
            : !lista.length ? <Vacio>{filtrado ? "No hay coincidencias. Cambia los filtros o limpia la búsqueda." : "Todavía no hay reportes para tus obras."}</Vacio>
            : (
              <ul className={styles.lista}>
                {lista.map(({ r, obra, estado, frente, editable, requiereRevision }) => {
                  const motivo = estado === "devuelto" && (r.notaJefe || r.observaciones);
                  const accion = requiereRevision ? (estado === "devuelto" ? "Corregir" : "Revisar") : editable ? "Continuar" : "Ver detalle";
                  return (
                    <li key={r.id}>
                      <a href={`#/reporte/${r.id}`} className={styles.fila}>
                        <div className={styles.identidad}>
                          <strong>N.º {r.numero} · {frente}</strong>
                          <span className="tnum">{fmtFecha(r.fecha)} · {r.clima.condicion}</span>
                        </div>
                        <div className={styles.obra}>
                          <strong className="tnum">{obra.codigo} · {obra.adjudicacion.oc}</strong>
                          <span className="truncate" title={obra.nombre}>{obra.nombre}</span>
                        </div>
                        <div className={styles.cifras}>
                          <strong className="tnum">Día {fmtPct(r.avanceDia, 2)}</strong>
                          <span className="tnum">Acum. {fmtPct(r.avanceAcumulado, 2)}</span>
                        </div>
                        <div className={styles.estado}><EstadoChip estado={estado} /></div>
                        <div className={styles.accion}>{accion}<ChevronRight aria-hidden="true" className="size-4" /></div>
                        {(motivo || r.rectificadoDe || r.paralizaciones.length > 0 || r.evidencias.length > 0) && (
                          <div className={styles.notas}>
                            {r.evidencias.length > 0 && <span><Camera className="size-3.5" aria-hidden="true" />{r.evidencias.length} {r.evidencias.length === 1 ? "foto" : "fotos"}</span>}
                            {r.paralizaciones.length > 0 && <span>{fmtNum(r.paralizaciones.reduce((s, p) => s + p.horas, 0), 1)} h de paralización</span>}
                            {r.rectificadoDe && <span>Rectificación</span>}
                            {motivo && <span className="text-destructive">{motivo}</span>}
                          </div>
                        )}
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
        </>
      )}
    </div>
  );
}
