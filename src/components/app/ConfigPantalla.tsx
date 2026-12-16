"use client";

import { esCampo } from "@/lib/pwa/entorno";

import { useState, type FormEvent } from "react";
import { CalendarClock, CalendarDays, ChartNoAxesCombined, CheckCircle2, CircleAlert, ListChecks, Monitor, RotateCcw, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { useConfirmar } from "./Confirmacion";
import * as repo from "@/lib/pwa/repository";
import { ejecutarVerificacion, type Prueba } from "@/lib/pwa/verificar";
import { CabeceraPantalla, Tarjeta } from "./bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ConfigApp } from "@/lib/pwa/types";
import styles from "./Administracion.module.css";

const MOTIVOS: Record<string, string> = {
  tormenta_electrica: "Tormenta eléctrica", lluvia: "Lluvia", coordinacion_cliente: "Coordinación con el cliente",
  falta_permiso: "Falta de permiso", otros: "Otros",
};
const nombreMotivo = (id: string) => MOTIVOS[id] ?? id;
function editar(c: ConfigApp) {
  return {
    jornada: String(c.jornadaNormalHoras), hora: c.horaLimiteEnvio, regimen: c.regimenTurnos,
    umbral: String(c.umbralParalizacionHoras), atraso: String(c.umbralAtrasoPp), dias: String(c.diasProyeccion ?? 5),
    fecha: c.fechaSimulada ?? "", motivos: c.motivosParalizacion.map(nombreMotivo).join(", "),
    contraste: c.altaContraste, oscuro: c.modoOscuro,
  };
}

const NUMEROS = {
  jornada: ["Jornada normal (h)", "Las horas que superen esta jornada se registran como horas extra.", 24],
  umbral: ["Umbral de paralización (h)", "El calendario destaca los días que alcanzan este total de horas detenidas.", 24],
  atraso: ["Umbral de atraso (pp)", "Diferencia en puntos porcentuales para señalar un retraso en el panel.", 100],
  dias: ["Días de proyección", "Días validados que se usan para estimar el término de la obra.", null],
} as const;
type Numero = keyof typeof NUMEROS;
const valor = (s: string) => Number(s.trim().replace(",", "."));

export default function ConfigPantalla() {
  const confirmar = useConfirmar();
  const { config, actualizarConfig, sesion } = useApp();
  const actual = editar(config);
  const [cambios, setCambios] = useState<Partial<typeof actual>>({});
  const local = { ...actual, ...cambios };
  const modificado = Object.keys(cambios).some((k) => local[k as keyof typeof actual] !== actual[k as keyof typeof actual]);
  const [guardando, setGuardando] = useState(false);
  const [pruebas, setPruebas] = useState<Prueba[] | null>(null);
  const [verificando, setVerificando] = useState(false);
  const aprobadas = pruebas?.filter((p) => p.ok).length ?? 0;
  const puede = sesion.rol === "administrador";
  const modificar = (c: Partial<typeof actual>) => setCambios((prev) => ({ ...prev, ...c }));
  const nombres = new Map([...Object.keys(MOTIVOS), ...config.motivosParalizacion].map((k) => [nombreMotivo(k).toLowerCase(), k]));
  const motivos = [...new Set(local.motivos.split(",").map((m) => m.trim()).filter(Boolean).map((m) => nombres.get(m.toLowerCase()) ?? m))];
  const errores: Partial<Record<Numero | "hora" | "motivos", string>> = {};
  for (const key of Object.keys(NUMEROS) as Numero[]) {
    const n = valor(local[key]);
    const max = NUMEROS[key][2];
    if (!/^\d+(?:[.,]\d+)?$/.test(local[key].trim()) || !Number.isFinite(n) || n <= 0 || (max !== null && n > max) || (key === "dias" && !Number.isSafeInteger(n))) {
      errores[key] = max ? "Ingresa un valor mayor que 0 y hasta " + max + "." : "Ingresa un número entero de días mayor que 0.";
    }
  }
  if (!local.hora) errores.hora = "Indica la hora límite.";
  if (!motivos.length) errores.motivos = "Conserva al menos un motivo para los reportes.";

  async function guardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!puede || guardando || !modificado) return;
    if (Object.keys(errores).length) {
      e.currentTarget.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      toast.error("Revisa los campos señalados.");
      return;
    }
    setGuardando(true);
    try {
      if (await actualizarConfig({
        jornadaNormalHoras: valor(local.jornada), horaLimiteEnvio: local.hora, regimenTurnos: local.regimen,
        umbralParalizacionHoras: valor(local.umbral), umbralAtrasoPp: valor(local.atraso), diasProyeccion: valor(local.dias),
        fechaSimulada: esCampo() ? null : local.fecha || null, motivosParalizacion: motivos, altaContraste: local.contraste, modoOscuro: local.oscuro,
      })) {
        setCambios({});
        setPruebas(null);
        toast.success("Configuración guardada. Los parámetros se sincronizarán al conectar.");
      }
    } finally { setGuardando(false); }
  }

  const campoNumero = (key: Numero) => (
    <div className="campo-form">
      <Label htmlFor={"c-" + key}>{NUMEROS[key][0]}</Label>
      <Input id={"c-" + key} inputMode={key === "dias" ? "numeric" : "decimal"} value={local[key]}
        aria-describedby={"ayuda-" + key} aria-invalid={!!errores[key]} onChange={(e) => modificar({ [key]: e.target.value })} />
      <p id={"ayuda-" + key}>{errores[key] ? <strong className="text-destructive">{errores[key]}</strong> : NUMEROS[key][1]}</p>
    </div>
  );

  async function verificar() {
    setVerificando(true);
    try { setPruebas(await ejecutarVerificacion()); }
    catch { toast.error("No se pudo completar la verificación."); }
    finally { setVerificando(false); }
  }
  async function reiniciar() {
    if (esCampo() || !puede || !await confirmar({ titulo: "Reiniciar este equipo", mensaje: "Se borrarán archivos locales, borradores y envíos pendientes de todos los perfiles de este navegador. Se conservarán los registros confirmados en Supabase.", accion: "Reiniciar", destructiva: true })) return;
    try {
      await repo.reiniciarDatosDemo();
      window.location.hash = "#/usuarios";
      window.location.reload();
    } catch { toast.error("No se pudieron restablecer los datos."); }
  }

  return (
    <div className="space-y-5">
      <CabeceraPantalla titulo="Configuración" detalle="Los parámetros de trabajo se comparten en este entorno. Las preferencias de pantalla se guardan en este equipo." />
      <form onSubmit={guardar}>
        <fieldset className="space-y-4" disabled={guardando || !puede}>
          <Tarjeta className="space-y-4">
            <h2 className={styles.titulo}><CalendarClock aria-hidden /> Jornada y registro diario</h2>
            <div className={styles.parametros}>
              {campoNumero("jornada")}
              <div className="campo-form">
                <Label htmlFor="c-hora">Hora límite del reporte</Label>
                <Input id="c-hora" type="time" value={local.hora} aria-invalid={!!errores.hora} onChange={(e) => modificar({ hora: e.target.value })} />
                <p>{errores.hora || "Se usa para los avisos de envío pendiente."}</p>
              </div>
              <div className="campo-form">
                <Label htmlFor="c-regimen">Régimen de turnos</Label>
                <Select value={local.regimen} onValueChange={(v) => modificar({ regimen: v as ConfigApp["regimenTurnos"] })} disabled={guardando || !puede}>
                  <SelectTrigger id="c-regimen"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="14x7">14 días de trabajo y 7 de descanso</SelectItem>
                    <SelectItem value="21x7">21 días de trabajo y 7 de descanso</SelectItem>
                  </SelectContent>
                </Select>
                <p>Régimen de referencia de las cuadrillas.</p>
              </div>
            </div>
            <div className="campo-form">
              <Label htmlFor="c-motivos">Motivos de paralización</Label>
              <Input id="c-motivos" aria-invalid={!!errores.motivos} aria-describedby="ayuda-motivos" value={local.motivos} onChange={(e) => modificar({ motivos: e.target.value })} />
              <p id="ayuda-motivos">{errores.motivos || "Separa los motivos con comas. Aparecerán en el reporte diario."}</p>
              <div className="flex flex-wrap gap-2">{motivos.map((m) => <span key={m} className="rounded-md bg-muted text-xs px-2 py-1">{nombreMotivo(m)}</span>)}</div>
            </div>
          </Tarjeta>
          <Tarjeta className="space-y-4">
            <h2 className={styles.titulo}><ChartNoAxesCombined aria-hidden /> Seguimiento y alertas</h2>
            <div className={styles.parametros}>{campoNumero("umbral")}{campoNumero("atraso")}{campoNumero("dias")}</div>
          </Tarjeta>
          <Tarjeta className="space-y-4">
            <h2 className={styles.titulo}><Monitor aria-hidden /> Presentación</h2>
            <div className={styles.parametros}>
              {!esCampo() && <div className="campo-form">
                <Label htmlFor="c-fecha">Fecha de la demostración</Label>
                <div className="flex items-center gap-2">
                  <Input id="c-fecha" type="date" value={local.fecha} onChange={(e) => modificar({ fecha: e.target.value })} />
                  <Button type="button" variant="outline" size="icon" className="shrink-0" disabled={!local.fecha}
                    title="Usar la fecha actual" aria-label="Usar la fecha actual" onClick={() => modificar({ fecha: "" })}><CalendarDays /></Button>
                </div>
                <p>{local.fecha ? "Se usará como fecha de corte de los informes y del panel." : "Se usará la fecha actual del dispositivo."}</p>
              </div>}
              <div className="flex items-center justify-between gap-3 sm:pt-7">
                <Label htmlFor="c-contraste">Alto contraste</Label>
                <Switch id="c-contraste" checked={local.contraste} onCheckedChange={(v) => modificar({ contraste: v })} />
              </div>
              <div className="flex items-center justify-between gap-3 sm:pt-7">
                <Label htmlFor="c-oscuro">Modo oscuro</Label>
                <Switch id="c-oscuro" checked={local.oscuro} onCheckedChange={(v) => modificar({ oscuro: v })} />
              </div>
            </div>
          </Tarjeta>
          <div className="flex flex-wrap justify-end items-center gap-2">
            {modificado && <span role="status" className="mr-auto text-sm text-muted-foreground">Cambios sin guardar</span>}
            <Button type="button" variant="outline" disabled={!modificado} onClick={() => setCambios({})}><X />Descartar</Button>
            <Button type="submit" disabled={!modificado || guardando}><Save />{guardando ? "Guardando…" : "Guardar configuración"}</Button>
          </div>
        </fieldset>
      </form>
      <Tarjeta className="space-y-3">
        <div className="flex flex-wrap justify-between gap-3 items-center">
          <div>
            <h2 className={styles.titulo}><ListChecks aria-hidden /> Verificación de reglas de negocio</h2>
            <p className="text-sm mt-1 text-muted-foreground">Comprueba los datos guardados de programación, avance, asistencia y costos.</p>
          </div>
          <Button variant="outline" onClick={verificar} disabled={verificando}>{verificando ? "Verificando…" : "Ejecutar verificación"}</Button>
        </div>
        {pruebas && <div className="max-h-96 overflow-y-auto divide-y divide-border rounded-lg border">
          <p role="status" className="sticky top-0 bg-muted p-3 text-sm font-semibold">{aprobadas} de {pruebas.length} comprobaciones correctas</p>
          {pruebas.map((p) => <div key={p.nombre} className="flex items-start gap-3 p-3">
            {p.ok ? <CheckCircle2 className="size-5 shrink-0 text-[var(--chart-3)]" aria-label="Correcto" /> : <CircleAlert className="size-5 shrink-0 text-destructive" aria-label="Revisar" />}
            <div><div className="text-sm font-medium">{p.nombre}</div><p className="text-xs text-muted-foreground">{p.detalle}</p></div>
          </div>)}
        </div>}
      </Tarjeta>
      {!esCampo() && <Tarjeta className="flex items-center justify-between flex-wrap gap-3">
        <div><h2 className={styles.titulo}><RotateCcw aria-hidden /> Datos de demostración</h2>
          <p className="text-sm text-muted-foreground mt-1">El reinicio afecta solo a este equipo. Los registros de Supabase volverán a descargarse.</p></div>
        <Button variant="outline-danger" onClick={reiniciar} disabled={guardando || !puede}><Trash2 />Reiniciar datos</Button>
      </Tarjeta>}
    </div>
  );
}
