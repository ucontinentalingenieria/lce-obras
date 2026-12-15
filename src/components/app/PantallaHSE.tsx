"use client";

/*
 * Seguridad HSE (v3) — resumen de seguridad del expediente:
 * días sin accidentes, incidentes / casi-accidentes con cierre, hallazgos del
 * IPERC diario (respuesta «no» en los checklists de los reportes) y cumplimiento
 * de la charla de 5 minutos. El registro de incidentes funciona sin conexión.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { AlertaTexto, Bloque, CabeceraPantalla, Cifra, EstadoChip, FilaDato, Tarjeta, Vacio } from "./bits";
import { GraficoBarras } from "./charts";
import * as repo from "@/lib/pwa/repository";
import { puedeVerReporte, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { fmtFecha, uuid } from "@/lib/pwa/format";
import { checklistConHallazgos, resumenChecklist } from "@/lib/pwa/domain/hse";
import type { IncidenteHSE, ReporteDiario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ArrowUpRight, CircleCheck, HardHat, Plus, ShieldCheck, ShieldAlert, TriangleAlert } from "lucide-react";

const TIPO_INC: Record<IncidenteHSE["tipo"], string> = {
  casi_accidente: "Casi accidente",
  incidente: "Incidente",
  accidente_leve: "Accidente leve",
  accidente_inc: "Accidente incapacitante",
  acta_observacion: "Acta de observación",
};

const SEV_INC = {
  baja: { texto: "Baja", clase: "estado-borrador" },
  media: { texto: "Media", clase: "estado-pendiente" },
  alta: { texto: "Alta", clase: "estado-conflicto" },
};

export default function PantallaHSE() {
  const { sesion, hoy, bump, expedientes, expedienteActual } = useApp();
  const expId = expedienteActual?.id ?? expedientes[0]?.id ?? "";
  const [reportes, setReportes] = useState<ReporteDiario[]>([]);
  const [incidentes, setIncidentes] = useState<IncidenteHSE[]>([]);
  const [cargando, setCargando] = useState(true);

  /* formulario de incidente */
  const puedeRegistrar = rutaPermitida(sesion.rol, "hse") && ["jefe_obra", "supervisor_frente", "lider_proyecto"].includes(sesion.rol);
  const [filtro, setFiltro] = useState("todos");
  const [nuevo, setNuevo] = useState(false);
  const [cierre, setCierre] = useState<IncidenteHSE | null>(null);
  const [error, setError] = useState("");
  const [errorCarga, setErrorCarga] = useState(false);
  const [intento, setIntento] = useState(0);
  const [limite, setLimite] = useState(8);
  const ocupado = useRef(false);
  const [iTipo, setITipo] = useState<IncidenteHSE["tipo"]>("casi_accidente");
  const [iSev, setISev] = useState<IncidenteHSE["severidad"]>("media");
  const [iFecha, setIFecha] = useState(hoy);
  const [iDesc, setIDesc] = useState("");
  const [iAccion, setIAccion] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [notaCierre, setNotaCierre] = useState("");

  useEffect(() => {
    let activo = true;
    Promise.all([repo.getReportes(), repo.getIncidentes()]).then(([rs, eventos]) => {
      if (!activo) return;
      setReportes(rs);
      setIncidentes(eventos);
      setErrorCarga(false);
    }).catch(() => { if (activo) setErrorCarga(true); })
      .finally(() => { if (activo) setCargando(false); });
    return () => { activo = false; };
  }, [intento]);

  const delExp = useMemo(() => reportes.filter((r) => r.expedienteId === expId && r.fecha <= hoy &&
    !["borrador", "rectificado"].includes(r.estado) && puedeVerReporte(sesion, r))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero - a.numero), [reportes, expId, hoy, sesion]);
  const incidentesExp = useMemo(
    () => incidentes.filter((i) => i.expedienteId === expId).sort((a, b) => b.fecha.localeCompare(a.fecha)),
    [incidentes, expId]
  );
  const abiertos = incidentesExp.filter((i) => i.estado === "abierto");

  const visibles = incidentesExp.filter((i) => filtro === "todos" || i.estado === filtro);
  const ultimoAccidente = incidentesExp.find((i) => i.fecha <= hoy && (i.tipo === "accidente_leve" || i.tipo === "accidente_inc"))?.fecha;
  const exp = expedientes.find((e) => e.id === expId);
  const inicio = ultimoAccidente ?? exp?.adjudicacion.fechaInicioPrevista;
  const diasSinAccidentes = inicio && inicio <= hoy ? Math.round((Date.parse(hoy) - Date.parse(inicio)) / 86400000) : null;

  const porFecha = new Map<string, number>();
  for (const r of delExp) {
    const listas = r.seguridad.checklists ?? [];
    if (!listas.length) continue;
    const cuenta = listas.reduce((s, c) => s + checklistConHallazgos(c).length, 0);
    porFecha.set(r.fecha, (porFecha.get(r.fecha) ?? 0) + cuenta);
  }
  const datosHallazgos = Array.from(porFecha).slice(0, 14).reverse().map(([fecha, valor]) => ({
    etiqueta: fmtFecha(fecha).slice(0, 5), valor,
  }));
  const totalHallazgos = Array.from(porFecha.values()).reduce((s, v) => s + v, 0);

  /* cumplimiento de charla de 5 minutos (últimos 10 reportes) */
  const ultimos10 = delExp.slice(0, 10);
  const charlaPct = ultimos10.length ? Math.round((ultimos10.filter((r) => r.seguridad.charla5min).length / ultimos10.length) * 100) : null;

  function abrirRegistro() {
    setITipo("casi_accidente");
    setISev("media");
    setIFecha(hoy);
    setIDesc("");
    setIAccion("");
    setError("");
    setNuevo(true);
  }

  async function guardar() {
    if (!puedeRegistrar || !exp || ocupado.current) return;
    if (cierre && !notaCierre.trim()) return setError("Indica cómo se verificó la acción correctiva.");
    if (!cierre && (!iFecha || iFecha > hoy)) return setError("La fecha no puede superar el " + fmtFecha(hoy) + ".");
    if (!cierre && (!iDesc.trim() || !iAccion.trim())) return setError("Describe el evento y la acción inmediata.");
    ocupado.current = true;
    setGuardando(true);
    setError("");
    try {
      const actuales = await repo.getIncidentes();
      if (cierre) {
        const vigente = actuales.find((i) => i.id === cierre.id && i.expedienteId === exp.id);
        if (!vigente || vigente.estado !== "abierto" || vigente.versionLocal !== cierre.versionLocal) {
          setIncidentes(actuales);
          throw new Error("El incidente cambió. Revisa el estado actual antes de continuar.");
        }
      }
      const incidente: IncidenteHSE = cierre ? { ...cierre, estado: "cerrado", cierreNota: notaCierre.trim() } : {
        id: uuid(), expedienteId: exp.id, fecha: iFecha, tipo: iTipo, descripcion: iDesc.trim(), accion: iAccion.trim(),
        severidad: iSev, estado: "abierto", porId: sesion.id,
      };
      const detalle = (cierre ? "Incidente cerrado" : "Incidente registrado") + " · " + TIPO_INC[incidente.tipo] + " · " + exp.codigo;
      const guardado = await repo.guardarIncidente(incidente, sesion, detalle);
      setIncidentes([guardado, ...actuales.filter((i) => i.id !== guardado.id)]);
      setNuevo(false);
      setCierre(null);
      setFiltro("todos");
      bump();
      toast.success(detalle);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el incidente.");
    } finally {
      ocupado.current = false;
      setGuardando(false);
    }
  }

  const cabecera = <CabeceraPantalla titulo="Seguridad HSE"
    detalle="Revisa los incidentes de obra y las verificaciones de seguridad en los reportes diarios."
    accion={puedeRegistrar && exp && !cargando && !errorCarga &&
      <Button onClick={abrirRegistro} disabled={guardando}><Plus aria-hidden="true" /> Registrar incidente</Button>}
  />;
  if (!exp) return <div className="space-y-5">{cabecera}<Vacio>No tienes expedientes asignados.</Vacio></div>;
  if (cargando) return <p role="status">Cargando incidentes…</p>;
  if (errorCarga) return <Vacio>No se pudo cargar el registro de seguridad. <Button variant="outline" onClick={() => setIntento(intento + 1)}>Reintentar</Button></Vacio>;

  return (
    <div className="space-y-5">
      {cabecera}
      <Tarjeta className="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,30%)]">
        <div className="campo-form">
          <Label htmlFor="hse-exp">Expediente de obra</Label>
          <Select value={expId} onValueChange={(id) => { window.location.hash = "#/hse/" + id; }}>
            <SelectTrigger id="hse-exp" className="w-full min-w-0"><SelectValue placeholder="Selecciona un expediente" /></SelectTrigger>
            <SelectContent>
              {expedientes.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="campo-form">
          <Label htmlFor="hse-estado">Estado del incidente</Label>
          <Select value={filtro} onValueChange={setFiltro}>
            <SelectTrigger id="hse-estado" className="w-full min-w-0"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos los estados</SelectItem>
              <SelectItem value="abierto">Abierto</SelectItem>
              <SelectItem value="cerrado">Cerrado</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Tarjeta>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Cifra etiqueta="Días sin accidentes" valor={diasSinAccidentes ?? "—"} sub={diasSinAccidentes === null ? "Obra sin iniciar" : "Desde el " + fmtFecha(inicio)} tono="teal" icono={ShieldCheck} />
        <Cifra etiqueta="Incidentes abiertos" valor={abiertos.length} sub={"De " + incidentesExp.length + " registros de obra"} tono="ámbar" icono={ShieldAlert} />
        <Cifra etiqueta="Hallazgos IPERC" valor={totalHallazgos} sub="Respuestas negativas en las listas de verificación" tono="coral" icono={TriangleAlert} />
        <Cifra etiqueta="Charla de 5 min" valor={charlaPct === null ? "—" : charlaPct + " %"} sub={"Reportes recientes · " + ultimos10.length} tono="violeta" icono={HardHat} />
      </div>
      <Bloque titulo="Registro de incidentes" desc={visibles.length + " de " + incidentesExp.length + " incidentes"}>
        {visibles.length === 0 ? <Vacio>{incidentesExp.length ? "No hay incidentes con este estado." : "Sin incidentes registrados en esta obra."}</Vacio> : (
          <div className="grid gap-4 xl:grid-cols-2">
            {visibles.map((i) => (
              <Tarjeta key={i.id} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{TIPO_INC[i.tipo]} · {fmtFecha(i.fecha)}</h3>
                  <div className="flex flex-wrap gap-2">
                    <span className={"estado " + SEV_INC[i.severidad].clase}>Severidad {SEV_INC[i.severidad].texto.toLowerCase()}</span>
                    {i.estado === "cerrado" ? <span className="estado estado-validado">Cerrado</span> : <span className="estado estado-pendiente">Abierto</span>}
                  </div>
                </div>
                <p className="whitespace-pre-wrap text-sm">{i.descripcion}</p>
                <div className="rounded-lg bg-muted p-3 text-sm">
                  <p className="mb-1 text-xs font-medium text-muted-foreground">Acción inmediata</p>
                  <p className="whitespace-pre-wrap">{i.accion}</p>
                </div>
                {i.estado === "cerrado" && i.cierreNota && (
                  <div className="text-sm">
                    <p className="mb-1 flex items-center gap-2 text-xs font-medium text-muted-foreground"><CircleCheck className="size-4" aria-hidden="true" /> Verificación del cierre</p>
                    <p className="whitespace-pre-wrap">{i.cierreNota}</p>
                  </div>
                )}
                {i.estado === "abierto" && puedeRegistrar && (
                  <div className="flex justify-end border-t pt-3">
                    <Button variant="outline" size="sm" onClick={() => { setError(""); setCierre(i); setNotaCierre(""); }}>
                      <CircleCheck aria-hidden="true" /> Cerrar incidente
                    </Button>
                  </div>
                )}
              </Tarjeta>
            ))}
          </div>
        )}
      </Bloque>

      <Bloque titulo="Hallazgos IPERC por día" desc="Últimos 14 días con listas de verificación. Se suman todos los reportes visibles de cada fecha.">
        <Tarjeta>
          {datosHallazgos.length ? (
            <GraficoBarras datos={datosHallazgos} color="#ce3848" formato={(v) => `${v}`} aria="Hallazgos IPERC por día" />
          ) : (
            <Vacio>Los hallazgos aparecerán al completar las listas de seguridad del reporte diario.</Vacio>
          )}
        </Tarjeta>
      </Bloque>

      <Bloque titulo="Seguridad en los reportes diarios" desc={sesion.rol === "supervisor_frente" ? "Reportes de tu frente" : "Reportes de todos los frentes de la obra"}>
        {!delExp.length ? <Vacio>Sin reportes enviados.</Vacio> : (
          <div className="grid gap-4 xl:grid-cols-2">
            {delExp.slice(0, limite).map((r) => {
              const cls = r.seguridad.checklists ?? [];
              const hallazgos = cls.flatMap((c) => checklistConHallazgos(c));
              return (
                <Tarjeta key={r.id} className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <a href={"#/reporte/" + r.id} className="flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
                      Reporte N.º {r.numero} · {r.frente === "civil" ? "Civil" : "Electromecánico"} · {fmtFecha(r.fecha)} <ArrowUpRight className="size-4" aria-hidden="true" />
                    </a>
                    <EstadoChip estado={r.estado} />
                  </div>
                  <FilaDato etiqueta="Charla de 5 minutos">{r.seguridad.charla5min ? "Realizada" : "No registrada"}</FilaDato>
                  <FilaDato etiqueta="Incidentes del día">{r.seguridad.incidentes}</FilaDato>
                  {cls.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Sin lista de verificación IPERC.</p>
                  ) : (
                    <ul className="space-y-1">
                      {cls.map((c) => {
                        const h = checklistConHallazgos(c);
                        return (
                          <li key={c.tipo} className={`text-xs rounded-lg px-2 py-1.5 ${h.length ? "bg-destructive/10 text-destructive font-medium" : "bg-secondary text-muted-foreground"}`}>
                            {resumenChecklist(c)}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {r.seguridad.observaciones ? (
                    <p className="text-xs text-muted-foreground"><strong>Plan de acción ·</strong> {r.seguridad.observaciones}</p>
                  ) : null}
                  {hallazgos.length > 0 && !r.seguridad.observaciones?.trim() && (
                    <AlertaTexto>Este reporte tiene hallazgos sin un plan de acción registrado.</AlertaTexto>
                  )}
                </Tarjeta>
              );
            })}
          </div>
        )}
        {delExp.length > limite && <Button variant="outline" onClick={() => setLimite(limite + 8)}>Mostrar más reportes</Button>}
      </Bloque>

      <Dialog open={nuevo || cierre !== null} onOpenChange={(abierto) => {
        if (!abierto && !guardando) { setNuevo(false); setCierre(null); }
      }}>
        <DialogContent className="sm:max-w-xl" showCloseButton={!guardando}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ShieldAlert className="size-5 text-primary" aria-hidden="true" />
              {cierre ? "Cerrar incidente" : "Registrar incidente"}
            </DialogTitle>
            <DialogDescription>{exp.codigo} · {cierre ? "Verifica que se ejecutó la acción correctiva." : "Registra el evento y las primeras medidas tomadas en obra."}</DialogDescription>
          </DialogHeader>
          <form className="grid gap-4" aria-busy={guardando} onSubmit={(evento) => { evento.preventDefault(); void guardar(); }}>
            {cierre ? (
              <>
                <div className="rounded-lg bg-muted p-3 text-sm [overflow-wrap:anywhere]">
                  <p className="font-semibold">{TIPO_INC[cierre.tipo]} · {fmtFecha(cierre.fecha)}</p>
                  <p className="mt-1">{cierre.descripcion}</p>
                  <p className="mt-2 text-muted-foreground">{cierre.accion}</p>
                </div>
                <div className="campo-form">
                  <Label htmlFor="inc-cierre">Nota de cierre</Label>
                  <Textarea id="inc-cierre" required className="min-h-24" value={notaCierre} onChange={(e) => setNotaCierre(e.target.value)} placeholder="Describe la verificación y las evidencias disponibles." />
                </div>
              </>
            ) : (
              <>
                <div className="campo-form">
                  <Label htmlFor="inc-tipo">Tipo de evento</Label>
                  <Select value={iTipo} onValueChange={(v) => setITipo(v as IncidenteHSE["tipo"])}>
                    <SelectTrigger id="inc-tipo" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(TIPO_INC).map(([tipo, texto]) => <SelectItem key={tipo} value={tipo}>{texto}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {(iTipo === "accidente_inc" || iTipo === "accidente_leve") && <p>Este evento actualiza el contador de días sin accidentes.</p>}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="campo-form">
                    <Label htmlFor="inc-sev">Severidad</Label>
                    <Select value={iSev} onValueChange={(v) => setISev(v as IncidenteHSE["severidad"])}>
                      <SelectTrigger id="inc-sev" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {Object.entries(SEV_INC).map(([nivel, s]) => <SelectItem key={nivel} value={nivel}>{s.texto}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="campo-form">
                    <Label htmlFor="inc-fecha">Fecha del evento</Label>
                    <Input id="inc-fecha" required type="date" value={iFecha} max={hoy} onChange={(e) => setIFecha(e.target.value)} />
                  </div>
                </div>
                <div className="campo-form">
                  <Label htmlFor="inc-desc">Descripción del evento</Label>
                  <Textarea id="inc-desc" required className="min-h-20" value={iDesc} onChange={(e) => setIDesc(e.target.value)} placeholder="Indica qué ocurrió, dónde y quiénes intervinieron." />
                </div>
                <div className="campo-form">
                  <Label htmlFor="inc-acc">Acción inmediata</Label>
                  <Textarea id="inc-acc" required className="min-h-20" value={iAccion} onChange={(e) => setIAccion(e.target.value)} placeholder="Describe las medidas adoptadas en campo." />
                </div>
              </>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={guardando} onClick={() => { setNuevo(false); setCierre(null); }}>Cancelar</Button>
              <Button type="submit" variant={cierre ? "success" : "default"} disabled={guardando}>
                {cierre ? <CircleCheck aria-hidden="true" /> : <Plus aria-hidden="true" />}
                {guardando ? "Guardando…" : cierre ? "Confirmar cierre" : "Registrar incidente"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
