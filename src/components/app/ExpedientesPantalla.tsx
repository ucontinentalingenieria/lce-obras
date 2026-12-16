"use client";

import CatalogoObra from "./CatalogoObra";
import { esCampo } from "@/lib/pwa/entorno";

/*
 * E/H — Expedientes (§D–F del prompt adicional).
 * Lista por rol, asistente de 5 pasos del Líder, asignación/reasignación de
 * Jefe de Obra, detalle de la obra con lista de preparación y solicitudes de cambio.
 * Máquina de estados: BORRADOR → LISTO_PARA_ASIGNAR → ASIGNADO → EN_EJECUCION
 * ⇄ PARALIZADO → POR_CIERRE → CERRADO.
 */
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, CalendarDays, ChartNoAxesCombined, Check, ChevronLeft, ChevronRight, ClipboardCheck, MapPin, Plus, Search, Sparkles, Target, Trash2, Users, X, Save, FileUp, Send, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { useConfirmar } from "./Confirmacion";
import * as repo from "@/lib/pwa/repository";
import { estadoCuadrillas, nombreFrente, prepararCuadrillasDemo } from "@/lib/pwa/cuadrillasDemo";
import { puedeEscribir, puedeVerExpediente, puedeEditarPlan, puedeVerReporte, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { construirCurvaS, lecturaCurvaAlCorte, estadoDelCronograma } from "@/lib/pwa/domain/curvaS";
import { calcularPesosDesdePrecios, pesosValidos } from "@/lib/pwa/domain/avance";
import { totalSinIGV } from "@/lib/pwa/domain/costos";
import { metradoAnteriorDe, revisarMetrado } from "@/lib/pwa/domain/lineaBase";
import { fmtFecha, fmtPct, fmtNum, fmtUSD, uuid, sumarDias } from "@/lib/pwa/format";
import { AlertaTexto, BarraAvance, CabeceraPantalla, Cifra, CurvaSGrafico, EstadoChip, FilaDato, Tarjeta, Vacio } from "./bits";
import styles from "./ExpedientesPantalla.module.css";
import AsistenteIA from "./AsistenteIA";
import ChatExpediente from "./ChatExpediente";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type {
  Componente, DetalleObra, Expediente, ExpedienteEstado, GrupoPartida, LineaBase,
  Partida, ReporteDiario, SolicitudCambio, Usuario,
} from "@/lib/pwa/types";
import { ETIQUETA_ROL } from "@/lib/pwa/types";

/* =================== lista =================== */

export default function ExpedientesPantalla({ expedienteId, pestaña }: { expedienteId?: string; pestaña?: string }) {
  const { sesion, expedientes, hoy, version, bump } = useApp();
  const [datos, setDatos] = useState<{ lineas: LineaBase[]; reportes: ReporteDiario[] }>();
  const [error, setError] = useState(false);
  const [nuevo, setNuevo] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [estado, setEstado] = useState("todos");

  useEffect(() => {
    if (expedienteId) return;
    let activo = true;
    Promise.all([repo.getLineasBase(), repo.getReportes()]).then(([lineas, reportes]) => {
      if (!activo) return;
      setDatos({ lineas, reportes });
      setError(false);
    }).catch(() => { if (activo) setError(true); });
    return () => { activo = false; };
  }, [expedienteId, version]);

  if (expedienteId) return <ExpedienteDetalle expedienteId={expedienteId} pestaña={pestaña} />;
  const puedeCrear = sesion.rol === "lider_proyecto";
  if (nuevo && puedeCrear) {
    return <AsistenteExpediente onListo={(id) => {
      setNuevo(false);
      bump();
      window.location.hash = `#/expediente/${id}/asignacion`;
    }} onCancelar={() => setNuevo(false)} />;
  }

  const consulta = normalizar(busqueda.trim()).split(/\s+/);
  const visibles = expedientes.filter((e) => {
    if (estado !== "todos" && e.estado !== estado) return false;
    const ficha = normalizar([e.codigo, e.nombre, e.adjudicacion.oc, e.adjudicacion.cliente, e.adjudicacion.ubicacion].join(" "));
    return consulta.every((palabra) => ficha.includes(palabra));
  });

  return (
    <div className="space-y-5">
      <CabeceraPantalla titulo={sesion.rol === "jefe_obra" ? "Mis obras asignadas" : "Expedientes"}
        detalle={`Avance validado al ${fmtFecha(hoy)} · ${expedientes.length} ${expedientes.length === 1 ? "obra" : "obras"}`}
        accion={puedeCrear && <Button onClick={() => setNuevo(true)}><Plus aria-hidden="true" /> Nuevo expediente</Button>} />
      <Tarjeta className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-64 space-y-1.5">
          <Label htmlFor="buscar-obra">Buscar obra</Label>
          <div className="relative">
            <Search size={16} aria-hidden="true" className="absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" className="pl-9" id="buscar-obra" placeholder="Código, nombre, OC, cliente o ubicación" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
          </div>
        </div>
        <div className="w-full space-y-1.5 sm:w-52">
          <Label htmlFor="estado-obra">Estado</Label>
          <Select value={estado} onValueChange={setEstado}>
            <SelectTrigger id="estado-obra" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos los estados</SelectItem>
              {[...new Set(expedientes.map((exp) => exp.estado))].map((clave) => (
                <SelectItem key={clave} value={clave}>{ESTADOS[clave].texto}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <span className="pb-2 text-sm text-muted-foreground tnum" role="status">{visibles.length} de {expedientes.length}</span>
      </Tarjeta>
      {error ? <Vacio>No se pudo cargar el avance. <Button variant="outline" onClick={bump}>Reintentar</Button></Vacio>
        : !datos ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Cargando expedientes…</p>
        : !expedientes.length ? <Vacio>No tienes expedientes asignados.</Vacio>
        : !visibles.length ? <Vacio>Sin coincidencias. <Button variant="link" onClick={() => { setBusqueda(""); setEstado("todos"); }}>Limpiar filtros</Button></Vacio>
        : <div className={styles.lista}>{visibles.map((e) => {
          const versiones = datos.lineas.filter((l) => l.expedienteId === e.id);
          const lb = versiones.filter((l) => l.vigente).sort((a, b) => b.version - a.version)[0];
          const reportes = datos.reportes.filter((r) => r.expedienteId === e.id && puedeVerReporte(sesion, r));
          const curva = lb && construirCurvaS(lb, reportes, { fechaCorte: hoy, versiones });
          const lectura = curva && lecturaCurvaAlCorte(curva, hoy);
          const ruta = `#/expediente/${e.id}`;
          const porAsignar = e.estado === "LISTO_PARA_ASIGNAR" && puedeCrear;
          return (
            <Tarjeta key={e.id} className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-primary tnum">{e.codigo}</span>
                <EstadoExpedienteChip estado={e.estado} />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold leading-snug"><a className="hover:underline" href={ruta}>{e.nombre}</a></h2>
                <p className="text-sm text-muted-foreground">{e.adjudicacion.cliente} · {e.adjudicacion.oc}</p>
                <p className="flex items-start gap-1 text-xs text-muted-foreground"><MapPin size={14} className="shrink-0" aria-hidden="true" />{e.adjudicacion.ubicacion || "Ubicación pendiente"}</p>
              </div>
              <div className="mt-auto space-y-2 text-sm">
                {lectura?.real != null ? <>
                  <div className="flex justify-between gap-2"><span>Avance validado</span><strong className="tnum">{fmtPct(lectura.real, 2)}</strong></div>
                  <BarraAvance frac={lectura.real} />
                  <div className="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground tnum">
                    <span>Programado {fmtPct(lectura.plan, 2)}</span>
                    <span className={lectura.idc !== null && lectura.idc < 0.98 ? "text-destructive" : undefined}>{estadoDelCronograma(lectura.idc)} · IDC {fmtNum(lectura.idc)}</span>
                  </div>
                </> : <p className="text-sm text-muted-foreground">{!lb ? "Sin línea base" : porAsignar ? "Pendiente de asignar equipo" : "Sin reportes validados al corte"}</p>}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                <Button asChild size="sm" variant="outline"><a href={ruta}>Ver expediente <ArrowUpRight aria-hidden="true" /></a></Button>
                {porAsignar ? <Button asChild size="sm"><a href={ruta + "/asignacion"}><Users aria-hidden="true" />Asignar equipo</a></Button>
                  : lb && e.estado !== "BORRADOR" && <Button asChild size="sm" variant="ghost"><a href={`#/curva-s/${e.id}`}><ChartNoAxesCombined aria-hidden="true" />Curva S</a></Button>}
              </div>
            </Tarjeta>
          );
        })}</div>}
    </div>
  );
}

const normalizar = (valor: string) => valor.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const ESTADOS: Record<ExpedienteEstado, { simbolo: string; texto: string; clase: string }> = {
    BORRADOR: { simbolo: "○", texto: "Borrador", clase: "estado-borrador" },
    LISTO_PARA_ASIGNAR: { simbolo: "◐", texto: "Listo para asignar", clase: "estado-enviado" },
    ASIGNADO: { simbolo: "●", texto: "Asignado", clase: "estado-sincronizado" },
    EN_EJECUCION: { simbolo: "●", texto: "En ejecución", clase: "estado-validado" },
    PARALIZADO: { simbolo: "!", texto: "Paralizado", clase: "estado-conflicto" },
    POR_CIERRE: { simbolo: "◐", texto: "Por cierre", clase: "estado-enviado" },
    CERRADO: { simbolo: "●", texto: "Cerrado", clase: "estado-validado" },
  };
export function EstadoExpedienteChip({ estado }: { estado: ExpedienteEstado }) {
  const m = ESTADOS[estado] ?? ESTADOS.BORRADOR;
  return <span className={`estado ${m.clase}`} role="status"><span aria-hidden="true">{m.simbolo}</span> {m.texto}</span>;
}

/* =================== asistente de expediente (§E) =================== */

interface PlanPartida { id: string; grupoId: string; codigo: string; descripcion: string; unidad: string; metrado: number; precioUnit: number; }

/** La edición conserva la coma decimal durante la entrada en móvil. */
function Cantidad({ id, valor, cambiar }: { id: string; valor: number; cambiar: (n: number) => void }) {
  const [texto, setTexto] = useState<string>();
  return <Input id={id} inputMode="decimal" className="tnum" placeholder="0"
    value={texto ?? valor} onBlur={() => setTexto(undefined)}
    onChange={(e) => {
      const cadena = e.target.value;
      if (!/^\d*([.,]\d*)?$/.test(cadena)) return;
      const n = Number(cadena.replace(",", "."));
      setTexto(cadena);
      if (Number.isFinite(n)) cambiar(n);
    }} />;
}

function AsistenteExpediente({ onListo, onCancelar }: { onListo: (id: string) => void; onCancelar: () => void }) {
  const { sesion, hoy } = useApp();
  const confirmar = useConfirmar();
  const [guardando, setGuardando] = useState(false);
  const [paso, setPaso] = useState(0);
  const PASOS = ["Datos de adjudicación", "Plan económico", "Programación", "Pesos", "Revisión y creación"];
  const [adjudicacion, setAdjudicacion] = useState({
    cliente: esCampo() ? "" : "Cliente Minero (demo)", proceso: "", oc: "", fechaAdjudicacion: hoy,
    fechaInicioPrevista: sumarDias(hoy, 10), plazoDias: 20, garantiaMeses: 6, ubicacion: "",
  });
  const [nombre, setNombre] = useState("");
  const [grupos, setGrupos] = useState<{ id: string; codigo: string; nombre: string; frente: "civil" | "electromecanico" }[]>([
    { id: uuid(), codigo: "1", nombre: "Obras preliminares y civiles", frente: "civil" as const },
    { id: uuid(), codigo: "2", nombre: "Electromecánico", frente: "electromecanico" as const },
  ]);
  const [partidas, setPartidas] = useState<PlanPartida[]>([
    { id: uuid(), grupoId: "1", codigo: "1.1", descripcion: "", unidad: "glb", metrado: 1, precioUnit: 0 },
  ]);
  const [programado, setProgramado] = useState<{ dia: number; programadoDia: number }[]>([]);
  const [importar, setImportar] = useState("");

  const cd = useMemo(() => r2(partidas.reduce((s, p) => s + p.metrado * p.precioUnit, 0)), [partidas]);
  const gg = r2(cd * 0.15);
  const ut = r2(cd * 0.10);
  const total = r2(cd + gg + ut);

  const pesosGrupo = useMemo(() => {
    const pesos: Record<string, number> = {};
    for (const grupo of grupos) {
      const propias = partidas.filter((p) => p.grupoId === grupo.codigo);
      Object.assign(pesos, calcularPesosDesdePrecios(propias.map((p) => ({ id: p.id, precio: p.metrado * p.precioUnit }))));
    }
    return pesos;
  }, [partidas, grupos]);
  const cdPorGrupo = useMemo(() => {
    const m: Record<string, number> = Object.create(null);
    for (const p of partidas) m[p.grupoId] = r2((m[p.grupoId] ?? 0) + p.metrado * p.precioUnit);
    return m;
  }, [partidas]);
  const pesoGrupo = useMemo(
    () => calcularPesosDesdePrecios(Object.entries(cdPorGrupo).map(([id, v]) => ({ id, precio: v }))),
    [cdPorGrupo]
  );

  const generarProgramado = async () => {
    if (programado.length && !await confirmar({ titulo: "Redistribuir el avance", mensaje: "Se reemplazarán los porcentajes que ingresaste.", accion: "Redistribuir" })) return;
    const n = adjudicacion.plazoDias;
    // Ajusta las diferencias de redondeo entre días y termina en 100 %.
    setProgramado(Array.from({ length: n }, (_, i) => ({ dia: i + 1, programadoDia: r4(r4((i + 1) / n) - r4(i / n)) })));
  };

  const importarJSON = async () => {
    try {
      const datos = JSON.parse(importar) as { codigo?: string; descripcion?: string; unidad?: string; metrado?: number; precioUnit?: number; grupo?: string }[];
      const nuevas: PlanPartida[] = datos.map((d) => ({
        id: uuid(),
        grupoId: String(d.grupo ?? "1"),
        codigo: String(d.codigo ?? ""),
        descripcion: String(d.descripcion ?? ""),
        unidad: String(d.unidad ?? "glb"),
        metrado: Number(d.metrado ?? 1),
        precioUnit: Number(d.precioUnit ?? 0),
      }));
      const codigos = new Set(nuevas.map((n) => n.codigo));
      if (codigos.size !== nuevas.length) {
        toast.error("Hay códigos de partida duplicados en el archivo");
        return;
      }
      if (!nuevas.length || nuevas.some((p) => !Number.isFinite(p.metrado) || !Number.isFinite(p.precioUnit) || !grupos.some((g) => g.codigo === p.grupoId))) {
        toast.error("Verifica los grupos, metrados y precios de las partidas.");
        return;
      }
      if (partidas.length && !await confirmar({ titulo: "Importar partidas", mensaje: "Esta lista reemplazará las partidas del plan.", accion: "Reemplazar" })) return;
      setPartidas(nuevas);
      toast.success(`${nuevas.length} partida(s) importada(s)`);
    } catch {
      toast.error("No se pudo leer la lista. Revisa el formato de las partidas.");
    }
  };

  const validar = (indice: number) => {
    if (indice === 0) {
      if (![nombre, adjudicacion.cliente, adjudicacion.proceso, adjudicacion.oc].every((s) => s.trim())) return "Indica la obra, el cliente, el proceso y la orden de compra.";
      if (!adjudicacion.fechaAdjudicacion || !adjudicacion.fechaInicioPrevista || adjudicacion.fechaInicioPrevista < adjudicacion.fechaAdjudicacion) return "Indica ambas fechas. El inicio debe ser igual o posterior a la adjudicación.";
      if (!Number.isInteger(adjudicacion.plazoDias) || adjudicacion.plazoDias < 1 || adjudicacion.plazoDias > 36525 || !Number.isInteger(adjudicacion.garantiaMeses) || adjudicacion.garantiaMeses < 0) return "Ingresa un plazo de 1 a 36 525 días y una garantía de cero meses o más.";
    }
    if (indice === 1) {
      if (!grupos.length || grupos.some((g) => !g.nombre.trim())) return "Da un nombre a cada grupo del plan.";
      if (!partidas.length || cd <= 0 || !Number.isFinite(cd)) return "Ingresa al menos una partida con un precio válido.";
      if (partidas.some((p) => !p.codigo.trim() || !p.descripcion.trim() || !p.unidad.trim() || p.metrado <= 0 || p.precioUnit < 0)) return "Completa el código, la descripción, la unidad y el metrado de cada partida.";
      if (new Set(partidas.map((p) => p.codigo.trim().toLowerCase())).size !== partidas.length) return "Revisa los códigos duplicados de las partidas.";
      if (partidas.some((p) => !grupos.some((g) => g.codigo === p.grupoId))) return "Asocia cada partida a un grupo del plan.";
      const vacio = grupos.find((g) => !(cdPorGrupo[g.codigo] > 0));
      if (vacio) return `Agrega una partida con precio al grupo ${vacio.codigo} o retíralo del plan.`;
    }
    if (indice === 2) {
      if (!programado.length || programado.length !== adjudicacion.plazoDias) return "Distribuye la programación para el plazo previsto.";
      if (!pesosValidos(programado.map((p) => p.programadoDia), 0.000001)) return "La suma de los porcentajes diarios debe ser 100 %.";
    }
    if (indice === 3 && !pesosValidos(Object.values(pesoGrupo))) return "Revisa el peso de los grupos del plan.";
    return "";
  };

  const cambiarPaso = (destino: number) => {
    for (let i = 0; i < destino; i++) {
      const error = validar(i);
      if (error) {
        setPaso(i);
        toast.error(error);
        return false;
      }
    }
    setPaso(destino);
    return true;
  };

  const crear = async () => {
    if (guardando || !cambiarPaso(4)) return;
    if (!await confirmar({
      titulo: "Confirmar nuevo expediente",
      mensaje: `Se guardará ${nombre.trim()} con ${partidas.length} partidas y un presupuesto de ${fmtUSD(total)} sin IGV. Después podrás asignar el equipo.`,
      accion: "Crear expediente",
    })) return;
    setGuardando(true);
    try {
      await guardarPlan();
    } catch {
      toast.error("No se pudo guardar el expediente. Revisa los datos e inténtalo de nuevo.");
    } finally {
      setGuardando(false);
    }
  };

  const guardarPlan = async () => {
    const expId = "exp-" + uuid();
    const codigo = `EXP-${hoy.slice(0,4)}-${expId.slice(4,12).toUpperCase()}`;
    const expediente: Expediente = {
      id: expId, codigo, nombre: nombre.trim(), estado: "LISTO_PARA_ASIGNAR",
      adjudicacion, liderId: sesion.id, jefeObraId: null, lineaBaseVigente: 1,
      asignaciones: [],
      detalleObra: { completo: false, checklist: { caracteristicas: false, componentes: false, frentes: false, cuadrillas: false, recursos: false, entregables: false, riesgos: false }, aceptadaEn: null },
      entregables: [{ id: uuid(), nombre: "Planos as-built", estado: "pendiente" }, { id: uuid(), nombre: "Protocolos de medición", estado: "pendiente" }, { id: uuid(), nombre: "Informe final", estado: "pendiente" }],
      creadoPor: sesion.id, creadoEn: new Date().toISOString(), versionLocal: 1, syncEstado: "synced",
    };
    const lb: LineaBase = {
      id: `lb-${expId}-1`, expedienteId: expId, version: 1, vigente: true, congeladaEn: null,
      costoDirecto: cd, gastosGeneralesPct: 15, utilidadPct: 10,
      grupos: grupos.map((g) => ({ id: `g-${g.codigo}`, codigo: g.codigo, nombre: g.nombre, peso: pesoGrupo[g.codigo] ?? 0, frente: g.frente })),
      partidas: partidas.map((p) => ({ id: `w-${p.codigo}`, grupoId: `g-${p.grupoId}`, codigo: p.codigo, descripcion: p.descripcion, unidad: p.unidad, metrado: p.metrado, precioUnit: p.precioUnit, peso: pesosGrupo[p.id] ?? 0, precioRef: r2(p.metrado * p.precioUnit) })),
      programado: (() => {
        let acum = 0;
        return programado.map((p, i) => {
          acum += p.programadoDia;
          return { id: `${expId}-c-${String(i + 1).padStart(2, "0")}`, dia: p.dia, fecha: sumarDias(adjudicacion.fechaInicioPrevista, i), programadoDia: p.programadoDia, programadoAcum: r4(acum) };
        });
      })(),
      creadoPor: sesion.id, creadoEn: new Date().toISOString(), versionLocal: 1, syncEstado: "synced",
    };
    await repo.guardarExpediente(expediente, sesion, `Expediente ${codigo} creado`);
    await repo.guardarLineaBase(lb, sesion, `Línea base v1 del expediente ${codigo}`);
    toast.success("Expediente creado — listo para asignar Jefe de Obra");
    onListo(expId);
  };

  return (
    <div className={`${styles.formulario} space-y-4`}>
      <CabeceraPantalla titulo="Nuevo expediente" detalle={`${esCampo() ? "Datos reales" : "Demostración"} · Paso ${paso + 1} de ${PASOS.length} · ${PASOS[paso]}`}
        accion={<Button disabled={guardando} variant="outline" onClick={async () => {
          if (await confirmar({ titulo: "Cancelar la creación", mensaje: "Se descartarán los datos que aún no se han guardado.", accion: "Descartar", destructiva: true })) onCancelar();
        }}><X aria-hidden="true" />Cancelar</Button>} />
      <nav aria-label="Etapas del expediente" className={styles.pasos}>
        {PASOS.map((t, i) => (
          <button key={t} disabled={guardando} type="button" onClick={() => cambiarPaso(i)} aria-label={`Paso ${i + 1} · ${t}`}
            data-completo={i < paso} aria-current={i === paso ? "step" : undefined}>
            <span>{i < paso ? <Check size={16} aria-hidden="true" /> : i + 1}</span><span>{t}</span>
          </button>
        ))}
      </nav>

      {paso === 0 && (
        <Tarjeta className="space-y-3">
          <div>
            <Label htmlFor="ex-nombre">Nombre de la obra</Label>
            <Input id="ex-nombre" className="tap" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Sistema de puesta a tierra — Plataforma Y" />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="ex-cli">Cliente</Label>
              <Input id="ex-cli" className="tap" value={adjudicacion.cliente} onChange={(e) => setAdjudicacion({ ...adjudicacion, cliente: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="ex-proc">N.º de proceso / licitación</Label>
              <Input id="ex-proc" className="tap" value={adjudicacion.proceso} onChange={(e) => setAdjudicacion({ ...adjudicacion, proceso: e.target.value })} placeholder="LIC-2026-0000" />
            </div>
            <div>
              <Label htmlFor="ex-oc">N.º de OC / contrato</Label>
              <Input id="ex-oc" className="tap" value={adjudicacion.oc} onChange={(e) => setAdjudicacion({ ...adjudicacion, oc: e.target.value })} placeholder="OC 4400000000" />
            </div>
            <div>
              <Label htmlFor="ex-fadj">Fecha de adjudicación</Label>
              <Input id="ex-fadj" type="date" className="tap tnum" value={adjudicacion.fechaAdjudicacion} onChange={(e) => setAdjudicacion({ ...adjudicacion, fechaAdjudicacion: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="ex-fini">Inicio previsto</Label>
              <Input id="ex-fini" type="date" className="tap tnum" value={adjudicacion.fechaInicioPrevista} onChange={(e) => setAdjudicacion({ ...adjudicacion, fechaInicioPrevista: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="ex-plazo">Plazo (días calendario)</Label>
              <Input id="ex-plazo" type="number" min={1} inputMode="numeric" className="tap tnum" value={adjudicacion.plazoDias || ""} onChange={(e) => setAdjudicacion({ ...adjudicacion, plazoDias: Number(e.target.value) })} />
            </div>
            <div>
              <Label htmlFor="ex-gar">Garantía (meses)</Label>
              <Input id="ex-gar" type="number" min={0} inputMode="numeric" className="tap tnum" value={String(adjudicacion.garantiaMeses)} onChange={(e) => setAdjudicacion({ ...adjudicacion, garantiaMeses: Number(e.target.value) })} />
            </div>
            <div>
              <Label htmlFor="ex-ubi">Ubicación / frente de operación</Label>
              <Input id="ex-ubi" className="tap" value={adjudicacion.ubicacion} onChange={(e) => setAdjudicacion({ ...adjudicacion, ubicacion: e.target.value })} />
            </div>
          </div>
        </Tarjeta>
      )}

      {paso === 1 && (
        <div className="space-y-3">
          <Tarjeta className="space-y-4">
            <div className={styles.acciones}>
              <h2 className="font-semibold">Grupos del plan</h2>
              <Button size="sm" variant="outline" onClick={() => setGrupos([...grupos, {
                id: uuid(), codigo: String(Math.max(0, ...grupos.map((g) => Number.isSafeInteger(Number(g.codigo)) ? Number(g.codigo) : 0)) + 1), nombre: "", frente: "civil",
              }])}><Plus aria-hidden="true" />Agregar grupo</Button>
            </div>
            {grupos.map((grupo) => {
              const actualizar = (datos: Partial<typeof grupo>) => setGrupos(grupos.map((g) => g.codigo === grupo.codigo ? { ...g, ...datos } : g));
              const utilizado = partidas.some((p) => p.grupoId === grupo.codigo);
              return <div className={styles.grupo} key={grupo.id}>
                <div>
                  <Label htmlFor={`codigo-grupo-${grupo.codigo}`}>Código</Label>
                  <Input id={`codigo-grupo-${grupo.codigo}`} defaultValue={grupo.codigo}
                    onBlur={(event) => {
                      const codigo = event.target.value.trim();
                      if (codigo === grupo.codigo) { event.target.value = codigo; return; }
                      if (!/^[a-z0-9.-]+$/i.test(codigo) || grupos.some((g) => g.codigo.toLowerCase() === codigo.toLowerCase())) {
                        event.target.value = grupo.codigo;
                        toast.error("Usa un código distinto para cada grupo, con letras, números, puntos o guiones.");
                        return;
                      }
                      event.target.value = codigo;
                      actualizar({ codigo });
                      setPartidas(partidas.map((p) => p.grupoId === grupo.codigo ? { ...p, grupoId: codigo } : p));
                    }} />
                </div>
                <div>
                  <Label htmlFor={`grupo-${grupo.codigo}`}>Nombre del grupo</Label>
                  <Input id={`grupo-${grupo.codigo}`} placeholder="Nombre del grupo" value={grupo.nombre}
                    onChange={(e) => actualizar({ nombre: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor={`frente-${grupo.codigo}`}>Frente de trabajo</Label>
                  <Select value={grupo.frente} onValueChange={(v) => actualizar({ frente: v as typeof grupo.frente })}>
                    <SelectTrigger id={`frente-${grupo.codigo}`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="civil">Civil y montaje</SelectItem>
                      <SelectItem value="electromecanico">Electromecánico</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button variant="ghost" size="icon" className="text-destructive" aria-label={`Quitar grupo ${grupo.codigo}`}
                  disabled={grupos.length === 1} onClick={() => {
                    if (utilizado) return toast.error("Reasigna las partidas del grupo antes de quitarlo.");
                    setGrupos(grupos.filter((g) => g.codigo !== grupo.codigo));
                  }}><Trash2 aria-hidden="true" /></Button>
              </div>;
            })}
          </Tarjeta>
          <Tarjeta className="space-y-4">
            <h2 className="font-semibold">Partidas y presupuesto</h2>
            {partidas.map((p, i) => {
              const editar = (datos: Partial<PlanPartida>) => setPartidas(partidas.map((x) => x.id === p.id ? { ...x, ...datos } : x));
              return <fieldset key={p.id} className={styles.partida}>
                <legend className="text-sm font-semibold text-primary">Partida {i + 1}</legend>
                <div className={styles.ancho}>
                  <Label htmlFor={`gp-${p.id}`}>Grupo</Label>
                  <Select value={p.grupoId} onValueChange={(grupoId) => editar({ grupoId })}>
                    <SelectTrigger id={`gp-${p.id}`}><SelectValue /></SelectTrigger>
                    <SelectContent>{grupos.map((g) => <SelectItem key={g.codigo} value={g.codigo}>{g.codigo} · {g.nombre}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor={`cod-${p.id}`}>Código</Label>
                  <Input id={`cod-${p.id}`} value={p.codigo} onChange={(e) => editar({ codigo: e.target.value })} placeholder="1.1" />
                </div>
                <div>
                  <Label htmlFor={`un-${p.id}`}>Unidad</Label>
                  <Input id={`un-${p.id}`} value={p.unidad} onChange={(e) => editar({ unidad: e.target.value })} placeholder="m²" />
                </div>
                <div className={styles.ancho}>
                  <Label htmlFor={`de-${p.id}`}>Descripción</Label>
                  <Input id={`de-${p.id}`} value={p.descripcion} placeholder="Trabajo previsto" onChange={(e) => editar({ descripcion: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor={`mt-${p.id}`}>Metrado</Label>
                  <Cantidad id={`mt-${p.id}`} valor={p.metrado} cambiar={(metrado) => editar({ metrado })} />
                </div>
                <div>
                  <Label htmlFor={`pu-${p.id}`}>Precio unit. (USD)</Label>
                  <Cantidad id={`pu-${p.id}`} valor={p.precioUnit} cambiar={(precioUnit) => editar({ precioUnit })} />
                </div>
                <div className={styles.acciones}>
                  <span className="text-sm">Parcial <strong className="tnum">{fmtUSD(p.metrado * p.precioUnit)}</strong></span>
                  <Button variant="ghost" size="sm" className="text-destructive" onClick={async () => {
                    if (p.descripcion && !await confirmar({ titulo: "Quitar partida", mensaje: p.descripcion, accion: "Quitar", destructiva: true })) return;
                    setPartidas(partidas.filter((x) => x.id !== p.id));
                  }} aria-label={`Quitar partida ${i + 1}`}><Trash2 aria-hidden="true" />Quitar</Button>
                </div>
              </fieldset>;
            })}
            <Button variant="outline" onClick={() => setPartidas([...partidas, {
              id: uuid(), grupoId: grupos[0].codigo, codigo: "", descripcion: "", unidad: "glb", metrado: 1, precioUnit: 0,
            }])}><Plus aria-hidden="true" />Agregar partida</Button>
          </Tarjeta>
          <div className="grid gap-4 md:grid-cols-2">
            <Tarjeta>
              <details>
                <summary className="text-sm font-semibold">Importar partidas</summary>
                <div className="mt-4">
                  <Label htmlFor="partidas-json">Lista de partidas en formato JSON</Label>
                  <Textarea id="partidas-json" className="min-h-28" placeholder='[{"grupo":"1","codigo":"1.1","descripcion":"Excavación","unidad":"m3","metrado":10,"precioUnit":48.5}]' value={importar} onChange={(e) => setImportar(e.target.value)} />
                  <Button size="sm" disabled={!importar.trim()} className="mt-2" onClick={importarJSON}><FileUp aria-hidden="true" />Importar partidas</Button>
                </div>
              </details>
            </Tarjeta>
            <Tarjeta>
              <FilaDato etiqueta="Costo directo">{fmtUSD(cd)}</FilaDato>
              <FilaDato etiqueta="Gastos generales (15 %)">{fmtUSD(gg)}</FilaDato>
              <FilaDato etiqueta="Utilidad (10 %)">{fmtUSD(ut)}</FilaDato>
              <FilaDato etiqueta="Total (sin IGV)"><strong>{fmtUSD(total)}</strong></FilaDato>
            </Tarjeta>
          </div>
        </div>
      )}

      {paso === 2 && (
        <Tarjeta className="space-y-3">
          <div className="flex flex-wrap gap-2 items-center">
            <Button size="sm" className="tap" onClick={generarProgramado} disabled={!adjudicacion.plazoDias}><CalendarDays aria-hidden="true" />Distribuir en {adjudicacion.plazoDias} días</Button>
            <span className="text-sm tnum">
              Avance total {fmtPct(programado.reduce((s, p) => s + p.programadoDia, 0), 2)}
            </span>
          </div>
          {programado.length === 0 ? (
            <Vacio>Distribuye el avance entre los días previstos. Después podrás ajustar cada valor.</Vacio>
          ) : (
            <div className={styles.dias}>
              {programado.map((p, i) => (
                <div key={p.dia}>
                  <Label htmlFor={`pd-${i}`}>Día {p.dia} (%)</Label>
                  <Cantidad id={`pd-${i}`} valor={r4(p.programadoDia * 100)} cambiar={(v) => {
                    setProgramado(programado.map((x, j) => j === i ? { ...x, programadoDia: v / 100 } : x));
                  }} />
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">La suma de los porcentajes diarios debe alcanzar el 100 %.</p>
        </Tarjeta>
      )}

      {paso === 3 && (
        <Tarjeta className="overflow-x-auto">
          <table className="tabla-monocroma min-w-[560px]" aria-label="Pesos automáticos">
            <thead>
              <tr><th>Grupo</th><th className="text-left">Nombre</th><th>Costo grupo</th><th>Peso en la obra</th><th>Σ pesos partidas</th></tr>
            </thead>
            <tbody>
              {grupos.map((g) => (
                <tr key={g.codigo}>
                  <td className="tnum">{g.codigo}</td>
                  <td>{g.nombre}</td>
                  <td className="tnum">{fmtUSD(cdPorGrupo[g.codigo] ?? 0)}</td>
                  <td className="tnum">{fmtPct(pesoGrupo[g.codigo] ?? 0, 2)}</td>
                  <td className="tnum">{fmtPct(partidas.filter((p) => p.grupoId === g.codigo).reduce((s, p) => s + (pesosGrupo[p.id] ?? 0), 0), 2)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={3} className="text-right font-semibold">Total</td>
                <td className="tnum font-semibold">{fmtPct(Object.values(pesoGrupo).reduce((s, v) => s + v, 0), 2)}</td>
                <td />
              </tr>
            </tbody>
          </table>
          <p className="text-xs text-muted-foreground mt-2">
            Cada partida se pondera según su costo dentro del grupo. El peso de cada grupo corresponde a su participación en el costo directo.
          </p>
        </Tarjeta>
      )}

      {paso === 4 && (
        <div className="space-y-3">
          <Tarjeta>
            <FilaDato etiqueta="Obra">{nombre || "—"}</FilaDato>
            <FilaDato etiqueta="Cliente / proceso">{adjudicacion.cliente} · {adjudicacion.proceso || "—"}</FilaDato>
            <FilaDato etiqueta="OC / plazo">{adjudicacion.oc || "—"} · {adjudicacion.plazoDias} días</FilaDato>
            <FilaDato etiqueta="Total (sin IGV)"><strong>{fmtUSD(total)}</strong></FilaDato>
            <FilaDato etiqueta="Partidas / grupos">{partidas.length} / {grupos.length}</FilaDato>
            <FilaDato etiqueta="Programación">{programado.length} días · Σ {fmtPct(programado.reduce((s, p) => s + p.programadoDia, 0))}</FilaDato>
          </Tarjeta>
          <AlertaTexto>Al asignar el Jefe de Obra, el plan económico y la programación se congelan como Línea Base v1.</AlertaTexto>
          <Button size="lg" className="tap w-full text-base" disabled={guardando} onClick={crear}><Save aria-hidden="true" />{guardando ? "Creando…" : "Crear expediente"}</Button>
        </div>
      )}

      <div className="flex items-center justify-between">
        <Button variant="outline" disabled={paso === 0 || guardando} onClick={() => cambiarPaso(paso - 1)}><ChevronLeft aria-hidden="true" />Anterior</Button>
        {paso < 4 && <Button onClick={() => cambiarPaso(paso + 1)}>Siguiente<ChevronRight aria-hidden="true" /></Button>}
      </div>
    </div>
  );
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

/* =================== detalle del expediente =================== */

const TABS = [
  ["resumen", "Resumen"], ["plan", "Plan y programación"], ["asignacion", "Asignación"],
  ["detalle", "Detalle de la obra"], ["solicitudes", "Solicitudes de cambio"],
] as const;

type Preparacion = ReturnType<typeof estadoCuadrillas>;

function ExpedienteDetalle({ expedienteId, pestaña }: { expedienteId: string; pestaña?: string }) {
  const { sesion, version } = useApp();
  const [datos, setDatos] = useState<{
    exp: Expediente; versiones: LineaBase[]; partidas: Partida[]; grupos: GrupoPartida[];
    componentes: Componente[]; solicitudes: SolicitudCambio[]; usuarios: Usuario[]; reportes: ReporteDiario[];
    preparacion: Preparacion;
  }>();
  const [error, setError] = useState("");
  const [reintento, setReintento] = useState(0);
  const verMontos = rutaPermitida(sesion.rol, "costos");
  const tabs = TABS.filter(([clave]) => clave !== "asignacion" || sesion.rol === "lider_proyecto" || sesion.rol === "gerencia");
  const tab = tabs.find(([clave]) => clave === (pestaña || "resumen"))?.[0];
  const ruta = `#/expediente/${expedienteId}`;

  useEffect(() => {
    let vigente = true;
    (async () => {
      const exp = await repo.getExpediente(expedienteId);
      if (!vigente) return;
      if (!exp || !puedeVerExpediente(sesion, exp)) {
        setError("permiso");
        if (exp) await repo.registrarBitacora(sesion, "expedientes", expedienteId, "permiso", `Acceso denegado a ${exp.codigo}`);
        return;
      }
      const [lineas, partidas, grupos, componentes, solicitudes, usuarios, reportes, cuadrillas, personal] = await Promise.all([
        repo.getLineasBase(), repo.getPartidas(expedienteId), repo.getGrupos(expedienteId), repo.getComponentes(),
        repo.getSolicitudesCambio(), sesion.rol === "jefe_obra" ? [] : repo.getUsuarios(), repo.getReportes(),
        repo.getCuadrillas(), repo.getPersonal(),
      ]);
      if (!vigente) return;
      setDatos({
        exp, partidas, grupos, usuarios,
        preparacion: estadoCuadrillas(expedienteId, partidas, cuadrillas, personal),
        versiones: lineas.filter((lb) => lb.expedienteId === expedienteId).sort((a, b) => b.version - a.version),
        componentes: componentes.filter((c) => c.expedienteId === expedienteId),
        solicitudes: solicitudes.filter((s) => s.expedienteId === expedienteId),
        reportes: reportes.filter((r) => r.expedienteId === expedienteId && puedeVerReporte(sesion, r)),
      });
      setError("");
    })().catch(() => { if (vigente) setError("carga"); });
    return () => { vigente = false; };
  }, [expedienteId, sesion, version, reintento]);

  if (!tab || error === "permiso") {
    return <Vacio>
      <h1 className="mb-1 text-lg font-semibold">Acceso restringido</h1>
      <p className="mb-4">La sección solicitada no está disponible para tu perfil.</p>
      <Button asChild><a href={error === "permiso" ? "#/expedientes" : ruta}>{error === "permiso" ? "Ver mis expedientes" : "Volver al resumen"}</a></Button>
    </Vacio>;
  }
  if (error) return <Vacio>No se pudo cargar el expediente. <Button variant="outline" onClick={() => setReintento((n) => n + 1)}>Reintentar</Button></Vacio>;
  if (!datos || datos.exp.id !== expedienteId) return <p role="status" className="py-16 text-center text-sm text-muted-foreground">Cargando expediente…</p>;
  const { exp, versiones, grupos, partidas, componentes, solicitudes, usuarios, reportes } = datos;
  const lb = versiones.find((l) => l.vigente);
  if (!lb) return <Vacio>El expediente {exp.codigo} aún no tiene línea base vigente.</Vacio>;
  const esJefeAsignado = puedeEscribir(sesion, exp);
  const editaPlan = puedeEditarPlan(sesion, exp) && ["BORRADOR", "LISTO_PARA_ASIGNAR"].includes(exp.estado);

  return (
    <div className={`${styles.formulario} min-w-0 space-y-4`}>
      <CabeceraPantalla titulo={exp.nombre} detalle={`${exp.codigo} · ${exp.adjudicacion.oc} · ${exp.adjudicacion.cliente}`}
        accion={<EstadoExpedienteChip estado={exp.estado} />} />
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
        {exp.adjudicacion.ubicacion && <span className="inline-flex items-center gap-1"><MapPin size={15} aria-hidden="true" />{exp.adjudicacion.ubicacion}</span>}
        <span>Inicio {fmtFecha(exp.adjudicacion.fechaInicioPrevista)}</span>
        <span>Línea base v{lb.version}</span>
        {verMontos && <span className="font-medium tnum">{fmtUSD(totalSinIGV(lb))} sin IGV</span>}
      </div>
      <nav className={styles.pestanas} aria-label="Secciones del expediente">
        {tabs.map(([clave, titulo]) => (
          <a key={clave} href={ruta + "/" + clave} aria-current={tab === clave ? "page" : undefined}>{titulo}</a>
        ))}
      </nav>
      {tab === "resumen" && <Resumen exp={exp} lb={lb} versiones={versiones} reportes={reportes} esJefeAsignado={esJefeAsignado} editaPlan={editaPlan} />}
      {tab === "plan" && <PlanTab exp={exp} lb={lb} partidas={partidas} grupos={grupos} editaPlan={editaPlan} />}
      {tab === "asignacion" && <AsignacionTab exp={exp} usuarios={usuarios} preparacion={datos.preparacion} />}
      {tab === "detalle" && <DetalleObraTab exp={exp} partidas={partidas} componentes={componentes} esJefeAsignado={esJefeAsignado} preparacion={datos.preparacion} />}
      {tab === "solicitudes" && <SolicitudesTab exp={exp} partidas={partidas} solicitudes={solicitudes} esJefeAsignado={esJefeAsignado} editaPlan={puedeEditarPlan(sesion, exp)} />}
    </div>
  );
}

function Resumen({ exp, lb, versiones, reportes, esJefeAsignado, editaPlan }: {
  exp: Expediente; lb: LineaBase; versiones: LineaBase[]; reportes: ReporteDiario[]; esJefeAsignado: boolean; editaPlan: boolean;
}) {
  const { hoy, config, sesion } = useApp();
  const [chatAbierto, setChatAbierto] = useState(false);
  const verMontos = rutaPermitida(sesion.rol, "costos");
  const curva = construirCurvaS(lb, reportes, { fechaCorte: hoy, versiones, diasProyeccion: config.diasProyeccion });
  const lectura = lecturaCurvaAlCorte(curva, hoy, verMontos ? lb.costoDirecto : undefined);
  const pendientes = reportes.filter((r) => r.fecha <= hoy && r.estado === "enviado").length;
  const estado = estadoDelCronograma(lectura.idc);
  const ruta = `#/expediente/${exp.id}`;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cifra etiqueta="Avance validado" valor={fmtPct(lectura.real, 2)} tono="teal" icono={ChartNoAxesCombined}
          sub={lectura.fechaUltimoReal ? `Último reporte · ${fmtFecha(lectura.fechaUltimoReal)}` : "Sin reportes validados"} />
        <Cifra etiqueta="Programado" icono={CalendarDays} valor={fmtPct(lectura.plan, 2)} sub={`Corte ${fmtFecha(hoy)}`} />
        <Cifra etiqueta="IDC al corte" icono={Target} valor={fmtNum(lectura.idc)} tono={estado === "Atrasado" ? "coral" : undefined} sub={estado} />
        <Cifra etiqueta="Por validar" icono={ClipboardCheck} valor={pendientes} tono={pendientes ? "ámbar" : undefined} sub="Reportes enviados" />
      </div>
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Tarjeta className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Avance acumulado</h2>
            {lectura.desvioPp !== null && <span className={`text-sm font-semibold tnum ${lectura.desvioPp < 0 ? "text-destructive" : "text-success"}`}>
              {lectura.desvioPp > 0 ? "+" : ""}{fmtNum(lectura.desvioPp)} pp
            </span>}
          </div>
          <CurvaSGrafico puntos={curva.puntos} alto={220} compacto mostrarProgramado={curva.programaComparable} />
          {exp.estado !== "BORRADOR" && <Button asChild variant="outline" size="sm"><a href={`#/curva-s/${exp.id}`}>Ver Curva S completa <ArrowUpRight aria-hidden="true" /></a></Button>}
        </Tarjeta>
        <Tarjeta className="min-w-0">
          <h2 className="mb-2 text-base font-semibold">Datos de adjudicación</h2>
          <FilaDato etiqueta="Licitación">{exp.adjudicacion.proceso}</FilaDato>
          <FilaDato etiqueta="Adjudicación">{fmtFecha(exp.adjudicacion.fechaAdjudicacion)}</FilaDato>
          <FilaDato etiqueta="Plazo y garantía">{exp.adjudicacion.plazoDias} días · {exp.adjudicacion.garantiaMeses} meses</FilaDato>
          <FilaDato etiqueta="Alcance">{lb.partidas.length} partidas · {lb.grupos.length} grupos</FilaDato>
          {verMontos && <>
            <FilaDato etiqueta="Costo directo">{fmtUSD(lb.costoDirecto)}</FilaDato>
            <FilaDato etiqueta="Valor ganado">{fmtUSD(lectura.valorGanado)}</FilaDato>
            <FilaDato etiqueta="Valor planificado">{fmtUSD(lectura.valorPlanificado)}</FilaDato>
          </>}
        </Tarjeta>
      </div>
      <div className="flex flex-wrap gap-2">
        {editaPlan && exp.estado === "LISTO_PARA_ASIGNAR" && <Button asChild><a href={ruta + "/asignacion"}><Users aria-hidden="true" />Asignar Jefe de Obra</a></Button>}
        {esJefeAsignado && exp.estado === "ASIGNADO" && <Button asChild><a href={ruta + "/detalle"}>Completar preparación</a></Button>}
        {rutaPermitida(sesion.rol, "reportes") && <Button asChild variant="outline"><a href={`#/reportes/${exp.id}`}>Reportes diarios</a></Button>}
        <Button variant="outline" onClick={() => setChatAbierto(true)}><Sparkles aria-hidden="true" /> Consultar con IA</Button>
      </div>
      {chatAbierto && <ChatExpediente onCerrar={() => setChatAbierto(false)} expediente={exp} lb={lb} reportes={reportes} lectura={lectura} />}
    </div>
  );
}

/* ---------- plan y programación ---------- */

function PlanTab({ exp, lb, partidas, grupos, editaPlan }: { exp: Expediente; lb: LineaBase; partidas: Partida[]; grupos: GrupoPartida[]; editaPlan: boolean }) {
  const { sesion } = useApp();
  const verMontos = rutaPermitida(sesion.rol, "costos");
  return (
    <div className="space-y-4">
      {!editaPlan && (
        <AlertaTexto>
          Línea base v{lb.version}{lb.congeladaEn ? ` congelada el ${fmtFecha(lb.congeladaEn.slice(0, 10))}` : ""}.
          {puedeEscribir(sesion, exp) && <> Para modificar un metrado, <a className="font-semibold underline" href={`#/expediente/${exp.id}/solicitudes`}>envía una solicitud de cambio</a>.</>}
        </AlertaTexto>
      )}
      <Tarjeta className="overflow-x-auto max-h-96 overflow-y-auto">
        <table className={`tabla-monocroma ${verMontos ? "min-w-[760px]" : "min-w-[580px]"}`} aria-label="Partidas de la línea base">
          <thead className="sticky top-0 bg-card">
            <tr><th>Código</th><th className="text-left">Partida</th><th>Frente</th><th>Und.</th><th>Metrado</th>{verMontos && <><th>Precio unit.</th><th>Parcial</th></>}<th>Peso en grupo</th><th>Peso en obra</th></tr>
          </thead>
          <tbody>
            {grupos.map((g) => (
              <Tareas key={g.id}>
                <tr className="bg-secondary/60">
                  <td className="tnum font-semibold">{g.codigo}</td>
                  <td className="font-semibold">{g.nombre}</td>
                  <td className="text-xs">{g.frente === "civil" ? "Civil/montaje" : "Electromec."}</td>
                  <td>—</td><td>—</td>
                  {verMontos && <>
                    <td>—</td>
                    <td className="tnum">{fmtUSD(r2(partidas.filter((p) => p.grupoId === g.id).reduce((s, p) => s + p.precioRef, 0)))}</td>
                  </>}
                  <td className="tnum">Σ {fmtPct(partidas.filter((p) => p.grupoId === g.id).reduce((s, p) => s + p.pesoEnGrupo, 0), 2)}</td>
                  <td className="tnum font-semibold">{fmtPct(g.peso, 2)}</td>
                </tr>
                {partidas.filter((p) => p.grupoId === g.id).map((p) => (
                  <tr key={p.id}>
                    <td className="tnum pl-6">{p.codigo}</td>
                    <td>{p.nombre}</td><td /><td className="tnum">{p.unidad}</td>
                    <td className="tnum">{fmtNum(p.metradoTotal)}</td>
                    {verMontos && <>
                      <td className="tnum">{fmtUSD(r2(p.precioRef / (p.metradoTotal || 1)))}</td>
                      <td className="tnum">{fmtUSD(p.precioRef)}</td>
                    </>}
                    <td className="tnum">{fmtPct(p.pesoEnGrupo, 2)}</td>
                    <td className="tnum text-muted-foreground">{fmtPct(g.peso * p.pesoEnGrupo, 2)}</td>
                  </tr>
                ))}
              </Tareas>
            ))}
          </tbody>
        </table>
      </Tarjeta>
      {verMontos && <div className="text-xs text-muted-foreground">
        Gastos generales {lb.gastosGeneralesPct} % · Utilidad {lb.utilidadPct} % · Total sin IGV {fmtUSD(totalSinIGV(lb))}
      </div>}
      {editaPlan && exp.estado === "LISTO_PARA_ASIGNAR" && (
        <Button asChild><a href={`#/expediente/${exp.id}/asignacion`}><Users aria-hidden="true" />Asignar equipo</a></Button>
      )}
    </div>
  );
}

function Tareas({ children }: { children: React.ReactNode }) { return <>{children}</>; }

/* ---------- asignación ---------- */

function AsignacionTab({ exp, usuarios, preparacion }: { exp: Expediente; usuarios: Usuario[]; preparacion: Preparacion }) {
  const { sesion, bump } = useApp();
  const confirmar = useConfirmar();
  const jefes = usuarios.filter((u) => u.rol === "jefe_obra" && u.activo);
  const supervisores = usuarios.filter((u) => u.rol === "supervisor_frente" && u.activo);
  const [jefesSel, setJefesSel] = useState<string[]>(exp.jefesObraIds ?? (exp.jefeObraId ? [exp.jefeObraId] : []));
  const [supsSel, setSupsSel] = useState<string[]>(() => supervisores.filter((s) => s.expedienteId === exp.id).map((s) => s.id));
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const puede = sesion.rol === "lider_proyecto" && exp.liderId === sesion.id;
  const inicial = exp.estado === "LISTO_PARA_ASIGNAR";
  const faltantes = preparacion.filter((f) => f.pendiente);
  const preparar = async () => {
    if (!puede || guardando || !faltantes.length) return;
    if (!await confirmar({
      titulo: "Preparar cuadrillas de prueba",
      mensaje: `Se agregará personal ficticio en ${exp.codigo} para ${faltantes.map((f) => nombreFrente[f.frente]).join(" y ")}. Se conservarán las cuadrillas existentes.`,
      accion: "Preparar cuadrillas",
    })) return;
    setGuardando(true);
    try {
      const n = await prepararCuadrillasDemo(exp.id, sesion);
      toast.success(n ? "Cuadrillas de prueba preparadas" : "Las cuadrillas ya están completas");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudieron preparar las cuadrillas.");
    } finally {
      setGuardando(false);
      bump();
    }
  };

  const alternar = (lista: string[], id: string, set: (v: string[]) => void) =>
    set(lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id]);

  const asignar = async () => {
    if (!puede || guardando) return;
    if (!jefesSel.length && !supsSel.length) { toast.error("Selecciona al menos un Jefe de Obra o Supervisor"); return; }
    if (!motivo.trim()) { toast.error("Escribe el motivo de la asignación/reasignación"); return; }
    const traslados = supervisores.filter((s) => supsSel.includes(s.id) && s.expedienteId && s.expedienteId !== exp.id);
    const traslado = traslados.length ? ` Dejarán su obra anterior ${traslados.map((s) => s.nombre).join(", ")}.` : "";
    if (!await confirmar({
      titulo: `${inicial ? "Asignar" : "Actualizar"} equipo de ${exp.codigo}`,
      mensaje: `El equipo quedará integrado por ${[...jefesSel, ...supsSel].map(nombre).join(", ")}. Quienes salgan perderán acceso a esta obra.${traslado}`,
      accion: inicial ? "Confirmar asignación" : "Actualizar equipo",
    })) return;
    setGuardando(true);
    try {
      await repo.asignarEquipo(exp, jefesSel, supsSel, motivo.trim(), sesion);
      setMotivo("");
      bump();
      toast.success(inicial ? "Equipo asignado y línea base congelada" : "Equipo actualizado");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar el equipo.");
    } finally {
      setGuardando(false);
    }
  };

  const nombre = (id: string | null | undefined) => usuarios.find((u) => u.id === id)?.nombre ?? "—";

  /* chip seleccionable con estado visual claro (selección múltiple, observación 4) */
  const Chip = ({ activo, onClick, titulo, sub }: { activo: boolean; onClick: () => void; titulo: string; sub: string }) => (
    <button
      type="button"
      onClick={onClick}
      disabled={guardando}
      aria-pressed={activo}
      className={`min-w-0 text-left rounded-xl border px-3 py-3 transition-colors tap disabled:opacity-50 ${
        activo
          ? "border-primary bg-accent text-accent-foreground"
          : "border-border bg-card hover:bg-secondary"
      }`}
    >
      <div className="flex items-center gap-1.5 text-xs font-semibold">
        <span
          aria-hidden="true"
          className={`flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border text-[9px] leading-none ${activo ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}
        >
          {activo && <Check className="size-3" />}
        </span>
        <span className="min-w-0">{titulo}</span>
      </div>
      <div className="text-[11px] text-muted-foreground truncate mt-0.5">{sub}</div>
    </button>
  );

  return (
    <div className="space-y-4">
      {puede ? <Tarjeta className="space-y-3">
        <h2 className="font-semibold">{inicial ? "Asignar equipo" : "Actualizar equipo"}</h2>
        <p className="text-sm text-muted-foreground">Puedes seleccionar varios responsables. Cada supervisor reporta a una sola obra. Los cambios quedan registrados en la bitácora.</p>

        <div>
          <Label>Jefes de obra · {jefesSel.length} de {jefes.length}</Label>
          <div className="grid sm:grid-cols-2 gap-2 mt-1.5">
            {jefes.map((j) => (
              <Chip key={j.id} activo={jefesSel.includes(j.id)} onClick={() => alternar(jefesSel, j.id, setJefesSel)} titulo={j.nombre} sub={ETIQUETA_ROL[j.rol]} />
            ))}
            {jefes.length === 0 && <p className="text-xs text-muted-foreground">Sin jefes de obra activos.</p>}
          </div>
        </div>

        <div>
          <Label>Supervisores de frente · {supsSel.length} de {supervisores.length}</Label>
          <div className="grid sm:grid-cols-2 gap-2 mt-1.5">
            {supervisores.map((s) => (
              <Chip
                key={s.id}
                activo={supsSel.includes(s.id)}
                onClick={() => alternar(supsSel, s.id, setSupsSel)}
                titulo={s.nombre}
                sub={`${s.frente === "electromecanico" ? "Electromecánico" : s.frente === "civil" ? "Civil y montaje" : "Sin frente"}${s.expedienteId && s.expedienteId !== exp.id ? " · En otra obra" : ""}`}
              />
            ))}
            {supervisores.length === 0 && <p className="text-xs text-muted-foreground">Sin supervisores activos.</p>}
          </div>
        </div>

        <div>
          <Label htmlFor="as-motivo">Motivo</Label>
          <Input id="as-motivo" className="tap" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por ejemplo, relevo de turno" disabled={guardando} />
        </div>

        <Button className="tap" onClick={asignar} disabled={guardando}><Users aria-hidden="true" />{guardando ? "Guardando…" : inicial ? "Asignar equipo y congelar línea base" : "Actualizar equipo"}</Button>
      </Tarjeta> : <Tarjeta>
        <h2 className="mb-2 font-semibold">Equipo actual</h2>
        <FilaDato etiqueta="Jefes de obra">{jefesSel.map(nombre).join(", ") || "Sin asignar"}</FilaDato>
        <FilaDato etiqueta="Supervisores de frente">{supsSel.map(nombre).join(", ") || "Sin asignar"}</FilaDato>
      </Tarjeta>}

      <Tarjeta className="space-y-3">
        <h2 className="font-semibold">Cuadrillas por frente</h2>
        {!preparacion.length && <p className="text-sm text-muted-foreground">Agrega partidas a la línea base para habilitar los frentes.</p>}
        {preparacion.map((f) => (
          <FilaDato key={f.frente} etiqueta={nombreFrente[f.frente]}>
            {f.pendiente ? "Personal pendiente" : f.activos === 1 ? "1 integrante activo" : f.activos + " integrantes activos"}
          </FilaDato>
        ))}
        {!esCampo() && puede && faltantes.length > 0 && !["POR_CIERRE", "CERRADO"].includes(exp.estado) && <>
          <p className="text-sm text-muted-foreground">Para probar el tareo, puedes agregar dos integrantes ficticios por frente pendiente. Se crearán solo las cuadrillas que falten en esta obra.</p>
          <Button variant="outline" disabled={guardando} onClick={preparar}><Users aria-hidden="true" />Preparar cuadrillas de prueba</Button>
        </>}
      </Tarjeta>
      {puede && !["POR_CIERRE", "CERRADO"].includes(exp.estado) &&
        <CatalogoObra key={exp.id} exp={exp} usuarios={usuarios} frentes={preparacion.map(f => f.frente)} />}
      <Tarjeta>
        <div className="font-semibold text-sm mb-2">Historial de asignaciones</div>
        {exp.asignaciones.length === 0 ? (
          <Vacio>Sin asignaciones todavía.</Vacio>
        ) : (
          exp.asignaciones.map((a, i) => {
            const equipo = (a.jefesObraIds?.length ? a.jefesObraIds : [a.jefeObraId]).map(nombre).filter((n) => n !== "—").join(", ");
            const sups = (a.supervisoresIds ?? []).map(nombre).filter((n) => n !== "—").join(", ");
            return (
              <FilaDato key={i} etiqueta={`${equipo || "—"}${sups ? ` · Supervisores: ${sups}` : ""} · desde ${fmtFecha(a.desde)}${a.hasta ? ` hasta ${fmtFecha(a.hasta)}` : " — vigente"}`}>
                {a.motivo} (por {nombre(a.porUsuarioId)})
              </FilaDato>
            );
          })
        )}
      </Tarjeta>
    </div>
  );
}

/* ---------- detalle de la obra (§F) ---------- */

function DetalleObraTab({ exp, partidas, componentes, esJefeAsignado, preparacion }: { exp: Expediente; partidas: Partida[]; componentes: Componente[]; esJefeAsignado: boolean; preparacion: Preparacion }) {
  const { sesion, bump } = useApp();
  const confirmar = useConfirmar();
  const [iniciando, setIniciando] = useState(false);
  const [d, setD] = useState<DetalleObra>(exp.detalleObra);
  const [componentesTab, setComponentesTab] = useState<Componente[]>(componentes);
  const [nuevoComp, setNuevoComp] = useState("");
  const [nuevaPartidaComp, setNuevaPartidaComp] = useState("");
  const [nuevoRiesgo, setNuevoRiesgo] = useState({ descripcion: "", contingencia: "" });

  const cuadrillasListas = preparacion.length > 0 && preparacion.every((f) => !f.pendiente);
  const checklistItems: [keyof DetalleObra["checklist"], string, boolean][] = [
    ["caracteristicas", "Características generales", Boolean(d.descripcion && d.ubicacionTexto)],
    ["componentes", "Componentes / áreas de la obra", componentesTab.length > 0 && partidas.every((p) => componentesTab.some((c) => c.partidaIds.includes(p.id)))],
    ["frentes", "Frentes de trabajo", preparacion.length > 0],
    ["cuadrillas", "Cuadrillas y personal", cuadrillasListas],
    ["recursos", "Recursos previstos", true],
    ["entregables", "Entregables de liberación", exp.entregables.length > 0],
    ["riesgos", "Riesgos y plan de contingencia", (d.riesgos?.length ?? 0) > 0],
  ];
  const completo = checklistItems.every(([, , ok]) => ok);
  const editable = esJefeAsignado && !iniciando;

  const guardar = async (nuevoDetalle: DetalleObra) => {
    if (!editable) return;
    setD(nuevoDetalle);
    await repo.guardarExpediente({ ...exp, detalleObra: nuevoDetalle }, sesion, "Detalle de la obra actualizado");
    bump();
  };

  const aceptar = async () => {
    if (!editable || exp.estado !== "ASIGNADO") return;
    if (!completo) {
      const faltan = checklistItems.filter(([, , ok]) => !ok).map(([, t]) => t);
      toast.error(`Falta completar: ${faltan.join(", ")}`);
      return;
    }
    if (!await confirmar({
      titulo: "Iniciar ejecución de la obra",
      mensaje: `Se registrará la aceptación de la lista de preparación de ${exp.codigo} y la obra pasará a ejecución.`,
      accion: "Iniciar ejecución",
    })) return;
    setIniciando(true);
    try {
      const actual = await repo.getExpediente(exp.id);
      if (!actual || actual.estado !== "ASIGNADO" || !puedeEscribir(sesion, actual)) {
        bump();
        toast.error("La obra o su asignación cambiaron. Revisa el expediente.");
        return;
      }
      const detalleObra = {
        ...d, completo: true,
        checklist: Object.fromEntries(checklistItems.map(([k]) => [k, true])) as DetalleObra["checklist"],
        aceptadaEn: new Date().toISOString(),
      };
      await repo.guardarExpediente({ ...actual, detalleObra, estado: "EN_EJECUCION" }, sesion, "Detalle de la obra aceptado — expediente pasa a EN_EJECUCION");
      bump();
      toast.success("Preparación aceptada. La obra está en ejecución.");
      window.location.hash = `#/expediente/${exp.id}/resumen`;
    } catch {
      toast.error("No se pudo iniciar la ejecución. Revisa el expediente e inténtalo de nuevo.");
    } finally {
      setIniciando(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* lista de preparación */}
      <Tarjeta className="space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="font-semibold text-sm">Lista de verificación de preparación</div>
          <span className={`estado ${completo ? "estado-sincronizado" : "estado-borrador"}`}>{completo ? "Completa" : "Incompleta"}</span>
        </div>
        <ul className="text-sm space-y-1">
          {checklistItems.map(([k, t, ok]) => (
            <li key={k} className="flex items-center gap-2"><CheckCircle2 aria-hidden="true" className={`size-4 shrink-0 ${ok ? "text-success" : "text-muted-foreground opacity-40"}`} /><span className="sr-only">{ok ? "Completo" : "Pendiente"}</span>{t}</li>
          ))}
        </ul>
        {!cuadrillasListas && preparacion.length > 0 && !["POR_CIERRE", "CERRADO"].includes(exp.estado) && (
          <p className="text-sm text-muted-foreground">
            Falta personal en {preparacion.filter((f) => f.pendiente).map((f) => nombreFrente[f.frente]).join(" y ")}.{" "}
            {sesion.rol === "lider_proyecto" && exp.liderId === sesion.id
              ? <a className="text-primary underline" href={`#/expediente/${exp.id}/asignacion`}>Preparar cuadrillas en Asignación</a>
              : "Pide al líder del proyecto que prepare las cuadrillas en Asignación."}
          </p>
        )}
        {esJefeAsignado && exp.estado === "ASIGNADO" && <Button className="tap w-full" onClick={aceptar} disabled={iniciando || !completo}>
          {iniciando ? "Guardando…" : "Aceptar y comenzar ejecución"}
        </Button>}
        {esJefeAsignado && exp.estado === "ASIGNADO" && !completo && (
          <p className="text-xs text-muted-foreground">
            El botón se habilita al completar todas las secciones de la lista. Faltan: {checklistItems.filter(([, , ok]) => !ok).map(([, t]) => t.toLowerCase()).join(", ")}.
          </p>
        )}
      </Tarjeta>

      {/* características */}
      <Tarjeta className="space-y-3">
        <div className="font-semibold text-sm">Características generales</div>
        <div>
          <Label htmlFor="do-desc">Descripción de la obra</Label>
          <Textarea id="do-desc" className="min-h-16" value={d.descripcion ?? ""} disabled={!editable} onChange={(e) => setD({ ...d, descripcion: e.target.value })} />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="do-ubi">Ubicación de la obra</Label>
            <Input id="do-ubi" className="tap" value={d.ubicacionTexto ?? ""} disabled={!editable} onChange={(e) => setD({ ...d, ubicacionTexto: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="do-alt">Altitud (msnm)</Label>
            <Input id="do-alt" inputMode="numeric" className="tap tnum" value={String(d.altitudMsnm ?? "")} disabled={!editable} onChange={(e) => setD({ ...d, altitudMsnm: parseInt(e.target.value) || null })} />
          </div>
          <div>
            <Label htmlFor="do-clima">Clima esperado</Label>
            <Input id="do-clima" className="tap" value={d.climaEsperado ?? ""} disabled={!editable} onChange={(e) => setD({ ...d, climaEsperado: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="do-acc">Restricciones de acceso</Label>
            <Input id="do-acc" className="tap" value={d.restriccionesAcceso ?? ""} disabled={!editable} onChange={(e) => setD({ ...d, restriccionesAcceso: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="do-hor">Horarios / turnos</Label>
            <Input id="do-hor" className="tap" value={d.horariosTurnos ?? ""} disabled={!editable} onChange={(e) => setD({ ...d, horariosTurnos: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="do-ros">Régimen de trabajo</Label>
            <Input id="do-ros" className="tap" value={d.rosterTrabajo ?? ""} disabled={!editable} onChange={(e) => setD({ ...d, rosterTrabajo: e.target.value })} />
          </div>
        </div>
        <div>
          <Label htmlFor="do-seg">Requisitos de seguridad del cliente</Label>
          <Textarea id="do-seg" className="min-h-12" value={d.requisitosSeguridad ?? ""} disabled={!editable} onChange={(e) => setD({ ...d, requisitosSeguridad: e.target.value })} />
        </div>
        {editable && <Button size="sm" className="tap" onClick={async () => { await guardar(d); toast.success("Características guardadas"); }}><Save aria-hidden="true" />Guardar características</Button>}
      </Tarjeta>

      {/* componentes */}
      <Tarjeta className="space-y-3">
        <div className="font-semibold text-sm">Componentes / áreas de la obra</div>
        <p className="text-xs text-muted-foreground">Vincula cada partida a un componente de la obra.</p>
        {componentesTab.map((c) => (
          <div key={c.id} className="rounded-lg border border-border/80 bg-card shadow-relate-sm p-3">
            <div className="font-semibold text-sm">{c.nombre}</div>
            <div className="text-xs text-muted-foreground">
              Partidas: {c.partidaIds.map((pid) => partidas.find((p) => p.id === pid)?.codigo).filter(Boolean).join(", ") || "—"}
            </div>
          </div>
        ))}
        {editable && (
          <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 items-end">
            <div>
              <Label htmlFor="comp-n">Nuevo componente</Label>
              <Input id="comp-n" className="tap" value={nuevoComp} onChange={(e) => setNuevoComp(e.target.value)} placeholder="Ej.: Malla de puesta a tierra" />
            </div>
            <div>
              <Label htmlFor="comp-p">Partida vinculada</Label>
              <Select value={nuevaPartidaComp} onValueChange={setNuevaPartidaComp}>
                <SelectTrigger id="comp-p" className="tap"><SelectValue placeholder="Seleccionar partida" /></SelectTrigger>
                <SelectContent>
                  {partidas.map((p) => <SelectItem key={p.id} value={p.id}>{p.codigo}. {p.nombre}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <Button size="sm" className="tap" onClick={async () => {
              if (!nuevoComp.trim() || !nuevaPartidaComp) { toast.error("Completa el nombre y la partida"); return; }
              const c: Componente = { id: uuid(), expedienteId: exp.id, nombre: nuevoComp.trim(), partidaIds: [nuevaPartidaComp] };
              await repo.guardarComponentes([...componentesTab, c], sesion, `Componente agregado: ${c.nombre}`);
              setComponentesTab(await repo.getComponentes().then((cs) => cs.filter((x) => x.expedienteId === exp.id)));
              setNuevoComp(""); setNuevaPartidaComp("");
              toast.success("Componente agregado");
            }}><Plus aria-hidden="true" />Agregar</Button>
          </div>
        )}
      </Tarjeta>

      {/* entregables */}
      <Tarjeta className="space-y-2">
        <div className="font-semibold text-sm">Entregables de liberación</div>
        {exp.entregables.map((e) => (
          <div key={e.id} className="campo-form border-b border-dashed py-2 last:border-0">
            <Label htmlFor={`entrega-${e.id}`}>{e.nombre}</Label>
            <Select value={e.estado} onValueChange={async (v) => {
              const entregables = exp.entregables.map((x) => (x.id === e.id ? { ...x, estado: v as typeof x.estado } : x));
              await repo.guardarExpediente({ ...exp, entregables }, sesion, `Entregable actualizado: ${e.nombre} → ${v}`);
              bump();
              toast.success("Entregable actualizado");
            }} disabled={!editable}>
              <SelectTrigger id={`entrega-${e.id}`} className="tap" aria-label={`Estado de ${e.nombre}`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="pendiente">Pendiente</SelectItem>
                <SelectItem value="en_revision">En revisión</SelectItem>
                <SelectItem value="entregado">Entregado</SelectItem>
              </SelectContent>
            </Select>
          </div>
        ))}
      </Tarjeta>

      {/* riesgos */}
      <Tarjeta className="space-y-3">
        <div className="font-semibold text-sm">Riesgos y plan de contingencia</div>
        {(d.riesgos ?? []).map((r) => (
          <div key={r.id} className="rounded-lg border border-border/80 bg-card shadow-relate-sm p-3 text-sm">
            <div><strong>Riesgo:</strong> {r.descripcion}</div>
            <div className="text-muted-foreground"><strong>Contingencia:</strong> {r.contingencia}</div>
          </div>
        ))}
        {editable && (
          <div className="grid sm:grid-cols-2 gap-2 items-end">
            <div>
              <Label htmlFor="rg-d">Riesgo</Label>
              <Input id="rg-d" className="tap" value={nuevoRiesgo.descripcion} onChange={(e) => setNuevoRiesgo({ ...nuevoRiesgo, descripcion: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="rg-c">Contingencia</Label>
              <Input id="rg-c" className="tap" value={nuevoRiesgo.contingencia} onChange={(e) => setNuevoRiesgo({ ...nuevoRiesgo, contingencia: e.target.value })} />
            </div>
            <Button size="sm" className="tap sm:col-span-2" onClick={() => {
              if (!nuevoRiesgo.descripcion.trim()) { toast.error("Describe el riesgo"); return; }
              const riesgos = [...(d.riesgos ?? []), { id: uuid(), ...nuevoRiesgo }];
              setD({ ...d, riesgos });
              guardar({ ...d, riesgos });
              setNuevoRiesgo({ descripcion: "", contingencia: "" });
              toast.success("Riesgo agregado");
            }}><Plus aria-hidden="true" />Agregar riesgo</Button>
          </div>
        )}
      </Tarjeta>
    </div>
  );
}

/* ---------- solicitudes de cambio (§F/H6) ---------- */

function SolicitudesTab({ exp, partidas, solicitudes, esJefeAsignado, editaPlan }: { exp: Expediente; partidas: Partida[]; solicitudes: SolicitudCambio[]; esJefeAsignado: boolean; editaPlan: boolean }) {
  const { sesion, bump } = useApp();
  const confirmar = useConfirmar();
  const [listaSC, setListaSC] = useState<SolicitudCambio[]>(solicitudes);
  const [partidaId, setPartidaId] = useState("");
  const [metrado, setMetrado] = useState("");
  const [motivo, setMotivo] = useState("");

  const crear = async () => {
    const p = partidas.find((x) => x.id === partidaId);
    if (!p) { toast.error("Selecciona la partida"); return; }
    const mp = Number(metrado.trim().replace(",", "."));
    if (!Number.isFinite(mp) || mp <= 0 || mp === p.metradoTotal) { toast.error("Ingresa un metrado positivo y distinto del actual."); return; }
    if (!motivo.trim()) { toast.error("Explica el motivo con evidencia"); return; }
    if (!await confirmar({ titulo: "Enviar solicitud de cambio", mensaje: `Se propondrá cambiar el metrado de ${p.codigo} de ${fmtNum(p.metradoTotal)} a ${fmtNum(mp)} ${p.unidad}.`, accion: "Enviar solicitud" })) return;
    const sc: SolicitudCambio = {
      id: uuid(), expedienteId: exp.id, partidaId, metradoPropuesto: mp,
      motivo: motivo.trim(), estado: "pendiente", porUsuarioId: sesion.id, resueltaPorId: null,
      fecha: new Date().toISOString(),
    };
    await repo.guardarSolicitudCambio(sc, sesion, `Solicitud de cambio: ${p.codigo} → metrado ${mp} ${p.unidad}`);
    setListaSC([...(await repo.getSolicitudesCambio()).filter((s) => s.expedienteId === exp.id)]);
    setMotivo("");
    setMetrado("");
    setPartidaId("");
    bump();
    toast.success("Solicitud de cambio enviada al Líder");
  };

  const resolver = async (sc: SolicitudCambio, estado: "aprobada" | "rechazada") => {
    if (!editaPlan) { toast.error("Solo el Líder resuelve solicitudes"); return; }
    const aprobar = estado === "aprobada";
    if (!await confirmar({
      titulo: aprobar ? "Aprobar cambio de metrado" : "Rechazar solicitud",
      mensaje: aprobar ? "Se emitirá una nueva versión de la línea base y se recalcularán los pesos de las partidas." : "Se conservará la línea base vigente y se cerrará la solicitud.",
      accion: aprobar ? "Aprobar y emitir" : "Rechazar", destructiva: !aprobar,
    })) return;
    const vigente = (await repo.getSolicitudesCambio()).find((s) => s.id === sc.id);
    if (!vigente || vigente.estado !== "pendiente") {
      setListaSC((await repo.getSolicitudesCambio()).filter((s) => s.expedienteId === exp.id));
      toast.error("Esta solicitud ya fue atendida.");
      return;
    }
    const lb = await repo.getLineaBaseVigente(exp.id);
    if (!lb) { toast.error("No se encontró la línea base vigente."); return; }
    if (estado === "aprobada") {
      // nueva revisión de línea base con el metrado propuesto
      const v2: LineaBase = {
        ...lb,
        ...revisarMetrado(lb, sc.partidaId, sc.metradoPropuesto),
        id: `lb-${exp.id}-${lb.version + 1}`, version: lb.version + 1, vigente: true,
        motivoRevision: sc.motivo, congeladaEn: new Date().toISOString(),
        versionLocal: 1,
      };
      await idbGuardarLineasVigentes(exp.id, v2);
      await repo.guardarLineaBase(v2, sesion, `Línea base v${v2.version} emitida por solicitud de cambio aprobada: ${sc.motivo.slice(0, 80)}`);
    }
    const actualizada: SolicitudCambio = {
      ...sc, estado, resueltaPorId: sesion.id, resolucion: sc.motivo,
      metradoAnterior: lb.partidas.find((p) => p.id === sc.partidaId)?.metrado,
    };
    await repo.guardarSolicitudCambio(actualizada, sesion, `Solicitud de cambio ${estado}`);
    bump();
    toast.success(estado === "aprobada" ? "Solicitud aprobada — nueva revisión de línea base emitida" : "Solicitud rechazada");
    setListaSC([...(await repo.getSolicitudesCambio()).filter((s) => s.expedienteId === exp.id)]);
  };

  return (
    <div className="space-y-4">
      {esJefeAsignado && (
        <Tarjeta className="space-y-3">
          <div className="font-semibold text-sm">Nueva solicitud de cambio</div>
          <p className="text-xs text-muted-foreground">Propón el nuevo metrado de una partida. El Líder de Proyecto revisará la solicitud antes de modificar la línea base.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="sc-p">Partida</Label>
              <Select value={partidaId} onValueChange={setPartidaId}>
                <SelectTrigger id="sc-p" className="tap"><SelectValue placeholder="Seleccionar" /></SelectTrigger>
                <SelectContent>
                  {partidas.map((p) => <SelectItem key={p.id} value={p.id}>{p.codigo}. {p.nombre} (metrado {fmtNum(p.metradoTotal)})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="sc-m">Metrado propuesto</Label>
              <Input id="sc-m" className="tap tnum" inputMode="decimal" value={metrado} onChange={(e) => setMetrado(e.target.value)} />
            </div>
          </div>
          <div>
            <div className={styles.acciones}>
              <Label htmlFor="sc-mot">Motivo y evidencia</Label>
              <AsistenteIA
                compacto
                tarea="solicitud-cambio"
                contexto={{
                  partida: partidas.find((x) => x.id === partidaId)?.nombre,
                  codigo: partidas.find((x) => x.id === partidaId)?.codigo,
                  metradoPropuesto: metrado,
                  obra: exp.nombre,
                }}
                onAplicar={setMotivo}
              />
            </div>
            <Textarea id="sc-mot" className="min-h-16" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </div>
          <Button className="tap" onClick={crear}><Send aria-hidden="true" />Enviar solicitud</Button>
        </Tarjeta>
      )}

      <div className="space-y-2">
        <h2 className="font-semibold text-sm">Solicitudes ({listaSC.length})</h2>
        {listaSC.length === 0 ? <Vacio>Sin solicitudes de cambio.</Vacio> : null}
        {listaSC.map((sc) => {
          const p = partidas.find((x) => x.id === sc.partidaId);
          return (
            <Tarjeta key={sc.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-sm">
                    {p?.codigo}. {p?.nombre} — metrado {fmtNum(metradoAnteriorDe(sc, p?.metradoTotal ?? 0))} → {fmtNum(sc.metradoPropuesto)} {p?.unidad}
                  </div>
                  <div className="text-xs text-muted-foreground">{sc.motivo}</div>
                  <div className="text-[11px] text-muted-foreground tnum">{fmtFecha(sc.fecha.slice(0, 10))} · por {sc.porUsuarioId}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <EstadoChip estado={sc.estado === "pendiente" ? "pendiente" : sc.estado === "aprobada" ? "conforme" : "observado"} />
                  {sc.estado === "pendiente" && editaPlan && (
                    <>
                      <Button size="sm" variant="success" className="tap" onClick={() => resolver(sc, "aprobada")}><Check aria-hidden="true" />Aprobar</Button>
                      <Button size="sm" variant="outline-danger" className="tap" onClick={() => resolver(sc, "rechazada")}><X aria-hidden="true" />Rechazar</Button>
                    </>
                  )}
                </div>
              </div>
            </Tarjeta>
          );
        })}
      </div>
    </div>
  );
}

/* helpers de escritura directa para resoluciones del Líder */
async function idbGuardarLineasVigentes(expedienteId: string, nueva: LineaBase) {
  const idb = await import("@/lib/pwa/db");
  const todas = await idb.todos<LineaBase>("lineasBase");
  const anteriores = todas.filter((x) => x.expedienteId === expedienteId && x.vigente).map((l) => ({ ...l, vigente: false }));
  await idb.guardarMuchos("lineasBase", [...anteriores, nueva]);
}
