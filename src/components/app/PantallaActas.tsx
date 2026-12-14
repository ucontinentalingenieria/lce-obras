"use client";

/*
 * Actas de obra (v3) — generador de actas notariales (inicio, paralización,
 * reinicio, ampliación y conformidad) con cuerpo redactado por el asistente IA
 * o a mano, hash de verificación y vista imprimible a PDF.
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { Bloque, Cifra, EstadoChip, FilaDato, Tarjeta, Vacio } from "./bits";
import AsistenteIA from "./AsistenteIA";
import * as repo from "@/lib/pwa/repository";
import { esSoloLectura, filtroExpedientesPorRol } from "@/lib/pwa/domain/permisos";
import { fmtFecha, fmtNum, uuid } from "@/lib/pwa/format";
import { hashEntidad } from "@/lib/pwa/domain/verificacion";
import type { Acta, Expediente, ReporteDiario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Stamp } from "lucide-react";

const ETIQUETA_ACTA: Record<Acta["tipo"], string> = {
  inicio: "Acta de inicio de obra",
  paralizacion: "Acta de paralización de obra",
  reinicio: "Acta de reinicio de actividades",
  ampliacion: "Acta de ampliación de plazo",
  conformidad: "Acta de conformidad",
};

export default function PantallaActas() {
  const { sesion, hoy, bump, expedientes, expedienteActual } = useApp();
  const [expId, setExpId] = useState(() => expedienteActual?.id ?? expedientes[0]?.id ?? "");
  const [actas, setActas] = useState<Acta[]>([]);
  const [expData, setExpData] = useState<Expediente[]>([]);
  const [reportes, setReportes] = useState<ReporteDiario[]>([]);
  const [dlg, setDlg] = useState(false);
  const [aTipo, setATipo] = useState<Acta["tipo"]>("paralizacion");
  const [aReferencias, setAReferencias] = useState("");
  const [aCuerpo, setACuerpo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [imprimir, setImprimir] = useState<Acta | null>(null);

  useEffect(() => {
    (async () => {
      const [as, es, rs] = await Promise.all([repo.getActas(), repo.getExpedientes(), repo.getReportes()]);
      const mios = filtroExpedientesPorRol(sesion, es);
      const ids = new Set(mios.map((e) => e.id));
      setActas(as.filter((a) => ids.has(a.expedienteId)));
      setExpData(mios);
      setReportes(rs.filter((r) => ids.has(r.expedienteId)));
    })();
  }, []);

  /* el cuerpo de la impresión a pantalla completa oculta el resto en @media print */
  useEffect(() => {
    if (imprimir) {
      document.body.classList.add("imprimiendo");
      return () => document.body.classList.remove("imprimiendo");
    }
  }, [imprimir]);

  const exp = expData.find((e) => e.id === expId) ?? expedientes.find((e) => e.id === expId) ?? null;
  const delExp = useMemo(() => actas.filter((a) => a.expedienteId === expId).sort((a, b) => b.fecha.localeCompare(a.fecha)), [actas, expId]);
  const delExpReportes = useMemo(() => reportes.filter((r) => r.expedienteId === expId), [reportes, expId]);
  const horasParal = delExpReportes.reduce((s, r) => s + r.paralizaciones.reduce((x, p) => x + p.horas, 0), 0);
  const nParal = delExpReportes.reduce((s, r) => s + r.paralizaciones.length, 0);

  const abrirNueva = () => {
    setATipo("paralizacion");
    setAReferencias("");
    setACuerpo("");
    setDlg(true);
  };

  const crear = async () => {
    if (!aCuerpo.trim()) {
      toast.error("Redacta el cuerpo del acta (o genera una propuesta con el asistente IA)");
      return;
    }
    setGuardando(true);
    try {
      const id = uuid();
      const acta: Acta = {
        id,
        expedienteId: expId,
        tipo: aTipo,
        fecha: hoy,
        cuerpo: aCuerpo.trim(),
        referencias: aReferencias.trim() || undefined,
        porId: sesion.id,
        hash: await hashEntidad("acta", [id, expId, aTipo, hoy, aCuerpo.trim().length]),
      };
      await repo.guardarActa(acta, sesion, `${ETIQUETA_ACTA[aTipo]} generada (${exp?.codigo ?? ""})`);
      setActas(await repo.getActas());
      bump();
      setDlg(false);
      toast.success(`${ETIQUETA_ACTA[aTipo]} registrada`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo registrar el acta");
    } finally {
      setGuardando(false);
    }
  };

  const expContexto = {
    codigo: exp?.codigo ?? "",
    nombre: exp?.nombre ?? "",
    cliente: exp?.adjudicacion.cliente ?? "",
    estado: exp?.estado ?? "",
    tipo: ETIQUETA_ACTA[aTipo],
    fecha: hoy,
    referencias: aReferencias,
    reportesRegistrados: delExpReportes.length,
    paralizaciones: nParal,
    horasParalizacion: fmtNum(horasParal, 1),
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--heading-ink)]">Actas de obra</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Documentos notariales con folio y hash de verificación: inicio, paralización, reinicio, ampliación de plazo y conformidad.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="acta-exp" className="text-xs">Expediente</Label>
          <Select value={expId} onValueChange={setExpId}>
            <SelectTrigger id="acta-exp" className="tap mt-1" aria-label="Expediente de las actas">
              <SelectValue placeholder="Selecciona expediente" />
            </SelectTrigger>
            <SelectContent>
              {expedientes.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.codigo} — {e.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-end justify-start sm:justify-end">
          {!esSoloLectura(sesion.rol) && (
            <Button className="tap" onClick={abrirNueva} disabled={!expId}>
              <Stamp className="size-4" aria-hidden="true" /> Generar acta
            </Button>
          )}
        </div>
      </div>

      {!exp ? (
        <Vacio>No hay expedientes visibles para tu rol.</Vacio>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Cifra etiqueta="Actas registradas" valor={delExp.length} sub={`${ETIQUETA_ACTA[delExp[0]?.tipo ?? "inicio"] ?? "Sin actas"} más reciente`} tono="violeta" icono={Stamp} />
            <Cifra etiqueta="Paralizaciones" valor={nParal} sub={`${fmtNum(horasParal, 1)} h acumuladas`} tono="coral" />
            <Cifra etiqueta="Reportes" valor={delExpReportes.length} sub="Documentados en el expediente" tono="lavanda" />
            <Cifra etiqueta="Estado de la obra" valor={exp.estado === "EN_EJECUCION" ? "En ejecución" : exp.estado === "PARALIZADO" ? "Paralizada" : exp.estado === "CERRADO" ? "Cerrada" : exp.estado === "ASIGNADO" ? "Asignada" : exp.estado} sub={exp.codigo} tono="teal" />
          </div>

          <Bloque titulo={`Actas del expediente (${delExp.length})`} desc="Cada acta guarda su hash de verificación; imprime a PDF con la vista notarial">
            {delExp.length === 0 ? (
              <Vacio>Sin actas registradas. Genera la primera con el asistente IA como borrador.</Vacio>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {delExp.map((a) => (
                  <Tarjeta key={a.id} className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="text-sm font-semibold">{ETIQUETA_ACTA[a.tipo]}</div>
                      <EstadoChip estado="presentada" />
                    </div>
                    <FilaDato etiqueta="Fecha">{fmtFecha(a.fecha)}</FilaDato>
                    {a.referencias && <FilaDato etiqueta="Referencias">{a.referencias}</FilaDato>}
                    <p className="text-xs text-muted-foreground line-clamp-3">{a.cuerpo}</p>
                    <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                      <span className="text-[10px] tnum text-muted-foreground">Hash: {a.hash?.slice(0, 18) ?? "—"}…</span>
                      <Button size="sm" variant="outline" className="tap" onClick={() => setImprimir(a)}>
                        Vista imprimible
                      </Button>
                    </div>
                  </Tarjeta>
                ))}
              </div>
            )}
          </Bloque>
        </>
      )}

      {/* diálogo de nueva acta */}
      <Dialog open={dlg} onOpenChange={(v) => (!v ? setDlg(false) : undefined)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Stamp className="size-4 text-royal-signal" aria-hidden="true" /> Generar acta
            </DialogTitle>
            <DialogDescription>
              {exp ? `${exp.codigo} — ${exp.nombre}` : ""} · el cuerpo puede redactarlo el asistente IA o escribirlo a mano.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="a-tipo" className="text-xs">Tipo de acta</Label>
                <Select value={aTipo} onValueChange={(v) => setATipo(v as Acta["tipo"])}>
                  <SelectTrigger id="a-tipo" className="tap mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(ETIQUETA_ACTA) as Acta["tipo"][]).map((t) => (
                      <SelectItem key={t} value={t}>{ETIQUETA_ACTA[t]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="a-ref" className="text-xs">Referencias (opcional)</Label>
                <Input id="a-ref" className="tap mt-1" value={aReferencias} onChange={(e) => setAReferencias(e.target.value)} placeholder="Informe SSOMA N.º 12, orden N.º 2…" />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <Label htmlFor="a-cuerpo" className="text-xs">Cuerpo del acta</Label>
                <AsistenteIA
                  tarea="acta"
                  contexto={expContexto}
                  onAplicar={(t) => setACuerpo(t)}
                />
              </div>
              <Textarea id="a-cuerpo" className="min-h-32 mt-1" value={aCuerpo} onChange={(e) => setACuerpo(e.target.value)} placeholder="En la ciudad de Chiquibambilla, a los … días del mes … de 2026, siendo las … horas…" />
              <p className="text-[11px] text-muted-foreground mt-1">Datos disponibles para la IA: {delExpReportes.length} reporte(s), {nParal} paralización(es), {fmtNum(horasParal, 1)} h acumuladas.</p>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" className="tap" onClick={() => setDlg(false)}>Cancelar</Button>
              <Button className="tap" onClick={crear} disabled={guardando}>
                {guardando ? "Registrando…" : "Registrar acta"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* vista imprimible a pantalla completa */}
      {imprimir && (
        <div className="imprimir-overlay fixed inset-0 z-[100] bg-white overflow-auto p-4 md:p-8">
          <div className="no-print flex justify-between items-center gap-2 mb-4">
            <Button variant="outline" className="tap" onClick={() => setImprimir(null)}>← Cerrar</Button>
            <Button className="tap" onClick={() => window.print()}>Imprimir / PDF</Button>
          </div>
          <div className="print-area max-w-3xl mx-auto border border-stone-divider rounded-xl p-6 md:p-10 bg-white text-[13.5px] leading-relaxed space-y-6">
            <div className="flex items-center justify-between gap-3 border-b pb-4">
              <img src="/assets/logo-lce.png" alt="Logo LCE Ingeniería y Construcción S.A.C." className="logo-grayscale h-14 w-auto" />
              <div className="text-center flex-1">
                <div className="font-semibold uppercase tracking-wide">{ETIQUETA_ACTA[imprimir.tipo]}</div>
                <div className="text-xs text-muted-foreground">N.º {imprimir.id.slice(0, 8).toUpperCase()} · {fmtFecha(imprimir.fecha)}</div>
              </div>
              <div className="text-[10px] text-right text-muted-foreground">LCE Obras<br />PWA offline-first</div>
            </div>

            <div className="grid sm:grid-cols-2 gap-x-6">
              <FilaDato etiqueta="Proyecto">{exp?.nombre ?? "—"}</FilaDato>
              <FilaDato etiqueta="Cliente">{exp?.adjudicacion.cliente ?? "—"}</FilaDato>
              <FilaDato etiqueta="Orden de compra">{exp?.adjudicacion.oc ?? "—"}</FilaDato>
              <FilaDato etiqueta="Ubicación">{exp?.adjudicacion?.ubicacion ?? "Chuquibambilla, Grau — Apurímac"}</FilaDato>
            </div>

            <p className="whitespace-pre-line">{imprimir.cuerpo}</p>

            {imprimir.referencias && (
              <p className="text-xs"><strong>Referencias:</strong> {imprimir.referencias}</p>
            )}

            <div className="grid grid-cols-3 gap-4 pt-10 text-center text-xs">
              <div className="border-t pt-2">Por LCE Ingeniería y Construcción S.A.C.</div>
              <div className="border-t pt-2">Supervisión del cliente</div>
              <div className="border-t pt-2">Jefe de Obra</div>
            </div>

            <p className="text-[10px] text-muted-foreground tnum text-center border-t pt-3">
              Código de verificación: {imprimir.hash ?? "—"} · Generado el {fmtFecha(hoy)} · Datos de demostración
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
