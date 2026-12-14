"use client";

/*
 * 8.12 — Configuración (jornada, umbrales, hora límite, motivos, fecha simulada,
 * apariencia) y reinicio de datos de demostración.
 */
import { useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { ejecutarVerificacion, type Prueba } from "@/lib/pwa/verificar";
import { AlertaTexto, FilaDato, Tarjeta } from "./bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ConfigApp } from "@/lib/pwa/types";

export default function ConfigPantalla() {
  const { config, actualizarConfig, sesion } = useApp();
  const [local, setLocal] = useState<ConfigApp>(config);
  const [prevConfig, setPrevConfig] = useState(config);
  // Sincroniza el formulario cuando la configuración global cambia (patrón de ajuste en render)
  if (config !== prevConfig) {
    setPrevConfig(config);
    setLocal(config);
  }

  const puede = sesion.rol === "administrador";

  /* verificación de reglas de negocio (§12) — se ejecuta bajo demanda */
  const [pruebas, setPruebas] = useState<Prueba[] | null>(null);
  const [verificando, setVerificando] = useState(false);
  const correrVerificacion = async () => {
    setVerificando(true);
    try {
      const res = await ejecutarVerificacion();
      setPruebas(res);
      const fallidas = res.filter((p) => !p.ok).length;
      if (fallidas === 0) toast.success(`Verificación OK: ${res.length} comprobaciones aprobadas`);
      else toast.warning(`${fallidas} comprobación(es) fallaron de ${res.length}`);
    } catch (e) {
      toast.error(`Error al verificar: ${e instanceof Error ? e.message : "desconocido"}`);
    } finally {
      setVerificando(false);
    }
  };
  const aprobadas = pruebas?.filter((p) => p.ok).length ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold tracking-tight">Configuración</h1>
        <p className="text-sm text-muted-foreground">
          Valores operativos del prototipo. Los marcados «[POR CONFIRMAR]» en el documento maestro se fijaron por defecto aquí.
        </p>
      </div>

      {!puede && <Tarjeta><p className="text-sm text-muted-foreground">Tu rol puede consultar, pero solo Administración, Jefe de Proyectos y Oficina Técnica pueden modificar.</p></Tarjeta>}

      {/* Observación 12: claridad del impacto y alcance de cada parámetro */}
      <AlertaTexto>
        <strong>¿Cómo impactan estos parámetros?</strong> Cada uno afecta cálculos y reglas de negocio <em>en toda la aplicación</em>:
        la jornada define las horas extra del tareo y del reporte; la hora límite marca los envíos fuera de horario;
        los umbrales disparan alertas en el Panel; el régimen de turnos valida la operación nocturna; la fecha simulada define
        «hoy» para TODA la demo; y los días de proyección calculan el término estimado en la Curva S. Los cambios afectan
        registros <strong>nuevos</strong>; los históricos conservan sus valores originales.
      </AlertaTexto>

      <Tarjeta className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="c-jornada">Jornada normal (h) [POR CONFIRMAR]</Label>
            <Input id="c-jornada" inputMode="decimal" className="tap tnum" value={String(local.jornadaNormalHoras)} disabled={!puede} onChange={(e) => setLocal({ ...local, jornadaNormalHoras: parseFloat(e.target.value) || 0 })} />
            <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
              <strong>Impacto:</strong> horas por trabajador que se consideran normales. Todo lo que exceda se registra como hora extra en el Tareo y en el reporte diario. Alcance: cálculo de HH, costo de personal y valorización.
            </p>
          </div>
          <div>
            <Label htmlFor="c-hora">Hora límite de envío del reporte</Label>
            <Input id="c-hora" type="time" className="tap tnum" value={local.horaLimiteEnvio} disabled={!puede} onChange={(e) => setLocal({ ...local, horaLimiteEnvio: e.target.value })} />
            <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
              <strong>Impacto:</strong> los reportes enviados después de esta hora quedan marcados «fuera de jornada» en la telemetría y generan alerta para el líder. Alcance: envío de reportes y métricas de disciplina.
            </p>
          </div>
          <div>
            <Label htmlFor="c-umbral">Umbral de paralización por tormenta (h acumuladas)</Label>
            <Input id="c-umbral" inputMode="decimal" className="tap tnum" value={String(local.umbralParalizacionHoras)} disabled={!puede} onChange={(e) => setLocal({ ...local, umbralParalizacionHoras: parseFloat(e.target.value) || 0 })} />
            <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
              <strong>Impacto:</strong> si las horas de paralización acumuladas en el día alcanzan este valor, el sistema sugiere registrar el día como paralizado y lo destaca en alertas e indicadores. Alcance: panel, alertas y reglas de verificación.
            </p>
          </div>
          <div>
            <Label htmlFor="c-atraso">Umbral de atraso (puntos porcentuales)</Label>
            <Input id="c-atraso" inputMode="decimal" className="tap tnum" value={String(local.umbralAtrasoPp)} disabled={!puede} onChange={(e) => setLocal({ ...local, umbralAtrasoPp: parseFloat(e.target.value) || 0 })} />
            <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
              <strong>Impacto:</strong> desvío (real − programado, en puntos %) a partir del cual la Curva S y el Panel marcan el expediente como «Atrasado» con alerta. Alcance: Curva S, panel ejecutivo y vista corporativa.
            </p>
          </div>
          <div>
            <Label htmlFor="c-regimen">Régimen de turnos [POR CONFIRMAR]</Label>
            <Select value={local.regimenTurnos} onValueChange={(v) => setLocal({ ...local, regimenTurnos: v as ConfigApp["regimenTurnos"] })} disabled={!puede}>
              <SelectTrigger id="c-regimen" className="tap"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="14x7">14 x 7</SelectItem>
                <SelectItem value="21x7">21 x 7</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
              <strong>Impacto:</strong> calendario operativo de las cuadrillas (14 días de trabajo con 1 de descanso, o 21 con 2). Se muestra en el tareo y orienta la validación de turnos noche. Alcance: tareo y rotación de personal.
            </p>
          </div>
          <div>
            <Label htmlFor="c-fecha">Fecha simulada de la demostración</Label>
            <Input id="c-fecha" type="date" className="tap tnum" value={local.fechaSimulada ?? ""} disabled={!puede} onChange={(e) => setLocal({ ...local, fechaSimulada: e.target.value || null })} />
            <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
              <strong>Impacto:</strong> define «hoy» en TODA la aplicación (reportes del día, tareos, alertas y proyecciones) sin importar la fecha real del dispositivo. Déjala vacía para usar la fecha actual. Alcance: global de la demo.
            </p>
          </div>
          <div>
            <Label htmlFor="c-proy">Días para la proyección de término (ritmo)</Label>
            <Input id="c-proy" inputMode="numeric" className="tap tnum" value={String(local.diasProyeccion ?? 5)} disabled={!puede} onChange={(e) => setLocal({ ...local, diasProyeccion: parseInt(e.target.value) || 5 })} />
            <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
              <strong>Impacto:</strong> cantidad de días validados recientes que se promedian para estimar la fecha de término en la Curva S (ritmo reciente). Un valor mayor suaviza picos de avance; uno menor reacciona más rápido. Alcance: Curva S y proyección de término.
            </p>
          </div>
        </div>

        <div>
          <Label htmlFor="c-motivos">Motivos de paralización (separados por coma)</Label>
          <Input id="c-motivos" className="tap" value={local.motivosParalizacion.join(", ")} disabled={!puede} onChange={(e) => setLocal({ ...local, motivosParalizacion: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} />
          <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
            <strong>Impacto:</strong> catálogo del selector «Motivo» en el paso Paralizaciones del reporte diario y en las actas de paralización. Alcance: registro de campo y actas.
          </p>
        </div>

        <div className="flex flex-wrap gap-6">
          <div className="flex items-center gap-3">
            <Switch id="c-contraste" checked={local.altaContraste} onCheckedChange={(v) => setLocal({ ...local, altaContraste: v })} />
            <div>
              <Label htmlFor="c-contraste" className="text-sm">Modo de contraste alto (pleno sol)</Label>
              <p className="text-[11px] text-muted-foreground">Alcance: visual, inmediato. Colores planos de alto contraste para usar la app bajo el sol en obra.</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Switch id="c-oscuro" checked={local.modoOscuro} onCheckedChange={(v) => setLocal({ ...local, modoOscuro: v })} />
            <div>
              <Label htmlFor="c-oscuro" className="text-sm">Modo oscuro (monocromo)</Label>
              <p className="text-[11px] text-muted-foreground">Alcance: visual, inmediato. Recomendado para turno noche; reduce el brillo de la pantalla.</p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            className="tap"
            onClick={() => {
              actualizarConfig(local);
              toast.success("Configuración guardada");
            }}
            disabled={!puede}
          >
            Guardar configuración
          </Button>
          <Button
            variant="outline"
            className="tap"
            disabled={!puede}
            onClick={async () => {
              if (!window.confirm("¿Reiniciar todos los datos de demostración? Se perderán los cambios locales.")) return;
              await repo.reiniciarDatosDemo();
              toast.success("Datos de demostración restaurados");
              window.location.hash = "#/panel";
              window.location.reload();
            }}
          >
            Reiniciar datos de demostración
          </Button>
        </div>
      </Tarjeta>

      <Tarjeta>
        <div className="font-semibold text-sm mb-2">Valores actuales</div>
        <FilaDato etiqueta="Jornada normal">{config.jornadaNormalHoras} h</FilaDato>
        <FilaDato etiqueta="Hora límite de envío">{config.horaLimiteEnvio}</FilaDato>
        <FilaDato etiqueta="Umbral de paralización (tormenta)">{config.umbralParalizacionHoras} h</FilaDato>
        <FilaDato etiqueta="Fecha simulada">{config.fechaSimulada ?? "fecha real del dispositivo"}</FilaDato>
      </Tarjeta>

      <Tarjeta className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <div className="font-semibold text-sm">Verificación de reglas de negocio</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              <strong>Alcance:</strong> comprobación automática sobre los datos ACTUALES del dispositivo. Ejecuta las reglas del documento maestro (§7 y §12) y las pruebas K del prompt adicional: pesos de partidas y grupos, avance ponderado, Curva S sin arrastre, IDC, paralizaciones, solapamientos del tareo, propiedad de escritura y costos. Es de solo lectura: nunca modifica datos.
            </p>
          </div>
          <Button variant="outline" className="tap" onClick={correrVerificacion} disabled={verificando}>
            {verificando ? "Verificando…" : "Ejecutar verificación"}
          </Button>
        </div>
        {pruebas && (
          <div className="max-h-96 overflow-y-auto rounded-xl border border-border">
            <div className="px-3 py-2 text-xs text-muted-foreground border-b border-border tnum sticky top-0 bg-card">
              {aprobadas}/{pruebas.length} comprobaciones correctas
            </div>
            {pruebas.map((p) => (
              <div key={p.nombre} className="flex items-start gap-3 px-3 py-2.5 border-b border-border last:border-0">
                <span aria-hidden="true" className={`font-bold leading-5 ${p.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                  {p.ok ? "✓" : "✗"}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-medium">{p.nombre}</div>
                  <div className="text-xs text-muted-foreground">{p.detalle}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Tarjeta>
    </div>
  );
}
