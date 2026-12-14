"use client";

/*
 * 8.8 — Tareo de personal en campo: vista del día por cuadrilla, marcación de
 * entrada/salida, horas normales/extra/no productivas, reasignación entre frentes
 * con validación de solapamientos, resumen de HH y exportación CSV.
 * Observación 7: la distribución del personal se gestiona por EXPEDIENTE y OC
 * (no solo por especialidad), con horas hombre acumuladas por expediente.
 * Observación 8: sección de horas extra autorizadas por trabajador.
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { calcularHoras, haySolapamiento, hhPorCategoria, hhTotales } from "@/lib/pwa/domain/tareo";
import { puedeEscribirFrente } from "@/lib/pwa/domain/permisos";
import { fmtFecha, fmtNum, fmtUSD, ahoraHHMM, hhmmAHoras, descargar } from "@/lib/pwa/format";
import { AlertaTexto, Cifra, EstadoChip, Tarjeta, Vacio, FilaDato } from "./bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Cuadrilla, Expediente, Frente, Partida, RegistroTareo, Tareo, Trabajador } from "@/lib/pwa/types";

const ESTADOS: RegistroTareo["estado"][] = ["presente", "ausente", "permiso", "descanso", "capacitacion", "reasignado"];
const SIMBOLO_ESTADO: Record<string, string> = { presente: "●", ausente: "○", permiso: "◐", descanso: "○", capacitacion: "◐", reasignado: "↔" };
// Punto de color Relate junto al símbolo de estado (verde/ámbar/rojo de la paleta)
const DOT_ESTADO: Record<string, string> = { presente: "#16ca2e", ausente: "#f26052", permiso: "#ffa64d", descanso: "#6b7280", capacitacion: "#ffa64d", reasignado: "#3b82f6" };

export default function TareoPantalla({ expedienteId }: { expedienteId?: string }) {
  const { sesion, config, hoy, enLinea, bump, miExpediente, expedientes } = useApp();
  const [fecha, setFecha] = useState(hoy);
  const [cuadrillas, setCuadrillas] = useState<Cuadrilla[]>([]);
  const [cuadrillaId, setCuadrillaId] = useState(sesion.cuadrillaId ?? "");
  const [expSel, setExpSel] = useState("");
  const [expediente, setExpediente] = useState<Expediente | null>(null);
  const [tareos, setTareos] = useState<Tareo[]>([]);
  const [personal, setPersonal] = useState<Trabajador[]>([]);
  const [partidas, setPartidas] = useState<Partida[]>([]);
  const [todasTareos, setTodasTareos] = useState<Tareo[]>([]);
  const [verResumen, setVerResumen] = useState(false);

  /* expedientes visibles según rol (observación 7: gestión por expediente/OC) */
  const expedientesVisibles = expedientes;
  const frente = sesion.rol === "supervisor_frente" ? sesion.frente : undefined;

  useEffect(() => {
    (async () => {
      const expInicial = expedientes.find((e) => e.id === expedienteId) ?? miExpediente ?? expedientes[0] ?? null;
      const [cs, ts, per, pt] = await Promise.all([repo.getCuadrillas(), repo.getTareos(), repo.getPersonal(), repo.getPartidas(expInicial?.id ?? "")]);
      const visibles = cs.filter((c) => c.expedienteId === expInicial?.id && (sesion.rol !== "supervisor_frente" || c.frente === frente));
      setExpediente(expInicial);
      setExpSel(expInicial?.id ?? "");
      setCuadrillas(visibles);
      setTareos(ts.filter((t) => visibles.some((c) => c.id === t.cuadrillaId && c.expedienteId === t.expedienteId)));
      setTodasTareos(ts);
      setPersonal(per);
      setPartidas(pt);
      setCuadrillaId(visibles.find((c) => c.id === sesion.cuadrillaId)?.id ?? visibles[0]?.id ?? "");
    })();
  }, [sesion.cuadrillaId, sesion.rol, frente, expedienteId, miExpediente?.id, expedientes[0]?.id]);

  /* al cambiar de expediente: filtra cuadrillas, personal y partidas (O7) */
  const cambiarExpediente = async (id: string) => {
    const obra = expedientes.find((e) => e.id === id);
    if (!obra) return;
    setExpSel(id);
    const cs = (await repo.getCuadrillas()).filter((c) => c.expedienteId === id && (sesion.rol !== "supervisor_frente" || c.frente === frente));
    setCuadrillas(cs);
    setCuadrillaId(cs[0]?.id ?? "");
    setExpediente(obra);
    setTareos(todasTareos.filter((t) => t.expedienteId === id && cs.some((c) => c.id === t.cuadrillaId)));
    setPartidas(await repo.getPartidas(id));
  };

  const cuadrilla = cuadrillas.find((c) => c.id === cuadrillaId);
  const tareo = tareos.find((t) => t.fecha === fecha && t.cuadrillaId === cuadrillaId);
  const puedeEditar = Boolean(expediente && cuadrilla && puedeEscribirFrente(sesion, expediente, cuadrilla.frente));
  const soloLectura = !puedeEditar || tareo?.estado === "validado";

  const trabajadores = personal.filter((p) => p.cuadrilla === cuadrillaId);

  const actualizarTareos = async () => {
    const todos = await repo.getTareos();
    setTodasTareos(todos);
    setTareos(todos.filter((t) => t.expedienteId === expSel && cuadrillas.some((c) => c.id === t.cuadrillaId)));
  };

  const guardarEdicion = async (t: Tareo) => {
    try {
      await repo.guardarBorradorTareo(t, sesion);
      await actualizarTareos();
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar el tareo");
      return false;
    }
  };

  /* Observación 7: HH acumuladas por expediente (todas las cuadrillas, todos los días) */
  const hhPorExpediente = useMemo(() => {
    const map: Record<string, { hn: number; he: number; hnp: number; dias: Set<string> }> = {};
    for (const t of tareos) {
      const m = (map[t.expedienteId] = map[t.expedienteId] ?? { hn: 0, he: 0, hnp: 0, dias: new Set() });
      m.dias.add(t.fecha);
      for (const r of t.registros) {
        if (r.estado === "presente" || r.estado === "reasignado") {
          m.hn += r.horasNormales;
          m.he += r.horasExtra;
          m.hnp += r.horasNoProductivas;
        }
      }
    }
    return map;
  }, [tareos]);

  /* Observación 8: horas extra del día (todas las cuadrillas) */
  const heDelDia = useMemo(() => {
    const filas: { nombre: string; categoria: string; he: number; cuadrilla: string }[] = [];
    for (const t of tareos.filter((x) => x.fecha === fecha)) {
      for (const r of t.registros) {
        if (r.horasExtra > 0 && (r.estado === "presente" || r.estado === "reasignado")) {
          const p = personal.find((x) => x.id === r.personalId);
          filas.push({ nombre: p?.nombre ?? r.personalId, categoria: p?.categoria ?? "", he: r.horasExtra, cuadrilla: t.cuadrillaId });
        }
      }
    }
    return filas.sort((a, b) => b.he - a.he);
  }, [tareos, fecha, personal]);
  const heTotalDia = heDelDia.reduce((s, f) => s + f.he, 0);

  const crearTareo = async () => {
    if (!puedeEditar || !expediente || !cuadrilla) return;
    const nuevo: Tareo = {
      id: `tr-${fecha}-${cuadrillaId}`,
      expedienteId: expediente.id,
      fecha,
      cuadrillaId,
      turno: "dia",
      registros: trabajadores.map((p) => ({
        personalId: p.id, estado: "presente" as const, entrada: "07:30", salida: "17:00",
        horasNormales: 8, horasExtra: 1.5, horasNoProductivas: 0, frenteId: cuadrilla?.frente, partidaId: "",
      })),
      estado: "borrador",
      creadoPor: sesion.id, creadoEn: new Date().toISOString(), versionLocal: 1, syncEstado: "synced",
    };
    if (!await guardarEdicion(nuevo)) return;
    bump();
    toast.info("Tareo creado en borrador");
  };

  const actualizarRegistro = async (personalId: string, cambios: Partial<RegistroTareo>) => {
    if (!tareo || soloLectura) return;
    const registros = tareo.registros.map((r) => {
      if (r.personalId !== personalId) return r;
      const mezcla = { ...r, ...cambios };
      // recalcular horas cuando cambian entrada/salida/HNP
      if (cambios.entrada !== undefined || cambios.salida !== undefined || cambios.horasNoProductivas !== undefined) {
        const calc = calcularHoras(mezcla.entrada, mezcla.salida, config.jornadaNormalHoras, mezcla.horasNoProductivas);
        return { ...mezcla, ...calc, ...(mezcla.heManual != null ? { horasExtra: mezcla.heManual } : {}) };
      }
      return mezcla;
    });
    const nuevo = { ...tareo, registros };
    await guardarEdicion(nuevo);
  };

  /* Observación 8: horas extra autorizadas manualmente por trabajador */
  const actualizarHE = async (personalId: string, valor: number) => {
    if (!tareo || soloLectura) return;
    const registros = tareo.registros.map((r) =>
      r.personalId === personalId
        ? { ...r, heManual: valor, horasExtra: valor }
        : r
    );
    await guardarEdicion({ ...tareo, registros });
  };

  const marcar = async (personalId: string, campo: "entrada" | "salida") => {
    await actualizarRegistro(personalId, { [campo]: ahoraHHMM() } as Partial<RegistroTareo>);
  };

  /* marcación por lector de carné (QR/pistola como teclado) o digitado */
  const [codigoScan, setCodigoScan] = useState("");
  const [msgScan, setMsgScan] = useState<{ ok: boolean; texto: string } | null>(null);
  const marcarPorCodigo = async () => {
    const c = codigoScan.trim().toLowerCase();
    if (!c || !tareo || soloLectura) return;
    const candidatos = tareo.registros.filter((r) => {
      const p = personal.find((x) => x.id === r.personalId);
      return !!p && (p.id.toLowerCase() === c || p.nombre.toLowerCase() === c || p.nombre.toLowerCase().includes(c));
    });
    const reg = candidatos.find((r) => {
      const p = personal.find((x) => x.id === r.personalId);
      return !!p && p.nombre.toLowerCase() === c;
    }) ?? candidatos[0];
    if (!reg) {
      setMsgScan({ ok: false, texto: `No se encontró «${codigoScan.trim()}» en esta cuadrilla` });
      return;
    }
    const p = personal.find((x) => x.id === reg.personalId);
    if (!reg.entrada) {
      await marcar(reg.personalId, "entrada");
      setMsgScan({ ok: true, texto: `Entrada marcada ${ahoraHHMM()} — ${p?.nombre ?? ""}` });
    } else {
      /* con entrada registrada, cada nuevo escaneo re-marca la salida (garita de cierre) */
      await marcar(reg.personalId, "salida");
      setMsgScan({ ok: true, texto: `Salida marcada ${ahoraHHMM()} — ${p?.nombre ?? ""}` });
    }
    setCodigoScan("");
  };

  const enviar = async () => {
    if (!tareo || soloLectura) return;
    try {
      await repo.guardarTareo({ ...tareo, estado: "enviado" }, sesion, `Tareo ${fecha} (${cuadrillaId}) enviado`);
      await actualizarTareos();
      bump();
      toast.success(enLinea ? "Tareo enviado a revisión" : "Tareo en cola local");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo enviar el tareo");
    }
  };

  const reasignar = async (personalId: string, frente: Frente, partidaId: string, entrada: string, salida: string) => {
    if (!tareo) return;
    if (haySolapamiento(todasTareos.filter((t) => t.fecha === fecha), personalId, entrada, salida, tareo.id)) {
      toast.error("Solapamiento: el trabajador ya está asignado a otro frente en esa franja horaria");
      return;
    }
    await actualizarRegistro(personalId, {
      estado: "reasignado", frenteId: frente, partidaId, entrada, salida,
      ...calcularHoras(entrada, salida, config.jornadaNormalHoras, 0),
      observacion: "Reasignado entre frentes",
    });
    setTodasTareos(await repo.getTareos());
    toast.success("Reasignación registrada sin solapamientos");
  };

  const exportar = () => {
    const filas = [
      ["Fecha", "Cuadrilla", "Trabajador", "Categoría", "Estado", "Entrada", "Salida", "HN", "HE", "HNP", "Frente", "Partida"].join(","),
      ...tareos
        .filter((t) => t.fecha === fecha)
        .flatMap((t) =>
          t.registros.map((r) => {
            const p = personal.find((x) => x.id === r.personalId);
            return [
              t.fecha, t.cuadrillaId, `"${p?.nombre ?? r.personalId}"`, `"${p?.categoria ?? ""}"`, r.estado,
              r.entrada ?? "", r.salida ?? "", r.horasNormales, r.horasExtra, r.horasNoProductivas,
              r.frenteId ?? "", r.partidaId ?? "",
            ].join(",");
          })
        ),
    ].join("\n");
    descargar(`tareo-${fecha}.csv`, filas);
    toast.success("CSV de tareo descargado");
  };

  // resumen de HH por categoría y por partida
  const hhCat = useMemo(() => hhPorCategoria(tareos.filter((t) => t.fecha === fecha), Object.fromEntries(personal.map((p) => [p.id, p.categoria]))), [tareos, fecha, personal]);
  const hhPartida = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of tareos.filter((x) => x.fecha === fecha)) {
      for (const r of t.registros) {
        if (!r.partidaId) continue;
        if (r.estado === "presente" || r.estado === "reasignado") map[r.partidaId] = (map[r.partidaId] ?? 0) + r.horasNormales + r.horasExtra;
      }
    }
    return map;
  }, [tareos, fecha]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--heading-ink)]">Tareo de personal</h1>
          <p className="text-sm text-muted-foreground">Cuadrillas dinámicas, marcación con hora actual, horas extra y reasignación entre frentes.</p>
        </div>
        <div className="flex gap-2 items-end flex-wrap">
          {/* Observación 7: distribución y acumulados por expediente / OC */}
          <div>
            <Label htmlFor="t-exp">Expediente (OC)</Label>
            <Select value={expSel} onValueChange={cambiarExpediente}>
              <SelectTrigger id="t-exp" className="tap w-64"><SelectValue placeholder="Elegir expediente" /></SelectTrigger>
              <SelectContent>
                {expedientesVisibles.map((e) => (
                  <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.adjudicacion.oc}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="t-fecha">Fecha</Label>
            <Input id="t-fecha" type="date" className="tap tnum" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="t-cua">Cuadrilla</Label>
            <Select value={cuadrillaId} onValueChange={setCuadrillaId}>
              <SelectTrigger id="t-cua" className="tap w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                {cuadrillas.map((c) => <SelectItem key={c.id} value={c.id}>{c.nombre}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {expediente && (
        <Tarjeta className="!py-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
            <span className="font-semibold">{expediente.codigo}</span>
            <span className="text-muted-foreground line-clamp-1">{expediente.nombre}</span>
            <span className="estado estado-borrador text-[10px] font-semibold tnum">OC {expediente.adjudicacion.oc}</span>
            <span className="text-xs text-muted-foreground tnum">
              Cliente: {expediente.adjudicacion.cliente} · HH acumuladas: <strong className="text-royal-signal">{fmtNum(hhPorExpediente[expediente.id] ? hhPorExpediente[expediente.id].hn + hhPorExpediente[expediente.id].he : 0, 1)}</strong>
            </span>
          </div>
        </Tarjeta>
      )}

      {soloLectura && tareo?.estado === "validado" && <AlertaTexto>● Validado — de solo lectura. Para corregir, el Jefe de Proyectos crea una rectificación.</AlertaTexto>}

      {!tareo ? (
        <div className="space-y-3">
          <Vacio>No hay tareo para {fmtFecha(fecha)} en {cuadrilla?.nombre ?? cuadrillaId}.</Vacio>
          {puedeEditar && <Button className="tap" onClick={crearTareo}>Crear tareo del día</Button>}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <EstadoChip estado={tareo.estado} />
              <span className="text-xs text-muted-foreground">Jornada normal: {config.jornadaNormalHoras} h · régimen {config.regimenTurnos}</span>
            </div>
            <div className="flex gap-2">
              {puedeEditar && tareo.estado === "borrador" && <Button size="sm" className="tap" onClick={enviar}>Enviar tareo</Button>}
              <Button size="sm" variant="outline" className="tap" onClick={exportar}>CSV</Button>
              <Button size="sm" variant="outline" className="tap" onClick={() => setVerResumen((v) => !v)}>{verResumen ? "Ocultar resumen" : "Resumen HH"}</Button>
            </div>
          </div>

          {puedeEditar && tareo.estado === "borrador" && (
            <Tarjeta className="space-y-2">
              <form className="flex gap-2 items-center" onSubmit={(e) => { e.preventDefault(); void marcarPorCodigo(); }}>
                <div className="flex-1 min-w-0">
                  <Input
                    value={codigoScan}
                    onChange={(e) => setCodigoScan(e.target.value)}
                    placeholder="Lector de carné (QR/pistola): escanea o digita el nombre y presiona Enter"
                    aria-label="Código de marcación del trabajador"
                    className="tap"
                  />
                </div>
                <Button type="submit" size="sm" className="tap px-4" disabled={!codigoScan.trim()}>Marcar</Button>
              </form>
              <p className="text-[11px] text-muted-foreground">Primera marcación = entrada · segunda = salida. Compatible con lectores de carné QR que actúan como teclado.</p>
              {msgScan && (
                <p className={`text-xs font-medium ${msgScan.ok ? "text-[#15803d]" : "text-[#b91c1c]"}`} role="status">
                  {msgScan.ok ? "✔" : "!"} {msgScan.texto}
                </p>
              )}
            </Tarjeta>
          )}

          <div className="space-y-2">
            {tareo.registros.map((r, idx) => {
              const p = personal.find((x) => x.id === r.personalId);
              const total = r.horasNormales + r.horasExtra;
              return (
                <Tarjeta key={`${r.personalId}-${idx}`}>
                  <div className="space-y-2">
                    <div className="flex items-center gap-3 flex-wrap">
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-sm truncate">
                          <span aria-hidden="true" className="punto mr-1.5" style={{ background: DOT_ESTADO[r.estado] ?? "#6b7280" }} />
                          <span aria-hidden="true" className="mr-1">{SIMBOLO_ESTADO[r.estado] ?? "○"}</span>
                          {p?.nombre ?? r.personalId}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {p?.categoria}
                          {r.estado === "reasignado" && r.partidaId ? ` · en ${partidas.find((x) => x.id === r.partidaId)?.nombre ?? r.partidaId}` : ""}
                          {r.observacion ? ` · ${r.observacion}` : ""}
                        </div>
                      </div>
                      <div className="tnum text-sm">{fmtNum(total, 1)} h <span className="text-muted-foreground text-xs">({fmtNum(r.horasNormales, 1)}+{fmtNum(r.horasExtra, 1)}{r.horasNoProductivas ? ` HNP ${fmtNum(r.horasNoProductivas, 1)}` : ""})</span></div>
                    </div>

                    {!soloLectura && (
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                        <div>
                          <Label className="text-xs" htmlFor={`e-${idx}`}>Entrada</Label>
                          <div className="flex gap-1">
                            <Input id={`e-${idx}`} type="time" className="tap tnum" value={r.entrada ?? ""} onChange={(e) => actualizarRegistro(r.personalId, { entrada: e.target.value })} disabled={r.estado === "ausente" || r.estado === "descanso" || r.estado === "permiso" || r.estado === "capacitacion"} />
                            <Button size="sm" variant="outline" className="tap px-3" onClick={() => marcar(r.personalId, "entrada")} aria-label={`Marcar entrada de ${p?.nombre}`}>⌚</Button>
                          </div>
                        </div>
                        <div>
                          <Label className="text-xs" htmlFor={`s-${idx}`}>Salida</Label>
                          <div className="flex gap-1">
                            <Input id={`s-${idx}`} type="time" className="tap tnum" value={r.salida ?? ""} onChange={(e) => actualizarRegistro(r.personalId, { salida: e.target.value })} disabled={r.estado === "ausente" || r.estado === "descanso" || r.estado === "permiso" || r.estado === "capacitacion"} />
                            <Button size="sm" variant="outline" className="tap px-3" onClick={() => marcar(r.personalId, "salida")} aria-label={`Marcar salida de ${p?.nombre}`}>⌚</Button>
                          </div>
                        </div>
                        <div>
                          <Label className="text-xs" htmlFor={`he-${idx}`}>H. extra autoriz.</Label>
                          <Input
                            id={`he-${idx}`}
                            inputMode="decimal"
                            className={`tap tnum ${r.heManual != null ? "border-[#ffa64d]/60 bg-[#fff7ed]" : ""}`}
                            value={String(r.horasExtra)}
                            onChange={(e) => actualizarHE(r.personalId, parseFloat(e.target.value) || 0)}
                            disabled={r.estado === "ausente" || r.estado === "descanso" || r.estado === "permiso" || r.estado === "capacitacion"}
                          />
                        </div>
                        <div>
                          <Label className="text-xs" htmlFor={`np-${idx}`}>H. no productivas</Label>
                          <Input id={`np-${idx}`} inputMode="decimal" className="tap tnum" value={String(r.horasNoProductivas)} onChange={(e) => actualizarRegistro(r.personalId, { horasNoProductivas: parseFloat(e.target.value) || 0 })} />
                        </div>
                        <div>
                          <Label className="text-xs" htmlFor={`es-${idx}`}>Estado</Label>
                          <Select value={r.estado} onValueChange={(v) => actualizarRegistro(r.personalId, { estado: v as RegistroTareo["estado"] })}>
                            <SelectTrigger id={`es-${idx}`} className="tap"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {ESTADOS.map((es) => <SelectItem key={es} value={es}>{SIMBOLO_ESTADO[es]} {es}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    )}

                    {!soloLectura && (r.estado === "reasignado" || r.estado === "presente") && (
                      <Reasignador onConfirmar={(f, pid, ini, fin) => reasignar(r.personalId, f, pid, ini, fin)} partidas={partidas} frenteActual={cuadrilla?.frente ?? "civil"} />
                    )}
                  </div>
                </Tarjeta>
              );
            })}
          </div>
        </>
      )}

      {/* resumen del día (todas las cuadrillas) */}
      {verResumen && (
        <Tarjeta className="space-y-2">
          <h2 className="font-semibold text-sm">Resumen de HH del día ({fmtFecha(fecha)})</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <div className="text-xs font-semibold text-muted-foreground mb-1">HH por categoría</div>
              {Object.entries(hhCat).length === 0 ? (
                <p className="text-xs text-muted-foreground">Sin datos</p>
              ) : (
                Object.entries(hhCat).sort((a, b) => b[1] - a[1]).map(([cat, hh]) => (
                  <FilaDato key={cat} etiqueta={cat}>{fmtNum(hh, 1)} HH</FilaDato>
                ))
              )}
            </div>
            <div>
              <div className="text-xs font-semibold text-muted-foreground mb-1">HH por partida</div>
              {Object.entries(hhPartida).length === 0 ? (
                <p className="text-xs text-muted-foreground">Sin datos</p>
              ) : (
                Object.entries(hhPartida).map(([pid, hh]) => (
                  <FilaDato key={pid} etiqueta={partidas.find((x) => x.id === pid)?.codigo + " " + (partidas.find((x) => x.id === pid)?.nombre ?? "")}>{fmtNum(hh, 1)} HH</FilaDato>
                ))
              )}
            </div>
          </div>
          <FilaDato etiqueta="HH totales del día (todas las cuadrillas)">
            <span className="text-2xl font-semibold tracking-tight tnum text-royal-signal">
              {fmtNum(tareos.filter((t) => t.fecha === fecha).reduce((s, t) => s + hhTotales(t), 0), 1)}
            </span>
          </FilaDato>
        </Tarjeta>
      )}

      {/* Observación 8: horas extra del día */}
      {verResumen && (
        <Tarjeta className="space-y-2">
          <h2 className="font-semibold text-sm">Horas extra autorizadas — {fmtFecha(fecha)}</h2>
          {heDelDia.length === 0 ? (
            <p className="text-xs text-muted-foreground">Sin horas extra registradas este día.</p>
          ) : (
            <div className="max-h-56 overflow-y-auto rounded-xl border border-border">
              <table className="tabla-monocroma min-w-[420px]" aria-label="Horas extra del día">
                <thead className="sticky top-0 bg-card">
                  <tr><th className="text-left">Trabajador</th><th className="text-left">Categoría</th><th>Cuadrilla</th><th>HE</th></tr>
                </thead>
                <tbody>
                  {heDelDia.map((f, i) => (
                    <tr key={i}>
                      <td className="text-left">{f.nombre}</td>
                      <td className="text-left text-muted-foreground">{f.categoria}</td>
                      <td className="tnum text-xs">{f.cuadrilla}</td>
                      <td className="tnum font-semibold">{fmtNum(f.he, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <FilaDato etiqueta="Total horas extra del día">
            <span className="text-2xl font-semibold tracking-tight tnum text-[#ffa64d]">{fmtNum(heTotalDia, 1)} h</span>
          </FilaDato>
          <p className="text-[11px] text-muted-foreground">
            Las HE se calculan del horario (salida − entrada − jornada normal {config.jornadaNormalHoras} h) y pueden autorizarse manualmente en la columna «H. extra autoriz.» de cada trabajador.
          </p>
        </Tarjeta>
      )}

      {/* Observación 7: horas hombre acumuladas por expediente / OC */}
      {verResumen && (
        <Tarjeta className="space-y-2">
          <h2 className="font-semibold text-sm">HH acumuladas por expediente / orden de compra</h2>
          <p className="text-[11px] text-muted-foreground">Concentrado de todas las cuadrillas y días registrados, agrupado por expediente y OC.</p>
          {Object.keys(hhPorExpediente).length === 0 ? (
            <p className="text-xs text-muted-foreground">Sin tareos registrados.</p>
          ) : (
            <div className="max-h-72 overflow-y-auto rounded-xl border border-border">
              <table className="tabla-monocroma min-w-[560px]" aria-label="HH acumuladas por expediente">
                <thead className="sticky top-0 bg-card">
                  <tr><th className="text-left">Expediente</th><th className="text-left">Orden de compra</th><th>Días</th><th>HN</th><th>HE</th><th>HNP</th><th>Total HH</th></tr>
                </thead>
                <tbody>
                  {Object.entries(hhPorExpediente).map(([expId, m]) => {
                    const exp = expedientes.find((e) => e.id === expId);
                    return (
                      <tr key={expId} className={expId === expSel ? "bg-lavender-wash/60" : undefined}>
                        <td className="text-left">
                          <span className="font-semibold">{exp?.codigo ?? expId}</span>
                          <div className="text-[10px] text-muted-foreground line-clamp-1">{exp?.nombre ?? ""}</div>
                        </td>
                        <td className="text-left tnum text-xs">{exp?.adjudicacion.oc ?? "—"}</td>
                        <td className="tnum">{m.dias.size}</td>
                        <td className="tnum">{fmtNum(m.hn, 1)}</td>
                        <td className="tnum">{fmtNum(m.he, 1)}</td>
                        <td className="tnum">{fmtNum(m.hnp, 1)}</td>
                        <td className="tnum font-semibold text-royal-signal">{fmtNum(m.hn + m.he, 1)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <Cifra etiqueta="Expedientes con tareo" valor={Object.keys(hhPorExpediente).length} />
            <Cifra etiqueta="HH normales acumuladas" valor={fmtNum(Object.values(hhPorExpediente).reduce((s, m) => s + m.hn, 0), 1)} />
            <Cifra etiqueta="HH extra acumuladas" valor={fmtNum(Object.values(hhPorExpediente).reduce((s, m) => s + m.he, 0), 1)} sub={`≈ ${fmtUSD(Object.values(hhPorExpediente).reduce((s, m) => s + m.he, 0) * 4.5)} ref.`} />
            <Cifra etiqueta="HH no productivas" valor={fmtNum(Object.values(hhPorExpediente).reduce((s, m) => s + m.hnp, 0), 1)} />
          </div>
        </Tarjeta>
      )}
    </div>
  );
}

/* ---------- dialogo simple de reasignación ---------- */

function Reasignador({ onConfirmar, partidas, frenteActual }: {
  onConfirmar: (frente: Frente, partidaId: string, entrada: string, salida: string) => void;
  partidas: Partida[];
  frenteActual: Frente;
}) {
  const [abierto, setAbierto] = useState(false);
  const [frente, setFrente] = useState<Frente>(frenteActual);
  const [partidaId, setPartidaId] = useState("");
  const [entrada, setEntrada] = useState("13:00");
  const [salida, setSalida] = useState("17:00");

  if (!abierto) {
    return <Button size="sm" variant="ghost" className="tap" onClick={() => setAbierto(true)}>↔ Reasignar a otro frente</Button>;
  }
  return (
    <div className="border border-border rounded-lg p-3 space-y-2 bg-secondary shadow-relate-sm">
      <div className="text-xs font-semibold">Reasignar franja horaria (valida solapamientos)</div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div>
          <Label className="text-xs" htmlFor="rf">Frente destino</Label>
          <Select value={frente} onValueChange={(v) => { setFrente(v as Frente); setPartidaId(""); }}>
            <SelectTrigger id="rf" className="tap"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="civil">Civil y montaje</SelectItem>
              <SelectItem value="electromecanico">Electromecánico</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs" htmlFor="rp">Partida</Label>
          <Select value={partidaId} onValueChange={setPartidaId}>
            <SelectTrigger id="rp" className="tap"><SelectValue placeholder="Elegir" /></SelectTrigger>
            <SelectContent>
              {partidas.filter((p) => p.frente === frente).map((p) => <SelectItem key={p.id} value={p.id}>{p.codigo}. {p.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs" htmlFor="ri">Desde</Label>
          <Input id="ri" type="time" className="tap tnum" value={entrada} onChange={(e) => setEntrada(e.target.value)} />
        </div>
        <div>
          <Label className="text-xs" htmlFor="rs">Hasta</Label>
          <Input id="rs" type="time" className="tap tnum" value={salida} onChange={(e) => setSalida(e.target.value)} />
        </div>
      </div>
      <div className="flex gap-2">
        <Button
          size="sm" className="tap"
          onClick={() => {
            if (!partidaId) {
              toast.error("Elige la partida destino");
              return;
            }
            if (hhmmAHoras(salida) <= hhmmAHoras(entrada)) {
              toast.error("La franja debe tener duración positiva");
              return;
            }
            onConfirmar(frente, partidaId, entrada, salida);
            setAbierto(false);
          }}
        >
          Confirmar reasignación
        </Button>
        <Button size="sm" variant="outline" className="tap" onClick={() => setAbierto(false)}>Cancelar</Button>
      </div>
    </div>
  );
}
