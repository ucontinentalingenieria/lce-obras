"use client";

/*
 * Asistente de redacción con IA — botón reutilizable junto a los campos de
 * texto de los formularios. Genera 3 redacciones profesionales a partir del
 * contexto (/api/ia, modelo en el backend). Sin conexión usa plantillas
 * locales para no bloquear el trabajo en campo (enfoque offline-first).
 */
import { useId, useState } from "react";
import { Check, RefreshCw, Sparkles } from "lucide-react";
import { useApp } from "./AppRoot";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export type TareaIA =
  | "clima"
  | "paralizacion"
  | "avance"
  | "seguridad"
  | "pie-foto"
  | "devolucion"
  | "solicitud-cambio"
  | "conformidad"
  | "resumen-diario"
  | "hse"
  | "pedido"
  | "orden"
  | "nc"
  | "acta";

interface Props {
  tarea: TareaIA;
  contexto: Record<string, unknown>;
  onAplicar: (texto: string) => void;
  titulo?: string;
  /** Botón icono reducido (para campos pequeños como el pie de foto). */
  compacto?: boolean;
  className?: string;
}

const TITULOS: Record<TareaIA, string> = {
  clima: "Nota del clima",
  paralizacion: "Nota de la paralización",
  avance: "Observación del avance",
  seguridad: "Observaciones de seguridad",
  "pie-foto": "Pie de foto",
  devolucion: "Comentario de devolución",
  "solicitud-cambio": "Justificación del cambio",
  conformidad: "Comentario de conformidad",
  "resumen-diario": "Resumen ejecutivo del día",
  hse: "Plan de acción de seguridad",
  acta: "Cuerpo del acta de obra",
  pedido: "Nota del pedido",
  orden: "Respuesta a la orden",
  nc: "Plan de acción de la no conformidad",
};

/* ---------- plantillas locales (respaldo sin conexión) ---------- */

const PLANTILLAS: Record<TareaIA, (c: Record<string, unknown>) => string[]> = {
  orden: (c) => {
    const impacto = [c.afectaPlazo && "plazo", c.afectaCosto && "costo"].filter(Boolean).join(" y ");
    return [
      "Revisaremos la instrucción con el equipo responsable y comunicaremos las acciones y fechas de atención.",
      "Solicitamos precisar el alcance de la instrucción antes de definir los recursos necesarios para atenderla.",
      impacto ? "Se evaluará el impacto en " + impacto + " y se remitirá el sustento para su revisión." : "Coordinaremos la ejecución y dejaremos constancia del resultado en el reporte diario.",
    ];
  },
  nc: (c) => {
    const detalle = String(c.descripcion || "").trim();
    return [
      "Identificar la causa de la no conformidad y acordar una medida correctiva con el responsable.",
      "Documentar el hallazgo con evidencias. Verificar la corrección en campo antes de solicitar el cierre.",
      "Programar la revisión de la medida correctiva y registrar el resultado de la inspección.",
    ].map((s) => detalle ? detalle + "\n" + s : s);
  },
  pedido: (c) => {
    const destino = String(c.destino || "la obra");
    const urgencia = String(c.urgencia || "normal").toLowerCase();
    return [
      "Solicito el despacho de los materiales detallados a " + destino + " con prioridad " + urgencia + ".",
      "Confirmar disponibilidad y fecha de entrega en " + destino + " para coordinar la recepción con el equipo de obra.",
      "Revisar las cantidades solicitadas para " + destino + " e informar si algún material requiere una entrega parcial.",
    ];
  },
  clima: (c) => [
    `Condición ${String(c.condicion ?? "climática")} durante la jornada en el frente ${String(c.frente ?? "de trabajo")}; se supervisó la estabilidad de excavaciones y el tránsito de equipos.`,
    `${String(c.condicion ?? "Condición climática")} intermitente: se reforzaron las protecciones de materiales y se suspendieron trabajos en altura de manera preventiva.`,
    `El clima no restringió las actividades del frente; se mantuvo el programa de trabajo con seguimiento de la previsión horaria.`,
  ],
  paralizacion: (c) => [
    `Paralización del frente ${String(c.frente ?? "")} de ${String(c.inicio ?? "")} a ${String(c.fin ?? "")} h por ${String(c.motivo ?? "motivo operativo")}; no se registraron daños en personal ni equipos.`,
    `Suspensión de actividades (${String(c.inicio ?? "")}–${String(c.fin ?? "")} h) por ${String(c.motivo ?? "evento no programado")}; se reprogramaron las cuadrillas al reanudar el turno.`,
    `Interrupción de ${String(c.horas ?? "")} h por ${String(c.motivo ?? "evento no programado")}; el impacto se refleja en el metrado del día y se evalúa ampliación de plazo.`,
  ],
  avance: (c) => [
    `Se ejecutó ${String(c.partida ?? "la partida")} con un metrado del día de ${String(c.metrado ?? "—")} ${String(c.unidad ?? "")}; avance conforme al método de trabajo previsto.`,
    `Avance de ${String(c.partida ?? "la partida")}: ${String(c.metrado ?? "—")} ${String(c.unidad ?? "")} ejecutados en el frente ${String(c.frente ?? "")}; cuadrilla completa durante el turno.`,
    `Trabajo continuo en ${String(c.partida ?? "la partida")} (${String(c.metrado ?? "—")} ${String(c.unidad ?? "")}); sin interferencias ni retrabajos durante la jornada.`,
  ],
  seguridad: (c) => [
    `Charla de 5 minutos realizada; verificación de EPP y orden y limpieza del frente ${String(c.frente ?? "")} sin hallazgos relevantes.`,
    `Sin incidentes ni cuasi accidentes. Se reforzó el control de accesos y la señalización de las zonas de trabajo.`,
    `Riesgo identificado y controlado en el frente ${String(c.frente ?? "")}; se dio seguimiento al permiso de trabajo en caliente y a la inspección de equipos.`,
  ],
  "pie-foto": (c) => [
    `Evidencia de avance en ${String(c.partida ?? "la partida")}, frente ${String(c.frente ?? "")} (${String(c.fecha ?? "día en curso")}).`,
    `Registro fotográfico del frente ${String(c.frente ?? "")}: ejecución de ${String(c.partida ?? "la partida")}.`,
    `Avance de obra documentado: ${String(c.partida ?? "partida en ejecución")}.`,
  ],
  devolucion: (c) => [
    `El reporte N.º ${String(c.numero ?? "")} presenta inconsistencias en el metrado reportado frente a las evidencias adjuntas; subsana y reenvía.`,
    `Completar la observación de la partida ${String(c.partida ?? "principal")} y verificar las horas-hombre del tareo antes del reenvío.`,
    `Las evidencias no corresponden al frente declarado; corrige el pie de foto y la asociación de partidas.`,
  ],
  "solicitud-cambio": (c) => [
    `Se solicita el cambio por interferencia no prevista en ${String(c.origen ?? "el expediente")}: impacto en costo y plazo evaluado con el área técnica.`,
    `Justificación: condición de campo distinta a la del expediente técnico; se adjunta sustento metrado y cotización referencial.`,
    `El cambio optimiza el método de ejecución y evita retrabajos; impacto compensado dentro del presupuesto autorizado.`,
  ],
  conformidad: (c) => [
    `Conforme con el reporte N.º ${String(c.numero ?? "")}: avances y evidencias corresponden a lo ejecutado en campo.`,
    `Reporte completo y trazable; se tomó conocimiento del avance y sus evidencias fotográficas.`,
    `Conforme, con la indicación de mantener la frecuencia de evidencias en la partida ${String(c.partida ?? "principal")}.`,
  ],
  "resumen-diario": (c) => [
    `El frente ${String(c.frente ?? "de obra")} avanzó ${String(c.avanceDia ?? "—")} % del día (acumulado ${String(c.avanceAcum ?? "—")} %) con ${String(c.hh ?? "—")} HH; clima ${String(c.clima ?? "sin registro")}${Number(c.horasParal ?? 0) > 0 ? ` y ${String(c.horasParal)} h de paralización` : " sin paralizaciones"}. Gerencia esperará la validación para consolidar la Curva S.`,
    `Jornada ejecutada en ${String(c.frente ?? "el frente")}: avance ${String(c.avanceDia ?? "—")} %, ${String(c.evidencias ?? "0")} evidencia(s) registrada(s)${Number(c.hallazgosHSE ?? 0) > 0 ? `, ${String(c.hallazgosHSE)} hallazgo(s) de seguridad con plan de acción` : ", sin hallazgos de seguridad"}. Riesgo principal: continuidad de abastecimiento.`,
    `Resumen del día: ${String(c.hh ?? "—")} HH ejecutadas, avance del ${String(c.avanceDia ?? "—")} % en el frente ${String(c.frente ?? "")}; se mantiene el programa salvo decisiones de abastecimiento y validación pendiente del Líder.`,
  ],
  hse: (c) => {
    const hallazgos = Array.isArray(c.hallazgos) ? (c.hallazgos as string[]) : [];
    if (!hallazgos.length) {
      return [
        "Sin hallazgos del IPERC del día: se mantiene el plan de prevención vigente y la supervisión de EPP por frente.",
      ];
    }
    const lista = hallazgos.slice(0, 3).join("; ");
    return [
      `Plan de acción: corregir de inmediato ${lista}; responsable el Supervisor de frente, verificación en la inspección del próximo turno.`,
      `Los hallazgos (${lista}) se tratan con permiso de trabajo corregido y charla reforzada; cierre con evidencia fotográfica antes de 24 horas.`,
      `Acción correctiva: suspender la actividad afectada hasta subsanar ${lista}; el Jefe de Obra valida el cierre y lo documenta en el reporte siguiente.`,
    ];
  },
  acta: (c) => {
    const tipo = String(c.tipo ?? "Acta de obra");
    const fecha = String(c.fecha ?? "");
    const codigo = String(c.codigo ?? "");
    const par = Number(c.paralizaciones ?? 0);
    return [
      `En la Plataforma XP, Chiquibambilla, Grau — Apurímac, a los ${fecha.slice(8, 10)} días del mes de ${fecha.slice(5, 7)} de ${fecha.slice(0, 4)}, se deja constancia de lo siguiente en el marco del expediente ${codigo}: se registra el evento que motiva el presente ${tipo.toLowerCase()}${par > 0 ? `, acumulándose ${par} paralización(es) documentada(s) en los reportes diarios` : ""}. Los presentes acuerdan continuar según el programa vigente y suscriben en señal de conformidad.`,
      `Siendo las horas indicadas en el parte correspondiente del ${fecha}, los abajo firmantes —por LCE Ingeniería y Construcción S.A.C. y la Supervisión del Cliente— dejamos constancia del evento documentado en el expediente ${codigo}, con las referencias adjuntas, comprometiendo las acciones correctivas y los plazos que se detallan en el cuerpo del presente documento.`,
      `Se deja constancia notarial del evento registrado en ${codigo} con fecha ${fecha}; el documento forma parte del expediente de obra y queda disponible para la valorización, el reclamo o la ampliación de plazo que corresponda según contrato.`,
    ];
  },
};

function plantillasLocales(tarea: TareaIA, contexto: Record<string, unknown>): string[] {
  try {
    return PLANTILLAS[tarea](contexto);
  } catch {
    return ["Registro de la jornada conforme al programa de trabajo."];
  }
}

export default function AsistenteIA({ tarea, contexto, onAplicar, titulo, compacto = false, className }: Props) {
  const { enLinea } = useApp();
  const campo = useId();
  const [abierto, setAbierto] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [opciones, setOpciones] = useState<string[]>([]);
  const [eleccion, setEleccion] = useState(0);
  const [texto, setTexto] = useState("");

  const generar = async () => {
    setCargando(true);
    setOpciones([]);
    try {
      if (!enLinea) throw new Error("offline");
      const res = await fetch("/api/ia", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tarea, contexto }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Error del asistente");
      const data = (await res.json()) as { opciones: string[] };
      if (!data.opciones?.length) throw new Error("Sin resultados");
      aplicarOpciones(data.opciones);
    } catch {
      toast.info("Sin conexión con el asistente — se usaron plantillas locales");
      aplicarOpciones(plantillasLocales(tarea, contexto));
    } finally {
      setCargando(false);
    }
  };

  const aplicarOpciones = (lista: string[]) => {
    setOpciones(lista);
    setEleccion(0);
    setTexto(lista[0] ?? "");
  };

  const abrir = () => {
    setAbierto(true);
    if (!cargando) void generar();
  };

  const aplicar = () => {
    const t = texto.trim();
    if (!t) {
      toast.error("Elige o edita una redacción antes de aplicar");
      return;
    }
    onAplicar(t);
    setAbierto(false);
    toast.success("Texto del asistente aplicado");
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={cn("gap-1.5 border-primary/30 text-primary hover:bg-accent hover:text-accent-foreground", compacto ? "px-2.5" : "", className)}
        onClick={abrir}
        aria-label={`Asistente IA: ${titulo ?? TITULOS[tarea]}`}
        title="Asistente IA — redactar con IA"
      >
        <Sparkles className="size-4 text-primary" aria-hidden="true" />
        {!compacto && <span className="text-xs font-semibold">Asistente IA</span>}
      </Button>

      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Sparkles className="size-4 text-primary" aria-hidden="true" />
              {titulo ?? TITULOS[tarea]}
            </DialogTitle>
            <DialogDescription>
              Elige una sugerencia, verifica que coincida con lo ocurrido en obra y edítala antes de aplicarla.
            </DialogDescription>
          </DialogHeader>

          {cargando ? (
            <div className="py-8 text-center space-y-3" role="status" aria-live="polite">
              <div className="mx-auto h-8 w-8 rounded-full border-2 border-royal-signal/30 border-t-royal-signal animate-spin" aria-hidden="true" />
              <div className="text-sm text-muted-foreground">Generando redacciones…</div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-2" role="radiogroup" aria-label="Redacciones sugeridas">
                {opciones.map((o, i) => (
                  <button
                    key={i}
                    type="button"
                    role="radio"
                    aria-checked={eleccion === i}
                    onClick={() => {
                      setEleccion(i);
                      setTexto(o);
                    }}
                    className={cn(
                      "w-full text-left rounded-xl border p-3 text-sm transition-colors tap",
                      eleccion === i
                        ? "border-primary bg-accent text-accent-foreground font-medium"
                        : "border-border/80 bg-card hover:bg-secondary"
                    )}
                  >
                    <span className="mr-2 text-[11px] font-bold tnum text-royal-signal">{i + 1}.</span>
                    {o}
                  </button>
                ))}
              </div>

              <div>
                <Label htmlFor={campo} className="text-xs">Editar antes de aplicar (opcional)</Label>
                <Textarea id={campo} className="min-h-20 mt-1" value={texto} onChange={(e) => setTexto(e.target.value)} />
              </div>

              <div className="flex flex-wrap gap-2 justify-end">
                <Button type="button" variant="outline" className="tap" onClick={generar} disabled={cargando}>
                  <RefreshCw aria-hidden="true" /> Regenerar
                </Button>
                <Button type="button" className="tap" onClick={aplicar} disabled={!texto.trim()}>
                  <Check aria-hidden="true" /> Aplicar al campo
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
