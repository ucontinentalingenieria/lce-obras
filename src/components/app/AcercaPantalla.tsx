"use client";

/*
 * 8.12 + 9 — Acerca del prototipo: logos, misión/políticas de LCE, versión,
 * cuestionario SUS (10 ítems) y cuestionario Likert 1–5 por dimensión,
 * con sincronización por perfil y exportación a CSV.
 */
import { useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import { ClipboardList, Download, Save, ChartColumn, RefreshCw } from "lucide-react";
import { crearCsv } from "./datosOficina";
import { rutaPermitida } from "@/lib/pwa/domain/permisos";
import { puntajeSUS } from "@/lib/pwa/telemetry";
import { descargar } from "@/lib/pwa/format";
import { CabeceraPantalla, BarraAvance, Tarjeta } from "./bits";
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

  const respondidas = sus.filter(Boolean).length + LIKERT.filter((l) => likert[l.dimension]).length;
  const total = SUS_ITEMS.length + LIKERT.length;
  const guardar = async () => {
    if (await actualizarConfig({ susRespuestas: sus, likertRespuestas: likert })) {
      toast.success(respondidas === total ? "Cuestionarios guardados para sincronizar" : "Borrador guardado. Puedes continuar más tarde.");
    }
  };

  const exportar = () => {
    descargar("cuestionarios-sus-likert.csv", crearCsv([
      ["Cuestionario", "Ítem", "Pregunta", "Respuesta"],
      ...sus.map((r, i) => ["SUS", String(i + 1), SUS_ITEMS[i], r || ""]),
      ...LIKERT.map((l) => ["Likert", l.dimension, l.pregunta, likert[l.dimension] ?? ""]),
    ]));
  };

  return (
    <div className="space-y-5">
      <CabeceraPantalla titulo="Acerca de LCE Obras" detalle="Gestión y seguimiento de obras · LCE Ingeniería y Construcción S.A.C." />
      <Tarjeta className="space-y-3">
        <h2 className="flex items-center gap-2 font-semibold"><ClipboardList className="size-5 text-primary" aria-hidden /> Evaluación del sistema</h2>
        <p className="text-sm text-muted-foreground">Evalúa el registro en campo, la revisión y la consulta de resultados. Esta práctica se sincroniza por perfil. Quien use la misma cuenta verá las respuestas. Usa datos ficticios y recoge los resultados de investigación en las fichas del estudio.</p>
        <p className="text-sm font-medium" role="status">{respondidas} de {total} respuestas</p>
        <BarraAvance frac={respondidas / total} />
      </Tarjeta>

      {/* SUS */}
      <Tarjeta className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-sm">Usabilidad del sistema (SUS)</div>
          <div className="text-sm">
            Puntaje <strong className="tnum text-primary">{puntaje !== null ? `${puntaje} / 100` : "responde los 10 ítems"}</strong>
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
                    className={`min-h-11 min-w-0 flex-1 rounded-lg border text-sm font-semibold ${sus[i] === v ? "bg-primary border-primary text-primary-foreground" : "hover:bg-secondary"}`}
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
        <div className="font-semibold text-sm">Percepción por dimensión (Likert de 1 a 5)</div>
        {LIKERT.map((l) => (
          <div key={l.dimension} className="rounded-lg border border-border p-3">
            <div className="text-sm mb-1"><strong>{l.dimension === "Offline" ? "Sin conexión" : l.dimension}</strong> · {l.pregunta}</div>
            <div className="flex gap-2" role="radiogroup" aria-label={`Dimensión ${l.dimension}`}>
              {[1, 2, 3, 4, 5].map((v) => (
                <button
                  key={v}
                  role="radio"
                  aria-checked={likert[l.dimension] === v}
                  onClick={() => setLikert((prev) => ({ ...prev, [l.dimension]: v }))}
                  className={`min-h-11 min-w-0 flex-1 rounded-lg border text-sm font-semibold ${likert[l.dimension] === v ? "bg-primary border-primary text-primary-foreground" : "hover:bg-secondary"}`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        ))}
      </Tarjeta>

      <div className="flex gap-2 flex-wrap">
        <Button onClick={guardar} disabled={!respondidas}><Save aria-hidden />{respondidas === total ? "Guardar respuestas" : "Guardar borrador"}</Button>
        <Button variant="outline" onClick={exportar} disabled={!respondidas}><Download aria-hidden />Descargar respuestas en CSV</Button>
      </div>
      <div className="flex gap-2 flex-wrap">
        {rutaPermitida(sesion.rol, "indicadores") && (
          <Button variant="ghost" className="tap" asChild><a href="#/indicadores"><ChartColumn aria-hidden /> Ver indicadores del sistema</a></Button>
        )}
        <Button variant="ghost" className="tap" asChild><a href="#/outbox"><RefreshCw aria-hidden /> Estado de sincronización</a></Button>
      </div>
    </div>
  );
}
