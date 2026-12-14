"use client";

/*
 * Seguridad HSE (v3) — resumen de seguridad del expediente:
 * días sin accidentes, incidentes / casi-accidentes con cierre, hallazgos del
 * IPERC diario (respuesta «no» en los checklists de los reportes) y cumplimiento
 * de la charla de 5 minutos. El registro de incidentes funciona sin conexión.
 */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { AlertaTexto, Bloque, Cifra, EstadoChip, FilaDato, Tarjeta, Vacio } from "./bits";
import { GraficoBarras } from "./charts";
import * as repo from "@/lib/pwa/repository";
import { fmtFecha, hoyISO, uuid } from "@/lib/pwa/format";
import { ETIQUETA_TIPO_HSE, checklistConHallazgos, resumenChecklist } from "@/lib/pwa/domain/hse";
import type { IncidenteHSE, ReporteDiario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Flame, HardHat, ShieldCheck, ShieldAlert, TriangleAlert } from "lucide-react";

const TIPO_INC: Record<IncidenteHSE["tipo"], string> = {
  casi_accidente: "Casi accidente",
  incidente: "Incidente",
  accidente_leve: "Accidente leve",
  accidente_inc: "Accidente incapacitante",
  acta_observacion: "Acta de observación",
};

const SEV_INC: Record<IncidenteHSE["severidad"], { texto: string; dot: string }> = {
  baja: { texto: "Baja", dot: "#0fb5a6" },
  media: { texto: "Media", dot: "#ffa64d" },
  alta: { texto: "Alta", dot: "#f26052" },
};

export default function PantallaHSE() {
  const { sesion, hoy, bump, expedientes, expedienteActual } = useApp();
  const [expId, setExpId] = useState(() => expedienteActual?.id ?? expedientes[0]?.id ?? "");
  const [reportes, setReportes] = useState<ReporteDiario[]>([]);
  const [incidentes, setIncidentes] = useState<IncidenteHSE[]>([]);
  const [cargando, setCargando] = useState(true);

  /* formulario de incidente */
  const puedeRegistrar = ["jefe_obra", "supervisor_frente", "lider_proyecto", "administrador"].includes(sesion.rol);
  const [iTipo, setITipo] = useState<IncidenteHSE["tipo"]>("casi_accidente");
  const [iSev, setISev] = useState<IncidenteHSE["severidad"]>("media");
  const [iFecha, setIFecha] = useState(hoyISO());
  const [iDesc, setIDesc] = useState("");
  const [iAccion, setIAccion] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [cerrandoId, setCerrandoId] = useState<string | null>(null);
  const [notaCierre, setNotaCierre] = useState("");

  const recargar = async () => {
    const [rs, is] = await Promise.all([repo.getReportes(), repo.getIncidentes()]);
    setReportes(rs);
    setIncidentes(is);
  };

  useEffect(() => {
    (async () => {
      setCargando(true);
      await recargar();
      setCargando(false);
    })();
  }, []);

  const delExp = useMemo(
    () => reportes.filter((r) => r.expedienteId === expId && r.estado !== "borrador").sort((a, b) => b.numero - a.numero),
    [reportes, expId]
  );
  const incidentesExp = useMemo(
    () => incidentes.filter((i) => i.expedienteId === expId).sort((a, b) => b.fecha.localeCompare(a.fecha)),
    [incidentes, expId]
  );
  const abiertos = incidentesExp.filter((i) => i.estado === "abierto");

  /* días sin accidentes (accidente leve o incapacitante) */
  const ultimoAccidente = incidentesExp
    .filter((i) => i.tipo === "accidente_leve" || i.tipo === "accidente_inc")
    .map((i) => i.fecha)
    .sort((a, b) => b.localeCompare(a))[0] ?? null;
  const exp = expedientes.find((e) => e.id === expId);
  const diasSinAccidentes = ultimoAccidente
    ? Math.max(0, Math.round((new Date(hoy + "T12:00:00Z").getTime() - new Date(ultimoAccidente + "T12:00:00Z").getTime()) / 86400000))
    : exp
      ? Math.max(0, Math.round((new Date(hoy + "T12:00:00Z").getTime() - new Date(exp.adjudicacion.fechaInicioPrevista + "T12:00:00Z").getTime()) / 86400000))
      : null;

  /* hallazgos IPERC por día (últimos 14 reportes con checklist) */
  const conChecklist = useMemo(() => delExp.filter((r) => (r.seguridad.checklists ?? []).length > 0).slice(0, 14).reverse(), [delExp]);
  const datosHallazgos = conChecklist.map((r) => ({
    etiqueta: `D${r.numero}`,
    valor: (r.seguridad.checklists ?? []).reduce((s, c) => s + checklistConHallazgos(c).length, 0),
  }));
  const totalHallazgos = delExp.reduce((s, r) => s + (r.seguridad.checklists ?? []).reduce((x, c) => x + checklistConHallazgos(c).length, 0), 0);

  /* cumplimiento de charla de 5 minutos (últimos 10 reportes) */
  const ultimos10 = delExp.slice(0, 10);
  const charlaPct = ultimos10.length ? Math.round((ultimos10.filter((r) => r.seguridad.charla5min).length / ultimos10.length) * 100) : null;

  const registrarIncidente = async () => {
    if (!iDesc.trim() || !iAccion.trim()) {
      toast.error("Describe el evento y la acción inmediata");
      return;
    }
    setGuardando(true);
    try {
      const inc: IncidenteHSE = {
        id: uuid(),
        expedienteId: expId,
        fecha: iFecha,
        tipo: iTipo,
        descripcion: iDesc.trim(),
        accion: iAccion.trim(),
        severidad: iSev,
        estado: "abierto",
        porId: sesion.id,
      };
      await repo.guardarIncidente(inc, sesion, `Incidente HSE (${TIPO_INC[iTipo]}) registrado — severidad ${SEV_INC[iSev].texto.toLowerCase()}`);
      await recargar();
      bump();
      setIDesc("");
      setIAccion("");
      toast.success("Incidente registrado — funciona offline, se sincronizará al reconectar");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo registrar el incidente");
    } finally {
      setGuardando(false);
    }
  };

  const cerrarIncidente = async (i: IncidenteHSE) => {
    if (!notaCierre.trim()) {
      toast.error("Escribe la nota de cierre");
      return;
    }
    try {
      await repo.guardarIncidente({ ...i, estado: "cerrado", cierreNota: notaCierre.trim() }, sesion, `Incidente cerrado — ${i.descripcion.slice(0, 40)}`);
      setCerrandoId(null);
      setNotaCierre("");
      await recargar();
      bump();
      toast.success("Incidente cerrado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cerrar el incidente");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--heading-ink)]">Seguridad HSE</h1>
        <p className="text-sm text-muted-foreground mt-1">
          IPERC diario, incidentes y cumplimiento de la charla de 5 minutos. Los hallazgos «no» de los checklists se consolidan aquí.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="hse-exp" className="text-xs">Expediente</Label>
          <Select value={expId} onValueChange={setExpId}>
            <SelectTrigger id="hse-exp" className="tap mt-1" aria-label="Expediente del resumen HSE">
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
      </div>

      {!expId || !exp ? (
        <Vacio>No hay expedientes visibles para tu rol.</Vacio>
      ) : (
        <>
          {/* KPIs de seguridad */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Cifra etiqueta="Días sin accidentes" valor={diasSinAccidentes === null ? "—" : diasSinAccidentes} sub={ultimoAccidente ? `Último accidente: ${fmtFecha(ultimoAccidente)}` : `Desde el inicio de obra (${fmtFecha(exp.adjudicacion.fechaInicioPrevista)})`} tono="teal" icono={ShieldCheck} />
            <Cifra etiqueta="Incidentes abiertos" valor={abiertos.length} sub={`${incidentesExp.length} registrado(s) en total`} tono="ámbar" icono={ShieldAlert} />
            <Cifra etiqueta="Hallazgos IPERC" valor={totalHallazgos} sub="Respuestas «no» en checklists de reportes" tono="coral" icono={TriangleAlert} />
            <Cifra etiqueta="Charla de 5 min" valor={charlaPct === null ? "—" : `${charlaPct} %`} sub={`Últimos ${ultimos10.length} reporte(s)`} tono="violeta" icono={HardHat} />
          </div>

          {/* hallazgos por día */}
          <Bloque titulo="Hallazgos IPERC por día" desc="Cuenta de respuestas «no» en los checklists de cada reporte (últimos 14 días con checklist)">
            <Tarjeta>
              {datosHallazgos.length ? (
                <GraficoBarras datos={datosHallazgos} color="#f26052" formato={(v) => `${v}`} aria="Hallazgos IPERC por día" />
              ) : (
                <Vacio>Sin checklists IPERC diligenciados todavía: actívalos en el paso Seguridad del reporte diario.</Vacio>
              )}
            </Tarjeta>
          </Bloque>

          {/* registrar incidente */}
          {puedeRegistrar && (
            <Bloque titulo="Registrar incidente o casi accidente" desc="Queda guardado offline y se sincroniza al reconectar; los accidentes reinician el contador de días sin accidentes">
              <Tarjeta className="space-y-3">
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <Label htmlFor="inc-tipo" className="text-xs">Tipo</Label>
                    <Select value={iTipo} onValueChange={(v) => setITipo(v as IncidenteHSE["tipo"])}>
                      <SelectTrigger id="inc-tipo" className="tap mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(Object.keys(TIPO_INC) as IncidenteHSE["tipo"][]).map((t) => (
                          <SelectItem key={t} value={t}>{TIPO_INC[t]}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="inc-sev" className="text-xs">Severidad</Label>
                    <Select value={iSev} onValueChange={(v) => setISev(v as IncidenteHSE["severidad"])}>
                      <SelectTrigger id="inc-sev" className="tap mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(Object.keys(SEV_INC) as IncidenteHSE["severidad"][]).map((s) => (
                          <SelectItem key={s} value={s}>{SEV_INC[s].texto}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="inc-fecha" className="text-xs">Fecha</Label>
                    <Input id="inc-fecha" type="date" className="tap mt-1 tnum" value={iFecha} max={hoy} onChange={(e) => setIFecha(e.target.value)} />
                  </div>
                </div>
                <div>
                  <Label htmlFor="inc-desc" className="text-xs">Descripción del evento</Label>
                  <Textarea id="inc-desc" className="min-h-16 mt-1" value={iDesc} onChange={(e) => setIDesc(e.target.value)} placeholder="Qué ocurrió, dónde, quiénes estaban involucrados…" />
                </div>
                <div>
                  <Label htmlFor="inc-acc" className="text-xs">Acción inmediata / correctiva</Label>
                  <Textarea id="inc-acc" className="min-h-16 mt-1" value={iAccion} onChange={(e) => setIAccion(e.target.value)} placeholder="Qué se hizo al momento y qué acción correctiva aplica" />
                </div>
                <Button className="tap" onClick={registrarIncidente} disabled={guardando}>
                  {guardando ? "Guardando…" : "Registrar incidente"}
                </Button>
              </Tarjeta>
            </Bloque>
          )}

          {/* historial de incidentes */}
          <Bloque titulo={`Incidentes (${incidentesExp.length})`} desc={`${abiertos.length} abierto(s) · los accidentes leves e incapacitantes reinician el contador`}>
            {incidentesExp.length === 0 ? (
              <Vacio>Sin incidentes registrados en este expediente.</Vacio>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {incidentesExp.map((i) => (
                  <Tarjeta key={i.id} className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="text-sm font-semibold">{TIPO_INC[i.tipo]} · {fmtFecha(i.fecha)}</div>
                      <span className="estado" style={{ "--dot": SEV_INC[i.severidad].dot } as CSSProperties} role="status">
                        <span aria-hidden="true">●</span> {SEV_INC[i.severidad].texto}
                      </span>
                    </div>
                    <p className="text-sm">{i.descripcion}</p>
                    <p className="text-xs text-muted-foreground"><strong>Acción:</strong> {i.accion}</p>
                    {i.estado === "cerrado" ? (
                      <p className="text-xs text-[#15803d] font-medium">● Cerrado{i.cierreNota ? ` — ${i.cierreNota}` : ""}</p>
                    ) : cerrandoId === i.id ? (
                      <div className="space-y-2">
                        <Textarea className="min-h-14" value={notaCierre} onChange={(e) => setNotaCierre(e.target.value)} placeholder="Nota de cierre: verificación de la acción correctiva…" aria-label="Nota de cierre" />
                        <div className="flex gap-2">
                          <Button size="sm" variant="success" className="tap" onClick={() => cerrarIncidente(i)}>Confirmar cierre</Button>
                          <Button size="sm" variant="ghost" className="tap" onClick={() => { setCerrandoId(null); setNotaCierre(""); }}>Cancelar</Button>
                        </div>
                      </div>
                    ) : (
                      puedeRegistrar && (
                        <Button size="sm" variant="outline" className="tap" onClick={() => { setCerrandoId(i.id); setNotaCierre(""); }}>
                          Cerrar incidente
                        </Button>
                      )
                    )}
                  </Tarjeta>
                ))}
              </div>
            )}
          </Bloque>

          {/* historial IPERC de los reportes */}
          <Bloque titulo="IPERC de los reportes diarios" desc="Resumen de los checklists diligenciados en cada reporte; los hallazgos se resaltan">
            {delExp.length === 0 ? (
              <Vacio>Sin reportes enviados todavía.</Vacio>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {delExp.slice(0, 8).map((r) => {
                  const cls = r.seguridad.checklists ?? [];
                  const hallazgos = cls.flatMap((c) => checklistConHallazgos(c));
                  return (
                    <Tarjeta key={r.id} className="space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="text-sm font-semibold">Reporte N.º {r.numero} · {fmtFecha(r.fecha)}</div>
                        <EstadoChip estado={r.estado} />
                      </div>
                      <FilaDato etiqueta="Charla de 5 minutos">{r.seguridad.charla5min ? "Realizada" : "No registrada"}</FilaDato>
                      <FilaDato etiqueta="Incidentes del día">{r.seguridad.incidentes}</FilaDato>
                      {cls.length === 0 ? (
                        <p className="text-xs text-muted-foreground">Sin checklist IPERC diligenciado.</p>
                      ) : (
                        <ul className="space-y-1">
                          {cls.map((c) => {
                            const h = checklistConHallazgos(c);
                            return (
                              <li key={c.tipo} className={`text-xs rounded-lg px-2 py-1.5 ${h.length ? "bg-[#fff1ef] text-[#b91c1c] font-medium" : "bg-secondary text-muted-foreground"}`}>
                                {h.length ? "!" : "●"} {resumenChecklist(c)}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {r.seguridad.observaciones ? (
                        <p className="text-xs text-muted-foreground"><strong>Plan de acción:</strong> {r.seguridad.observaciones}</p>
                      ) : null}
                      {hallazgos.length > 0 && (
                        <AlertaTexto>{hallazgos.length} hallazgo(s) pendiente(s) de plan de acción en el reporte.</AlertaTexto>
                      )}
                    </Tarjeta>
                  );
                })}
              </div>
            )}
          </Bloque>

          {abiertos.length === 0 && totalHallazgos === 0 && diasSinAccidentes !== null && diasSinAccidentes >= 0 && (
            <div className="rounded-xl border border-[#16ca2e]/40 bg-[#f2fff4] px-4 py-3 text-sm font-medium text-[#15803d] flex items-center gap-2">
              <Flame className="size-4" aria-hidden="true" />
              Sin hallazgos abiertos ni incidentes activos: {diasSinAccidentes} día(s) de trabajo seguro acumulado(s).
            </div>
          )}
        </>
      )}
    </div>
  );
}
