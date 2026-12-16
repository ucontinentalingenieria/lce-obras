"use client";

/*
 * 8.5 — Reporte diario (pantalla central). Flujo de 8 pasos con barra de
 * progreso, autoguardado en borrador, evidencias con cámara, telemetría y envío.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { useConfirmar } from "./Confirmacion";
import * as repo from "@/lib/pwa/repository";
import { registrarEvento, sumarSegundosActivos } from "@/lib/pwa/telemetry";
import { avanceGrupo, metradoAcumulado } from "@/lib/pwa/domain/avance";
import { hhmmAHoras } from "@/lib/pwa/format";
import {
  ahoraHHMM, fmtFecha, fmtNum, fmtPct, uuid,
} from "@/lib/pwa/format";
import { filtroExpedientesPorRol, opcionesReporte, puedeVerReporte } from "@/lib/pwa/domain/permisos";
import { reportesVigentes } from "@/lib/pwa/domain/rectificacion";
import { esperaRevisionJefe, puedeEditarReporte } from "@/lib/pwa/domain/revision";
import { AlertaTexto, BarraAvance, CabeceraPantalla, EstadoChip, FilaDato, Tarjeta, Vacio } from "./bits";
import { ReporteVista } from "./ReporteVista";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import AsistenteIA from "./AsistenteIA";
import FirmaCanvas from "./FirmaCanvas";
import { ArrowLeft, ArrowRight, Camera, Check, CircleCheck, CircleAlert, CircleMinus, Clock3, Plus, RotateCcw, Search, Sparkles, Undo2, CloudOff, CloudSun, FileImage, HardDrive, LoaderCircle, Save, Send, Trash2 } from "lucide-react";
import styles from "./Reportes.module.css";
import { crearColaDeGuardado } from "./guardadoReporte";
import { ETIQUETA_TIPO_HSE, crearChecklist, checklistConHallazgos, resumenChecklist } from "@/lib/pwa/domain/hse";
import { hashEntidad } from "@/lib/pwa/domain/verificacion";
import type { Evidencia, Partida, GrupoPartida, Paralizacion, Recurso, ReporteDiario, Tareo, Trabajador, Cuadrilla, ChecklistHSE, TipoTrabajoHSE, ItemHSE, Firma, Expediente } from "@/lib/pwa/types";

const PASOS = ["Datos del turno", "Paralizaciones", "Metrados", "Personal", "Recursos", "Evidencias", "Seguridad", "Revisión y envío"];

/** N.º de día de obra respecto al inicio del proyecto (2026-03-08 en la demo). */
function diaDe(fechaISO: string, inicioISO: string): number {
  const p = new Date(inicioISO + "T12:00:00Z");
  const f = new Date(fechaISO + "T12:00:00Z");
  return Math.max(1, Math.round((f.getTime() - p.getTime()) / 86400000) + 1);
}

/** data URL → Blob (para persistir la firma en blobs de IndexedDB). */
function dataUrlABlob(dataUrl: string): Blob {
  const [meta, b64] = dataUrl.split(",");
  const mime = /:(.*?);/.exec(meta)?.[1] ?? "image/png";
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

/** Revisión heurística local (respaldo sin conexión) del reporte antes de enviar. */
function revisionLocal(r: ReporteDiario): string[] {
  const h: string[] = [];
  const hh = r.personal.reduce((s, p) => s + p.horas, 0);
  if (r.avances.some((a) => a.metradoDia > 0) && r.personal.length === 0) h.push("Hay metrado del día sin personal asignado: registra la cuadrilla en el paso 4.");
  if (hh > 0 && r.avances.every((a) => a.metradoDia === 0)) h.push("Se reportaron horas-hombre sin metrado en ninguna partida: revisa el paso 3.");
  const ord = [...r.paralizaciones].sort((a, b) => a.inicio.localeCompare(b.inicio));
  for (let i = 1; i < ord.length; i++) {
    if (ord[i].inicio < ord[i - 1].fin) h.push(`Paralizaciones solapadas: ${ord[i - 1].inicio}–${ord[i - 1].fin} y ${ord[i].inicio}–${ord[i].fin}.`);
  }
  if ((r.clima.condicion === "lluvia" || r.clima.condicion === "tormenta") && r.paralizaciones.length === 0) h.push("Clima adverso sin paralización registrada: documenta el impacto con hora exacta.");
  if (r.evidencias.length === 0) h.push("Sin evidencias fotográficas del día: agrega al menos una foto del frente.");
  if (!r.seguridad.charla5min) h.push("La charla de 5 minutos no está marcada como realizada.");
  if ((r.seguridad.incidentes ?? 0) > 0 && !(r.seguridad.observaciones ?? "").trim()) h.push("Hay incidentes registrados sin descripción en observaciones de seguridad.");
  const hallazgosIPERC = (r.seguridad.checklists ?? []).flatMap((c) => checklistConHallazgos(c));
  if (hallazgosIPERC.length) h.push(`IPERC con ${hallazgosIPERC.length} hallazgo(s) (respuesta “no”): completa el plan de acción de seguridad.`);
  return h;
}

interface OpcionReporte {
  expedienteId: string;
  frente: "civil" | "electromecanico";
  obra: Expediente;
  estado: ReporteDiario["estado"] | "revision_jefe" | null;
}

/** El Jefe de Obra responde por los dos frentes: elige cuál va a reportar. */
function ElegirFrente({ opciones }: { opciones: OpcionReporte[] }) {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <CabeceraPantalla titulo="¿Qué frente vas a reportar hoy?" detalle="Selecciona el expediente y frente para registrar o retomar el reporte del turno." />
      {opciones.map((o) => (
        <a key={`${o.expedienteId}-${o.frente}`} href={`#/reporte/nuevo/${o.expedienteId}/${o.frente}`} className="block">
          <Tarjeta enlace className="flex flex-wrap items-center justify-between gap-3 tap">
            <div>
              <div className="font-semibold text-sm">{o.frente === "civil" ? "Civil y montaje" : "Electromecánico"}</div>
              <div className="mt-1 text-xs text-muted-foreground">{o.obra.codigo} · {o.obra.adjudicacion.oc} · {o.obra.nombre}</div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {o.estado ? <EstadoChip estado={o.estado} /> : <span className="text-xs text-muted-foreground">Nuevo</span>}
              <ArrowRight aria-hidden="true" className="size-4" />
            </div>
          </Tarjeta>
        </a>
      ))}
    </div>
  );
}

type Props = { modo: "nuevo" | "editar"; reporteId?: string; expedienteNuevo?: string; frenteNuevo?: string };

/** Preserva la coma o el punto en el teclado decimal de campo. */
function CantidadCampo({ id, etiqueta, valor, onChange, maximo }: {
  id: string; etiqueta: string; valor: number; onChange: (valor: number) => void; maximo?: number;
}) {
  const [edicion, setEdicion] = useState<string | null>(null);
  return (
    <Input
      id={id}
      inputMode="decimal"
      className="tap tnum w-full text-right"
      value={edicion ?? (valor || "")}
      placeholder="0"
      aria-label={etiqueta}
      onBlur={() => setEdicion(null)}
      onChange={(e) => {
        const texto = e.target.value;
        if (!/^\d*([.,]\d*)?$/.test(texto)) return;
        const numero = Number(texto.replace(",", "."));
        if (maximo !== undefined && numero > maximo) {
          toast.error(`Ingresa un valor de hasta ${maximo} horas por día.`);
          return;
        }
        setEdicion(texto);
        if (Number.isFinite(numero) && numero !== valor) onChange(numero);
      }}
    />
  );
}

export default function ReporteWizard(props: Props) {
  const { sesion } = useApp();
  const clave = [sesion.id, props.modo, props.reporteId, props.expedienteNuevo, props.frenteNuevo].join(":");
  return <EditorReporte key={clave} {...props} />;
}

function EditorReporte({ modo, reporteId, expedienteNuevo, frenteNuevo }: Props) {
  const { sesion, config, hoy, enLinea, bump } = useApp();
  const confirmar = useConfirmar();
  const [reporte, setReporte] = useState<ReporteDiario | null>(null);
  const [expediente, setExpediente] = useState<Expediente | null>(null);
  const [partidas, setPartidas] = useState<Partida[]>([]);
  const [grupos, setGrupos] = useState<GrupoPartida[]>([]);
  const [tareos, setTareos] = useState<Tareo[]>([]);
  const [todosReportes, setTodosReportes] = useState<ReporteDiario[]>([]);
  const [personal, setPersonal] = useState<Trabajador[]>([]);
  const [cuadrillas, setCuadrillas] = useState<Cuadrilla[]>([]);
  const [paso, setPaso] = useState(0);
  const [visitados, setVisitados] = useState<number[]>([]);
  const [procesandoFotos, setProcesandoFotos] = useState(false);
  const [listo, setListo] = useState(false);
  const [opciones, setOpciones] = useState<OpcionReporte[] | null>(null);
  const [soloLectura, setSoloLectura] = useState(false);
  const [problema, setProblema] = useState("");
  const [estadoGuardado, setEstadoGuardado] = useState<"cambios" | "guardando" | "guardado" | "error">("guardado");
  const [enviando, setEnviando] = useState(false);
  const [notaDevolucion, setNotaDevolucion] = useState("");
  const actual = useRef<ReporteDiario | null>(null);
  const cola = useRef(crearColaDeGuardado());
  const montado = useRef(true);
  const editableRef = useRef(false);
  const enCurso = useRef<{ revision: number; resultado: Promise<boolean> } | null>(null);
  const revisionLocalId = useRef(0);
  const sucio = useRef(false);
  const ultimoTick = useRef<string | undefined>(undefined);
  const bloqueado = useRef(false);
  const firmando = useRef(false);
  const tituloPaso = useRef<HTMLHeadingElement>(null);
  const moverFoco = useRef(false);

  /* firma digital del envío */
  const [firmaAbierta, setFirmaAbierta] = useState(false);
  const [firmarYEnviar, setFirmarYEnviar] = useState(false);
  const [firmaUrl, setFirmaUrl] = useState<string | null>(null);

  /* revisión IA pre-envío */
  const [revision, setRevision] = useState<{ estado: "idle" | "cargando" | "hecho"; hallazgos: string[]; fuente: "ia" | "local" | null }>({ estado: "idle", hallazgos: [], fuente: null });
  const revisionPendiente = useRef(0);
  const revisado = useRef(false);

  /* clima automático (Open-Meteo vía /api/clima, con caché local por día) */
  const [climaAuto, setClimaAuto] = useState<"idle" | "cargando" | "hecho" | "error">("idle");
  const usarClimaReal = async () => {
    if (!reporte || !enLinea) return;
    const fecha = reporte.fecha;
    const climaPrevio = reporte.clima;
    setClimaAuto("cargando");
    type ClimaRes = { condicion: "despejado" | "nublado" | "lluvia" | "tormenta"; detalle: string; tempMax: number | null; precipitacion: number | null; aproximado?: boolean };
    try {
      let data: ClimaRes | null = null;
      try {
        const cache = window.localStorage.getItem(`clima-${fecha}`);
        if (cache) data = JSON.parse(cache) as ClimaRes;
      } catch { /* caché inválida */ }
      if (!data?.condicion) {
        const res = await fetch(`/api/clima?fecha=${fecha}`);
        if (!res.ok) throw new Error("sin datos");
        data = (await res.json()) as ClimaRes;
        try { window.localStorage.setItem(`clima-${fecha}`, JSON.stringify(data)); } catch { /* modo privado */ }
      }
      if (!data?.condicion) throw new Error("sin datos");
      if (!montado.current || !editableRef.current) return;
      if (actual.current?.clima !== climaPrevio) {
        setClimaAuto("idle");
        toast.info("Se conservó el clima que registraste mientras se hacía la consulta.");
        return;
      }
      actualizar({
        clima: {
          condicion: data.condicion,
          nota: `Auto (Open-Meteo): ${data.detalle}${data.tempMax !== null && data.tempMax !== undefined ? `, máx. ${Math.round(data.tempMax)} °C` : ""}${data.precipitacion ? `, precip. ${data.precipitacion} mm` : ""}${data.aproximado ? " (pronóstico)" : ""}`,
        },
      });
      setClimaAuto("hecho");
      toast.success("Clima real del día aplicado al reporte");
    } catch {
      setClimaAuto("error");
      toast.error("Clima no disponible. Registra la condición manualmente.");
    }
  };

  /* miniatura de la firma guardada (blob → objectURL) */
  useEffect(() => {
    let url: string | null = null;
    (async () => {
      const id = reporte?.firmaJefe?.imagenId;
      if (id) {
        const b = await repo.getBlob(id);
        if (b) {
          url = URL.createObjectURL(b);
          setFirmaUrl(url);
        } else {
          setFirmaUrl(null);
        }
      } else {
        setFirmaUrl(null);
      }
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [reporte?.firmaJefe?.imagenId]);

  /* carga inicial / creación de borrador */
  useEffect(() => {
    setListo(false);
    setOpciones(null);
    setSoloLectura(false);
    let activo = true;
    void (async () => {
      const mios = filtroExpedientesPorRol(sesion, await repo.getExpedientes());
      const cargarObra = async (exp: Expediente) => {
        setExpediente(exp);
        const [ps, gs, rs, ts, per, cs] = await Promise.all([
          repo.getPartidas(exp.id), repo.getGrupos(exp.id), repo.getReportes(), repo.getTareos(), repo.getPersonal(), repo.getCuadrillas(),
        ]);
        setPartidas(ps);
        setGrupos(gs);
        setTareos(ts);
        setTodosReportes(rs);
        setPersonal(per);
        setCuadrillas(cs);
        ultimoTick.current = new Date().toISOString();
        return rs;
      };
      const abrir = (r: ReporteDiario, lectura = false) => {
        if (!activo) return;
        actual.current = r;
        editableRef.current = !lectura;
        setSoloLectura(lectura);
        setReporte(r);
        setListo(true);
      };

      if (modo === "editar" && reporteId) {
        const r = await repo.getReporte(reporteId);
        const exp = r && mios.find((e) => e.id === r.expedienteId);
        if (!r || !exp || !puedeVerReporte(sesion, r)) {
          if (activo) setProblema("El reporte no está disponible para este usuario.");
          return;
        }
        /* quien no es responsable de la obra (o ya se envió) solo consulta */
        const editable = puedeEditarReporte(sesion, exp, r);
        if (!editable) return abrir(r, true);
        await cargarObra(exp);
        return abrir(r);
      }

      /* modo nuevo: el Jefe de Obra elige obra y frente */
      const posibles = opcionesReporte(sesion, mios).filter((o) => !expedienteNuevo || o.expedienteId === expedienteNuevo);
      if (!posibles.length) {
        if (activo) setProblema("No tienes una obra y un frente activos para registrar avance.");
        return;
      }

      const vinculada = posibles.find((o) => o.expedienteId === expedienteNuevo && o.frente === frenteNuevo);
      if (frenteNuevo && !vinculada) {
        if (activo) setProblema("El expediente o el frente no están habilitados para este usuario.");
        return;
      }
      const elegida =
        vinculada ??
        (posibles.length === 1 ? posibles[0] : null);
      if (!elegida) {
        const hoyRs = (await repo.getReportes()).filter((r) => r.fecha === hoy);
        if (activo) setOpciones(posibles.map((o) => {
          const registros = hoyRs.filter((x) => x.expedienteId === o.expedienteId && x.frente === o.frente && x.estado !== "rectificado");
          const r = registros.find((x) => x.estado === "borrador" || x.estado === "devuelto") ?? registros[0];
          const estado = r && esperaRevisionJefe(r) ? "revision_jefe" : r?.notaJefe ? "devuelto" : r?.estado ?? null;
          return { ...o, obra: mios.find((e) => e.id === o.expedienteId)!, estado };
        }));
        return;
      }
      const exp = mios.find((e) => e.id === elegida.expedienteId)!;
      const frente = elegida.frente;
      const rs = await cargarObra(exp);

      // retoma el borrador o devuelto de hoy; si ya se envió, lo muestra
      const delDia = rs.filter((x) => x.expedienteId === exp.id && x.fecha === hoy && x.frente === frente && x.estado !== "rectificado");
      const existente = delDia.find((x) => x.estado === "borrador" || x.estado === "devuelto");
      if (existente) {
        const editable = puedeEditarReporte(sesion, exp, existente);
        abrir(existente, !editable);
        if (editable && !esperaRevisionJefe(existente)) {
          toast.info(existente.estado === "devuelto" ? "Retomando el reporte devuelto. Corrige las observaciones y vuelve a enviarlo." : "Retomando el borrador de hoy");
        }
      } else if (delDia.length) {
        abrir(delDia[0], true);
        toast.info("El reporte de hoy de este frente ya fue enviado");
      } else {
        const nuevo: ReporteDiario = {
          id: uuid(),
          expedienteId: exp.id,
          numero: diaDe(hoy, exp.adjudicacion.fechaInicioPrevista),
          fecha: hoy,
          frente,
          estado: "borrador",
          clima: { condicion: "despejado", nota: "" },
          paralizaciones: [],
          avances: [],
          personal: [],
          recursos: { materiales: [], equipos: [] },
          evidencias: [],
          seguridad: { charla5min: false, incidentes: 0, observaciones: "" },
          avanceDia: 0,
          avanceAcumulado: 0,
          autorId: sesion.id,
          telemetria: { inicioEdicion: new Date().toISOString(), segundosEdicion: 0 },
          conformidadCliente: { estado: "pendiente", por: null, en: null, comentario: "" },
          creadoPor: sesion.id,
          creadoEn: new Date().toISOString(),
          versionLocal: 1,
          syncEstado: "synced",
        };
        if (!activo) return;
        sucio.current = true;
        setEstadoGuardado("cambios");
        abrir(nuevo);
      }
    })().catch(() => {
      if (activo) setProblema("No se pudieron leer los datos de la obra. Recarga la página e inténtalo de nuevo.");
    });
    return () => { activo = false; };
  }, [modo, reporteId, expedienteNuevo, frenteNuevo, sesion, hoy]);

  const guardarBorradorLocal = useCallback((): Promise<boolean> => {
    const reporteActual = actual.current;
    if (!reporteActual || !editableRef.current || bloqueado.current || !sucio.current) return Promise.resolve(true);
    const numeroRevision = revisionLocalId.current;
    if (enCurso.current?.revision === numeroRevision) return enCurso.current.resultado;
    const ahora = new Date();
    const segundosEdicion = Math.round(sumarSegundosActivos(reporteActual.telemetria?.segundosEdicion ?? 0, ultimoTick.current, ahora));
    const copia = { ...reporteActual, telemetria: { ...reporteActual.telemetria, segundosEdicion } };
    ultimoTick.current = ahora.toISOString();
    actual.current = copia;
    if (montado.current) setEstadoGuardado("guardando");
    const resultado = cola.current.encolar(() => repo.guardarBorrador(copia, sesion)).then(() => {
      if (numeroRevision === revisionLocalId.current) {
        sucio.current = false;
        if (montado.current) setEstadoGuardado("guardado");
      }
      return true;
    }, () => {
      if (montado.current && numeroRevision === revisionLocalId.current) setEstadoGuardado("error");
      return false;
    }).finally(() => {
      if (enCurso.current?.revision === numeroRevision) enCurso.current = null;
    });
    enCurso.current = { revision: numeroRevision, resultado };
    return resultado;
  }, [sesion]);

  useEffect(() => {
    if (!reporte || soloLectura || !sucio.current) return;
    const espera = window.setTimeout(() => void guardarBorradorLocal(), 1000);
    return () => window.clearTimeout(espera);
  }, [reporte, soloLectura, guardarBorradorLocal]);

  useEffect(() => {
    montado.current = true;
    const guardarAlSalir = () => void guardarBorradorLocal();
    window.addEventListener("pagehide", guardarAlSalir);
    return () => {
      montado.current = false;
      guardarAlSalir();
      window.removeEventListener("pagehide", guardarAlSalir);
    };
  }, [guardarBorradorLocal]);

  /* confirmar antes de cerrar con cambios sin guardar */
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (sucio.current || procesandoFotos) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [procesandoFotos]);

  const actualizar = useCallback((cambios: Partial<ReporteDiario> | ((previo: ReporteDiario) => Partial<ReporteDiario>)) => {
    const previo = actual.current;
    if (!previo || !editableRef.current || bloqueado.current) return;
    const campos = typeof cambios === "function" ? cambios(previo) : cambios;
    const siguiente = { ...previo, ...campos };
    if (!campos.firmaJefe) siguiente.firmaJefe = null;
    if (!campos.firmaJefe && campos.resumenEjecutivo === undefined) {
      revisionPendiente.current += 1;
      revisado.current = false;
    }
    actual.current = siguiente;
    revisionLocalId.current += 1;
    sucio.current = true;
    if (montado.current) {
      setEstadoGuardado("cambios");
      setReporte(siguiente);
    }
  }, []);

  /* ---------- IPERC dinámico (paso 7 Seguridad) ---------- */

  const toggleTipoTrabajo = useCallback((t: TipoTrabajoHSE) => {
    actualizar((prev) => {
      const tipos = prev.seguridad.tiposTrabajo ?? [];
      const cls = prev.seguridad.checklists ?? [];
      const seguridad = tipos.includes(t)
        ? { ...prev.seguridad, tiposTrabajo: tipos.filter((x) => x !== t), checklists: cls.filter((c) => c.tipo !== t) }
        : { ...prev.seguridad, tiposTrabajo: [...tipos, t], checklists: [...cls, crearChecklist(t)] };
      return { seguridad };
    });
  }, [actualizar]);

  const setRespuestaIPERC = useCallback((tipo: TipoTrabajoHSE, itemId: string, respuesta: ItemHSE["respuesta"]) => {
    actualizar((prev) => {
      const cls: ChecklistHSE[] = (prev.seguridad.checklists ?? []).map((c) =>
        c.tipo === tipo ? { ...c, items: c.items.map((i) => (i.id === itemId ? { ...i, respuesta } : i)) } : c
      );
      return { seguridad: { ...prev.seguridad, checklists: cls } };
    });
  }, [actualizar]);

  /* ---------- revisión IA pre-envío ---------- */

  const revisarConIA = useCallback(async () => {
    if (!reporte) return;
    const solicitud = ++revisionPendiente.current;
    revisado.current = true;
    setRevision({ estado: "cargando", hallazgos: [], fuente: null });
    const hh = reporte.personal.reduce((s, p) => s + p.horas, 0);
    try {
      if (enLinea && navigator.onLine) {
        const res = await fetch("/api/ia", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tarea: "revision-reporte",
            contexto: {
              frente: reporte.frente,
              fecha: reporte.fecha,
              clima: reporte.clima.condicion,
              paralizaciones: reporte.paralizaciones.map((p) => `${p.inicio}-${p.fin} (${p.horas} h)`),
              metradosDelDia: reporte.avances.filter((a) => a.metradoDia > 0).length,
              personas: reporte.personal.length,
              horasHombre: Math.round(hh * 10) / 10,
              evidencias: reporte.evidencias.length,
              charla5min: reporte.seguridad.charla5min,
              incidentes: reporte.seguridad.incidentes,
              hallazgosIPERC: (reporte.seguridad.checklists ?? []).flatMap((c) => checklistConHallazgos(c).map((i) => i.texto)),
            },
          }),
        });
        const data = (await res.json()) as { opciones?: string[] };
        if (data.opciones?.length) {
          if (solicitud !== revisionPendiente.current) return;
          const esOk = data.opciones.length === 1 && /^(?:reporte )?consistente\b|^sin (?:hallazgos|inconsistencias)\b/i.test(data.opciones[0].trim());
          setRevision({ estado: "hecho", hallazgos: esOk ? [] : data.opciones, fuente: "ia" });
          return;
        }
      }
    } catch {
      /* sin conexión o error del servicio: respaldo local */
    }
    if (solicitud === revisionPendiente.current) setRevision({ estado: "hecho", hallazgos: revisionLocal(reporte), fuente: "local" });
     
  }, [reporte, enLinea]);

  /* Cada corrección invalida la revisión previa. */
  const irAPaso = (n: number) => {
    if (n === paso || procesandoFotos || enviando) return;
    moverFoco.current = true;
    setVisitados((previos) => previos.includes(paso) ? previos : [...previos, paso]);
    setPaso(n);
    void guardarBorradorLocal();
    if (n === 7 && !revisado.current && reporte) {
      void revisarConIA();
    }
  };
  useEffect(() => {
    if (!moverFoco.current) return;
    moverFoco.current = false;
    tituloPaso.current?.focus({ preventScroll: true });
    tituloPaso.current?.scrollIntoView({ block: "nearest" });
  }, [paso]);

  /* ---------- cálculos derivados ---------- */

  const tareasFrente = useMemo(() => partidas.filter((p) => p.frente === reporte?.frente), [partidas, reporte]);
  const grupoIds = useMemo(() => new Set(tareasFrente.map((t) => t.grupoId)), [tareasFrente]);
  const gruposFrente = useMemo(() => grupos.filter((g) => grupoIds.has(g.id)), [grupos, grupoIds]);

  const acumuladoAnterior = useMemo(() => {
    if (!reporte) return {};
    const previos = reportesVigentes(todosReportes).filter(
      (r) => r.expedienteId === reporte.expedienteId && r.frente === reporte.frente && r.numero < reporte.numero
    );
    return metradoAcumulado(tareasFrente, previos);
  }, [reporte, todosReportes, tareasFrente]);

  const avanceCalculado = useMemo(() => {
    if (!reporte) return { obraAcum: 0, dia: 0 };
    const ejec: Record<string, number> = {};
    for (const t of tareasFrente) {
      const propio = (reporte.avances.find((a) => a.partidaId === t.id)?.metradoDia ?? 0);
      ejec[t.id] = (acumuladoAnterior[t.id] ?? 0) + propio;
    }
    // Avance ponderado a la obra: Σ peso_grupo × Σ pesoEnGrupo × avanceTarea (por grupo)
    const gAyer = (() => {
      const prev = reportesVigentes(todosReportes)
        .filter((r) => r.expedienteId === reporte.expedienteId && r.frente === reporte.frente && r.numero < reporte.numero)
        .sort((a, b) => b.numero - a.numero)[0];
      return prev?.avanceAcumulado ?? 0;
    })();
    let obraAcum = 0;
    for (const gr of gruposFrente) {
      const tareasGrupo = tareasFrente.filter((t) => t.grupoId === gr.id);
      obraAcum += (gr.peso ?? 0) * avanceGrupo(tareasGrupo, ejec);
    }
    obraAcum = Math.min(1, obraAcum);
    return { obraAcum, dia: obraAcum - gAyer };
  }, [reporte, tareasFrente, acumuladoAnterior, gruposFrente, todosReportes]);

  /* ---------- firma digital + envío (definidas tras los cálculos derivados) ---------- */

  const esSupervisor = sesion.rol === "supervisor_frente";
  const moverRevision = async (accion: "entregar" | "devolver") => {
    const r = actual.current;
    if (!r || !editableRef.current || bloqueado.current) return;
    const entrega = accion === "entregar";
    if (!await confirmar({
      titulo: entrega ? "Entregar al Jefe de Obra" : "Devolver al Supervisor",
      mensaje: entrega ? "El reporte pasará a revisión. Podrás consultarlo y editarlo si el jefe pide correcciones." : notaDevolucion.trim(),
      accion: entrega ? "Entregar" : "Devolver",
    })) return;
    bloqueado.current = true;
    setEnviando(true);
    const ahora = new Date();
    const actualizado: ReporteDiario = {
      ...r,
      avanceDia: Math.max(0, Math.round(avanceCalculado.dia * 10000) / 10000),
      avanceAcumulado: Math.round(avanceCalculado.obraAcum * 10000) / 10000,
      telemetria: {
        ...r.telemetria,
        segundosEdicion: Math.round(sumarSegundosActivos(r.telemetria?.segundosEdicion ?? 0, ultimoTick.current, ahora)),
      },
    };
    try {
      const guardado = await cola.current.encolar(() => accion === "entregar"
        ? repo.entregarReporteAlJefe(actualizado, sesion)
        : repo.devolverReporteAlSupervisor(actualizado, notaDevolucion, sesion));
      editableRef.current = false;
      actual.current = guardado;
      sucio.current = false;
      if (!montado.current) return;
      setSoloLectura(true);
      setReporte(guardado);
      bump();
      toast.success(accion === "entregar" ? "Reporte entregado al Jefe de Obra para revisión" : "Reporte devuelto al Supervisor");
      window.location.hash = accion === "entregar" ? `#/reporte/${guardado.id}` : "#/reportes";
    } catch (error) {
      if (montado.current) toast.error(error instanceof Error ? error.message : "No se pudo guardar el cambio. Inténtalo de nuevo.");
    } finally {
      bloqueado.current = false;
      if (montado.current) setEnviando(false);
    }
  };

  const firmarYAplicar = async (dataUrl: string) => {
    const reporte = actual.current;
    if (!reporte || firmando.current || bloqueado.current) return;
    firmando.current = true;
    try {
      const archivoId = `firma-${reporte.id}-${uuid()}`;
      await repo.guardarBlob(archivoId, dataUrlABlob(dataUrl));
      const firma: Firma = {
        imagenId: archivoId,
        por: sesion.id,
        porNombre: sesion.nombre,
        rol: sesion.rol,
        en: new Date().toISOString(),
        hash: await hashEntidad("firma", [reporte.id, sesion.id, archivoId, reporte.fecha]),
      };
      actualizar({ firmaJefe: firma });
      setFirmaUrl(dataUrl);
      setFirmaAbierta(false);
      if (firmarYEnviar) {
        setFirmarYEnviar(false);
        await enviarReporte();
      } else if (await guardarBorradorLocal()) {
        toast.success("Firma guardada en este dispositivo");
      }
    } catch {
      toast.error("No se pudo guardar la firma; intenta de nuevo");
    } finally {
      firmando.current = false;
    }
  };

  const enviarReporte = async () => {
    const r = actual.current;
    if (r?.firmaJefe?.por !== sesion.id || !editableRef.current || bloqueado.current) return;
    bloqueado.current = true;
    setEnviando(true);
    const finEdicion = new Date().toISOString();
    const dentro = hhmmAHoras(ahoraHHMM()) <= hhmmAHoras(config.horaLimiteEnvio);
    const enviado: ReporteDiario = {
      ...r,
      estado: "enviado",
      avanceDia: Math.max(0, Math.round(avanceCalculado.dia * 10000) / 10000),
      avanceAcumulado: Math.round(avanceCalculado.obraAcum * 10000) / 10000,
      telemetria: {
        ...r.telemetria,
        finEdicion,
        enviadoEn: finEdicion,
        dentroDeJornada: dentro,
        segundosEdicion: Math.round(sumarSegundosActivos(r.telemetria?.segundosEdicion ?? 0, ultimoTick.current, new Date(finEdicion))),
      },
    };
    try {
      const guardado = await cola.current.encolar(() => repo.guardarReporte(enviado, sesion, `Reporte N.º ${enviado.numero} (${enviado.frente}) enviado con firma digital`));
      editableRef.current = false;
      actual.current = guardado;
      sucio.current = false;
      void registrarEvento("envio_reporte", { reporteId: guardado.id, dentroDeJornada: dentro, conFirma: Boolean(guardado.firmaJefe), segundos: guardado.telemetria?.segundosEdicion ?? 0 }).catch(() => undefined);
      if (!montado.current) return;
      setSoloLectura(true);
      setReporte(guardado);
      bump();
      toast.success(enLinea ? "Reporte enviado a validación. El envío está en la cola de sincronización." : "Reporte guardado. Se sincronizará cuando recuperes la conexión.");
      window.location.hash = `#/reporte/${guardado.id}`;
    } catch (error) {
      if (montado.current) toast.error(error instanceof Error ? error.message : "No se pudo enviar el reporte. El borrador sigue disponible.");
    } finally {
      bloqueado.current = false;
      if (montado.current) setEnviando(false);
    }
  };

  if (opciones) return <ElegirFrente opciones={opciones} />;

  if (problema) return (
    <div className="space-y-4">
      <CabeceraPantalla titulo="Reporte diario" />
      <Vacio>{problema}<Button asChild variant="outline" className="mt-4 tap"><a href={sesion.rol === "cliente" ? "#/cliente" : "#/reportes"}>Volver a {sesion.rol === "cliente" ? "mi obra" : "reportes"}</a></Button></Vacio>
    </div>
  );

  if (!listo || !reporte) {
    return <div className="py-16 text-center text-sm text-muted-foreground animate-pulse">Cargando reporte…</div>;
  }

  /* vista de lectura si no es borrador */
  if (soloLectura || (reporte.estado !== "borrador" && reporte.estado !== "devuelto")) {
    return <ReporteVista reporte={reporte} />;
  }

  const enRevisionJefe = esperaRevisionJefe(reporte);
  const firmaPropia = reporte.firmaJefe?.por === sesion.id ? reporte.firmaJefe : null;

  const cuadrilla = cuadrillas.find((c) => c.expedienteId === reporte.expedienteId && c.frente === reporte.frente);
  const tareoDelDia = tareos.find((t) => t.expedienteId === reporte.expedienteId && t.fecha === reporte.fecha && t.cuadrillaId === cuadrilla?.id);

  const advertencias: { paso: number; texto: string }[] = [];
  const conAvance = reporte.avances.filter((a) => a.metradoDia > 0);
  if (!conAvance.length) advertencias.push({ paso: 2, texto: "Sin avance por partida registrado." });
  if (!reporte.personal.length) advertencias.push({ paso: 3, texto: "Sin personal registrado." });
  if (reporte.paralizaciones.length && !reporte.clima.nota) advertencias.push({ paso: 0, texto: "Hay paralizaciones y falta la nota del clima." });
  if (conAvance.length && !reporte.evidencias.length) advertencias.push({ paso: 5, texto: "Hay partidas con avance sin evidencia fotográfica." });
  if (reporte.clima.condicion === "tormenta" && !reporte.paralizaciones.length) advertencias.push({ paso: 1, texto: "Tormenta sin paralización registrada." });
  if (!reporte.seguridad.charla5min) advertencias.push({ paso: 6, texto: "Revisa el registro de la charla de seguridad." });

  const horasParalHoy = reporte.paralizaciones.reduce((s, p) => s + p.horas, 0);
  const mensajeGuardado = estadoGuardado === "guardando" ? "Guardando en este dispositivo…" : estadoGuardado === "guardado" ? "Guardado en este dispositivo" : estadoGuardado === "error" ? "Error al guardar. Reintenta." : "Cambios por guardar";
  const IconoGuardado = estadoGuardado === "error" ? CircleAlert : estadoGuardado === "guardando" ? LoaderCircle : HardDrive;

  return (
    <div className={`${styles.editor} mx-auto max-w-7xl space-y-4`}>
      <CabeceraPantalla titulo={`Reporte diario N.º ${reporte.numero}`}
        detalle={`${expediente?.codigo ?? ""} · ${expediente?.adjudicacion.oc ?? ""} · ${fmtFecha(reporte.fecha)} · ${reporte.frente === "civil" ? "Civil y montaje" : "Electromecánico"}`}
        accion={<EstadoChip estado={enRevisionJefe ? "revision_jefe" : reporte.notaJefe ? "devuelto" : reporte.estado} />} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
        <span role="status" className={`inline-flex items-center gap-1.5 ${estadoGuardado === "error" ? "text-destructive" : ""}`}>
          <IconoGuardado className={`size-4 ${estadoGuardado === "guardando" ? "animate-spin" : ""}`} aria-hidden="true" />{mensajeGuardado}
        </span>
        {!enLinea && <span className="inline-flex items-center gap-1.5"><CloudOff className="size-4" aria-hidden="true" />Sin conexión</span>}
        {estadoGuardado === "error" && <Button variant="outline" size="sm" className="tap" onClick={() => void guardarBorradorLocal()}>Reintentar guardado</Button>}
        {paso !== 7 && <Button variant="link" size="sm" className="tap ml-auto" disabled={enviando || procesandoFotos} onClick={() => irAPaso(7)}>
          Ir a revisión <ArrowRight aria-hidden="true" />
        </Button>}
      </div>
      {reporte.estado === "devuelto" && reporte.observaciones && (
        <AlertaTexto>{reporte.rectificadoDe ? "Rectificación pedida" : "Devuelto"} por el Líder: {reporte.observaciones}</AlertaTexto>
      )}
      {reporte.notaJefe && <AlertaTexto><strong>Observaciones del Jefe de Obra.</strong> {reporte.notaJefe}</AlertaTexto>}
      <nav aria-label="Secciones del reporte" className="space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4">
        <div className="space-y-2 lg:hidden">
          <Label htmlFor="seccion-reporte" className="text-muted-foreground">Sección {paso + 1} de {PASOS.length}</Label>
          <Select value={String(paso)} onValueChange={(n) => irAPaso(Number(n))} disabled={enviando || procesandoFotos}>
            <SelectTrigger id="seccion-reporte" aria-label="Ir a sección del reporte" className="tap w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{PASOS.map((seccion, i) => <SelectItem key={seccion} value={String(i)}>{i + 1}. {seccion}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <ol className={styles.pasos}>
          {PASOS.map((p, i) => (
            <li key={p} className="min-w-0">
              <button type="button" disabled={enviando || procesandoFotos} onClick={() => irAPaso(i)} aria-current={i === paso ? "step" : undefined} data-revisado={visitados.includes(i)}>
                <span>{i + 1}</span>{p}
              </button>
            </li>
          ))}
        </ol>
        <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${(paso + 1) * 100 / PASOS.length}%` }} /></div>
      </nav>
      <h2 ref={tituloPaso} tabIndex={-1} className="scroll-mt-28 px-1 text-lg font-semibold sm:text-xl">
        {PASOS[paso]} <span className="ml-1 text-xs font-medium text-muted-foreground">Paso {paso + 1} de {PASOS.length}</span>
      </h2>

      {/* ============ PASOS ============ */}
      {paso === 0 && (
        <Tarjeta className="space-y-4">
          <FilaDato etiqueta="Expediente">
            <span>{expediente?.nombre ?? "—"}</span>
            <span className="estado estado-borrador text-[10px] font-semibold tnum ml-2">{expediente?.codigo}</span>
            <span className="text-[10px] text-muted-foreground tnum ml-1.5">{expediente?.adjudicacion.oc}</span>
          </FilaDato>
          <dl className={styles.metricas}>
            <div><dt>Inicio de edición</dt><dd>{reporte.telemetria?.inicioEdicion ? fmtHora(reporte.telemetria.inicioEdicion) : ahoraHHMM()}</dd></div>
            <div><dt>Hora límite</dt><dd>{config.horaLimiteEnvio}</dd></div>
            <div><dt>Partidas con avance</dt><dd>{conAvance.length} de {tareasFrente.length}</dd></div>
            <div><dt>Fotos adjuntas</dt><dd>{reporte.evidencias.length}</dd></div>
          </dl>
          <div className="grid md:grid-cols-2 gap-4 pt-2">
            <div>
              <div className={styles.etiqueta}>
                <Label htmlFor="clima">Condición del clima</Label>
                <Button size="sm" variant="outline" className="tap gap-1.5" onClick={() => void usarClimaReal()} disabled={climaAuto === "cargando" || !enLinea} title="Consulta el clima de Apurímac para la fecha del reporte">
                  <CloudSun aria-hidden="true" />{climaAuto === "cargando" ? "Consultando…" : climaAuto === "hecho" ? "Actualizar clima" : "Consultar clima"}
                </Button>
              </div>
              <Select value={reporte.clima.condicion} onValueChange={(v) => actualizar({ clima: { ...reporte.clima, condicion: v as ReporteDiario["clima"]["condicion"] } })}>
                <SelectTrigger id="clima" className="tap w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="despejado">Despejado</SelectItem>
                  <SelectItem value="nublado">Nublado</SelectItem>
                  <SelectItem value="lluvia">Lluvia</SelectItem>
                  <SelectItem value="tormenta">Tormenta eléctrica</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <div className={styles.etiqueta}>
                <Label htmlFor="clima-nota">Nota del clima</Label>
                <AsistenteIA
                  compacto
                  tarea="clima"
                  contexto={{ condicion: reporte.clima.condicion, frente: reporte.frente, fecha: reporte.fecha, dia: reporte.numero }}
                  onAplicar={(t) => actualizar({ clima: { ...reporte.clima, nota: t } })}
                />
              </div>
              <Textarea id="clima-nota" className="min-h-20" value={reporte.clima.nota ?? ""} onChange={(e) => actualizar({ clima: { ...reporte.clima, nota: e.target.value } })} placeholder="Tormenta desde las 15:00" />
            </div>
          </div>
        </Tarjeta>
      )}

      {paso === 1 && (
        <ParalizacionesPaso reporte={reporte} actualizar={actualizar} motivos={config.motivosParalizacion} />
      )}

      {paso === 2 && (
        <div className="space-y-3">
          {!tareasFrente.length && <Vacio>Este frente aún no tiene partidas en la línea base. Consulta al Líder de Proyecto.</Vacio>}
          {tareasFrente.map((t) => {
            const a = reporte.avances.find((x) => x.partidaId === t.id);
            const metradoDia = a?.metradoDia ?? 0;
            const acum = (acumuladoAnterior[t.id] ?? 0) + metradoDia;
            const frac = Math.min(1, t.metradoTotal ? acum / t.metradoTotal : 0);
            return (
              <Tarjeta key={t.id}>
                <div className="flex flex-col items-start justify-between gap-3 sm:flex-row">
                  <div className="min-w-0">
                    <div className="text-xs text-muted-foreground">{t.codigo} · {t.unidad} · total {fmtNum(t.metradoTotal ?? 0)}</div>
                    <div className="font-semibold text-sm leading-snug">{t.nombre}</div>
                    <div className="text-xs tnum mt-0.5">Acumulado: {fmtNum(acum)} / {fmtNum(t.metradoTotal ?? 0)} {t.unidad} ({fmtPct(frac, 1)})</div>
                    <div className="mt-2 max-w-xs"><BarraAvance frac={frac} /></div>
                    <div className="mt-2 text-xs text-muted-foreground tnum">Saldo {fmtNum(Math.max(0, (t.metradoTotal ?? 0) - acum))} {t.unidad}</div>
                  </div>
                  <div className={styles.metrado}>
                    <Label htmlFor={`m-${t.id}`} className="col-span-2 text-xs">Metrado del día ({t.unidad})</Label>
                    <CantidadCampo
                      id={`m-${t.id}`} etiqueta={`Metrado del día de ${t.nombre}`}
                      valor={metradoDia}
                      onChange={(v) => {
                        const otras = reporte.avances.filter((x) => x.partidaId !== t.id);
                        actualizar({ avances: [...otras, { partidaId: t.id, metradoDia: v, observacion: a?.observacion ?? "" }] });
                      }}
                    />
                    <div className="flex gap-1 justify-end">
                      {[1, 5].map((n) => (
                        <Button
                          key={n}
                          type="button"
                          variant="outline"
                          size="sm"
                          className="tap px-4 font-bold"
                          aria-label={`Sumar ${n} a ${t.nombre}`}
                          onClick={() => {
                            const v = Math.max(0, metradoDia) + n;
                            const otras = reporte.avances.filter((x) => x.partidaId !== t.id);
                            actualizar({ avances: [...otras, { partidaId: t.id, metradoDia: v, observacion: a?.observacion ?? "" }] });
                          }}
                        >
                          +{n}
                        </Button>
                      ))}
                    </div>
                    {metradoDia > 0 && (t.metradoTotal ?? 0) - acum < 0 && (
                      <div className="col-span-2 mt-1 flex items-center gap-1.5 text-xs font-semibold text-destructive"><CircleAlert aria-hidden="true" className="size-4" />Excede el metrado total</div>
                    )}
                  </div>
                </div>
                <div className="mt-3 border-t border-border/70 pt-3 space-y-1.5">
                  <div className={styles.etiqueta}>
                    <Label htmlFor={`o-${t.id}`} className="text-xs">Observación de la partida (opcional)</Label>
                    <AsistenteIA
                      compacto
                      tarea="avance"
                      contexto={{ partida: t.nombre, codigo: t.codigo, unidad: t.unidad, metrado: metradoDia, frente: reporte.frente, fecha: reporte.fecha }}
                      onAplicar={(texto) => {
                        const otras = reporte.avances.filter((x) => x.partidaId !== t.id);
                        actualizar({ avances: [...otras, { partidaId: t.id, metradoDia, observacion: texto }] });
                      }}
                    />
                  </div>
                  <Textarea
                    id={`o-${t.id}`}
                    className="min-h-20"
                    value={a?.observacion ?? ""}
                    onChange={(e) => {
                      const otras = reporte.avances.filter((x) => x.partidaId !== t.id);
                      actualizar({ avances: [...otras, { partidaId: t.id, metradoDia, observacion: e.target.value }] });
                    }}
                    placeholder="Actividad ejecutada, método, inconvenientes…"
                  />
                </div>
              </Tarjeta>
            );
          })}
          <Tarjeta>
            <FilaDato etiqueta="Avance calculado del frente (hoy)">{fmtPct(Math.max(0, avanceCalculado.dia), 3)}</FilaDato>
            <FilaDato etiqueta="Avance acumulado del frente (ponderado a la obra)">{fmtPct(avanceCalculado.obraAcum, 3)}</FilaDato>
            {/* Observación 13: aclaración frente vs obra */}
            <p className="text-[11px] text-muted-foreground leading-snug">
              El cálculo pondera las partidas del frente según su participación en la obra. El avance oficial se actualiza cuando el Líder valida el reporte.
            </p>
          </Tarjeta>
        </div>
      )}

      {paso === 3 && (
        <PersonalPaso reporte={reporte} actualizar={actualizar} tareo={tareoDelDia} personal={personal} cuadrilla={cuadrilla} />
      )}

      {paso === 4 && <RecursosPaso reporte={reporte} actualizar={actualizar} />}

      {paso === 5 && <EvidenciasPaso reporte={reporte} actualizar={actualizar} tareas={tareasFrente} procesando={procesandoFotos} setProcesando={setProcesandoFotos} />}

      {paso === 6 && (
        <div className="space-y-3">
          <Tarjeta className="space-y-4">
            <label className="flex items-center gap-3 tap">
              <Checkbox checked={reporte.seguridad.charla5min} onCheckedChange={(v) => actualizar({ seguridad: { ...reporte.seguridad, charla5min: Boolean(v) } })} />
              <span className="text-sm">Charla de 5 minutos realizada</span>
            </label>
            <div>
              <Label htmlFor="incidentes">Incidentes</Label>
              <Input id="incidentes" type="number" min={0} inputMode="numeric" className="tap tnum w-28" value={String(reporte.seguridad.incidentes)} onChange={(e) => actualizar({ seguridad: { ...reporte.seguridad, incidentes: Math.max(0, parseInt(e.target.value) || 0) } })} />
            </div>
            <div>
              <div className={styles.etiqueta}>
                <Label htmlFor="obs">Observaciones</Label>
                <AsistenteIA
                  tarea="seguridad"
                  contexto={{ charla5min: reporte.seguridad.charla5min, incidentes: reporte.seguridad.incidentes, frente: reporte.frente, fecha: reporte.fecha }}
                  onAplicar={(t) => actualizar({ seguridad: { ...reporte.seguridad, observaciones: t } })}
                />
              </div>
              <Textarea id="obs" className="min-h-24" value={reporte.seguridad.observaciones ?? ""} onChange={(e) => actualizar({ seguridad: { ...reporte.seguridad, observaciones: e.target.value } })} placeholder="Observaciones libres del día" />
            </div>
          </Tarjeta>

          {/* IPERC dinámico por tipo de trabajo */}
          <Tarjeta className="space-y-3">
            <div>
              <div className="text-sm font-semibold">Verificación de seguridad (IPERC)</div>
              <div className="text-xs text-muted-foreground mt-0.5">
                Selecciona los trabajos del día y registra el resultado de cada control.
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(ETIQUETA_TIPO_HSE) as TipoTrabajoHSE[]).map((t) => {
                const activo = (reporte.seguridad.tiposTrabajo ?? []).includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={activo}
                    onClick={() => toggleTipoTrabajo(t)}
                    className={`tap inline-flex items-center gap-1 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors ${activo ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:border-royal-signal/50 hover:bg-lavender-wash hover:text-royal-deep"}`}
                  >
                    {activo && <Check className="size-4" aria-hidden="true" />}{ETIQUETA_TIPO_HSE[t]}
                  </button>
                );
              })}
            </div>
            {(reporte.seguridad.checklists ?? []).length === 0 && (
              <p className="text-xs text-muted-foreground">Aún no se han seleccionado trabajos. Se enviará el reporte sin una lista de control IPERC.</p>
            )}
            {(reporte.seguridad.checklists ?? []).map((cl) => {
              const hallazgos = checklistConHallazgos(cl);
              return (
                <div key={cl.tipo} className={`rounded-xl border p-3 space-y-2 ${hallazgos.length ? "border-destructive/40 bg-destructive/5" : "border-border"}`}>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-sm font-semibold">{ETIQUETA_TIPO_HSE[cl.tipo]}</div>
                    {hallazgos.length > 0 && (
                      <span className="estado estado-conflicto" ><CircleAlert className="size-4" aria-hidden="true" />{hallazgos.length} {hallazgos.length === 1 ? "hallazgo" : "hallazgos"}</span>
                    )}
                  </div>
                  {cl.items.map((item) => (
                    <div key={item.id} className={styles.control}>
                      <span className={`text-sm ${item.respuesta === "no" ? "font-semibold text-destructive" : ""}`}>{item.texto}</span>
                      <div role="group" aria-label={item.texto}>
                        {([["ok", "Conforme", CircleCheck], ["no", "Hallazgo", CircleAlert], ["na", "No aplica", CircleMinus]] as const).map(([valor, etiqueta, Icono]) => (
                          <button key={valor} type="button" data-valor={valor}
                            aria-pressed={item.respuesta === valor}
                            onClick={() => setRespuestaIPERC(cl.tipo, item.id, item.respuesta === valor ? null : valor)}>
                            <Icono className="size-4 shrink-0" aria-hidden="true" />{etiqueta}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-muted-foreground">{resumenChecklist(cl)}</span>
                    {hallazgos.length > 0 && (
                      <AsistenteIA
                        compacto
                        tarea="hse"
                        contexto={{ hallazgos: hallazgos.map((i) => i.texto), frente: reporte.frente }}
                        onAplicar={(t) => actualizar({ seguridad: { ...reporte.seguridad, observaciones: t } })}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </Tarjeta>
        </div>
      )}

      {paso === 7 && (
        <div className="space-y-3">
          <Tarjeta>
            <FilaDato etiqueta="Avance del día (calculado)">{fmtPct(Math.max(0, avanceCalculado.dia), 3)}</FilaDato>
            <FilaDato etiqueta="Avance acumulado del frente (ponderado a la obra)">{fmtPct(avanceCalculado.obraAcum, 3)}</FilaDato>
            <FilaDato etiqueta="Paralizaciones">{fmtNum(horasParalHoy, 1)} h</FilaDato>
            <FilaDato etiqueta="Personal">{reporte.personal.length} persona(s) · {fmtNum(reporte.personal.reduce((s, p) => s + p.horas, 0), 1)} HH</FilaDato>
            <FilaDato etiqueta="Evidencias">{reporte.evidencias.length} foto(s)</FilaDato>
            <FilaDato etiqueta="Tiempo de edición">{fmtNum((reporte.telemetria?.segundosEdicion ?? 0) / 60, 1)} min</FilaDato>
          </Tarjeta>
          {advertencias.length > 0 && (
            <Tarjeta className="space-y-2">
              <h3 className="text-sm font-semibold">Datos por revisar ({advertencias.length})</h3>
              <ul className="divide-y divide-border">
                {advertencias.map((a) => <li key={a.texto} className="flex flex-wrap items-center justify-between gap-x-3 py-1 text-sm">
                  <span>{a.texto}</span>
                  <Button variant="link" className="tap" onClick={() => irAPaso(a.paso)} disabled={enviando}>{PASOS[a.paso]}<ArrowRight aria-hidden="true" /></Button>
                </li>)}
              </ul>
            </Tarjeta>
          )}

          {/* revisión IA pre-envío */}
          <Tarjeta className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-sm font-semibold flex items-center gap-2">
                <Sparkles className="size-4 text-primary" aria-hidden="true" />
                Revisión del reporte antes de enviar
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {revision.fuente && (
                  <span className="text-xs text-muted-foreground">{revision.fuente === "ia" ? "Revisión IA" : "Revisión local"}</span>
                )}
                <Button size="sm" variant="outline" className="tap" onClick={() => void revisarConIA()} disabled={revision.estado === "cargando"}>
                  <RotateCcw aria-hidden="true" />{revision.estado === "cargando" ? "Revisando…" : "Volver a revisar"}
                </Button>
              </div>
            </div>
            {revision.estado === "cargando" && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground py-2" role="status">
                <span className="h-3.5 w-3.5 rounded-full border-2 border-royal-signal/30 border-t-royal-signal animate-spin" aria-hidden="true" />
                Analizando la consistencia del reporte…
              </div>
            )}
            {revision.estado === "hecho" && revision.hallazgos.length === 0 && (
              <div className="flex items-center gap-2 rounded-xl border border-success/40 bg-success/10 px-3 py-2.5 text-sm font-medium">
                <CircleCheck aria-hidden="true" className="size-4 text-success" />Los metrados, el personal, el clima y las evidencias son consistentes.
              </div>
            )}
            {revision.estado === "hecho" && revision.hallazgos.length > 0 && (
              <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-2.5 space-y-1.5" role="alert">
                <div className="text-sm font-semibold">Observaciones del asistente ({revision.hallazgos.length})</div>
                <ul className="list-disc pl-5 space-y-1 text-sm text-foreground">
                  {revision.hallazgos.map((h, i) => <li key={i}>{h}</li>)}
                </ul>
              </div>
            )}
          </Tarjeta>

          {/* resumen ejecutivo */}
          <Tarjeta className="space-y-2">
            <div className={styles.etiqueta}>
              <Label htmlFor="resumen">Resumen ejecutivo del día (para gerencia)</Label>
              <AsistenteIA
                tarea="resumen-diario"
                contexto={{
                  frente: reporte.frente,
                  fecha: reporte.fecha,
                  avanceDia: fmtPct(Math.max(0, avanceCalculado.dia), 2),
                  avanceAcum: fmtPct(avanceCalculado.obraAcum, 2),
                  hh: fmtNum(reporte.personal.reduce((s, p) => s + p.horas, 0), 1),
                  clima: reporte.clima.condicion,
                  horasParal: fmtNum(horasParalHoy, 1),
                  evidencias: reporte.evidencias.length,
                  hallazgosHSE: (reporte.seguridad.checklists ?? []).reduce((s, c) => s + checklistConHallazgos(c).length, 0),
                }}
                onAplicar={(t) => actualizar({ resumenEjecutivo: t })}
              />
            </div>
            <Textarea id="resumen" className="min-h-20" value={reporte.resumenEjecutivo ?? ""} onChange={(e) => actualizar({ resumenEjecutivo: e.target.value })} placeholder="Resume en cuatro frases el avance, el clima, las horas de trabajo y los riesgos." />
          </Tarjeta>

          {!esSupervisor && <Tarjeta className="space-y-2">
            <div className="text-sm font-semibold">Firma digital del Jefe de Obra</div>
            {firmaUrl && firmaPropia ? (
              <div className="flex items-center gap-3 flex-wrap">
                <img src={firmaUrl} alt={`Firma de ${firmaPropia.porNombre}`} className="h-16 rounded-lg border border-border bg-white" />
                <div className="text-xs text-muted-foreground">
                  Firmado por <strong className="text-foreground">{firmaPropia.porNombre}</strong> el {fmtFecha(firmaPropia.en.slice(0, 10))}.
                  <div className="tnum text-[10px] mt-0.5">Verificación: {firmaPropia.hash.slice(0, 16)}…</div>
                </div>
                <Button size="sm" variant="outline" className="tap" onClick={() => { setFirmarYEnviar(false); setFirmaAbierta(true); }}>
                  <RotateCcw aria-hidden="true" />Volver a firmar
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Tu firma manuscrita y su código de verificación quedarán guardados en este dispositivo.</p>
            )}
          </Tarjeta>}

          <Tarjeta className="space-y-3">
            <Button
              size="lg"
              className="tap w-full text-base font-semibold"
              disabled={enviando}
              onClick={() => {
                if (esSupervisor) {
                  void moverRevision("entregar");
                  return;
                }
                if (!firmaPropia) {
                  setFirmarYEnviar(true);
                  setFirmaAbierta(true);
                  toast.info("Firma el reporte para enviarlo");
                  return;
                }
                void enviarReporte();
              }}
            >
              <Send aria-hidden="true" className="size-4" />
              {enviando ? "Guardando…" : esSupervisor ? "Entregar al Jefe de Obra" : firmaPropia ? (enLinea ? "Enviar a validación" : "Guardar envío en cola") : "Firmar y enviar"}
            </Button>
            {!enLinea && <AlertaTexto>Sin conexión. El envío quedará pendiente hasta que el dispositivo recupere la conexión.</AlertaTexto>}
            <p className="text-xs text-muted-foreground">
              {esSupervisor ? "El Jefe de Obra revisará y firmará el reporte para enviarlo al Líder del Proyecto." : `Hora límite de envío ${config.horaLimiteEnvio}. El Líder del Proyecto revisa el reporte antes de que el avance entre en la Curva S.`}
            </p>
          </Tarjeta>
          {enRevisionJefe && <Tarjeta className="space-y-3">
            <Label htmlFor="motivo-devolucion-jefe">Correcciones para el Supervisor</Label>
            <Textarea id="motivo-devolucion-jefe" placeholder="Indica qué información debe completar o corregir" value={notaDevolucion} onChange={(event) => setNotaDevolucion(event.target.value)} disabled={enviando} />
            <Button type="button" variant="outline" className="tap" disabled={enviando || !notaDevolucion.trim()} onClick={() => void moverRevision("devolver")}><Undo2 aria-hidden="true" />Devolver al Supervisor</Button>
          </Tarjeta>}
        </div>
      )}

      <div className="sticky bottom-[calc(3.85rem+env(safe-area-inset-bottom,0px))] z-20 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-background/95 px-1 py-2 backdrop-blur md:bottom-0">
        <Button variant="outline" className="tap max-sm:px-2" disabled={paso === 0 || enviando || procesandoFotos} onClick={() => irAPaso(paso - 1)}><ArrowLeft aria-hidden="true" />Anterior</Button>
        <Button variant="ghost" className="tap max-sm:px-2" aria-label="Guardar borrador" disabled={estadoGuardado === "guardando" || enviando || procesandoFotos} onClick={() => void guardarBorradorLocal().then((ok) => {
          if (ok && !sucio.current) toast.success("Borrador guardado en este dispositivo");
        })}><Save aria-hidden="true" /><span className="hidden sm:inline">Guardar borrador</span></Button>
        {paso < PASOS.length - 1 && <Button className="tap max-sm:px-2" disabled={enviando || procesandoFotos} onClick={() => irAPaso(paso + 1)}>Siguiente<ArrowRight aria-hidden="true" /></Button>}
      </div>

      {/* firma digital (diálogo) */}
      <FirmaCanvas
        abierto={firmaAbierta}
        onCerrar={() => setFirmaAbierta(false)}
        titulo="Firma del reporte diario"
        subtitulo="Tu firma y su código de verificación se guardan en este dispositivo."
        onFirmar={(dataUrl) => firmarYAplicar(dataUrl)}
      />
    </div>
  );
}

/* ---------- Paso 1: paralizaciones ---------- */

function ParalizacionesPaso({ reporte, actualizar, motivos }: { reporte: ReporteDiario; actualizar: (c: Partial<ReporteDiario>) => void; motivos: string[] }) {
  const confirmar = useConfirmar();
  const [nueva, setNueva] = useState<Paralizacion>({ inicio: "15:00", fin: "18:00", motivo: motivos[0] ?? "otros", nota: "", horas: 3 });
  const horas = nueva.inicio && nueva.fin ? horasDe(nueva.inicio, nueva.fin) : 0;
  const superpuesto = reporte.paralizaciones.some((p) => p.inicio < nueva.fin && p.fin > nueva.inicio);
  const error = horas <= 0 ? "La hora final debe ser posterior al inicio." : superpuesto ? "El intervalo se superpone a una paralización registrada." : "";
  const agregar = () => {
    if (error) return;
    actualizar({ paralizaciones: [...reporte.paralizaciones, { ...nueva, horas }].sort((a, b) => a.inicio.localeCompare(b.inicio)) });
    setNueva({ ...nueva, inicio: nueva.fin, fin: "", nota: "" });
    toast.success("Paralización registrada");
  };
  return (
    <div className="space-y-3">
      {reporte.paralizaciones.length === 0 && <Vacio>Sin paralizaciones registradas. Agrega intervalos con hora de inicio, fin y motivo.</Vacio>}
      {reporte.paralizaciones.map((p, i) => (
        <Tarjeta key={i}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-sm">
              <span className="font-semibold tnum">{p.inicio} — {p.fin}</span> ({fmtNum(p.horas, 1)} h) · {etiquetaMotivo(p.motivo)}
              {p.nota && <div className="text-xs text-muted-foreground">{p.nota}</div>}
            </div>
            <Button
              variant="outline" size="sm" className="tap"
              onClick={async () => {
                if (await confirmar({ titulo: "Quitar paralización", mensaje: `Se retirará el intervalo de ${p.inicio} a ${p.fin} del reporte.`, accion: "Quitar", destructiva: true })) {
                  actualizar({ paralizaciones: reporte.paralizaciones.filter((_, j) => j !== i) });
                }
              }}
            >
              <Trash2 aria-hidden="true" />Quitar
            </Button>
          </div>
        </Tarjeta>
      ))}
      <Tarjeta className="space-y-3">
        <div className="font-semibold text-sm">Agregar paralización</div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-[1fr_1fr_2fr_1fr]">
          <div>
            <Label htmlFor="p-ini">Inicio</Label>
            <Input id="p-ini" type="time" className="tap tnum" value={nueva.inicio} onChange={(e) => setNueva({ ...nueva, inicio: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="p-fin">Fin</Label>
            <Input id="p-fin" type="time" className="tap tnum" value={nueva.fin} onChange={(e) => setNueva({ ...nueva, fin: e.target.value })} />
          </div>
          <div className="max-lg:col-span-2">
            <Label htmlFor="p-mot">Motivo</Label>
            <Select value={nueva.motivo} onValueChange={(v) => setNueva({ ...nueva, motivo: v })}>
              <SelectTrigger id="p-mot" className="tap"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(motivos.length ? motivos : ["otros"]).map((m) => <SelectItem key={m} value={m}>{etiquetaMotivo(m)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end max-lg:col-span-2">
            <div className="flex min-h-11 items-center gap-2 text-sm tnum"><Clock3 className="size-4" aria-hidden="true" />Duración <strong>{horas > 0 ? fmtNum(horas, 1) + " h" : "—"}</strong></div>
          </div>
        </div>
        <div>
          <div className={styles.etiqueta}>
            <Label htmlFor="p-nota">Nota</Label>
            <AsistenteIA
              compacto
              tarea="paralizacion"
              contexto={{ inicio: nueva.inicio, fin: nueva.fin, horas: horasDe(nueva.inicio, nueva.fin), motivo: etiquetaMotivo(nueva.motivo), frente: reporte.frente }}
              onAplicar={(t) => setNueva({ ...nueva, nota: t })}
            />
          </div>
          <Textarea id="p-nota" className="min-h-20" value={nueva.nota ?? ""} onChange={(e) => setNueva({ ...nueva, nota: e.target.value })} placeholder="Detalle del evento" />
        </div>
        {error && nueva.inicio && nueva.fin && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button disabled={Boolean(error)} onClick={agregar}><Plus aria-hidden="true" />Agregar intervalo</Button>
      </Tarjeta>
      <AlertaTexto>El registro de horarios y motivos permite revisar el impacto de la paralización en el plazo y los costos.</AlertaTexto>
    </div>
  );
}

/* ---------- Paso 3: personal ---------- */

function PersonalPaso({ reporte, actualizar, tareo, personal, cuadrilla }: { reporte: ReporteDiario; actualizar: (c: Partial<ReporteDiario>) => void; tareo?: Tareo; personal: Trabajador[]; cuadrilla?: Cuadrilla }) {
  const estaIncluido = (pid: string) => reporte.personal.some((p) => p.personalId === pid);

  return (
    <div className="space-y-3">
      <div className="text-sm text-muted-foreground">
        {cuadrilla ? cuadrilla.nombre : "Cuadrilla"} {tareo ? `· precargado desde el tareo del día (${tareo.estado})` : "· sin tareo del día"}
      </div>
      {(tareo?.registros ?? []).filter((r) => r.estado === "presente" || r.estado === "reasignado").map((reg) => {
        const p = personal.find((x) => x.id === reg.personalId);
        const incluido = estaIncluido(reg.personalId);
        const horas = reporte.personal.find((x) => x.personalId === reg.personalId)?.horas ?? reg.horasNormales + reg.horasExtra;
        return (
          <Tarjeta key={reg.personalId}>
            <div className="flex items-center gap-3 flex-wrap">
              <Checkbox
                checked={incluido}
                onCheckedChange={(v) => {
                  if (v) actualizar({ personal: [...reporte.personal, { personalId: reg.personalId, horas, rolEnObra: p?.categoria ?? "" }] });
                  else actualizar({ personal: reporte.personal.filter((x) => x.personalId !== reg.personalId) });
                }}
                id={`per-${reg.personalId}`}
              />
              <label htmlFor={`per-${reg.personalId}`} className="min-w-0 flex-1 basis-32">
                <div className="font-semibold text-sm">{p?.nombre ?? reg.personalId}</div>
                <div className="text-xs text-muted-foreground">{p?.categoria} · tareo: {reg.horasNormales}+{reg.horasExtra} h{reg.estado === "reasignado" ? " · reasignado" : ""}</div>
              </label>
              {incluido && (
                <div className="campo-form w-24">
                  <Label htmlFor={`h-${reg.personalId}`}>Horas</Label>
                  <CantidadCampo id={`h-${reg.personalId}`} etiqueta={`Horas de ${p?.nombre ?? reg.personalId}`} valor={horas} maximo={24}
                    onChange={(v) => actualizar({ personal: reporte.personal.map((x) => (x.personalId === reg.personalId ? { ...x, horas: v } : x)) })} />
                </div>
              )}
            </div>
          </Tarjeta>
        );
      })}
      {(!tareo || tareo.registros.length === 0) && <Vacio>Aún no hay un tareo para esta fecha y cuadrilla. Puedes continuar sin personal precargado.</Vacio>}
      <FilaDato etiqueta="Total HH del reporte">{fmtNum(reporte.personal.reduce((s, p) => s + p.horas, 0), 1)}</FilaDato>
    </div>
  );
}

/* ---------- Paso 4: recursos ---------- */

function RecursosPaso({ reporte, actualizar }: { reporte: ReporteDiario; actualizar: (c: Partial<ReporteDiario>) => void }) {
  const [recursos, setRecursos] = useState<Recurso[]>([]);
  const [busqueda, setBusqueda] = useState("");
  useEffect(() => {
    repo.getRecursos(reporte.expedienteId).then(setRecursos);
  }, [reporte.expedienteId]);

  const filtrados = recursos.filter((r) => r.nombre.toLowerCase().includes(busqueda.toLowerCase()));
  const valor = (tipo: string, id: string) => (tipo === "material" ? reporte.recursos.materiales.find((x) => x.recursoId === id)?.cantidad : reporte.recursos.equipos.find((x) => x.recursoId === id)?.horas) ?? 0;
  const asignar = (tipo: string, id: string, v: number) => {
    if (tipo === "material") {
      const otros = reporte.recursos.materiales.filter((x) => x.recursoId !== id);
      actualizar({ recursos: { ...reporte.recursos, materiales: v > 0 ? [...otros, { recursoId: id, cantidad: v }] : otros } });
    } else {
      const otros = reporte.recursos.equipos.filter((x) => x.recursoId !== id);
      actualizar({ recursos: { ...reporte.recursos, equipos: v > 0 ? [...otros, { recursoId: id, horas: v }] : otros } });
    }
  };

  return (
    <div className="space-y-3">
      <div className="campo-form">
        <Label htmlFor="buscar-recurso">Buscar material o equipo</Label>
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" id="buscar-recurso" className="tap pl-9" placeholder="Nombre del recurso" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        </div>
      </div>
      {!!busqueda && filtrados.length === 0 && <Vacio>No hay coincidencias. Prueba con otro nombre.</Vacio>}
      <div className="max-h-[28rem] overflow-y-auto space-y-2 pr-1">
        {filtrados.map((r) => {
          const v = valor(r.tipo, r.id);
          return (
            <Tarjeta key={r.id}>
              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-sm">{r.nombre}</div>
                  <div className="text-xs text-muted-foreground">{r.tipo === "material" ? "Material" : "Equipo"} · {r.unidad}</div>
                </div>
                <div className="campo-form w-24">
                  <Label htmlFor={`r-${r.id}`}>{r.tipo === "material" ? "Cantidad" : "Horas"}</Label>
                  <CantidadCampo id={`r-${r.id}`} etiqueta={`${r.tipo === "material" ? "Cantidad de" : "Horas de"} ${r.nombre}`}
                    valor={v} onChange={(n) => asignar(r.tipo, r.id, n)} />
                </div>
              </div>
            </Tarjeta>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Paso 5: evidencias ---------- */

async function comprimirImagen(file: File): Promise<Blob> {
  /* Si el navegador no soporta createImageBitmap o no decodifica el formato
     (algunos WebViews/Chromium sin códecs), se guarda el archivo original:
     la evidencia nunca se pierde por falta de compresión. */
  try {
    const bitmap = await createImageBitmap(file);
    const escala = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * escala);
    const h = Math.round(bitmap.height * escala);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0, w, h);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob vacío"))), "image/jpeg", 0.7)
    );
  } catch {
    return file;
  }
}

function EvidenciasPaso({ reporte, actualizar, tareas, procesando, setProcesando }: {
  reporte: ReporteDiario;
  actualizar: (c: (previo: ReporteDiario) => Partial<ReporteDiario>) => void;
  tareas: Partida[];
  procesando: boolean;
  setProcesando: (estado: boolean) => void;
}) {
  const confirmar = useConfirmar();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [partidaSel, setPartidaSel] = useState(tareas[0]?.id ?? "");
  const [cargando, setCargando] = useState(true);
  const ocupada = useRef(false);
  const camaraRef = useRef<HTMLInputElement>(null);
  const archivosRef = useRef<HTMLInputElement>(null);
  const archivosEvidencia = JSON.stringify(reporte.evidencias.map((ev) => ev.archivoId));

  useEffect(() => {
    let cancelado = false;
    const mapa: Record<string, string> = {};
    setCargando(true);
    void (async () => {
      for (const id of JSON.parse(archivosEvidencia) as string[]) {
        const blob = await repo.getBlob(id).catch(() => undefined);
        if (cancelado) return;
        if (blob) mapa[id] = URL.createObjectURL(blob);
      }
      setUrls(mapa);
      setCargando(false);
    })();
    return () => {
      cancelado = true;
      Object.values(mapa).forEach(URL.revokeObjectURL);
    };
  }, [archivosEvidencia]);

  const capturar = async (files: FileList | null) => {
    if (!files?.length || ocupada.current) return;
    const imagenes = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (!imagenes.length) {
      toast.error("Elige un archivo de imagen");
      return;
    }
    ocupada.current = true;
    setProcesando(true);
    const nuevas: Evidencia[] = [];
    try {
      const ubicacion = await gps();
      for (const f of imagenes) {
        const blob = await comprimirImagen(f);
        const archivoId = uuid();
        await repo.guardarBlob(archivoId, blob);
        nuevas.push({
          id: uuid(),
          partidaId: partidaSel || tareas[0]?.id || "",
          archivoId,
          tomadaEn: new Date().toISOString(),
          gps: ubicacion,
          pie: "",
        });
      }
    } catch {
      toast.error("Algunas fotos no se pudieron guardar. Las fotos completas se conservarán.");
    } finally {
      if (nuevas.length) actualizar((previo) => ({ evidencias: [...previo.evidencias, ...nuevas] }));
      if (camaraRef.current) camaraRef.current.value = "";
      if (archivosRef.current) archivosRef.current.value = "";
      ocupada.current = false;
      setProcesando(false);
    }
  };

  const editarPie = (id: string, pie: string) => actualizar((previo) => ({ evidencias: previo.evidencias.map((ev) => ev.id === id ? { ...ev, pie } : ev) }));

  return (
    <div className="space-y-4">
      <Tarjeta className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="ev-partida">Asociar a partida</Label>
          <Select value={partidaSel} onValueChange={setPartidaSel} disabled={procesando || !tareas.length}>
            <SelectTrigger id="ev-partida" className="tap w-full"><SelectValue placeholder="Sin partida asignada" /></SelectTrigger>
            <SelectContent>
              {tareas.map((t) => <SelectItem key={t.id} value={t.id}>{t.codigo}. {t.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Button disabled={procesando} className="tap flex-1" onClick={() => camaraRef.current?.click()}><Camera aria-hidden="true" />Tomar foto</Button>
          <Button disabled={procesando} className="tap flex-1" variant="outline" onClick={() => archivosRef.current?.click()}><FileImage aria-hidden="true" />Elegir fotos</Button>
          <input ref={camaraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void capturar(e.target.files)} />
          <input ref={archivosRef} type="file" accept="image/*" multiple hidden onChange={(e) => void capturar(e.target.files)} />
        </div>
      </Tarjeta>

      <p className="text-sm text-muted-foreground">Las fotos se guardarán en Supabase al sincronizar el reporte. Usa imágenes autorizadas.</p>
      <div role="status" className="text-sm text-muted-foreground tnum">{procesando ? "Guardando fotos en este dispositivo…" : `${reporte.evidencias.length} ${reporte.evidencias.length === 1 ? "foto adjunta" : "fotos adjuntas"}`}</div>
      {reporte.evidencias.length === 0 ? (
        <Vacio>Sin evidencias. Se compartirán la partida, la fecha y la descripción. La foto y su ubicación quedarán en este equipo.</Vacio>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {reporte.evidencias.map((ev) => {
            const t = tareas.find((x) => x.id === ev.partidaId);
            return (
              <Tarjeta key={ev.id} className="min-w-0 space-y-2 p-3">
                {urls[ev.archivoId] ? (
                  <a href={urls[ev.archivoId]} target="_blank" rel="noreferrer" className="block rounded-lg" aria-label="Abrir evidencia a tamaño completo">
                    <img src={urls[ev.archivoId]} alt={ev.pie || `Evidencia de ${t?.nombre ?? "partida"}`} className="aspect-[4/3] w-full rounded-lg object-cover" />
                  </a>
                ) : (
                  <div className="flex aspect-[4/3] w-full items-center justify-center rounded-lg bg-secondary px-3 text-center text-xs text-muted-foreground">{cargando ? "Cargando vista previa…" : "Archivo no disponible en este dispositivo"}</div>
                )}
                <div className="text-[11px] text-muted-foreground tnum">{fmtFecha(ev.tomadaEn.slice(0, 10))} {ev.tomadaEn.slice(11, 16)}</div>
                <div className={styles.etiqueta}>
                  <Label htmlFor={`pie-${ev.id}`}>Pie de foto</Label>
                  <AsistenteIA
                    compacto
                    tarea="pie-foto"
                    contexto={{ partida: t?.nombre, codigo: t?.codigo, frente: reporte.frente, fecha: reporte.fecha }}
                    onAplicar={(texto) => editarPie(ev.id, texto)}
                    className="shrink-0"
                  />
                </div>
                <Textarea id={`pie-${ev.id}`} placeholder="Describe el avance que se ve en la foto" value={ev.pie ?? ""}
                  onChange={(e) => editarPie(ev.id, e.target.value)} />
                <div className="campo-form">
                  <Label htmlFor={`foto-partida-${ev.id}`}>Partida vinculada</Label>
                  <Select value={t?.id ?? ""} disabled={!tareas.length || procesando} onValueChange={(partidaId) => actualizar((previo) => ({
                    evidencias: previo.evidencias.map((foto) => foto.id === ev.id ? { ...foto, partidaId } : foto),
                  }))}>
                    <SelectTrigger id={`foto-partida-${ev.id}`}><SelectValue placeholder="Sin partida vinculada" /></SelectTrigger>
                    <SelectContent>{tareas.map((tarea) => <SelectItem key={tarea.id} value={tarea.id}>{tarea.codigo} · {tarea.nombre}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <Button
                  variant="ghost" size="sm" className="tap text-destructive"
                  onClick={async () => {
                    if (await confirmar({ titulo: "Quitar evidencia", mensaje: "Se retirará esta foto del reporte.", accion: "Quitar", destructiva: true })) {
                      actualizar((previo) => ({ evidencias: previo.evidencias.filter((x) => x.id !== ev.id) }));
                    }
                  }}
                >
                  <Trash2 aria-hidden="true" />Quitar del reporte
                </Button>
              </Tarjeta>
            );
          })}
        </div>
      )}
    </div>
  );
}

async function gps(): Promise<{ lat: number | null; lng: number | null }> {
  if (!navigator.geolocation) return { lat: null, lng: null };
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve({ lat: null, lng: null }), 3000);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(t);
        resolve({ lat: Math.round(pos.coords.latitude * 1e4) / 1e4, lng: Math.round(pos.coords.longitude * 1e4) / 1e4 });
      },
      () => {
        clearTimeout(t);
        resolve({ lat: null, lng: null });
      },
      { timeout: 2500 }
    );
  });
}

/* ---------- utilidades ---------- */

function horasDe(inicio: string, fin: string): number {
  const h = hhmmAHoras(fin) - hhmmAHoras(inicio);
  return Math.round(h * 10) / 10;
}

function etiquetaMotivo(m: string): string {
  return ({
    tormenta_electrica: "Tormenta eléctrica",
    lluvia: "Lluvia",
    coordinacion_cliente: "Coordinación con el cliente",
    falta_permiso: "Falta de permiso",
    otros: "Otros",
  } as Record<string, string>)[m] ?? m;
}

function fmtHora(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
