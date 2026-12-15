"use client";

/*
 * Actas de obra (v3) — generador de actas (inicio, paralización,
 * reinicio, ampliación y conformidad) con cuerpo redactado por el asistente IA
 * o a mano, hash de verificación y vista imprimible a PDF.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { Bloque, CabeceraPantalla, Cifra, FilaDato, Tarjeta, Vacio } from "./bits";
import AsistenteIA from "./AsistenteIA";
import * as repo from "@/lib/pwa/repository";
import { rutaPermitida } from "@/lib/pwa/domain/permisos";
import { fmtFecha, fmtNum, uuid } from "@/lib/pwa/format";
import { hashEntidad } from "@/lib/pwa/domain/verificacion";
import { ETIQUETA_ESTADO_EXP, type Acta, type ReporteDiario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Building2, ClipboardCheck, Clock4, FileText, Plus, Printer, Stamp, X } from "lucide-react";

const ETIQUETA_ACTA: Record<Acta["tipo"], string> = {
  inicio: "Acta de inicio de obra",
  paralizacion: "Acta de paralización de obra",
  reinicio: "Acta de reinicio de actividades",
  ampliacion: "Acta de ampliación de plazo",
  conformidad: "Acta de conformidad",
};

export default function PantallaActas() {
  const { sesion, hoy, bump, expedientes, expedienteActual } = useApp();
  const expId = expedienteActual?.id ?? expedientes[0]?.id ?? "";
  const [actas, setActas] = useState<Acta[]>([]);
  const [error, setError] = useState("");
  const [errorCarga, setErrorCarga] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [intento, setIntento] = useState(0);
  const [filtro, setFiltro] = useState("todas");
  const [fecha, setFecha] = useState(hoy);
  const ocupado = useRef(false);
  const puedeCrear = rutaPermitida(sesion.rol, "actas") && sesion.rol === "lider_proyecto";
  const [reportes, setReportes] = useState<ReporteDiario[]>([]);
  const [dlg, setDlg] = useState(false);
  const [aTipo, setATipo] = useState<Acta["tipo"]>("paralizacion");
  const [aReferencias, setAReferencias] = useState("");
  const [aCuerpo, setACuerpo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [imprimir, setImprimir] = useState<Acta | null>(null);

  useEffect(() => {
    let activo = true;
    Promise.all([repo.getActas(), repo.getReportes()]).then(([as, rs]) => {
      if (!activo) return;
      setActas(as.filter((a) => a.expedienteId === expId));
      setReportes(rs.filter((r) => r.expedienteId === expId && r.estado === "validado"));
      setErrorCarga(false);
    }).catch(() => { if (activo) setErrorCarga(true); })
      .finally(() => { if (activo) setCargando(false); });
    return () => { activo = false; };
  }, [expId, intento]);

  /* el cuerpo de la impresión a pantalla completa oculta el resto en @media print */
  useEffect(() => {
    if (imprimir) {
      document.body.classList.add("imprimiendo");
      return () => document.body.classList.remove("imprimiendo");
    }
  }, [imprimir]);

  const exp = expedientes.find((e) => e.id === expId);
  const delExp = useMemo(() => actas.filter((a) => a.expedienteId === expId).sort((a, b) => b.fecha.localeCompare(a.fecha)), [actas, expId]);
  const visibles = delExp.filter((a) => filtro === "todas" || a.tipo === filtro);
  const corte = dlg ? fecha : hoy;
  const delExpReportes = useMemo(() => reportes.filter((r) => r.fecha <= corte), [reportes, corte]);
  const horasParal = delExpReportes.reduce((s, r) => s + r.paralizaciones.reduce((x, p) => x + p.horas, 0), 0);
  const nParal = delExpReportes.reduce((s, r) => s + r.paralizaciones.length, 0);

  const abrirNueva = () => {
    setError("");
    setFecha(hoy);
    setATipo(filtro === "todas" ? (delExp.length ? "paralizacion" : "inicio") : filtro as Acta["tipo"]);
    setAReferencias("");
    setACuerpo("");
    setDlg(true);
  };

  const crear = async () => {
    if (!puedeCrear || !exp || ocupado.current) return;
    if (!fecha || fecha > hoy) return setError("La fecha del acta no puede superar el " + fmtFecha(hoy) + ".");
    if (!aCuerpo.trim()) return setError("Redacta o revisa el contenido del acta.");
    ocupado.current = true;
    setError("");
    setGuardando(true);
    try {
      const id = uuid();
      const acta: Acta = {
        id,
        expedienteId: expId,
        tipo: aTipo,
        fecha,
        cuerpo: aCuerpo.trim(),
        referencias: aReferencias.trim() || undefined,
        porId: sesion.id,
        hash: await hashEntidad("acta", [id, expId, aTipo, fecha, JSON.stringify([aCuerpo.trim(), aReferencias.trim()])]),
      };
      const registrada = await repo.guardarActa(acta, sesion, `${ETIQUETA_ACTA[aTipo]} generada (${exp?.codigo ?? ""})`);
      setActas((anteriores) => [registrada, ...anteriores]);
      setFiltro("todas");
      bump();
      setDlg(false);
      toast.success(`${ETIQUETA_ACTA[aTipo]} registrada`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo registrar el acta.");
    } finally {
      ocupado.current = false;
      setGuardando(false);
    }
  };

  const expContexto = {
    codigo: exp?.codigo ?? "",
    nombre: exp?.nombre ?? "",
    cliente: exp?.adjudicacion.cliente ?? "",
    estado: exp?.estado ?? "",
    tipo: ETIQUETA_ACTA[aTipo],
    fecha,
    referencias: aReferencias,
    reportesRegistrados: delExpReportes.length,
    paralizaciones: nParal,
    horasParalizacion: fmtNum(horasParal, 1),
  };

  const cabecera = <CabeceraPantalla titulo="Actas de obra"
    detalle="Consulta las actas de cada etapa de la obra e imprime una copia para su revisión y firma."
    accion={puedeCrear && exp && !cargando && !errorCarga &&
      <Button onClick={abrirNueva} disabled={guardando}><Plus aria-hidden="true" /> Generar acta</Button>}
  />;
  if (!exp) return <div className="space-y-5">{cabecera}<Vacio>No tienes expedientes asignados.</Vacio></div>;
  if (cargando) return <p role="status">Cargando actas…</p>;
  if (errorCarga) return <Vacio>No se pudieron cargar las actas. <Button variant="outline" onClick={() => setIntento(intento + 1)}>Reintentar</Button></Vacio>;

  return (
    <div className="space-y-5">
      {cabecera}
      <Tarjeta className="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,30%)]">
        <div className="campo-form">
          <Label htmlFor="acta-exp">Expediente de obra</Label>
          <Select value={expId} onValueChange={(id) => { window.location.hash = "#/actas/" + id; }}>
            <SelectTrigger id="acta-exp" className="w-full min-w-0"><SelectValue placeholder="Selecciona un expediente" /></SelectTrigger>
            <SelectContent>
              {expedientes.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="campo-form">
          <Label htmlFor="acta-filtro">Tipo de acta</Label>
          <Select value={filtro} onValueChange={setFiltro}>
            <SelectTrigger id="acta-filtro" className="w-full min-w-0"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todos los tipos</SelectItem>
              <SelectItem value="inicio">Inicio</SelectItem>
              <SelectItem value="paralizacion">Paralización</SelectItem>
              <SelectItem value="reinicio">Reinicio</SelectItem>
              <SelectItem value="ampliacion">Ampliación</SelectItem>
              <SelectItem value="conformidad">Conformidad</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Tarjeta>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Cifra etiqueta="Actas registradas" valor={delExp.length} sub={delExp[0] ? "Última del " + fmtFecha(delExp[0].fecha) : "Sin registros"} tono="violeta" icono={FileText} />
        <Cifra etiqueta="Paralizaciones" valor={nParal} sub={fmtNum(horasParal, 1) + " h acumuladas"} tono="ámbar" icono={Clock4} />
        <Cifra etiqueta="Reportes validados" valor={delExpReportes.length} sub={"Al " + fmtFecha(corte)} tono="lavanda" icono={ClipboardCheck} />
        <Cifra etiqueta="Estado de la obra" valor={ETIQUETA_ESTADO_EXP[exp.estado].texto} sub={exp.codigo} tono="teal" icono={Building2} />
      </div>
      <Bloque titulo={"Actas de " + exp.codigo} desc={visibles.length + " de " + delExp.length + " documentos"}>
        {visibles.length === 0 ? <Vacio>{delExp.length ? "No hay actas de este tipo." : "Este expediente aún no tiene actas."}</Vacio> : (
          <div className="grid gap-4 xl:grid-cols-2">
            {visibles.map((a) => (
              <Tarjeta key={a.id} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />{ETIQUETA_ACTA[a.tipo]}</h3>
                  <time className="tnum text-xs text-muted-foreground" dateTime={a.fecha}>{fmtFecha(a.fecha)}</time>
                </div>
                <p className="line-clamp-3 text-sm leading-relaxed">{a.cuerpo}</p>
                {a.referencias && <p className="text-xs text-muted-foreground">Referencias · {a.referencias}</p>}
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <span className="text-xs text-muted-foreground">Folio {a.id.slice(0, 8).toUpperCase()}</span>
                  <Button size="sm" variant="outline" onClick={() => setImprimir(a)}>
                    <Printer aria-hidden="true" /> Vista imprimible
                  </Button>
                </div>
              </Tarjeta>
            ))}
          </div>
        )}
      </Bloque>

      <Dialog open={dlg} onOpenChange={(abierto) => !guardando && setDlg(abierto)}>
        <DialogContent className="sm:max-w-2xl" showCloseButton={!guardando}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Stamp className="size-5 text-primary" aria-hidden="true" /> Generar acta
            </DialogTitle>
            <DialogDescription>{exp.codigo} · {exp.nombre}</DialogDescription>
          </DialogHeader>
          <form className="grid min-w-0 gap-4" aria-busy={guardando} onSubmit={(evento) => { evento.preventDefault(); void crear(); }}>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
              <div className="campo-form">
                <Label htmlFor="a-tipo">Tipo de acta</Label>
                <Select value={aTipo} onValueChange={(v) => setATipo(v as Acta["tipo"])}>
                  <SelectTrigger id="a-tipo" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(ETIQUETA_ACTA).map(([tipo, nombre]) => <SelectItem key={tipo} value={tipo}>{nombre}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="campo-form">
                <Label htmlFor="a-fecha">Fecha del acta</Label>
                <Input id="a-fecha" type="date" required max={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} />
              </div>
            </div>
            <div className="campo-form">
              <Label htmlFor="a-ref">Referencias (opcional)</Label>
              <Input id="a-ref" value={aReferencias} onChange={(e) => setAReferencias(e.target.value)} placeholder="Ej. Informe SSOMA N.º 12, orden N.º 2" />
            </div>
            <div className="campo-form">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="a-cuerpo">Contenido del acta</Label>
                <AsistenteIA tarea="acta" contexto={expContexto} onAplicar={setACuerpo} />
              </div>
              <Textarea id="a-cuerpo" className="min-h-40" required value={aCuerpo} onChange={(e) => setACuerpo(e.target.value)} placeholder="Detalla los hechos, los participantes, los acuerdos y sus plazos." />
              <p>Al {fmtFecha(fecha)} · {delExpReportes.length} reportes validados · {fmtNum(horasParal, 1)} h de paralización</p>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDlg(false)} disabled={guardando}>Cancelar</Button>
              <Button type="submit" disabled={guardando}><Stamp aria-hidden="true" />{guardando ? "Registrando…" : "Registrar acta"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* El portal del diálogo mantiene el documento fuera del contenedor que se oculta al imprimir. */}
      {imprimir && (
        <Dialog open onOpenChange={(abierto) => !abierto && setImprimir(null)}>
          <DialogContent className="imprimir-overlay sm:max-w-4xl print:block print:max-w-none print:translate-x-0 print:translate-y-0 print:border-none print:p-0 print:shadow-none" showCloseButton={false}>
            <DialogHeader className="no-print">
              <DialogTitle>Vista imprimible</DialogTitle>
              <DialogDescription>Imprime el acta o selecciona Guardar como PDF en la ventana de impresión.</DialogDescription>
            </DialogHeader>
            <div className="no-print flex flex-wrap items-center justify-between gap-2">
              <Button variant="outline" onClick={() => setImprimir(null)}><X aria-hidden="true" /> Cerrar</Button>
              <Button onClick={() => window.print()}><Printer aria-hidden="true" /> Imprimir / PDF</Button>
            </div>
            <div className="print-area mx-auto w-full max-w-3xl space-y-6 rounded-xl border border-slate-300 bg-white p-4 text-[13.5px] leading-relaxed text-slate-950 [overflow-wrap:anywhere] md:p-8 print:max-w-none print:border-none print:p-0 [&_.text-muted-foreground]:text-slate-600">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-300 pb-4">
                <img src="/assets/logo-lce.png" alt="LCE Ingeniería y Construcción S.A.C." className="logo-grayscale h-auto w-32" />
                <div className="min-w-0 text-center sm:flex-1">
                  <div className="font-semibold uppercase tracking-wide">{ETIQUETA_ACTA[imprimir.tipo]}</div>
                  <div className="text-xs text-muted-foreground">Folio {imprimir.id.slice(0, 8).toUpperCase()} · {fmtFecha(imprimir.fecha)}</div>
                </div>
                <div className="text-xs text-slate-600">{exp.codigo}</div>
              </div>

              <div className="grid gap-x-6 sm:grid-cols-2 print:grid-cols-2">
                <FilaDato etiqueta="Proyecto">{exp.nombre}</FilaDato>
                <FilaDato etiqueta="Cliente">{exp.adjudicacion.cliente}</FilaDato>
                <FilaDato etiqueta="Orden de compra">{exp.adjudicacion.oc}</FilaDato>
                <FilaDato etiqueta="Ubicación">{exp.adjudicacion.ubicacion || "—"}</FilaDato>
              </div>

              <p className="whitespace-pre-line">{imprimir.cuerpo}</p>

              {imprimir.referencias && (
                <p className="text-xs"><strong>Referencias ·</strong> {imprimir.referencias}</p>
              )}

              <div className="grid break-inside-avoid gap-6 pt-8 text-center text-xs sm:grid-cols-3 print:grid-cols-3">
                <div className="border-t pt-2">Por LCE Ingeniería y Construcción S.A.C.</div>
                <div className="border-t pt-2">Supervisión del cliente</div>
                <div className="border-t pt-2">Jefe de Obra</div>
              </div>

              <p className="text-[10px] text-muted-foreground tnum text-center border-t pt-3">
                {imprimir.hash && <>Código de verificación · {imprimir.hash}<br /></>}
                Documento de demostración · {exp.codigo}
              </p>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
