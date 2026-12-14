"use client";

/*
 * Parte diario de equipos: horómetro (inicio/fin), combustible, estado operativo
 * y operador por equipo y fecha. Un parte por equipo y día — si ya existe, el
 * formulario carga el existente para editarlo. El trabajo en campo funciona sin
 * conexión: la escritura pasa por el outbox (guardarParteEquipo).
 */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { AlertaTexto, Bloque, Cifra, Tarjeta, Vacio } from "./bits";
import { GraficoBarrasDuales } from "./charts";
import * as repo from "@/lib/pwa/repository";
import { esSoloLectura } from "@/lib/pwa/domain/permisos";
import { fmtFecha, fmtNum, uuid } from "@/lib/pwa/format";
import type { ParteEquipo, Recurso } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Fuel, Gauge, Wrench } from "lucide-react";

const ESTADO_EQUIPO: Record<ParteEquipo["estadoOperativo"], { simbolo: string; texto: string; dot: string }> = {
  operativo: { simbolo: "●", texto: "Operativo", dot: "#16ca2e" },
  mantenimiento: { simbolo: "◐", texto: "Mantenimiento", dot: "#ffa64d" },
  averiado: { simbolo: "!", texto: "Averiado", dot: "#f26052" },
};

function ChipEstadoEquipo({ estado }: { estado: ParteEquipo["estadoOperativo"] }) {
  const m = ESTADO_EQUIPO[estado];
  return (
    <span className="estado" role="status" style={{ "--dot": m.dot } as CSSProperties}>
      <span aria-hidden="true">{m.simbolo}</span> {m.texto}
    </span>
  );
}

export default function PantallaEquipos() {
  const { sesion, hoy, bump, expedientes, miExpediente, expedienteActual } = useApp();

  const [expId, setExpId] = useState(
    () => expedienteActual?.id ?? miExpediente?.id ?? sesion.expedienteId ?? expedientes[0]?.id ?? ""
  );
  const [fecha, setFecha] = useState(hoy);
  const [equipos, setEquipos] = useState<Recurso[]>([]);
  const [partes, setPartes] = useState<ParteEquipo[]>([]);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    (async () => {
      const [rs, ps] = await Promise.all([repo.getRecursos(), repo.getEquiposParte()]);
      setEquipos(rs.filter((r) => r.tipo === "equipo"));
      setPartes(ps);
    })();
  }, []);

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

  useEffect(() => {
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
  }, [parteExistente]);

  const cargarParteEnFormulario = (p: ParteEquipo) => {
    setRecursoId(p.recursoId);
    setFecha(p.fecha);
  };

  const inicioNum = parseFloat(horometroInicio);
  const finNum = parseFloat(horometroFin);
  const horasCalculadas =
    !Number.isNaN(inicioNum) && !Number.isNaN(finNum) && finNum >= inicioNum ? finNum - inicioNum : null;
  const horometroInvalido = !Number.isNaN(inicioNum) && !Number.isNaN(finNum) && finNum < inicioNum;

  const guardar = async () => {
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
    if (horometroInvalido) {
      toast.error("El horómetro final no puede ser menor al inicial");
      return;
    }
    const comb = parseFloat(combustible);
    if (Number.isNaN(comb) || comb < 0) {
      toast.error("El combustible debe ser un número mayor o igual a 0");
      return;
    }
    setGuardando(true);
    try {
      const parte: ParteEquipo = {
        id: parteExistente?.id ?? uuid(),
        expedienteId: expId,
        fecha,
        recursoId,
        horometroInicio: inicioNum,
        horometroFin: finNum,
        horasTrabajo: Math.max(0, finNum - inicioNum),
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
    if (!window.confirm(`¿Eliminar el parte de ${nombreEquipo(p.recursoId)} del ${fmtFecha(p.fecha)}?`)) return;
    try {
      await repo.eliminarParteEquipo(p.id, sesion);
      setPartes(await repo.getEquiposParte());
      bump();
      toast.info("Parte de equipo eliminado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo eliminar el parte");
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

  if (!expedientes.length) {
    return (
      <div className="space-y-4">
        <Encabezado />
        <Vacio>No hay expedientes registrados todavía.</Vacio>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Encabezado />

      {/* expediente + fecha */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="eq-exp" className="text-xs">Expediente</Label>
          <Select value={expId} onValueChange={setExpId}>
            <SelectTrigger id="eq-exp" className="tap mt-1" aria-label="Expediente del parte">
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
        <div>
          <Label htmlFor="eq-fecha" className="text-xs">Fecha del parte</Label>
          <Input id="eq-fecha" type="date" className="tap tnum mt-1" value={fecha ?? ""} onChange={(e) => setFecha(e.target.value || hoy)} />
        </div>
      </div>

      {/* KPIs del día */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Cifra etiqueta="Horas del día" valor={fmtNum(totalHoras, 1)} sub={`${partesDia.length} equipo(s) con parte`} tono="lavanda" icono={Gauge} />
        <Cifra etiqueta="Combustible total" valor={`${fmtNum(totalCombustible, 1)} gal`} sub="Suma de galones cargados" tono="teal" icono={Fuel} />
        <Cifra etiqueta="Equipos averiados" valor={averiados} sub="Estado averiado en el día" tono="coral" icono={Wrench} />
      </div>
      {averiados > 0 && (
        <AlertaTexto>
          {averiados} equipo(s) con estado averiado el {fmtFecha(fecha)} — coordina mantenimiento y repuestos antes del siguiente turno.
        </AlertaTexto>
      )}

      {/* formulario */}
      <Bloque
        titulo="Parte del equipo"
        desc={parteExistente ? `Editando el parte existente de ${nombreEquipo(recursoId)} para el ${fmtFecha(fecha)}.` : "Registra horómetro, combustible y estado; las horas se calculan solas."}
      >
        <Tarjeta className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="eq-recurso" className="text-xs">Equipo</Label>
              <Select value={recursoId} onValueChange={setRecursoId} disabled={!puedeEditar}>
                <SelectTrigger id="eq-recurso" className="tap mt-1" aria-label="Equipo">
                  <SelectValue placeholder="Selecciona el equipo" />
                </SelectTrigger>
                <SelectContent>
                  {equipos.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {recursoId && parteExistente && (
                <p className="text-[11px] text-muted-foreground mt-1">↻ Este equipo ya tiene parte en la fecha: se actualizará el registro existente.</p>
              )}
            </div>
            <div>
              <Label htmlFor="eq-hini" className="text-xs">Horómetro inicio</Label>
              <Input
                id="eq-hini"
                inputMode="decimal"
                className="tap tnum mt-1"
                placeholder="0.0"
                value={horometroInicio ?? ""}
                disabled={!puedeEditar}
                onChange={(e) => setHorometroInicio(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="eq-hfin" className="text-xs">Horómetro fin</Label>
              <Input
                id="eq-hfin"
                inputMode="decimal"
                className="tap tnum mt-1"
                placeholder="0.0"
                value={horometroFin ?? ""}
                disabled={!puedeEditar}
                onChange={(e) => setHorometroFin(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="eq-horas" className="text-xs">Horas de trabajo (calculado)</Label>
              <Input id="eq-horas" readOnly className="tap tnum mt-1 bg-secondary/50" value={horasCalculadas === null ? "" : fmtNum(horasCalculadas, 1)} aria-readonly="true" />
              {horometroInvalido && <p className="text-[11px] text-[#f26052] mt-1">El fin debe ser mayor o igual al inicio.</p>}
            </div>
            <div>
              <Label htmlFor="eq-comb" className="text-xs">Combustible (gal)</Label>
              <Input
                id="eq-comb"
                inputMode="decimal"
                className="tap tnum mt-1"
                placeholder="0.0"
                value={combustible ?? ""}
                disabled={!puedeEditar}
                onChange={(e) => setCombustible(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="eq-estado" className="text-xs">Estado operativo</Label>
              <Select value={estadoOperativo} onValueChange={(v) => setEstadoOperativo(v as ParteEquipo["estadoOperativo"])} disabled={!puedeEditar}>
                <SelectTrigger id="eq-estado" className="tap mt-1" aria-label="Estado operativo">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="operativo">Operativo</SelectItem>
                  <SelectItem value="mantenimiento">Mantenimiento</SelectItem>
                  <SelectItem value="averiado">Averiado</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="eq-operador" className="text-xs">Operador</Label>
              <Input id="eq-operador" className="tap mt-1" placeholder="Nombre del operador" value={operador ?? ""} disabled={!puedeEditar} onChange={(e) => setOperador(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="eq-obs" className="text-xs">Observación</Label>
              <Textarea id="eq-obs" className="min-h-16 mt-1" placeholder="Novedades del equipo en la jornada (opcional)" value={observacion ?? ""} disabled={!puedeEditar} onChange={(e) => setObservacion(e.target.value)} />
            </div>
          </div>
          {puedeEditar && (
            <div className="flex flex-wrap justify-end">
              <Button className="tap" onClick={guardar} disabled={guardando}>
                {guardando ? "Guardando…" : parteExistente ? "Actualizar parte" : "Registrar parte"}
              </Button>
            </div>
          )}
        </Tarjeta>
      </Bloque>

      {/* gráfico horas vs combustible */}
      <Bloque titulo="Horas vs. combustible por equipo" desc={`Partes del ${fmtFecha(fecha)} en ${exp?.codigo ?? "el expediente"}`}>
        <Tarjeta>
          <GraficoBarrasDuales
            datos={partesDia.map((p) => {
              const n = nombreEquipo(p.recursoId);
              return { etiqueta: n.length > 14 ? `${n.slice(0, 13)}…` : n, a: p.horasTrabajo, b: p.combustible };
            })}
            nombreA="Horas"
            nombreB="Combustible (gal)"
            colorA="#94a3b8"
            colorB="#145aff"
            formato={(v) => fmtNum(v, 1)}
            aria="Horas de trabajo y combustible por equipo del día"
          />
        </Tarjeta>
      </Bloque>

      {/* tabla de partes del día */}
      <Bloque titulo={`Partes del día (${partesDia.length})`} desc="Un registro por equipo y fecha; el parte existente se edita desde el formulario.">
        {partesDia.length === 0 ? (
          <Vacio>Sin partes de equipos para el {fmtFecha(fecha)}. Registra el primero con el formulario.</Vacio>
        ) : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto rounded-xl border border-border/80">
            <table className="tabla-monocroma min-w-[820px]" aria-label="Partes de equipos del día">
              <thead className="sticky top-0 bg-card">
                <tr>
                  <th className="text-left">Equipo</th>
                  <th>Horómetro</th>
                  <th>Horas</th>
                  <th>Combustible</th>
                  <th>Estado</th>
                  <th className="text-left">Operador</th>
                  {puedeEditar && <th className="text-right">Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {partesDia.map((p) => (
                  <tr key={p.id}>
                    <td className="text-left">
                      <span title={nombreEquipo(p.recursoId)}>{nombreEquipo(p.recursoId)}</span>
                    </td>
                    <td className="tnum">
                      {fmtNum(p.horometroInicio, 1)} – {fmtNum(p.horometroFin, 1)}
                    </td>
                    <td className="tnum font-semibold">{fmtNum(p.horasTrabajo, 1)}</td>
                    <td className="tnum">{fmtNum(p.combustible, 1)} gal</td>
                    <td><ChipEstadoEquipo estado={p.estadoOperativo} /></td>
                    <td className="text-left">{p.operador || "—"}</td>
                    {puedeEditar && (
                      <td className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button size="sm" variant="outline" className="tap" onClick={() => cargarParteEnFormulario(p)}>
                            Editar
                          </Button>
                          <Button size="sm" variant="outline-danger" className="tap" onClick={() => void eliminar(p)}>
                            Eliminar
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Bloque>
    </div>
  );
}

function Encabezado() {
  return (
    <div>
      <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--heading-ink)]">Parte diario de equipos</h1>
      <p className="text-sm text-muted-foreground">
        Horómetro, combustible y estado operativo por equipo y fecha. Funciona sin conexión: los partes se sincronizan al volver la señal.
      </p>
    </div>
  );
}
