"use client";

/*
 * E/H — Expedientes (§D–F del prompt adicional).
 * Lista por rol, asistente de 5 pasos del Líder, asignación/reasignación de
 * Jefe de Obra, detalle de la obra con lista de preparación y solicitudes de cambio.
 * Máquina de estados: BORRADOR → LISTO_PARA_ASIGNAR → ASIGNADO → EN_EJECUCION
 * ⇄ PARALIZADO → POR_CIERRE → CERRADO.
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { puedeEscribir, puedeVerExpediente, puedeEditarPlan } from "@/lib/pwa/domain/permisos";
import { construirCurvaS, resumenCurva } from "@/lib/pwa/domain/curvaS";
import { calcularPesosDesdePrecios, pesosValidos } from "@/lib/pwa/domain/avance";
import { totalSinIGV } from "@/lib/pwa/domain/costos";
import { metradoAnteriorDe, revisarMetrado } from "@/lib/pwa/domain/lineaBase";
import { fmtFecha, fmtPct, fmtNum, fmtUSD, uuid, sumarDias, hoyISO } from "@/lib/pwa/format";
import { AlertaTexto, BarraAvance, EstadoChip, FilaDato, Tarjeta, Vacio } from "./bits";
import AsistenteIA from "./AsistenteIA";
import ChatExpediente from "./ChatExpediente";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type {
  Componente, DetalleObra, Expediente, ExpedienteEstado, GrupoPartida, LineaBase,
  Partida, SolicitudCambio, Usuario,
} from "@/lib/pwa/types";
import { ETIQUETA_ROL } from "@/lib/pwa/types";

/* =================== lista =================== */

export default function ExpedientesPantalla({ expedienteId, pestaña }: { expedienteId?: string; pestaña?: string }) {
  const { sesion } = useApp();
  const [expedientes, setExpedientes] = useState<Expediente[]>([]);
  const [cargando, setCargando] = useState(true);
  const [nuevo, setNuevo] = useState(false);

  useEffect(() => {
    repo.getExpedientes().then((es) => {
      setExpedientes(es);
      setCargando(false);
    });
  }, []);

  if (expedienteId) {
    return <ExpedienteDetalle expedienteId={expedienteId} pestaña={pestaña} />;
  }

  if (nuevo) {
    return <AsistenteExpediente onListo={(id) => { setNuevo(false); window.location.hash = `#/expediente/${id}`; }} onCancelar={() => setNuevo(false)} />;
  }

  const visibles = expedientes.filter((e) => puedeVerExpediente(sesion, e));
  const puedeCrear = sesion.rol === "lider_proyecto";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--heading-ink)]">
            {sesion.rol === "jefe_obra" ? "Mis obras asignadas" : sesion.rol === "supervisor_frente" ? "Mi expediente" : "Expedientes"}
          </h1>
          <p className="text-sm text-muted-foreground">
            Flujo: adjudicación → expediente con plan y programación → asignación a Jefe de Obra → ejecución → Curva S.
          </p>
        </div>
        {puedeCrear && (
          <Button className="tap" onClick={() => setNuevo(true)}>Nuevo expediente</Button>
        )}
      </div>

      {cargando ? (
        <div className="py-10 text-center text-sm text-muted-foreground animate-pulse">Cargando expedientes…</div>
      ) : visibles.length === 0 ? (
        <Vacio>No hay expedientes visibles para tu rol.</Vacio>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visibles.map((e) => <TarjetaExpediente key={e.id} e={e} />)}
        </div>
      )}
    </div>
  );
}

function TarjetaExpediente({ e }: { e: Expediente }) {
  const { sesion } = useApp();
  const [avance, setAvance] = useState<number | null>(null);
  const [idc, setIdc] = useState<number | null>(null);

  useEffect(() => {
    (async () => {
      const [lb, rs] = await Promise.all([repo.getLineaBaseVigente(e.id), repo.getReportes()]);
      if (!lb) return;
      const curva = construirCurvaS(lb, rs.filter((r) => r.expedienteId === e.id));
      setAvance(curva.realAcumUltimoValidado);
      setIdc(curva.idcActual);
    })();
  }, [e.id]);

  return (
    <Tarjeta>
      <a href={`#/expediente/${e.id}`} className="block space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="font-semibold text-sm">{e.codigo}</span>
          <EstadoExpedienteChip estado={e.estado} />
        </div>
        <div className="font-semibold text-sm leading-snug">{e.nombre}</div>
        <div className="text-xs text-muted-foreground">{e.adjudicacion.cliente} · {e.adjudicacion.oc}</div>
        <div className="text-xs text-muted-foreground">{e.adjudicacion.ubicacion}</div>
        {avance !== null && (
          <div className="text-xs tnum flex items-center gap-1.5 flex-wrap">Avance validado: {fmtPct(avance)} · IDC <span className="punto" aria-hidden="true" style={{ background: idc === null ? "#6b7280" : idc >= 1.02 ? "#16ca2e" : idc >= 0.98 ? "#145aff" : "#f26052" }} /> {idc?.toFixed(2) ?? "—"}</div>
        )}
        {avance !== null && <BarraAvance frac={avance} />}
        <div className="text-[11px] text-muted-foreground">
          {sesion.rol === "jefe_obra" ? "Responsable: tú" : e.jefeObraId ? "Con Jefe de Obra asignado" : "Sin Jefe de Obra — pendiente de asignación"}
        </div>
      </a>
    </Tarjeta>
  );
}

export function EstadoExpedienteChip({ estado }: { estado: ExpedienteEstado }) {
  const mapa: Record<string, { simbolo: string; texto: string; clase: string }> = {
    BORRADOR: { simbolo: "○", texto: "Borrador", clase: "estado-borrador" },
    LISTO_PARA_ASIGNAR: { simbolo: "◐", texto: "Listo para asignar", clase: "estado-enviado" },
    ASIGNADO: { simbolo: "●", texto: "Asignado", clase: "estado-sincronizado" },
    EN_EJECUCION: { simbolo: "●", texto: "En ejecución", clase: "estado-validado" },
    PARALIZADO: { simbolo: "!", texto: "Paralizado", clase: "estado-conflicto" },
    POR_CIERRE: { simbolo: "◐", texto: "Por cierre", clase: "estado-enviado" },
    CERRADO: { simbolo: "●", texto: "Cerrado", clase: "estado-validado" },
  };
  const m = mapa[estado] ?? mapa.BORRADOR;
  return <span className={`estado ${m.clase}`} role="status"><span aria-hidden="true">{m.simbolo}</span> {m.texto}</span>;
}

/* =================== asistente de expediente (§E) =================== */

interface PlanPartida { id: string; grupoId: string; codigo: string; descripcion: string; unidad: string; metrado: number; precioUnit: number; }

function AsistenteExpediente({ onListo, onCancelar }: { onListo: (id: string) => void; onCancelar: () => void }) {
  const { sesion } = useApp();
  const [paso, setPaso] = useState(0);
  const PASOS = ["Datos de adjudicación", "Plan económico", "Programación", "Pesos", "Revisión y creación"];
  const [adjudicacion, setAdjudicacion] = useState({
    cliente: "Cliente Minero (demo)", proceso: "", oc: "", fechaAdjudicacion: hoyISO(),
    fechaInicioPrevista: sumarDias(hoyISO(), 10), plazoDias: 20, garantiaMeses: 6, ubicacion: "",
  });
  const [nombre, setNombre] = useState("");
  const [grupos, setGrupos] = useState([
    { codigo: "1", nombre: "Obras preliminares y civiles", frente: "civil" as const },
    { codigo: "2", nombre: "Electromecánico", frente: "electromecanico" as const },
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

  const pesosGrupo = useMemo(
    () => calcularPesosDesdePrecios(partidas.map((p) => ({ id: p.id, precio: p.metrado * p.precioUnit }))),
    [partidas]
  );
  const cdPorGrupo = useMemo(() => {
    const m: Record<string, number> = {};
    for (const p of partidas) m[p.grupoId] = r2((m[p.grupoId] ?? 0) + p.metrado * p.precioUnit);
    return m;
  }, [partidas]);
  const pesoGrupo = useMemo(
    () => calcularPesosDesdePrecios(Object.entries(cdPorGrupo).map(([id, v]) => ({ id, precio: v }))),
    [cdPorGrupo]
  );

  const generarProgramado = () => {
    const n = adjudicacion.plazoDias || 1;
    setProgramado(Array.from({ length: n }, (_, i) => ({ dia: i + 1, programadoDia: r4(1 / n) })));
  };

  const importarJSON = () => {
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
      setPartidas(nuevas);
      toast.success(`${nuevas.length} partida(s) importada(s)`);
    } catch {
      toast.error("JSON inválido");
    }
  };

  const crear = async () => {
    // validaciones
    if (!nombre.trim() || !adjudicacion.proceso || !adjudicacion.oc) {
      toast.error("Completa los datos de adjudicación y el nombre de la obra");
      setPaso(0);
      return;
    }
    if (!partidas.length || cd <= 0) {
      toast.error("El plan económico necesita al menos una partida con precio");
      setPaso(1);
      return;
    }
    const codigos = new Set(partidas.map((p) => p.codigo));
    if (codigos.size !== partidas.length) {
      toast.error("Hay partidas duplicadas por código");
      setPaso(1);
      return;
    }
    if (!programado.length) {
      toast.error("Genera la programación antes de crear el expediente");
      setPaso(2);
      return;
    }
    const sumaProg = programado.reduce((s, p) => s + p.programadoDia, 0);
    if (Math.abs(sumaProg - 1) > 0.001) {
      toast.error(`La programación debe acumular 100 % (actual: ${fmtPct(sumaProg)})`);
      setPaso(2);
      return;
    }
    for (const g of grupos) {
      const ps = partidas.filter((p) => p.grupoId === g.codigo);
      if (!pesosValidos(ps.map((p) => pesosGrupo[p.id] ?? 0))) {
        toast.error(`El grupo ${g.codigo} no tiene partidas con costo válido`);
        setPaso(3);
        return;
      }
    }

    const expId = "exp-" + Date.now().toString(36);
    const codigo = `EXP-2026-${String(Math.floor(Math.random() * 800) + 100).padStart(3, "0")}`;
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
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--heading-ink)]">Nuevo expediente</h1>
        <Button variant="outline" className="tap" onClick={onCancelar}>← Cancelar</Button>
      </div>
      <div className="grid grid-cols-5 gap-1" role="progressbar" aria-valuemin={1} aria-valuemax={5} aria-valuenow={paso + 1}>
        {PASOS.map((t, i) => (
          <button key={t} onClick={() => setPaso(i)} aria-label={`Paso ${i + 1}: ${t}`} className={`h-2 rounded-full ${i <= paso ? "bg-royal-signal" : "bg-secondary"}`} aria-current={i === paso ? "step" : undefined} />
        ))}
      </div>
      <div className="text-xs text-muted-foreground">Paso {paso + 1} de 5 — {PASOS[paso]}</div>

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
              <Label htmlFor="ex-fini">Inicio previsto (+10 días de la OC)</Label>
              <Input id="ex-fini" type="date" className="tap tnum" value={adjudicacion.fechaInicioPrevista} onChange={(e) => setAdjudicacion({ ...adjudicacion, fechaInicioPrevista: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="ex-plazo">Plazo (días calendario)</Label>
              <Input id="ex-plazo" inputMode="numeric" className="tap tnum" value={String(adjudicacion.plazoDias)} onChange={(e) => setAdjudicacion({ ...adjudicacion, plazoDias: parseInt(e.target.value) || 0 })} />
            </div>
            <div>
              <Label htmlFor="ex-gar">Garantía (meses)</Label>
              <Input id="ex-gar" inputMode="numeric" className="tap tnum" value={String(adjudicacion.garantiaMeses)} onChange={(e) => setAdjudicacion({ ...adjudicacion, garantiaMeses: parseInt(e.target.value) || 0 })} />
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
          <Tarjeta className="space-y-2">
            <Label htmlFor="ex-grupos">Grupos del plan (código: nombre | frente civil/electromecanico — uno por línea)</Label>
            <Textarea id="ex-grupos" className="min-h-16" value={grupos.map((g) => `${g.codigo}: ${g.nombre} | ${g.frente}`).join("\n")} onChange={(e) => setGrupos(e.target.value.split("\n").filter(Boolean).map((l) => {
              const [codnom, frente] = l.split("|").map((s) => s.trim());
              const [codigo, nombre] = codnom.split(":").map((s) => s.trim());
              return { codigo: codigo ?? "1", nombre: nombre ?? "Grupo", frente: frente === "electromecanico" ? "electromecanico" as const : "civil" as const };
            }))} />
          </Tarjeta>
          <Tarjeta className="overflow-x-auto">
            <table className="tabla-monocroma min-w-[720px]" aria-label="Partidas del plan económico">
              <thead>
                <tr><th>Grupo</th><th>Código</th><th className="text-left">Descripción</th><th>Und.</th><th>Metrado</th><th>Precio unit.</th><th>Parcial</th><th /></tr>
              </thead>
              <tbody>
                {partidas.map((p, i) => (
                  <tr key={p.id}>
                    <td>
                      <Select value={p.grupoId} onValueChange={(v) => setPartidas(partidas.map((x, j) => (j === i ? { ...x, grupoId: v } : x)))}>
                        <SelectTrigger className="h-8 w-16" aria-label={`Grupo de partida ${i + 1}`}><SelectValue /></SelectTrigger>
                        <SelectContent>{grupos.map((g) => <SelectItem key={g.codigo} value={g.codigo}>{g.codigo}</SelectItem>)}</SelectContent>
                      </Select>
                    </td>
                    <td><Input className="h-8 w-20 tnum" value={p.codigo} onChange={(e) => setPartidas(partidas.map((x, j) => (j === i ? { ...x, codigo: e.target.value } : x)))} aria-label={`Código ${i + 1}`} /></td>
                    <td><Input className="h-8 w-56" value={p.descripcion} onChange={(e) => setPartidas(partidas.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)))} aria-label={`Descripción ${i + 1}`} /></td>
                    <td><Input className="h-8 w-16" value={p.unidad} onChange={(e) => setPartidas(partidas.map((x, j) => (j === i ? { ...x, unidad: e.target.value } : x)))} aria-label={`Unidad ${i + 1}`} /></td>
                    <td><Input className="h-8 w-20 tnum text-right" inputMode="decimal" value={String(p.metrado)} onChange={(e) => setPartidas(partidas.map((x, j) => (j === i ? { ...x, metrado: parseFloat(e.target.value) || 0 } : x)))} aria-label={`Metrado ${i + 1}`} /></td>
                    <td><Input className="h-8 w-24 tnum text-right" inputMode="decimal" value={String(p.precioUnit)} onChange={(e) => setPartidas(partidas.map((x, j) => (j === i ? { ...x, precioUnit: parseFloat(e.target.value) || 0 } : x)))} aria-label={`Precio ${i + 1}`} /></td>
                    <td className="tnum text-right">{fmtUSD(p.metrado * p.precioUnit)}</td>
                    <td><Button size="sm" variant="ghost" className="tap" onClick={() => setPartidas(partidas.filter((_, j) => j !== i))} aria-label={`Quitar partida ${i + 1}`}>✕</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Tarjeta>
          <div className="flex flex-wrap gap-2 justify-between items-start">
            <div className="flex flex-col gap-2">
              <Button size="sm" variant="outline" className="tap" onClick={() => setPartidas([...partidas, { id: uuid(), grupoId: grupos[0]?.codigo ?? "1", codigo: "", descripcion: "", unidad: "glb", metrado: 1, precioUnit: 0 }])}>Agregar partida</Button>
              <details className="rounded-xl border border-border/80 bg-card shadow-relate-sm p-3 max-w-md">
                <summary className="text-xs font-semibold cursor-pointer">Importar desde JSON</summary>
                <Textarea className="min-h-24 mt-2 text-xs" placeholder='[{"grupo":"1","codigo":"1.1","descripcion":"…","unidad":"m3","metrado":10,"precioUnit":48.5}]' value={importar} onChange={(e) => setImportar(e.target.value)} aria-label="JSON de partidas" />
                <Button size="sm" className="tap mt-2" onClick={importarJSON}>Importar partidas</Button>
              </details>
            </div>
            <Tarjeta className="w-full sm:w-80">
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
            <Button size="sm" className="tap" onClick={generarProgramado} disabled={!adjudicacion.plazoDias}>Distribuir uniformemente ({adjudicacion.plazoDias} días)</Button>
            <span className="text-sm tnum">
              Σ = {fmtPct(programado.reduce((s, p) => s + p.programadoDia, 0))}
            </span>
          </div>
          {programado.length === 0 ? (
            <Vacio>Genera la programación con «Distribuir uniformemente» o ajusta los porcentajes por día.</Vacio>
          ) : (
            <div className="grid grid-cols-5 sm:grid-cols-8 gap-2 max-h-72 overflow-y-auto">
              {programado.map((p, i) => (
                <div key={p.dia}>
                  <Label className="text-[10px]" htmlFor={`pd-${i}`}>Día {p.dia}</Label>
                  <Input id={`pd-${i}`} className="h-9 tnum text-right" inputMode="decimal" value={String(r4(p.programadoDia * 100))} onChange={(e) => {
                    const v = (parseFloat(e.target.value) || 0) / 100;
                    setProgramado(programado.map((x, j) => (j === i ? { ...x, programadoDia: v } : x)));
                  }} />
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">Los valores se ingresan en porcentaje diario; el acumulado final debe sumar 100 %.</p>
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
            Regla: pesoPartida = costoPartida / costoGrupo; pesoGrupo = costoGrupo / costoDirecto. Σ debe ser 100 %.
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
          <Button size="lg" className="tap w-full text-base" onClick={crear}>Crear expediente</Button>
        </div>
      )}

      <div className="flex items-center justify-between">
        <Button variant="outline" className="tap" disabled={paso === 0} onClick={() => setPaso((x) => Math.max(0, x - 1))}>← Anterior</Button>
        <Button className="tap" disabled={paso === 4} onClick={() => setPaso((x) => Math.min(4, x + 1))}>Siguiente →</Button>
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

function ExpedienteDetalle({ expedienteId, pestaña }: { expedienteId: string; pestaña?: string }) {
  const { sesion, bump, version } = useApp();
  const [exp, setExp] = useState<Expediente | null>(null);
  const [lb, setLb] = useState<LineaBase | null>(null);
  const [partidas, setPartidas] = useState<Partida[]>([]);
  const [grupos, setGrupos] = useState<GrupoPartida[]>([]);
  const [componentes, setComponentes] = useState<Componente[]>([]);
  const [solicitudes, setSolicitudes] = useState<SolicitudCambio[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>((pestaña as typeof TABS[number][0]) ?? "resumen");
  const [denegado, setDenegado] = useState(false);

  useEffect(() => {
    (async () => {
      const e = await repo.getExpediente(expedienteId);
      if (!e) { setDenegado(true); return; }
      if (!puedeVerExpediente(sesion, e)) {
        setDenegado(true);
        await repo.registrarBitacora(sesion, "expedientes", expedienteId, "permiso", `Intento de acceso directo denegado a ${e.codigo}`);
        return;
      }
      setExp(e);
      setLb((await repo.getLineaBaseVigente(expedienteId)) ?? null);
      setPartidas(await repo.getPartidas(expedienteId));
      setGrupos(await repo.getGrupos(expedienteId));
      setComponentes((await repo.getComponentes()).filter((c) => c.expedienteId === expedienteId));
      setSolicitudes((await repo.getSolicitudesCambio()).filter((s) => s.expedienteId === expedienteId));
      setUsuarios(await repo.getUsuarios());
    })();
    /* `version` cambia con cada escritura: sin releer aquí, el siguiente
       guardado parte de un expediente antiguo y pisa el anterior. */
  }, [expedienteId, version]);

  if (denegado) {
    return (
      <div className="rounded-xl border border-border/80 bg-card shadow-relate-sm p-8 max-w-md mx-auto text-center space-y-3 mt-10">
        <div className="text-3xl text-coral-lost" aria-hidden="true">!</div>
        <h1 className="text-lg font-semibold">Sin permiso</h1>
        <p className="text-sm text-muted-foreground">
          Este expediente no está asignado a tu usuario o tu rol no puede verlo. El intento quedó registrado en la bitácora.
        </p>
        <Button className="tap" onClick={() => (window.location.hash = "#/panel")}>Ir al panel</Button>
      </div>
    );
  }
  if (!exp || !lb) return <div className="py-16 text-center text-sm text-muted-foreground animate-pulse">Cargando expediente…</div>;

  const esJefeAsignado = puedeEscribir(sesion, exp);
  const editaPlan = puedeEditarPlan(sesion, exp) && ["BORRADOR", "LISTO_PARA_ASIGNAR"].includes(exp.estado);
  const tabs = (sesion.rol === "jefe_obra" || sesion.rol === "supervisor_frente" ? TABS.filter(([k]) => k !== "asignacion") : TABS) as readonly (readonly [string, string])[];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">{exp.codigo} · {exp.adjudicacion.oc} · {exp.adjudicacion.cliente}</div>
          <h1 className="text-xl font-semibold leading-tight">{exp.nombre}</h1>
          <div className="text-xs text-muted-foreground">{exp.adjudicacion.ubicacion} · Inicio {fmtFecha(exp.adjudicacion.fechaInicioPrevista)} · {exp.adjudicacion.plazoDias} días</div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <EstadoExpedienteChip estado={exp.estado} />
          <span className="text-[11px] text-muted-foreground">Línea base v{lb.version} · Total {fmtUSD(totalSinIGV(lb))} (sin IGV)</span>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 rounded-full border border-border/80 bg-card shadow-relate-sm p-1" role="tablist" aria-label="Secciones del expediente">
        {tabs.map(([k, t]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k as typeof TABS[number][0])}
            className={`px-3 py-2 text-sm tap rounded-full ${tab === k ? "bg-royal-signal text-white font-semibold" : "hover:bg-secondary"}`}>
            {t}
          </button>
        ))}
      </div>

      {tab === "resumen" && <Resumen exp={exp} lb={lb} partidas={partidas} grupos={grupos} esJefeAsignado={esJefeAsignado} editaPlan={editaPlan} />}
      {tab === "plan" && <PlanTab exp={exp} lb={lb} partidas={partidas} grupos={grupos} editaPlan={editaPlan} />}
      {tab === "asignacion" && <AsignacionTab exp={exp} usuarios={usuarios} />}
      {tab === "detalle" && <DetalleObraTab exp={exp} partidas={partidas} componentes={componentes} esJefeAsignado={esJefeAsignado} />}
      {tab === "solicitudes" && <SolicitudesTab exp={exp} partidas={partidas} solicitudes={solicitudes} esJefeAsignado={esJefeAsignado} editaPlan={puedeEditarPlan(sesion, exp)} />}

      <div className="flex justify-end">
        {/* El botón «Volver» y las migas de pan son globales (BarraRetroceso en AppRoot). */}
      </div>
    </div>
  );
}

/* ---------- resumen ---------- */

function Resumen({ exp, lb, partidas, grupos, esJefeAsignado, editaPlan }: { exp: Expediente; lb: LineaBase; partidas: Partida[]; grupos: GrupoPartida[]; esJefeAsignado: boolean; editaPlan: boolean }) {
  const { hoy } = useApp();
  const [curva, setCurva] = useState<ReturnType<typeof construirCurvaS> | null>(null);
  const [pendientesValidar, setPendientesValidar] = useState(0);
  const [chatAbierto, setChatAbierto] = useState(false);

  useEffect(() => {
    (async () => {
      const rs = (await repo.getReportes()).filter((r) => r.expedienteId === exp.id);
      setCurva(construirCurvaS(lb, rs));
      setPendientesValidar(rs.filter((r) => r.estado === "enviado").length);
    })();
  }, [exp.id, lb]);

  return (
    <div className="space-y-4">
      {curva && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Tarjeta><FilaDato etiqueta="Estado"><span className="inline-flex items-center gap-1.5 font-semibold"><span className="punto" aria-hidden="true" style={{ background: curva.etiqueta === "Atrasado" ? "#f26052" : curva.etiqueta === "Adelantado" ? "#16ca2e" : curva.etiqueta === "En plazo" ? "#145aff" : "#6b7280" }} />{curva.etiqueta}</span></FilaDato></Tarjeta>
          <Tarjeta><FilaDato etiqueta="Avance validado">{fmtPct(curva.realAcumUltimoValidado ?? 0)}</FilaDato><FilaDato etiqueta="Programado hoy">{fmtPct(resumenCurva(curva, hoy).programadoHoy)}</FilaDato></Tarjeta>
          <Tarjeta><FilaDato etiqueta="IDC">{curva.idcActual?.toFixed(2) ?? "—"}</FilaDato><FilaDato etiqueta="Desvío">{curva.desvioPpActual !== null ? `${curva.desvioPpActual > 0 ? "+" : ""}${(curva.desvioPpActual * 100).toFixed(2)} pp` : "—"}</FilaDato></Tarjeta>
          <Tarjeta><FilaDato etiqueta="Valor ganado">{fmtUSD(curva.valorGanado)}</FilaDato><FilaDato etiqueta="Valor planificado">{fmtUSD(curva.valorPlanificado)}</FilaDato></Tarjeta>
        </div>
      )}
      <Tarjeta>
        <FilaDato etiqueta="Licitación / OC">{exp.adjudicacion.proceso} · {exp.adjudicacion.oc}</FilaDato>
        <FilaDato etiqueta="Adjudicación">{fmtFecha(exp.adjudicacion.fechaAdjudicacion)}</FilaDato>
        <FilaDato etiqueta="Plazo / garantía">{exp.adjudicacion.plazoDias} días · {exp.adjudicacion.garantiaMeses} meses</FilaDato>
        <FilaDato etiqueta="Costo directo">{fmtUSD(lb.costoDirecto)}</FilaDato>
        <FilaDato etiqueta="Total (sin IGV)">{fmtUSD(totalSinIGV(lb))}</FilaDato>
        <FilaDato etiqueta="Partidas / grupos">{partidas.length} / {grupos.length}</FilaDato>
        <FilaDato etiqueta="Reportes por validar">{pendientesValidar}</FilaDato>
      </Tarjeta>
      {curva && <Tarjeta><GraficoMini puntos={curva.puntos} /></Tarjeta>}
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" className="tap"><a href="#/curva-s">Ver Curva S completa</a></Button>
        <Button size="sm" variant="outline" className="tap gap-1.5 border-royal-signal/40 text-royal-signal hover:bg-lavender-wash hover:text-royal-signal" onClick={() => setChatAbierto(true)}>
          <span aria-hidden="true">✦</span> Consultar con IA
        </Button>
        {esJefeAsignado && <Button asChild size="sm" variant="outline" className="tap"><a href="#/reportes">Ir a reportes diarios</a></Button>}
        {editaPlan && exp.estado === "LISTO_PARA_ASIGNAR" && <Button asChild size="sm" variant="outline" className="tap"><a href="#/expediente">Asignar Jefe de Obra</a></Button>}
      </div>
      <ChatExpediente abierto={chatAbierto} onCerrar={() => setChatAbierto(false)} expediente={exp} />
    </div>
  );
}

function GraficoMini({ puntos }: { puntos: { dia: number; programadoAcum: number; realAcum: number | null }[] }) {
  const W = 640, H = 160, M = { sup: 10, der: 10, inf: 16, izq: 34 };
  const yMax = 1;
  const x = (d: number) => M.izq + ((d - 1) / Math.max(1, puntos.length - 1)) * (W - M.izq - M.der);
  const y = (v: number) => H - M.inf - (v / yMax) * (H - M.sup - M.inf);
  const prog = puntos.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.dia).toFixed(1)},${y(p.programadoAcum).toFixed(1)}`).join(" ");
  const reales = puntos.filter((p) => p.realAcum !== null);
  const real = reales.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.dia).toFixed(1)},${y(p.realAcum!).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Mini Curva S del expediente">
      {[0.25, 0.5, 0.75, 1].map((v) => (
        <g key={v}>
          <line x1={M.izq} x2={W - M.der} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={0.12} />
          <text x={M.izq - 4} y={y(v) + 3} textAnchor="end" fontSize={8} fillOpacity={0.5}>{(v * 100).toFixed(0)}%</text>
        </g>
      ))}
      <path d={prog} fill="none" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="5 4" />
      {reales.length > 1 && <path d={real} fill="none" stroke="#145aff" strokeWidth={2.2} />}
      {reales.map((p) => <circle key={p.dia} cx={x(p.dia)} cy={y(p.realAcum!)} r={2.5} fill="#145aff" />)}
    </svg>
  );
}

/* ---------- plan y programación ---------- */

function PlanTab({ exp, lb, partidas, grupos, editaPlan }: { exp: Expediente; lb: LineaBase; partidas: Partida[]; grupos: GrupoPartida[]; editaPlan: boolean }) {
  const { sesion, bump } = useApp();
  const ejecutado = new Map<string, number>();
  void ejecutado;
  return (
    <div className="space-y-4">
      {!editaPlan && (
        <AlertaTexto>
          Línea base v{lb.version} congelada {lb.congeladaEn ? fmtFecha(lb.congeladaEn.slice(0, 10)) : ""}. El plan no es editable en ejecución: usa «Solicitudes de cambio» (Jefe de Obra) o «Emitir revisión» (Líder).
        </AlertaTexto>
      )}
      <Tarjeta className="overflow-x-auto max-h-96 overflow-y-auto">
        <table className="tabla-monocroma min-w-[760px]" aria-label="Plan económico de la línea base">
          <thead className="sticky top-0 bg-card">
            <tr><th>Código</th><th className="text-left">Partida</th><th>Frente</th><th>Und.</th><th>Metrado</th><th>Precio unit.</th><th>Parcial</th><th>Peso en grupo</th><th>Peso en obra</th></tr>
          </thead>
          <tbody>
            {grupos.map((g) => (
              <Tareas key={g.id}>
                <tr className="bg-secondary/60">
                  <td className="tnum font-semibold">{g.codigo}</td>
                  <td className="font-semibold">{g.nombre}</td>
                  <td className="text-xs">{g.frente === "civil" ? "Civil/montaje" : "Electromec."}</td>
                  <td>—</td><td>—</td><td>—</td>
                  <td className="tnum">{fmtUSD(r2(partidas.filter((p) => p.grupoId === g.id).reduce((s, p) => s + p.precioRef, 0)))}</td>
                  <td className="tnum">Σ {fmtPct(partidas.filter((p) => p.grupoId === g.id).reduce((s, p) => s + p.pesoEnGrupo, 0), 2)}</td>
                  <td className="tnum font-semibold">{fmtPct(g.peso, 2)}</td>
                </tr>
                {partidas.filter((p) => p.grupoId === g.id).map((p) => (
                  <tr key={p.id}>
                    <td className="tnum pl-6">{p.codigo}</td>
                    <td>{p.nombre}</td><td /><td className="tnum">{p.unidad}</td>
                    <td className="tnum">{fmtNum(p.metradoTotal)}</td>
                    <td className="tnum">{fmtUSD(r2(p.precioRef / (p.metradoTotal || 1)))}</td>
                    <td className="tnum">{fmtUSD(p.precioRef)}</td>
                    <td className="tnum">{fmtPct(p.pesoEnGrupo, 2)}</td>
                    <td className="tnum text-muted-foreground">{fmtPct(g.peso * p.pesoEnGrupo, 2)}</td>
                  </tr>
                ))}
              </Tareas>
            ))}
          </tbody>
        </table>
      </Tarjeta>
      {editaPlan && exp.estado !== "CERRADO" && (
        <AlertaTexto>
          Modo edición de plan (solo antes de asignar). Al guardar se recalculan los pesos automáticos y se valida que Σ = 100 %.
        </AlertaTexto>
      )}
      <div className="text-xs text-muted-foreground">
        Gastos generales {lb.gastosGeneralesPct} % · Utilidad {lb.utilidadPct} % · Total sin IGV {fmtUSD(totalSinIGV(lb))}
      </div>
      {editaPlan && (
        <Button size="sm" className="tap" onClick={async () => {
          const totalPesos = grupos.reduce((s, g) => s + g.peso, 0);
          if (!pesosValidos([totalPesos])) {
            toast.error("Los pesos de grupos no suman 100 %");
            return;
          }
          await repo.guardarExpediente(exp, sesion, "Plan del expediente guardado (pre-asignación)");
          bump();
          toast.success("Plan guardado");
        }}>Guardar plan (pre-asignación)</Button>
      )}
    </div>
  );
}

function Tareas({ children }: { children: React.ReactNode }) { return <>{children}</>; }

/* ---------- asignación ---------- */

function AsignacionTab({ exp, usuarios }: { exp: Expediente; usuarios: Usuario[] }) {
  const { sesion, bump } = useApp();
  const jefes = usuarios.filter((u) => u.rol === "jefe_obra" && u.activo);
  const supervisores = usuarios.filter((u) => u.rol === "supervisor_frente" && u.activo);
  const [jefesSel, setJefesSel] = useState<string[]>(exp.jefesObraIds ?? (exp.jefeObraId ? [exp.jefeObraId] : []));
  const [supsSel, setSupsSel] = useState<string[]>(exp.supervisoresIds ?? []);
  const [motivo, setMotivo] = useState("");
  const puede = sesion.rol === "lider_proyecto" && exp.liderId === sesion.id || sesion.rol === "administrador";

  const alternar = (lista: string[], id: string, set: (v: string[]) => void) =>
    set(lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id]);

  const asignar = async () => {
    if (!jefesSel.length && !supsSel.length) { toast.error("Selecciona al menos un Jefe de Obra o Supervisor"); return; }
    if (!motivo.trim()) { toast.error("Escribe el motivo de la asignación/reasignación"); return; }
    await repo.asignarEquipo(exp, jefesSel, supsSel, motivo.trim(), sesion);
    setMotivo("");
    bump();
    toast.success(`Equipo asignado: ${jefesSel.length} jefe(s) y ${supsSel.length} supervisor(es) — línea base congelada`);
    window.location.reload();
  };

  const nombre = (id: string | null | undefined) => usuarios.find((u) => u.id === id)?.nombre ?? "—";

  /* chip seleccionable con estado visual claro (selección múltiple, observación 4) */
  const Chip = ({ activo, onClick, titulo, sub }: { activo: boolean; onClick: () => void; titulo: string; sub: string }) => (
    <button
      type="button"
      onClick={onClick}
      disabled={!puede}
      aria-pressed={activo}
      className={`text-left rounded-xl border px-3 py-2 transition-all tap disabled:opacity-50 ${
        activo
          ? "border-[#145aff]/60 bg-lavender-wash shadow-[0_2px_10px_-4px_rgba(20,90,255,0.4)]"
          : "border-border bg-card hover:bg-secondary"
      }`}
    >
      <div className="flex items-center gap-1.5 text-xs font-semibold">
        <span
          aria-hidden="true"
          className={`flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border text-[9px] leading-none ${activo ? "border-[#145aff] bg-[#145aff] text-white" : "border-border"}`}
        >
          {activo ? "✓" : ""}
        </span>
        <span className="truncate">{titulo}</span>
      </div>
      <div className="text-[11px] text-muted-foreground truncate mt-0.5">{sub}</div>
    </button>
  );

  return (
    <div className="space-y-4">
      <AlertaTexto>
        Asignación múltiple: un expediente puede tener varios <strong>jefes de obra</strong> y varios <strong>supervisores de frente</strong>,
        por las especialidades involucradas, el alcance, la duración y los relevos del proyecto. Cada persona agregada gana acceso
        de inmediato; al reasignar, quienes salen lo pierden — lo ya registrado conserva su autor y queda en bitácora.
      </AlertaTexto>

      <Tarjeta className="space-y-3">
        <div className="font-semibold text-sm">Asignar / reasignar equipo del expediente</div>

        <div>
          <Label>Jefes de Obra ({jefesSel.length} seleccionado(s))</Label>
          <div className="grid sm:grid-cols-2 gap-2 mt-1.5">
            {jefes.map((j) => (
              <Chip key={j.id} activo={jefesSel.includes(j.id)} onClick={() => alternar(jefesSel, j.id, setJefesSel)} titulo={j.nombre} sub={ETIQUETA_ROL[j.rol]} />
            ))}
            {jefes.length === 0 && <p className="text-xs text-muted-foreground">Sin jefes de obra activos.</p>}
          </div>
        </div>

        <div>
          <Label>Supervisores de frente ({supsSel.length} seleccionado(s))</Label>
          <div className="grid sm:grid-cols-2 gap-2 mt-1.5">
            {supervisores.map((s) => (
              <Chip
                key={s.id}
                activo={supsSel.includes(s.id)}
                onClick={() => alternar(supsSel, s.id, setSupsSel)}
                titulo={s.nombre}
                sub={`${ETIQUETA_ROL[s.rol]} · ${s.frente === "electromecanico" ? "Electromecánico" : "Civil y montaje"}`}
              />
            ))}
            {supervisores.length === 0 && <p className="text-xs text-muted-foreground">Sin supervisores activos.</p>}
          </div>
        </div>

        <div>
          <Label htmlFor="as-motivo">Motivo</Label>
          <Input id="as-motivo" className="tap" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Asignación inicial / reasignación por disponibilidad / relevo de turno" disabled={!puede} />
        </div>

        <Button className="tap" onClick={asignar} disabled={!puede}>Asignar equipo y congelar línea base</Button>
        {!puede && <p className="text-xs text-muted-foreground">Solo el Líder de Proyecto dueño del expediente (o el Administrador) puede asignar.</p>}
      </Tarjeta>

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

function DetalleObraTab({ exp, partidas, componentes, esJefeAsignado }: { exp: Expediente; partidas: Partida[]; componentes: Componente[]; esJefeAsignado: boolean }) {
  const { sesion, bump } = useApp();
  const [d, setD] = useState<DetalleObra>(exp.detalleObra);
  const [componentesTab, setComponentesTab] = useState<Componente[]>(componentes);
  const [nuevoComp, setNuevoComp] = useState("");
  const [nuevaPartidaComp, setNuevaPartidaComp] = useState("");
  const [nuevoRiesgo, setNuevoRiesgo] = useState({ descripcion: "", contingencia: "" });

  const checklistItems: [keyof DetalleObra["checklist"], string, boolean][] = [
    ["caracteristicas", "Características generales", Boolean(d.descripcion && d.ubicacionTexto)],
    ["componentes", "Componentes / áreas de la obra", componentesTab.length > 0 && partidas.every((p) => componentesTab.some((c) => c.partidaIds.includes(p.id)))],
    ["frentes", "Frentes de trabajo", true],
    ["cuadrillas", "Cuadrillas y personal", true],
    ["recursos", "Recursos previstos", true],
    ["entregables", "Entregables de liberación", exp.entregables.length > 0],
    ["riesgos", "Riesgos y plan de contingencia", (d.riesgos?.length ?? 0) > 0],
  ];
  const completo = checklistItems.every(([, , ok]) => ok);

  const guardar = async (nuevoDetalle: DetalleObra) => {
    setD(nuevoDetalle);
    await repo.guardarExpediente({ ...exp, detalleObra: nuevoDetalle }, sesion, "Detalle de la obra actualizado");
    bump();
  };

  const aceptar = async () => {
    if (!completo) {
      const faltan = checklistItems.filter(([, , ok]) => !ok).map(([, t]) => t);
      toast.error(`Falta completar: ${faltan.join(", ")}`);
      return;
    }
    await guardar({ ...d, completo: true, checklist: Object.fromEntries(checklistItems.map(([k]) => [k, true])) as DetalleObra["checklist"], aceptadaEn: new Date().toISOString() });
    await repo.guardarExpediente({ ...exp, detalleObra: { ...d, completo: true, checklist: Object.fromEntries(checklistItems.map(([k]) => [k, true])) as DetalleObra["checklist"], aceptadaEn: new Date().toISOString() }, estado: "EN_EJECUCION" }, sesion, "Detalle de la obra aceptado — expediente pasa a EN_EJECUCION");
    bump();
    toast.success("Detalle aceptado — expediente en ejecución ●");
    window.location.reload();
  };

  const editable = esJefeAsignado && ["ASIGNADO", "EN_EJECUCION", "PARALIZADO"].includes(exp.estado);

  return (
    <div className="space-y-4">
      {/* lista de preparación */}
      <Tarjeta className="space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="font-semibold text-sm">Lista de verificación de preparación</div>
          <span className={`estado ${completo ? "estado-sincronizado" : "estado-borrador"}`}>{completo ? "✓ Completa" : "Incompleta"}</span>
        </div>
        <ul className="text-sm space-y-1">
          {checklistItems.map(([k, t, ok]) => (
            <li key={k} className="flex items-center gap-2"><span aria-hidden="true">{ok ? "●" : "○"}</span><span className="punto" aria-hidden="true" style={{ background: ok ? "#16ca2e" : "#6b7280" }} />{t}</li>
          ))}
        </ul>
        <Button className="tap w-full" onClick={aceptar} disabled={!editable || exp.estado !== "ASIGNADO" || !completo} title={exp.estado !== "ASIGNADO" ? (exp.estado === "EN_EJECUCION" ? "La obra ya está en ejecución" : `Estado actual: ${exp.estado}`) : !completo ? "Completa todas las secciones de la lista de preparación" : undefined}>
          {exp.estado === "EN_EJECUCION" ? "● En ejecución (aceptado)" : "Aceptar y comenzar ejecución"}
        </Button>
        {exp.estado === "ASIGNADO" && !completo && (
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
            <Label htmlFor="do-ubi">Ubicación (texto)</Label>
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
            <Label htmlFor="do-ros">Roster de trabajo</Label>
            <Input id="do-ros" className="tap" value={d.rosterTrabajo ?? ""} disabled={!editable} onChange={(e) => setD({ ...d, rosterTrabajo: e.target.value })} />
          </div>
        </div>
        <div>
          <Label htmlFor="do-seg">Requisitos de seguridad del cliente</Label>
          <Textarea id="do-seg" className="min-h-12" value={d.requisitosSeguridad ?? ""} disabled={!editable} onChange={(e) => setD({ ...d, requisitosSeguridad: e.target.value })} />
        </div>
        {editable && <Button size="sm" className="tap" onClick={() => guardar(d)}>Guardar características</Button>}
      </Tarjeta>

      {/* componentes */}
      <Tarjeta className="space-y-3">
        <div className="font-semibold text-sm">Componentes / áreas de la obra</div>
        <p className="text-xs text-muted-foreground">Cada partida de la línea base pertenece a un componente; ninguna queda sin componente.</p>
        {componentesTab.map((c) => (
          <div key={c.id} className="rounded-lg border border-border/80 bg-card shadow-relate-sm p-3">
            <div className="font-semibold text-sm">{c.nombre}</div>
            <div className="text-xs text-muted-foreground">
              Partidas: {c.partidaIds.map((pid) => partidas.find((p) => p.id === pid)?.codigo).filter(Boolean).join(", ") || "—"}
            </div>
          </div>
        ))}
        {editable && (
          <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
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
            }}>Agregar</Button>
          </div>
        )}
      </Tarjeta>

      {/* entregables */}
      <Tarjeta className="space-y-2">
        <div className="font-semibold text-sm">Entregables de liberación</div>
        {exp.entregables.map((e) => (
          <div key={e.id} className="flex items-center justify-between gap-2 border-b border-dashed py-1.5 last:border-0">
            <span className="text-sm">{e.nombre}</span>
            <Select value={e.estado} onValueChange={async (v) => {
              const entregables = exp.entregables.map((x) => (x.id === e.id ? { ...x, estado: v as typeof x.estado } : x));
              await repo.guardarExpediente({ ...exp, entregables }, sesion, `Entregable actualizado: ${e.nombre} → ${v}`);
              bump();
              toast.success("Entregable actualizado");
            }} disabled={!editable}>
              <SelectTrigger className="tap h-9 w-40" aria-label={`Estado de ${e.nombre}`}><SelectValue /></SelectTrigger>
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
            }}>Agregar riesgo</Button>
          </div>
        )}
      </Tarjeta>
    </div>
  );
}

/* ---------- solicitudes de cambio (§F/H6) ---------- */

function SolicitudesTab({ exp, partidas, solicitudes, esJefeAsignado, editaPlan }: { exp: Expediente; partidas: Partida[]; solicitudes: SolicitudCambio[]; esJefeAsignado: boolean; editaPlan: boolean }) {
  const { sesion, bump } = useApp();
  const [listaSC, setListaSC] = useState<SolicitudCambio[]>(solicitudes);
  const [partidaId, setPartidaId] = useState("");
  const [metrado, setMetrado] = useState("");
  const [motivo, setMotivo] = useState("");

  const crear = async () => {
    const p = partidas.find((x) => x.id === partidaId);
    if (!p) { toast.error("Selecciona la partida"); return; }
    const mp = parseFloat(metrado);
    if (!mp || mp <= 0) { toast.error("Ingresa el metrado propuesto"); return; }
    if (!motivo.trim()) { toast.error("Explica el motivo con evidencia"); return; }
    const sc: SolicitudCambio = {
      id: uuid(), expedienteId: exp.id, partidaId, metradoPropuesto: mp,
      motivo: motivo.trim(), estado: "pendiente", porUsuarioId: sesion.id, resueltaPorId: null,
      fecha: new Date().toISOString(),
    };
    await repo.guardarSolicitudCambio(sc, sesion, `Solicitud de cambio: ${p.codigo} → metrado ${mp} ${p.unidad}`);
    setListaSC([...(await repo.getSolicitudesCambio()).filter((s) => s.expedienteId === exp.id)]);
    setMotivo("");
    bump();
    toast.success("Solicitud de cambio enviada al Líder");
  };

  const resolver = async (sc: SolicitudCambio, estado: "aprobada" | "rechazada") => {
    if (!editaPlan) { toast.error("Solo el Líder resuelve solicitudes"); return; }
    const lb = await repo.getLineaBaseVigente(exp.id);
    if (!lb) return;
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
    await idbGuardarSolicitud(actualizada);
    bump();
    toast.success(estado === "aprobada" ? "Solicitud aprobada — nueva revisión de línea base emitida" : "Solicitud rechazada");
    setListaSC([...(await repo.getSolicitudesCambio()).filter((s) => s.expedienteId === exp.id)]);
  };

  return (
    <div className="space-y-4">
      {esJefeAsignado && (
        <Tarjeta className="space-y-3">
          <div className="font-semibold text-sm">Nueva solicitud de cambio</div>
          <p className="text-xs text-muted-foreground">El Jefe de Obra no edita la línea base: propone cambios de metrado o partidas faltantes; el Líder aprueba y emite nueva revisión.</p>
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
            <div className="flex items-center justify-between gap-2">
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
          <Button className="tap" onClick={crear}>Enviar solicitud</Button>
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
                <div className="flex items-center gap-2">
                  <EstadoChip estado={sc.estado === "pendiente" ? "pendiente" : sc.estado === "aprobada" ? "conforme" : "observado"} />
                  {sc.estado === "pendiente" && editaPlan && (
                    <>
                      <Button size="sm" variant="success" className="tap" onClick={() => resolver(sc, "aprobada")}>Aprobar</Button>
                      <Button size="sm" variant="outline-danger" className="tap" onClick={() => resolver(sc, "rechazada")}>Rechazar</Button>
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
  for (const l of todas.filter((x) => x.expedienteId === expedienteId)) {
    await idb.guardar("lineasBase", { ...l, vigente: false });
  }
  await idb.guardar("lineasBase", nueva);
}
async function idbGuardarSolicitud(sc: SolicitudCambio) {
  const idb = await import("@/lib/pwa/db");
  await idb.guardar("solicitudesCambio", sc);
}
