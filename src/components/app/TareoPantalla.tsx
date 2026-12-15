"use client";

/*
 * 8.8 — Tareo de personal en campo: vista del día por cuadrilla, marcación de
 * entrada/salida, horas normales/extra/no productivas, reasignación entre frentes
 * con validación de solapamientos, resumen de HH y exportación CSV.
 * Observación 7: la distribución del personal se gestiona por EXPEDIENTE y OC
 * (no solo por especialidad), con horas hombre acumuladas por expediente.
 * Observación 8: sección de horas extra autorizadas por trabajador.
 */
import { useEffect, useId, useMemo, useState } from "react";
import { ArrowLeftRight, Clock3, Download, Send, Timer, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { useConfirmar } from "./Confirmacion";
import { alcanceTareo, crearCsv } from "./datosOficina";
import * as repo from "@/lib/pwa/repository";
import { calcularHoras, haySolapamiento, hhPorCategoria, hhPorPartida, hhTotales } from "@/lib/pwa/domain/tareo";
import { puedeEscribirFrente } from "@/lib/pwa/domain/permisos";
import { tareosPorAtender } from "@/lib/pwa/domain/pendientes";
import { fmtFecha, fmtNum, ahoraHHMM, hhmmAHoras, descargar } from "@/lib/pwa/format";
import { AlertaTexto, CabeceraPantalla, Cifra, EstadoChip, Tarjeta, Vacio, FilaDato } from "./bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Cuadrilla, Frente, Partida, RegistroTareo, Tareo, Trabajador } from "@/lib/pwa/types";

const ESTADOS = {
  presente: "Presente", ausente: "Ausente", permiso: "Permiso", descanso: "Descanso",
  capacitacion: "Capacitación", reasignado: "Reasignado",
};
const trabaja = (r: RegistroTareo) => r.estado === "presente" || r.estado === "reasignado";
function errorHorario(r: RegistroTareo) {
  if (!trabaja(r)) return;
  if (!r.entrada || !r.salida || r.salida <= r.entrada) return "Indica una salida posterior a la entrada.";
  const duracion = hhmmAHoras(r.salida) - hhmmAHoras(r.entrada);
  if (r.horasNoProductivas < 0 || r.horasNoProductivas > duracion) return "Revisa las horas no productivas.";
  if (r.horasExtra < 0 || r.horasNormales + r.horasExtra + r.horasNoProductivas > duracion + 0.01) {
    return "El total de horas supera la duración del turno. Revisa las horas extra.";
  }
  if (r.estado === "reasignado" && (!r.frenteId || !r.partidaId)) return "Selecciona el frente y la partida de destino.";
}

export default function TareoPantalla({ expedienteId, tareoId }: { expedienteId?: string; tareoId?: string }) {
  const { sesion, config, hoy, enLinea, bump, miExpediente, expedientes } = useApp();
  const confirmar = useConfirmar();
  const expediente = expedienteId ? expedientes.find((e) => e.id === expedienteId) : miExpediente ?? expedientes[0];
  const expSel = expediente?.id ?? "";
  const [fecha, setFecha] = useState(hoy);
  const [cuadrillas, setCuadrillas] = useState<Cuadrilla[]>([]);
  const [cuadrillaId, setCuadrillaId] = useState("");
  const [personal, setPersonal] = useState<Trabajador[]>([]);
  const [partidas, setPartidas] = useState<Partida[]>([]);
  const [todos, setTodos] = useState<Tareo[]>([]);
  const [verResumen, setVerResumen] = useState(false);
  const [carga, setCarga] = useState<"cargando" | "lista" | "error" | "inaccesible">("cargando");
  const [intento, setIntento] = useState(0);
  const [guardando, setGuardando] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [codigoScan, setCodigoScan] = useState("");
  const [marcacion, setMarcacion] = useState<"entrada" | "salida">("entrada");
  const [msgScan, setMsgScan] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    if (!expSel) return;
    let vigente = true;
    Promise.all([repo.getCuadrillas(), repo.getTareos(), repo.getPersonal(), repo.getPartidas(expSel)])
      .then(([cs, ts, per, pt]) => {
        if (!vigente) return;
        const visibles = alcanceTareo(sesion, [{ id: expSel }], cs, ts).cuadrillas.filter((c) =>
          sesion.rol !== "supervisor_frente" || !sesion.cuadrillaId || c.id === sesion.cuadrillaId
        );
        const solicitado = ts.find((t) => t.id === tareoId && t.expedienteId === expSel && visibles.some((c) => c.id === t.cuadrillaId));
        if (tareoId && !solicitado) {
          setCarga("inaccesible");
          return;
        }
        setCuadrillas(visibles);
        setTodos(ts);
        setPersonal(per);
        setPartidas(pt);
        setCuadrillaId(solicitado?.cuadrillaId ?? visibles[0]?.id ?? "");
        if (solicitado) setFecha(solicitado.fecha);
        setCarga("lista");
      }).catch(() => { if (vigente) setCarga("error"); });
    return () => { vigente = false; };
  }, [sesion, expSel, tareoId, intento]);

  const tareos = useMemo(() => todos.filter((t) =>
    t.expedienteId === expSel && cuadrillas.some((c) => c.id === t.cuadrillaId)
  ), [todos, expSel, cuadrillas]);
  const cuadrilla = cuadrillas.find((c) => c.id === cuadrillaId);
  const tareo = tareos.find((t) => t.fecha === fecha && t.cuadrillaId === cuadrillaId);
  const puedeEditar = Boolean(expediente && cuadrilla && puedeEscribirFrente(sesion, expediente, cuadrilla.frente));
  const soloLectura = !puedeEditar || tareo?.estado === "validado" || tareo?.estado === "enviado";
  const trabajadores = personal.filter((p) => p.cuadrilla === cuadrillaId && p.activo !== false);
  const pendientes = tareosPorAtender({ usuario: sesion, hoy, expedientes, tareos, cuadrillas });
  const ocupada = guardando > 0 || enviando;
  const elegir = (dia: string, grupo: string) => {
    setFecha(dia);
    setCuadrillaId(grupo);
    setMsgScan(null);
    setCodigoScan("");
  };

  const reemplazar = (t: Tareo) => {
    setTodos((prev) => prev.some((x) => x.id === t.id)
      ? prev.map((x) => x.id === t.id ? t : x)
      : [...prev, t]);
  };

  const recuperar = async (error: unknown) => {
    toast.error(error instanceof Error ? error.message : "No se pudo guardar el tareo");
    try {
      setTodos(await repo.getTareos());
      bump();
    } catch {
      setCarga("error");
    }
  };

  const guardarEdicion = async (t: Tareo) => {
    if (soloLectura || enviando) return false;
    setGuardando((n) => n + 1);
    reemplazar(t);
    try {
      await repo.guardarBorradorTareo(t, sesion);
      return true;
    } catch (error) {
      await recuperar(error);
      return false;
    } finally {
      setGuardando((n) => n - 1);
    }
  };

  const acumulado = useMemo(() => {
    const totales = { hn: 0, he: 0, hnp: 0, dias: new Set<string>() };
    for (const t of tareos) {
      totales.dias.add(t.fecha);
      for (const r of t.registros.filter(trabaja)) {
        totales.hn += r.horasNormales;
        totales.he += r.horasExtra;
        totales.hnp += r.horasNoProductivas;
      }
    }
    return totales;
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
    if (!puedeEditar || !expediente || !cuadrilla || !trabajadores.length || !fecha || fecha > hoy || ocupada || tareo) return;
    const nuevo: Tareo = {
      id: `tr-${expSel}-${fecha}-${cuadrillaId}`, expedienteId: expSel, fecha, cuadrillaId, turno: "dia",
      registros: trabajadores.map((p) => ({
        personalId: p.id, estado: "presente", entrada: "07:30", salida: "17:00",
        ...calcularHoras("07:30", "17:00", config.jornadaNormalHoras),
        horasNoProductivas: 0, frenteId: cuadrilla.frente, partidaId: "",
      })),
      estado: "borrador", creadoPor: sesion.id, creadoEn: new Date().toISOString(), versionLocal: 1, syncEstado: "synced",
    };
    if (!await guardarEdicion(nuevo)) return;
    bump();
    toast.info("Tareo creado en borrador. Verifica los horarios de la cuadrilla.");
  };

  const actualizarRegistro = async (personalId: string, cambios: Partial<RegistroTareo>) => {
    if (!tareo || soloLectura) return false;
    const registros = tareo.registros.map((r) => {
      if (r.personalId !== personalId) return r;
      const mezcla = { ...r, ...cambios };
      if (r.estado === "reasignado" && cambios.estado && cambios.estado !== "reasignado") {
        mezcla.frenteId = cuadrilla?.frente;
        mezcla.partidaId = "";
        mezcla.observacion = "";
      }
      if (!trabaja(mezcla)) {
        return { ...mezcla, entrada: "", salida: "", heManual: null, horasNormales: 0, horasExtra: 0, horasNoProductivas: 0 };
      }
      const calc = calcularHoras(mezcla.entrada, mezcla.salida, config.jornadaNormalHoras, mezcla.horasNoProductivas);
      return { ...mezcla, ...calc, horasExtra: mezcla.heManual ?? calc.horasExtra };
    });
    return guardarEdicion({ ...tareo, registros });
  };

  const marcarPorCodigo = async () => {
    const c = codigoScan.trim().toLowerCase();
    if (!c || !tareo || soloLectura || ocupada) return;
    const integrantes = personal.filter((p) => tareo.registros.some((r) => r.personalId === p.id));
    const exactos = integrantes.filter((p) => p.id.toLowerCase() === c || p.nombre.toLowerCase() === c);
    const candidatos = exactos.length ? exactos : integrantes.filter((p) => p.nombre.toLowerCase().includes(c));
    if (candidatos.length !== 1) {
      setMsgScan({ ok: false, texto: candidatos.length ? "Hay varias coincidencias. Usa el código del trabajador." : "Sin coincidencias en la cuadrilla." });
      return;
    }
    const p = candidatos[0];
    if (!tareo.registros.some((r) => r.personalId === p.id && trabaja(r))) {
      setMsgScan({ ok: false, texto: `Verifica el estado de asistencia de ${p.nombre} antes de marcar.` });
      return;
    }
    const hora = ahoraHHMM();
    if (!await actualizarRegistro(p.id, { [marcacion]: hora })) return;
    setMsgScan({ ok: true, texto: `${marcacion === "entrada" ? "Entrada" : "Salida"} a las ${hora} · ${p.nombre}` });
    setCodigoScan("");
  };

  const enviar = async () => {
    if (!tareo || soloLectura || ocupada || !tareo.registros.length) return;
    for (const r of tareo.registros) {
      const error = errorHorario(r);
      const solapado = trabaja(r) && r.entrada && r.salida &&
        haySolapamiento(todos.filter((t) => t.fecha === fecha), r.personalId, r.entrada, r.salida, tareo.id);
      if (error || solapado) {
        toast.error(`${personal.find((p) => p.id === r.personalId)?.nombre ?? r.personalId} · ${error ?? "Revisa el solapamiento con otro frente."}`);
        return;
      }
    }
    const reenviar = tareo.estado === "devuelto";
    const accion = reenviar ? "Reenviar tareo" : "Enviar tareo";
    if (!await confirmar({
      titulo: `¿${accion} del ${fmtFecha(fecha)}?`,
      mensaje: `${cuadrilla?.nombre} · ${fmtNum(hhTotales(tareo))} HH. Al confirmar, el registro quedará en solo lectura para la revisión del Líder.`,
      accion,
    })) return;
    setEnviando(true);
    try {
      const enviado = await repo.guardarTareo({
        ...tareo, estado: "enviado", telemetria: { ...tareo.telemetria, enviadoEn: new Date().toISOString() },
      }, sesion, `Tareo ${fecha} (${cuadrillaId}) ${reenviar ? "reenviado" : "enviado"}`);
      reemplazar(enviado);
      bump();
      toast.success(enLinea ? "Tareo enviado a revisión" : "Tareo pendiente de sincronización");
    } catch (error) {
      await recuperar(error);
    } finally {
      setEnviando(false);
    }
  };

  const reasignar = async (personalId: string, frente: Frente, partidaId: string, entrada: string, salida: string) => {
    if (!tareo || soloLectura) return false;
    if (haySolapamiento(todos.filter((t) => t.fecha === fecha), personalId, entrada, salida, tareo.id)) {
      toast.error("El trabajador ya está asignado a otro frente durante ese horario.");
      return false;
    }
    const ok = await actualizarRegistro(personalId, {
      estado: "reasignado", frenteId: frente, partidaId, entrada, salida, heManual: null, horasNoProductivas: 0,
      observacion: "Reasignado entre frentes",
    });
    if (ok) toast.success("Reasignación registrada");
    return ok;
  };

  const delDia = tareos.filter((t) => t.fecha === fecha);
  const exportar = () => {
    const filas = crearCsv([
      ["Fecha", "Cuadrilla", "Trabajador", "Categoría", "Estado", "Entrada", "Salida", "HN", "HE", "HNP", "Frente", "Partida", "Estado del tareo"],
      ...delDia.flatMap((t) => t.registros.map((r) => {
        const p = personal.find((x) => x.id === r.personalId);
        return [
          t.fecha, cuadrillas.find((x) => x.id === t.cuadrillaId)?.nombre ?? t.cuadrillaId,
          p?.nombre ?? r.personalId, p?.categoria, ESTADOS[r.estado], r.entrada, r.salida,
          r.horasNormales, r.horasExtra, r.horasNoProductivas, r.frenteId, r.partidaId, t.estado,
        ];
      })),
    ]);
    descargar(`tareo-${expSel}-${fecha}.csv`, filas);
    toast.success("CSV del día descargado");
  };

  const hhCat = hhPorCategoria(delDia, Object.fromEntries(personal.map((p) => [p.id, p.categoria])));
  const hhPartida = hhPorPartida(delDia);
  const errorFecha = !fecha || fecha > hoy;
  if (!expediente || carga === "inaccesible") return <Vacio>No tienes acceso a este tareo. <a href="#/tareo" className="underline">Volver a Tareo</a></Vacio>;
  if (carga === "cargando") return <p role="status">Cargando cuadrillas…</p>;
  if (carga === "error") return <AlertaTexto>No se pudieron cargar los tareos. <Button variant="outline" onClick={() => { setCarga("cargando"); setIntento((n) => n + 1); }}>Reintentar</Button></AlertaTexto>;

  return (
    <div className="space-y-5">
      <CabeceraPantalla titulo="Tareo de personal" detalle="Registra asistencia y horas por cuadrilla. El resumen diario reúne las cuadrillas que puedes consultar."
        accion={<Button variant="outline" onClick={exportar} disabled={ocupada || !delDia.length}><Download aria-hidden />CSV del día</Button>} />
      <Tarjeta className="space-y-3">
        <div className="grid gap-3 md:grid-cols-[1fr_10rem_1fr]">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="t-exp">Expediente y orden de compra</Label>
            <Select value={expSel} disabled={ocupada} onValueChange={(id) => { window.location.hash = "#/tareo/" + id; }}>
              <SelectTrigger id="t-exp" className="tap w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {expedientes.map((e) => <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.adjudicacion.oc}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="t-fecha">Fecha</Label>
            <Input id="t-fecha" type="date" className="tap tnum" value={fecha} max={hoy} disabled={ocupada} onChange={(e) => elegir(e.target.value, cuadrillaId)} />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="t-cua">Cuadrilla</Label>
            <Select value={cuadrillaId} disabled={ocupada || !cuadrillas.length} onValueChange={(id) => elegir(fecha, id)}>
              <SelectTrigger id="t-cua" className="tap w-full"><SelectValue placeholder="Sin cuadrillas" /></SelectTrigger>
              <SelectContent>
                {cuadrillas.map((c) => <SelectItem key={c.id} value={c.id}>{c.nombre}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
          <span>{expediente.nombre} · <span className="text-muted-foreground">{expediente.adjudicacion.cliente}</span></span>
          <Button variant="ghost" size="sm" onClick={() => elegir(hoy, cuadrillaId)} disabled={ocupada || fecha === hoy}>Hoy · {fmtFecha(hoy)}</Button>
        </div>
      </Tarjeta>

      {!!pendientes.length && (
        <Tarjeta className="space-y-2">
          <h2 className="font-semibold">Tareos pendientes · {pendientes.length}</h2>
          <div className="grid gap-2 md:grid-cols-2">
            {pendientes.map((t) => (
              <button type="button" key={t.id} disabled={ocupada} aria-pressed={t.id === tareo?.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-left text-sm hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary/5"
                onClick={() => elegir(t.fecha, t.cuadrillaId)}>
                <span><strong className="block">{cuadrillas.find((c) => c.id === t.cuadrillaId)?.nombre}</strong>
                  <span className="text-xs text-muted-foreground">{fmtFecha(t.fecha)} · {t.estado === "devuelto" ? "Devuelto" : "Borrador"}</span>
                </span>
                <span className="font-semibold text-primary">{t.id === tareo?.id ? "En edición" : t.estado === "devuelto" ? "Corregir" : "Continuar"}</span>
              </button>
            ))}
          </div>
        </Tarjeta>
      )}

      {errorFecha ? <AlertaTexto>Elige una fecha hasta el {fmtFecha(hoy)}.</AlertaTexto> : !cuadrilla ? (
        <Vacio>Esta obra no tiene cuadrillas disponibles para tu perfil.</Vacio>
      ) : !tareo ? (
        <Tarjeta className="space-y-3 text-center">
          <h2 className="font-semibold">Sin tareo para el {fmtFecha(fecha)}</h2>
          <p className="text-sm text-muted-foreground">{cuadrilla.nombre} · {trabajadores.length} integrantes activos</p>
          {puedeEditar && trabajadores.length > 0 && <>
            <p className="text-sm text-muted-foreground">El borrador propone el turno de 07:30 a 17:00. Puedes ajustarlo antes del envío.</p>
            <Button onClick={crearTareo} disabled={ocupada}>Crear tareo del día</Button>
          </>}
        </Tarjeta>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <EstadoChip estado={tareo.estado} />
              <span className="text-sm text-muted-foreground">
                {soloLectura ? "Solo lectura" : guardando ? "Guardando…" : "Guardado local"} · Jornada de {config.jornadaNormalHoras} h
              </span>
            </div>
            {!soloLectura && <Button onClick={enviar} disabled={ocupada || !tareo.registros.length}><Send aria-hidden />{enviando ? "Enviando…" : tareo.estado === "devuelto" ? "Reenviar tareo" : "Enviar tareo"}</Button>}
            {sesion.rol === "lider_proyecto" && tareo.estado === "enviado" && <Button asChild><a href="#/validar">Volver a validación</a></Button>}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Cifra etiqueta="Asistencia" icono={UsersRound} valor={`${tareo.registros.filter(trabaja).length} de ${tareo.registros.length}`} />
            <Cifra etiqueta="HH de cuadrilla" icono={Timer} valor={fmtNum(hhTotales(tareo))} tono="teal" />
            <Cifra etiqueta="Horas extra" icono={Clock3} valor={fmtNum(tareo.registros.filter(trabaja).reduce((s, r) => s + r.horasExtra, 0))} tono="ámbar" />
          </div>
          {!soloLectura && (
            <Tarjeta className="space-y-2">
              <form className="grid items-end gap-3 sm:grid-cols-[8rem_minmax(0,1fr)_auto]" onSubmit={(e) => { e.preventDefault(); void marcarPorCodigo(); }}>
                <div className="space-y-1.5">
                  <Label htmlFor="t-marca">Marcación</Label>
                  <Select value={marcacion} onValueChange={(v) => setMarcacion(v as "entrada" | "salida")}>
                    <SelectTrigger id="t-marca" className="tap w-full"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="entrada">Entrada</SelectItem><SelectItem value="salida">Salida</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="t-scan">Código o nombre del trabajador</Label>
                  <Input id="t-scan" value={codigoScan} onChange={(e) => { setCodigoScan(e.target.value); setMsgScan(null); }}
                    placeholder="Escanea el carné o escribe el nombre" className="tap" />
                </div>
                <Button type="submit" className="tap" disabled={ocupada || !codigoScan.trim()}>Marcar</Button>
              </form>
              <p className="text-xs text-muted-foreground">Al marcar, la hora actual sustituye la entrada o salida del trabajador en el día seleccionado.</p>
              {msgScan && <p className={`text-sm ${msgScan.ok ? "text-primary" : "text-destructive"}`} role="status">{msgScan.texto}</p>}
            </Tarjeta>
          )}
        </>
      )}

      {!!tareos.length && !errorFecha && <Button variant="outline" aria-expanded={verResumen} onClick={() => setVerResumen((v) => !v)}>{verResumen ? "Ocultar resumen" : "Resumen HH"}</Button>}
      {/* resumen del día (todas las cuadrillas) */}
      {verResumen && !errorFecha && (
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
                  <FilaDato key={pid} etiqueta={partidas.find((x) => x.id === pid)?.nombre ?? pid}>{fmtNum(hh)} HH</FilaDato>
                ))
              )}
            </div>
          </div>
          <FilaDato etiqueta="HH del día en las cuadrillas visibles">
            <span className="text-2xl font-semibold tracking-tight tnum text-royal-signal">
              {fmtNum(delDia.reduce((s, t) => s + hhTotales(t), 0))}
            </span>
          </FilaDato>
        </Tarjeta>
      )}

      {/* Observación 8: horas extra del día */}
      {verResumen && !errorFecha && (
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
                      <td className="tnum text-xs">{cuadrillas.find((c) => c.id === f.cuadrilla)?.nombre ?? f.cuadrilla}</td>
                      <td className="tnum font-semibold">{fmtNum(f.he, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <FilaDato etiqueta="Total horas extra del día">
            <span className="text-2xl font-semibold tracking-tight tnum">{fmtNum(heTotalDia)} h</span>
          </FilaDato>
          <p className="text-[11px] text-muted-foreground">
            Las horas extra corresponden al tiempo productivo que supera la jornada de {config.jornadaNormalHoras} h. En cada ficha se puede ajustar la cantidad autorizada.
          </p>
        </Tarjeta>
      )}

      {verResumen && !errorFecha && (
        <Tarjeta className="space-y-3">
          <h2 className="text-sm font-semibold">Acumulado de {expediente.codigo} · {expediente.adjudicacion.oc}</h2>
          <p className="text-xs text-muted-foreground">
            {acumulado.dias.size} días registrados en las cuadrillas visibles. Incluye también los tareos sin validar.
          </p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Cifra etiqueta="Total HH" valor={fmtNum(acumulado.hn + acumulado.he)} />
            <Cifra etiqueta="Horas normales" valor={fmtNum(acumulado.hn)} />
            <Cifra etiqueta="Horas extra" valor={fmtNum(acumulado.he)} />
            <Cifra etiqueta="No productivas" valor={fmtNum(acumulado.hnp)} />
          </div>
        </Tarjeta>
      )}
      {tareo && !errorFecha && (
        <section className="space-y-3" aria-label="Asistencia por trabajador">
          {tareo.registros.map((r, idx) => {
            const p = personal.find((x) => x.id === r.personalId);
            const error = errorHorario(r);
            const nombre = p?.nombre ?? r.personalId;
            const activo = trabaja(r);
            const partida = partidas.find((x) => x.id === r.partidaId);
            const actualizar = (cambios: Partial<RegistroTareo>) => actualizarRegistro(r.personalId, cambios);
            return (
              <Tarjeta key={`${tareo.id}-${r.personalId}`} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{nombre}</h3>
                    <p className="text-xs text-muted-foreground">{p?.categoria} · {r.personalId}{partida ? ` · ${partida.nombre}` : ""}</p>
                    {r.observacion && <p className="text-xs text-muted-foreground">{r.observacion}</p>}
                  </div>
                  <div className="tnum text-sm">
                    <strong>{fmtNum(activo ? r.horasNormales + r.horasExtra : 0)} h</strong>
                    {activo && <p className="text-xs text-muted-foreground">{fmtNum(r.horasNormales)} normales · {fmtNum(r.horasExtra)} extra</p>}
                  </div>
                </div>
                {soloLectura ? (
                  <div className="flex flex-wrap items-center gap-2 border-t pt-2 text-sm">
                    <span className="font-medium">{ESTADOS[r.estado]}</span>
                    {activo && <span className="tnum text-muted-foreground">{r.entrada} – {r.salida} · {fmtNum(r.horasNoProductivas)} h no productivas</span>}
                  </div>
                ) : (
                  <fieldset disabled={enviando} className="min-w-0 space-y-3">
                    <legend className="sr-only">Asistencia de {nombre}</legend>
                    <div className="grid grid-cols-2 items-end gap-3 md:grid-cols-4 xl:grid-cols-[1.05fr_1.25fr_1.25fr_1fr_1fr]">
                      <div className="col-span-2 min-w-0 space-y-1.5 md:col-span-4 xl:col-span-1">
                        <Label className="text-xs" htmlFor={`es-${idx}`}>Estado</Label>
                        <Select value={r.estado} onValueChange={(v) => actualizar({ estado: v as RegistroTareo["estado"] })}>
                          <SelectTrigger id={`es-${idx}`} className="tap w-full"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {Object.entries(ESTADOS).map(([es, texto]) => (
                              <SelectItem key={es} value={es} disabled={es === "reasignado" && r.estado !== "reasignado"}>{texto}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      {(["entrada", "salida"] as const).map((campo) => (
                        <div key={campo} className="min-w-0 space-y-1.5">
                          <Label className="text-xs" htmlFor={`${campo}-${idx}`}>{campo === "entrada" ? "Entrada" : "Salida"}</Label>
                          <div className="flex gap-1">
                            <Input id={`${campo}-${idx}`} type="time" className="tap tnum min-w-0 px-1.5" value={r[campo] ?? ""}
                              onChange={(e) => actualizar({ [campo]: e.target.value })} disabled={!activo} />
                            <Button size="icon" variant="outline" className="tap shrink-0 max-sm:hidden" disabled={!activo}
                              onClick={() => actualizar({ [campo]: ahoraHHMM() })} aria-label={`Marcar ${campo} de ${nombre}`}><Clock3 aria-hidden /></Button>
                          </div>
                        </div>
                      ))}
                      <div className="min-w-0 space-y-1.5">
                        <Label className="text-xs" htmlFor={`he-${idx}`}>Extra autorizadas</Label>
                        <Input type="number" min="0" max="24" step="0.01" id={`he-${idx}`} inputMode="decimal" className="tap tnum"
                          value={r.horasExtra} onChange={(e) => actualizar({ heManual: e.target.value ? Math.max(0, e.target.valueAsNumber) : null })} disabled={!activo} />
                      </div>
                      <div className="min-w-0 space-y-1.5">
                        <Label className="text-xs" htmlFor={`np-${idx}`}>No productivas</Label>
                        <Input type="number" min="0" max="24" step="0.01" id={`np-${idx}`} inputMode="decimal" className="tap tnum"
                          value={r.horasNoProductivas} onChange={(e) => actualizar({ horasNoProductivas: Math.max(0, e.target.valueAsNumber || 0) })} disabled={!activo} />
                      </div>
                    </div>
                    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                    {r.heManual != null && <Button size="sm" variant="outline" onClick={() => actualizar({ heManual: null })}>Recalcular horas extra según horario</Button>}
                    {activo && <Reasignador onConfirmar={(f, pid, ini, fin) => reasignar(r.personalId, f, pid, ini, fin)}
                      partidas={partidas} frenteActual={cuadrilla?.frente ?? "civil"} />}
                  </fieldset>
                )}
              </Tarjeta>
            );
          })}
        </section>
      )}
    </div>
  );
}

/* ---------- dialogo simple de reasignación ---------- */

function Reasignador({ onConfirmar, partidas, frenteActual }: {
  onConfirmar: (frente: Frente, partidaId: string, entrada: string, salida: string) => Promise<boolean>;
  partidas: Partida[];
  frenteActual: Frente;
}) {
  const [abierto, setAbierto] = useState(false);
  const uid = useId();
  const [frente, setFrente] = useState<Frente>(frenteActual === "civil" ? "electromecanico" : "civil");
  const [partidaId, setPartidaId] = useState("");
  const [entrada, setEntrada] = useState("13:00");
  const [salida, setSalida] = useState("17:00");

  if (!abierto) {
    return <Button size="sm" variant="ghost" className="tap" onClick={() => setAbierto(true)}><ArrowLeftRight aria-hidden />Reasignar a otro frente</Button>;
  }
  return (
    <div className="border border-border rounded-lg p-3 space-y-2 bg-secondary shadow-relate-sm">
      <div className="text-sm font-semibold">Reasignación del turno</div>
      <p className="text-xs text-muted-foreground">Este horario reemplaza el anterior y recalcula las horas del turno.</p>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-[1.2fr_2fr_1fr_1fr]">
        <div className="col-span-2 min-w-0 lg:col-span-1">
          <Label className="text-xs" htmlFor={uid + "rf"}>Frente destino</Label>
          <Select value={frente} onValueChange={(v) => { setFrente(v as Frente); setPartidaId(""); }}>
            <SelectTrigger id={uid + "rf"} className="tap w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="civil">Civil y montaje</SelectItem>
              <SelectItem value="electromecanico">Electromecánico</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2 min-w-0 lg:col-span-1">
          <Label className="text-xs" htmlFor={uid + "rp"}>Partida</Label>
          <Select value={partidaId} onValueChange={setPartidaId}>
            <SelectTrigger id={uid + "rp"} className="tap w-full"><SelectValue placeholder="Elegir" /></SelectTrigger>
            <SelectContent>
              {partidas.filter((p) => p.frente === frente).map((p) => <SelectItem key={p.id} value={p.id}>{p.codigo}. {p.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs" htmlFor={uid + "ri"}>Desde</Label>
          <Input id={uid + "ri"} type="time" className="tap tnum" value={entrada} onChange={(e) => setEntrada(e.target.value)} />
        </div>
        <div>
          <Label className="text-xs" htmlFor={uid + "rs"}>Hasta</Label>
          <Input id={uid + "rs"} type="time" className="tap tnum" value={salida} onChange={(e) => setSalida(e.target.value)} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm" className="tap"
          onClick={async () => {
            if (!partidaId) {
              toast.error("Elige la partida destino");
              return;
            }
            if (!entrada || !salida || hhmmAHoras(salida) <= hhmmAHoras(entrada)) {
              toast.error("La franja debe tener duración positiva");
              return;
            }
            if (await onConfirmar(frente, partidaId, entrada, salida)) setAbierto(false);
          }}
        >
          Confirmar reasignación
        </Button>
        <Button size="sm" variant="outline" className="tap" onClick={() => setAbierto(false)}>Cancelar</Button>
      </div>
    </div>
  );
}
