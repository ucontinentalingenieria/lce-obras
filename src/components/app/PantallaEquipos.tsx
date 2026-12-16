"use client";

import { useConfirmar } from "./Confirmacion";

/*
 * Parte diario de equipos: horómetro (inicio/fin), combustible, estado operativo
 * y operador por equipo y fecha. Un parte por equipo y día — si ya existe, el
 * formulario carga el existente para editarlo. El trabajo en campo funciona sin
 * conexión: la escritura pasa por el outbox (guardarParteEquipo).
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { AlertaTexto, Bloque, CabeceraPantalla, Cifra, Tarjeta, Vacio } from "./bits";
import { GraficoBarrasH } from "./charts";
import * as repo from "@/lib/pwa/repository";
import { esSoloLectura } from "@/lib/pwa/domain/permisos";
import { fmtFecha, fmtNum, uuid } from "@/lib/pwa/format";
import type { ParteEquipo, Recurso } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CalendarDays, CircleCheck, Fuel, Gauge, Pencil, Save, Trash2, TriangleAlert, Wrench } from "lucide-react";

const ESTADO_EQUIPO = {
  operativo: { texto: "Operativo", icono: CircleCheck, clase: "estado-validado" },
  mantenimiento: { texto: "Mantenimiento", icono: Wrench, clase: "estado-pendiente" },
  averiado: { texto: "Averiado", icono: TriangleAlert, clase: "estado-conflicto" },
};

function ChipEstadoEquipo({ estado }: { estado: ParteEquipo["estadoOperativo"] }) {
  const { texto, icono: Icono, clase } = ESTADO_EQUIPO[estado];
  return <span className={`estado ${clase}`}><Icono aria-hidden className="size-3.5" />{texto}</span>;
}

const numero = (valor: string) => /^\d+(?:[.,]\d+)?$/.test(valor.trim()) ? Number(valor.replace(",", ".")) : NaN;

export default function PantallaEquipos() {
  const confirmar = useConfirmar();
  const { sesion, hoy, bump, expedientes, miExpediente, expedienteActual } = useApp();

  const expId = expedienteActual?.id ?? miExpediente?.id ?? expedientes[0]?.id ?? "";
  const [fecha, setFecha] = useState(hoy);
  const [equipos, setEquipos] = useState<Recurso[]>([]);
  const [partes, setPartes] = useState<ParteEquipo[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [carga, setCarga] = useState<"espera" | "lista" | "error">("espera");
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    let vigente = true;
    Promise.all([repo.getRecursos(expId), repo.getEquiposParte()]).then(([rs, ps]) => {
      if (!vigente) return;
      setEquipos(rs.filter((r) => r.tipo === "equipo"));
      setPartes(ps);
      setCarga("lista");
    }).catch(() => { if (vigente) setCarga("error"); });
    return () => { vigente = false; };
  }, [intento, expId]);

  /* El cliente consulta; los roles de obra y oficina registran y editan (§C). */
  const puedeEditar = !esSoloLectura(sesion.rol);

  /* ---------- formulario por equipo ---------- */
  const [recursoId, setRecursoId] = useState("");
  const [horometroInicio, setHorometroInicio] = useState("");
  const [horometroFin, setHorometroFin] = useState("");
  const [combustible, setCombustible] = useState("");
  const [estadoOperativo, setEstadoOperativo] = useState<ParteEquipo["estadoOperativo"]>("operativo");
  const [operador, setOperador] = useState("");
  const [observacion, setObservacion] = useState("");

  const nombreEquipo = (id: string) => equipos.find((e) => e.id === id)?.nombre ?? id;

  /* Un parte por equipo y día: si existe, se edita el existente (carga sus datos). */
  const parteExistente = useMemo(
    () => partes.find((p) => p.expedienteId === expId && p.fecha === fecha && p.recursoId === recursoId) ?? null,
    [partes, expId, fecha, recursoId]
  );

  const cargarFormulario = (parteExistente?: ParteEquipo | null) => {
    if (parteExistente) {
      setHorometroInicio(String(parteExistente.horometroInicio));
      setHorometroFin(String(parteExistente.horometroFin));
      setCombustible(String(parteExistente.combustible));
      setEstadoOperativo(parteExistente.estadoOperativo);
      setOperador(parteExistente.operador ?? "");
      setObservacion(parteExistente.observacion ?? "");
    } else {
      setHorometroInicio("");
      setHorometroFin("");
      setCombustible("");
      setEstadoOperativo("operativo");
      setOperador("");
      setObservacion("");
    }
  };

  const elegir = (dia: string, id: string) => {
    setRecursoId(id);
    setFecha(dia);
    cargarFormulario(partes.find((p) => p.expedienteId === expId && p.fecha === dia && p.recursoId === id));
  };

  const inicioNum = numero(horometroInicio);
  const finNum = numero(horometroFin);
  const comb = numero(combustible);
  const horasCalculadas =
    Number.isFinite(inicioNum) && Number.isFinite(finNum) && finNum >= inicioNum ? finNum - inicioNum : null;
  const errorFecha = !fecha || fecha > hoy;
  const errorHoras = (horometroInicio && !Number.isFinite(inicioNum)) || (horometroFin && !Number.isFinite(finNum))
    ? "Usa lecturas numéricas de cero o más." : finNum < inicioNum ? "La lectura final debe ser igual o superior a la inicial."
    : horasCalculadas !== null && horasCalculadas > 24 ? "El parte diario no puede superar 24 horas." : null;

  const guardar = async () => {
    if (guardando || !puedeEditar) return;
    if (!expId) {
      toast.error("Selecciona un expediente");
      return;
    }
    if (!recursoId) {
      toast.error("Selecciona el equipo del parte");
      return;
    }
    if (Number.isNaN(inicioNum) || Number.isNaN(finNum)) {
      toast.error("Ingresa el horómetro de inicio y de fin");
      return;
    }
    if (errorFecha || errorHoras) {
      toast.error(errorHoras ?? "Selecciona una fecha válida.");
      return;
    }
    if (!Number.isFinite(comb)) {
      toast.error("El combustible debe ser un número mayor o igual a 0");
      return;
    }
    setGuardando(true);
    try {
      const actual = (await repo.getEquiposParte()).find((p) => p.expedienteId === expId && p.fecha === fecha && p.recursoId === recursoId);
      if (actual?.id !== parteExistente?.id || actual?.versionLocal !== parteExistente?.versionLocal) {
        setPartes(await repo.getEquiposParte());
        cargarFormulario(actual);
        toast.error("El parte cambió. Revisa los datos actualizados antes de guardarlo.");
        return;
      }
      const parte: ParteEquipo = {
        ...parteExistente,
        id: parteExistente?.id ?? uuid(),
        expedienteId: expId,
        fecha,
        recursoId,
        horometroInicio: inicioNum,
        horometroFin: finNum,
        horasTrabajo: Number((finNum - inicioNum).toFixed(4)),
        combustible: comb,
        estadoOperativo,
        operador: operador.trim(),
        observacion: observacion.trim(),
      };
      await repo.guardarParteEquipo(
        parte,
        sesion,
        `Parte de equipo ${nombreEquipo(recursoId)} — ${fmtNum(parte.horasTrabajo, 1)} h, ${fmtNum(comb, 1)} gal (${ESTADO_EQUIPO[estadoOperativo].texto})`
      );
      cargarFormulario(parte);
      setPartes(await repo.getEquiposParte());
      bump();
      toast.success(parteExistente ? "Parte del equipo actualizado" : "Parte de equipo registrado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar el parte");
    } finally {
      setGuardando(false);
    }
  };

  const eliminar = async (p: ParteEquipo) => {
    if (guardando || !puedeEditar || p.expedienteId !== expId) return;
    if (!await confirmar({ titulo: "Eliminar parte de equipo", mensaje: `¿Eliminar el parte de ${nombreEquipo(p.recursoId)} del ${fmtFecha(p.fecha)}?`, accion: "Eliminar parte", destructiva: true })) return;
    setGuardando(true);
    try {
      await repo.eliminarParteEquipo(p.id, sesion);
      if (p.id === parteExistente?.id) elegir(fecha, "");
      setPartes(await repo.getEquiposParte());
      bump();
      toast.info("Parte de equipo eliminado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo eliminar el parte");
    } finally {
      setGuardando(false);
    }
  };

  /* ---------- resumen del día ---------- */
  const partesDia = useMemo(
    () =>
      partes
        .filter((p) => p.expedienteId === expId && p.fecha === fecha)
        .sort((a, b) =>
          (equipos.find((e) => e.id === a.recursoId)?.nombre ?? a.recursoId).localeCompare(
            equipos.find((e) => e.id === b.recursoId)?.nombre ?? b.recursoId
          )
        ),
    [partes, expId, fecha, equipos]
  );
  const totalHoras = partesDia.reduce((s, p) => s + p.horasTrabajo, 0);
  const totalCombustible = partesDia.reduce((s, p) => s + p.combustible, 0);
  const averiados = partesDia.filter((p) => p.estadoOperativo === "averiado").length;

  const exp = expedientes.find((e) => e.id === expId);

  const diasConPartes = [...new Set(partes.filter((p) => p.expedienteId === expId).map((p) => p.fecha))].sort().reverse();
  const fechaValida = !errorFecha && !guardando;
  const combustibleInvalido = !!combustible && !Number.isFinite(comb);
  const titulo = <CabeceraPantalla titulo="Parte diario de equipos" detalle="Registra las horas de trabajo, el combustible y el estado de cada equipo al cierre del turno." />;
  const hayCambios = horometroInicio !== String(parteExistente?.horometroInicio ?? "") ||
    horometroFin !== String(parteExistente?.horometroFin ?? "") || combustible !== String(parteExistente?.combustible ?? "") ||
    estadoOperativo !== (parteExistente?.estadoOperativo ?? "operativo") || operador !== (parteExistente?.operador ?? "") ||
    observacion !== (parteExistente?.observacion ?? "");
  const puedeCambiar = async () => !hayCambios || await confirmar({
    titulo: "¿Descartar los cambios del parte?", mensaje: "Aún hay datos sin guardar. Si continúas, se perderán esos cambios.", accion: "Descartar cambios", destructiva: true,
  });
  const cambiar = async (dia: string, id: string, enfocar = false) => {
    if ((dia !== fecha || id !== recursoId) && await puedeCambiar()) elegir(dia, id);
    if (enfocar) document.getElementById("eq-hini")?.focus();
  };
  if (!exp) return <div className="space-y-4">{titulo}<Vacio>No hay expedientes disponibles.</Vacio></div>;
  if (carga === "espera") return <p role="status">Cargando partes de equipo…</p>;
  if (carga === "error") return <AlertaTexto>No se pudieron cargar los partes. <Button variant="outline" onClick={() => { setCarga("espera"); setIntento((n) => n + 1); }}>Reintentar</Button></AlertaTexto>;

  return (
    <div className="space-y-5">
      {titulo}
      <Tarjeta className="space-y-3">
        <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="eq-exp">Expediente</Label>
            <Select value={expId} disabled={guardando} onValueChange={async (id) => {
              if (await puedeCambiar()) window.location.hash = "#/equipos/" + id;
            }}>
              <SelectTrigger id="eq-exp" className="tap w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{expedientes.map((e) => (
                <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.nombre}</SelectItem>
              ))}</SelectContent>
            </Select>
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="eq-fecha">Fecha del parte</Label>
            <Input id="eq-fecha" type="date" max={hoy} disabled={guardando} className="tap tnum" value={fecha}
              onChange={(e) => cambiar(e.target.value, recursoId)} aria-invalid={errorFecha} />
          </div>
        </div>
        {errorFecha && <p className="text-sm text-destructive" role="alert">Elige una fecha hasta el {fmtFecha(hoy)}.</p>}
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="mr-auto text-sm text-muted-foreground">{exp.adjudicacion.oc}</span>
          <Button variant="outline" size="sm" onClick={() => cambiar(hoy, recursoId)} disabled={fecha === hoy || guardando}>
            <CalendarDays aria-hidden /> Hoy
          </Button>
          {!!diasConPartes.length && (
            <Select value={diasConPartes.includes(fecha) ? fecha : ""} disabled={guardando} onValueChange={(dia) => cambiar(dia, recursoId)}>
              <SelectTrigger className="w-full sm:w-auto" aria-label="Fechas con partes"><SelectValue placeholder="Fechas con partes" /></SelectTrigger>
              <SelectContent>
                {diasConPartes.map((d) => <SelectItem value={d} key={d}>Con partes · {fmtFecha(d)}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </div>
      </Tarjeta>

      <div className="grid gap-3 sm:grid-cols-3">
        <Cifra etiqueta="Horas de trabajo" valor={`${fmtNum(totalHoras)} h`} sub={partesDia.length === 1 ? "1 equipo registrado" : `${partesDia.length} equipos registrados`} icono={Gauge} />
        <Cifra etiqueta="Combustible" valor={`${fmtNum(totalCombustible)} gal`} sub="Total cargado en el día" tono="teal" icono={Fuel} />
        <Cifra etiqueta="Equipos averiados" valor={averiados} sub={`${partesDia.filter((p) => p.estadoOperativo === "mantenimiento").length} en mantenimiento`} tono={averiados ? "coral" : "teal"} icono={Wrench} />
      </div>
      {averiados > 0 && <AlertaTexto>Coordina la reparación de los equipos averiados antes del siguiente turno.</AlertaTexto>}

      {puedeEditar && (
        <Tarjeta>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <h2 className="text-lg font-semibold">{parteExistente ? "Editar parte" : "Nuevo parte"}</h2>
              <span className="text-sm text-muted-foreground">{exp.codigo} · {fmtFecha(fecha)}</span>
            </div>
            <fieldset disabled={!fechaValida} className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <legend className="sr-only">Lectura y operación del equipo</legend>
              <div className="min-w-0 space-y-1.5 sm:col-span-2">
                <Label htmlFor="eq-recurso">Equipo</Label>
                <Select value={recursoId} disabled={!fechaValida} onValueChange={(id) => cambiar(fecha, id)}>
                  <SelectTrigger id="eq-recurso" className="tap w-full"><SelectValue placeholder="Selecciona un equipo" /></SelectTrigger>
                  <SelectContent>{equipos.map((r) => (
                    <SelectItem key={r.id} value={r.id}>{r.nombre}{partesDia.some((p) => p.recursoId === r.id) ? " · Registrado" : ""}</SelectItem>
                  ))}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="eq-estado">Estado operativo</Label>
                <Select value={estadoOperativo} onValueChange={(v) => setEstadoOperativo(v as ParteEquipo["estadoOperativo"])} disabled={!fechaValida}>
                  <SelectTrigger id="eq-estado" className="tap w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(ESTADO_EQUIPO).map(([k, item]) => (
                    <SelectItem key={k} value={k}>{item.texto}</SelectItem>
                  ))}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="eq-operador">Operador (opcional)</Label>
                <Input id="eq-operador" className="tap" placeholder="Nombre y apellido" value={operador} onChange={(e) => setOperador(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="eq-hini">Horómetro inicial (h)</Label>
                <Input id="eq-hini" required inputMode="decimal" className="tap tnum" placeholder="0.00" value={horometroInicio}
                  onChange={(e) => setHorometroInicio(e.target.value)} aria-invalid={!!horometroInicio && !Number.isFinite(inicioNum)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="eq-hfin">Horómetro final (h)</Label>
                <Input id="eq-hfin" required inputMode="decimal" className="tap tnum" placeholder="0.00" value={horometroFin}
                  onChange={(e) => setHorometroFin(e.target.value)} aria-invalid={!!errorHoras} aria-describedby={errorHoras ? "eq-error" : undefined} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="eq-horas">Horas calculadas</Label>
                <output id="eq-horas" htmlFor="eq-hini eq-hfin" className="tap tnum flex items-center rounded-lg border bg-muted px-3 text-sm font-semibold">
                  {horasCalculadas === null || errorHoras ? "—" : fmtNum(horasCalculadas) + " h"}
                </output>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="eq-comb">Combustible (gal)</Label>
                <Input id="eq-comb" required inputMode="decimal" className="tap tnum" placeholder="0.00" value={combustible}
                  onChange={(e) => setCombustible(e.target.value)} aria-invalid={combustibleInvalido} />
              </div>
              {(errorHoras || combustibleInvalido) && <p id="eq-error" className="text-sm text-destructive sm:col-span-2 xl:col-span-4" role="alert">
                {errorHoras || "Usa cero o una cantidad positiva de galones."}
              </p>}
              <div className="space-y-1.5 sm:col-span-2 xl:col-span-4">
                <Label htmlFor="eq-obs">Observación (opcional)</Label>
                <Textarea id="eq-obs" className="min-h-20" placeholder="Describe averías o tareas de mantenimiento del turno."
                  value={observacion} onChange={(e) => setObservacion(e.target.value)} />
              </div>
            </fieldset>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
              {parteExistente && <span className="mr-auto text-sm text-muted-foreground">Se actualizará el parte seleccionado.</span>}
              {(hayCambios || recursoId) && <Button type="button" variant="outline" onClick={async () => { if (await puedeCambiar()) elegir(fecha, ""); }} disabled={guardando}>
                {parteExistente ? "Salir de edición" : "Limpiar"}
              </Button>}
              <Button type="submit" className="tap" disabled={!fechaValida || !!errorHoras || combustibleInvalido}>
                <Save aria-hidden />{guardando ? "Guardando…" : parteExistente ? "Actualizar parte" : "Registrar parte"}
              </Button>
            </div>
          </form>
        </Tarjeta>
      )}
      {!errorFecha && (
        <Bloque titulo={`Partes del ${fmtFecha(fecha)} · ${partesDia.length}`}>
          {!partesDia.length ? (
            <Vacio>
              <p>Aún no hay partes en esta fecha.</p>
              {diasConPartes.length > 0 && <Button variant="outline" className="mt-3" onClick={() => cambiar(diasConPartes[0], "")}>
                <CalendarDays aria-hidden />Ver última jornada · {fmtFecha(diasConPartes[0])}
              </Button>}
            </Vacio>
          ) : (
            <>
              <div className="grid gap-3 lg:grid-cols-2">
                <Tarjeta>
                  <h3 className="mb-2 text-sm font-semibold">Horas por equipo</h3>
                  <GraficoBarrasH aria="Horas de trabajo por equipo" formato={(v) => fmtNum(v) + " h"}
                    datos={partesDia.map((p) => ({ etiqueta: nombreEquipo(p.recursoId), valor: p.horasTrabajo }))} />
                </Tarjeta>
                <Tarjeta>
                  <h3 className="mb-2 text-sm font-semibold">Combustible por equipo</h3>
                  <GraficoBarrasH aria="Combustible por equipo" formato={(v) => fmtNum(v) + " gal"}
                    datos={partesDia.map((p) => ({ etiqueta: nombreEquipo(p.recursoId), valor: p.combustible, color: "#078579" }))} />
                </Tarjeta>
              </div>
              <div className="overflow-auto rounded-xl border bg-card">
                <table className="tabla-monocroma w-full min-w-[760px]" aria-label="Partes de equipos del día">
                  <thead><tr>
                    <th className="text-left">Equipo y operador</th><th>Estado</th><th>Horómetro (h)</th>
                    <th>Trabajo (h)</th><th>Combustible (gal)</th>{puedeEditar && <th>Acciones</th>}
                  </tr></thead>
                  <tbody>{partesDia.map((p) => (
                    <tr key={p.id}>
                      <td className="text-left">
                        <strong className="block">{nombreEquipo(p.recursoId)}</strong>
                        <span className="text-xs text-muted-foreground">{p.operador || "Sin operador registrado"}</span>
                        {!!p.observacion && <p className="max-w-xs whitespace-normal text-xs">{p.observacion}</p>}
                      </td>
                      <td><ChipEstadoEquipo estado={p.estadoOperativo} /></td>
                      <td className="tnum">{fmtNum(p.horometroInicio)} – {fmtNum(p.horometroFin)}</td>
                      <td className="tnum font-semibold">{fmtNum(p.horasTrabajo)}</td>
                      <td className="tnum">{fmtNum(p.combustible)}</td>
                      {puedeEditar && <td><div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" disabled={guardando} onClick={() => cambiar(p.fecha, p.recursoId, true)}><Pencil aria-hidden />Editar</Button>
                        <Button size="icon" variant="outline-danger" disabled={guardando} onClick={() => eliminar(p)}
                          aria-label={`Eliminar parte de ${nombreEquipo(p.recursoId)}`} title="Eliminar parte"><Trash2 aria-hidden /></Button>
                      </div></td>}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
        </Bloque>
      )}
    </div>
  );
}
