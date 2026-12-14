"use client";

/*
 * 8.12 + 9 — Acerca del prototipo: logos, misión/políticas de LCE, versión,
 * cuestionario SUS (10 ítems) y cuestionario Likert 1–5 por dimensión,
 * guardados localmente con exportación a CSV.
 */
import { useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { rutaPermitida } from "@/lib/pwa/domain/permisos";
import { puntajeSUS } from "@/lib/pwa/telemetry";
import { descargar } from "@/lib/pwa/format";
import { Cifra, FilaDato, Tarjeta } from "./bits";
import { Button } from "@/components/ui/button";

const SUS_ITEMS = [
  "Creo que usaría esta aplicación con frecuencia.",
  "Encontré la aplicación innecesariamente compleja.",
  "Pensé que la aplicación era fácil de usar.",
  "Creo que necesitaría ayuda de una persona técnica para usar esta aplicación.",
  "Encontré que las distintas funciones de la aplicación estaban bien integradas.",
  "Pensé que había demasiadas inconsistencias en la aplicación.",
  "Imagino que la mayoría de las personas aprenderían a usar esta aplicación rápidamente.",
  "Encontré la aplicación muy engorrosa de usar.",
  "Me sentí muy seguro al usar la aplicación.",
  "Necesité aprender muchas cosas antes de poder usar la aplicación.",
];

const LIKERT: { dimension: string; pregunta: string }[] = [
  { dimension: "Oportunidad", pregunta: "Capturar el reporte desde el campo me ahorra tiempo al cierre del turno." },
  { dimension: "Exactitud", pregunta: "El cálculo automático de avance reduce los errores de consolidación." },
  { dimension: "Trazabilidad", pregunta: "Las evidencias con fecha, autor y partida dan confianza al reportar." },
  { dimension: "Offline", pregunta: "Trabajar sin conexión y sincronizar después cubre mi operación en campo." },
  { dimension: "Usabilidad", pregunta: "La aplicación es fácil de usar con guantes y con una sola mano." },
];

export default function AcercaPantalla() {
  const { sesion, config, actualizarConfig } = useApp();
  const [sus, setSus] = useState<number[]>(config.susRespuestas ?? Array(10).fill(0));
  const [likert, setLikert] = useState<Record<string, number>>(config.likertRespuestas ?? {});
  const puntaje = puntajeSUS(sus);

  const guardar = async () => {
    actualizarConfig({ susRespuestas: sus, likertRespuestas: likert });
    toast.success("Cuestionarios guardados localmente");
  };

  const exportar = () => {
    const filas = [
      ["Cuestionario", "Ítem", "Pregunta", "Respuesta"].join(","),
      ...sus.map((r, i) => ["SUS", String(i + 1), `"${SUS_ITEMS[i]}"`, r].join(",")),
      ...LIKERT.map((l) => ["Likert", l.dimension, `"${l.pregunta}"`, likert[l.dimension] ?? ""].join(",")),
    ].join("\n");
    descargar("cuestionarios-sus-likert.csv", filas);
    toast.success("CSV de cuestionarios descargado");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <img src="/assets/logo-lce.png" alt="Logo LCE Ingeniería y Construcción S.A.C." className="logo-grayscale h-16 w-auto" />
        <div>
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight">Acerca del prototipo</h1>
          <p className="text-sm text-muted-foreground">
            PWA offline-first para la gestión del seguimiento de obras · v0.2.0
          </p>
        </div>
      </div>

      <Tarjeta className="space-y-2">
        <div className="font-semibold text-sm">LCE Ingeniería y Construcción S.A.C.</div>
        <p className="text-sm text-muted-foreground">
          Soluciones integrales en el ámbito electromecánico y telecomunicaciones para la industria y minería,
          con altos estándares de seguridad, calidad y cuidado del medio ambiente. Chuquibambilla, Grau — Apurímac, Perú.
        </p>
        <div className="grid sm:grid-cols-2 gap-x-6 text-xs text-muted-foreground">
          <FilaDato etiqueta="Política">Seguridad y salud en el trabajo</FilaDato>
          <FilaDato etiqueta="Política">Trabajo en equipo</FilaDato>
          <FilaDato etiqueta="Política">Excelencia e innovación</FilaDato>
          <FilaDato etiqueta="Política">Responsabilidad social y ambiental</FilaDato>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Identidad visual LCE sobre el sistema de diseño «Relate» (lienzo claro, acento azul real, tipografía Inter). Marcadores de posición: logo del cliente (reportes) y logo de la universidad (pie).
        </p>
      </Tarjeta>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Cifra etiqueta="Tecnología" valor="PWA + IndexedDB" sub="sin backend en esta fase" />
        <Cifra etiqueta="Repositorio" valor="Local" sub="migrable a Supabase" />
        <Cifra etiqueta="Sincronización" valor="Simulada" sub="outbox + conflictos" />
        <Cifra etiqueta="Datos" valor="Demostración" sub="caso real anonimizado" />
      </div>

      {/* SUS */}
      <Tarjeta className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-sm">Cuestionario SUS (System Usability Scale)</div>
          <div className="text-sm">
            Puntaje: <strong className="tnum text-royal-signal">{puntaje !== null ? `${puntaje} / 100` : "responde los 10 ítems"}</strong>
            {puntaje !== null && <span className="text-muted-foreground"> ({puntaje >= 68 ? "aceptable" : "por mejorar"})</span>}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Escala 1 (totalmente en desacuerdo) a 5 (totalmente de acuerdo).</p>
        <div className="space-y-3">
          {SUS_ITEMS.map((q, i) => (
            <div key={i} className="rounded-lg border border-border p-3">
              <div className="text-sm mb-2">{i + 1}. {q}</div>
              <div className="flex gap-2" role="radiogroup" aria-label={`Ítem ${i + 1} del SUS`}>
                {[1, 2, 3, 4, 5].map((v) => (
                  <button
                    key={v}
                    role="radio"
                    aria-checked={sus[i] === v}
                    onClick={() => setSus((prev) => prev.map((x, j) => (j === i ? v : x)))}
                    className={`tap flex-1 rounded-full border text-sm font-semibold ${sus[i] === v ? "bg-royal-signal border-royal-signal text-white" : "hover:bg-secondary"}`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Tarjeta>

      {/* Likert por dimensión */}
      <Tarjeta className="space-y-3">
        <div className="font-semibold text-sm">Percepción por dimensión (Likert 1–5)</div>
        {LIKERT.map((l) => (
          <div key={l.dimension} className="rounded-lg border border-border p-3">
            <div className="text-sm mb-1"><strong>{l.dimension}:</strong> {l.pregunta}</div>
            <div className="flex gap-2" role="radiogroup" aria-label={`Dimensión ${l.dimension}`}>
              {[1, 2, 3, 4, 5].map((v) => (
                <button
                  key={v}
                  role="radio"
                  aria-checked={likert[l.dimension] === v}
                  onClick={() => setLikert((prev) => ({ ...prev, [l.dimension]: v }))}
                  className={`tap flex-1 rounded-full border text-sm font-semibold ${likert[l.dimension] === v ? "bg-royal-signal border-royal-signal text-white" : "hover:bg-secondary"}`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        ))}
      </Tarjeta>

      <div className="flex gap-2 flex-wrap">
        <Button className="tap" onClick={guardar}>Guardar respuestas</Button>
        <Button variant="outline" className="tap" onClick={exportar}>Exportar cuestionarios (CSV)</Button>
      </div>

      <Tarjeta className="flex flex-wrap items-center justify-between gap-4">
        <img src="/assets/logo-lce.png" alt="Logo LCE" className="logo-grayscale h-10 w-auto" />
        <div className="text-center">
          <div className="rounded-lg border border-dashed px-6 py-4 text-xs text-muted-foreground">
            LOGO UNIVERSIDAD
            <div>marcador de posición</div>
          </div>
        </div>
        <div className="text-[11px] text-muted-foreground max-w-56">
          Prototipo funcional PWA offline-first. Una sola fuente de verdad: la partida nace en el expediente y alimenta cronograma, reportes, Curva S y valorización.
        </div>
      </Tarjeta>

      <div className="flex gap-2 flex-wrap">
        {rutaPermitida(sesion.rol, "indicadores") && (
          <Button variant="ghost" className="tap" asChild><a href="#/indicadores">Ver indicadores del sistema</a></Button>
        )}
        <Button variant="ghost" className="tap" asChild><a href="#/outbox">Estado de sincronización</a></Button>
      </div>
    </div>
  );
}
