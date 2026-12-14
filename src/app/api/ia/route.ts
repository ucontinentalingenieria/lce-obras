/*
 * API del Asistente de Redacción IA (LCE Obras).
 * Recibe la tarea (qué campo se quiere redactar) y el contexto del formulario;
 * genera 3 alternativas de redacción técnica y concisa con el modelo en el
 * servidor (z-ai-web-dev-sdk). El cliente nunca accede al SDK directamente.
 */
import { NextResponse } from "next/server";
import ZAI from "z-ai-web-dev-sdk";

export const runtime = "nodejs";

const SISTEMA = `Eres un asistente de redacción para supervisores y jefes de obra en proyectos de ingeniería electromecánica y telecomunicaciones para clientes mineros en Apurímac, Perú.
Escribe en español técnico, conciso y profesional: frases cortas, terminología de obra (partidas, metrados, frentes, cuadrillas, horas-hombre, EPP).
No inventes cifras, nombres propios ni horas que no aparezcan en el contexto; si falta un dato, redacta de forma genérica y plausible.
Responde SOLO con JSON válido de la forma {"opciones": ["...", "...", "..."]} con exactamente 3 alternativas, listas para pegar en un formulario.`;

const INSTRUCCIONES: Record<string, string> = {
  clima:
    "Redacta la nota del clima del día: cómo la condición climática indicada afectó o puede afectar el trabajo en el frente (menciona horas si el contexto las indica).",
  paralizacion:
    "Redacta la nota de una paralización de obra: qué ocurrió, el intervalo indicado y su impacto en el frente. Sé objetivo.",
  avance:
    "Redacta la observación del avance de la partida: actividad ejecutada en el frente, método de trabajo y progreso del día (usa el metrado si está en el contexto).",
  seguridad:
    "Redacta las observaciones de seguridad del día: charla de 5 minutos, uso de EPP, orden y limpieza, riesgos identificados. Si hubo incidentes, menciónalo de forma objetiva.",
  "pie-foto":
    "Redacta un pie de foto breve (máximo 15 palabras) para una evidencia fotográfica de avance de obra: qué se ve, partida y frente.",
  devolucion:
    "Redacta el comentario para devolver un reporte diario con observaciones: qué corregir y por qué, en tono constructivo y específico.",
  "solicitud-cambio":
    "Redacta la justificación de una solicitud de cambio de alcance, costo o plazo: motivo técnico, impacto y recomendación clara.",
  conformidad:
    "Redacta el comentario de conformidad del cliente sobre un reporte diario validado (o la observación puntual si el estado es observado).",
  "resumen-diario":
    "Redacta el resumen ejecutivo del día para la gerencia (máximo 4 frases): avance logrado, frentes activos, clima, HH, paralizaciones, riesgos y decisiones esperadas. Tono ejecutivo y directo. Cada opción debe variar el enfoque (avance, riesgo, logros).",
  "revision-reporte":
    "Eres revisor técnico. Lista hasta 5 hallazgos de inconsistencia del reporte (breves, una por opción): avance vs HH, partidas sin movimiento con personal asignado, paralizaciones solapadas con la jornada, evidencia faltante, datos faltantes. Si no hay hallazgos, responde con 1 opción que diga que el reporte es consistente.",
  orden:
    "Redacta la respuesta formal del contratista a una orden de trabajo del cliente: qué se hará, plazo estimado e impacto en costo/plazo. Tono contractual profesional.",
  pedido:
    "Redacta la nota de un pedido de materiales para el almacén: propósito constructivo, urgencia y consecuencia si no llega a tiempo. Máximo 3 frases.",
  nc:
    "Redacta la descripción de una no conformidad y su plan de acción: qué se apartó de la especificación, impacto, acción correctiva, responsable y criterio de cierre. Máximo 4 frases.",
  acta:
    "Redacta el cuerpo de un acta de obra en español formal peruano (estilo notarial): constancia de lo ocurrido con fecha, hora, partes participantes y compromisos. Máximo 120 palabras.",
  hse:
    "Redacta el plan de acción de seguridad para los hallazgos del checklist IPERC del día (qué corregir, cómo, quién y en cuánto tiempo). Máximo 3 frases por opción.",
  "chat-expediente":
    "Responde la pregunta del usuario sobre su obra usando EXCLUSIVAMENTE el contexto JSON del expediente (avances, curva, reportes, paralizaciones, personal, HSE, calidad). Responde en español claro y directo, máximo 4 frases, citando cifras del contexto cuando existan. Cada opción debe responder la misma pregunta con distinto nivel de detalle (breve, medio, con recomendación).",
};

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { tarea?: string; contexto?: Record<string, unknown> };
    const tarea = String(body?.tarea ?? "");
    const contexto = body?.contexto ?? {};
    const instruccion = INSTRUCCIONES[tarea];
    if (!instruccion) {
      return NextResponse.json({ error: "Tarea no reconocida" }, { status: 400 });
    }

    const zai = await ZAI.create();
    const completion = await Promise.race([
      zai.chat.completions.create({
        messages: [
          { role: "assistant", content: SISTEMA },
          {
            role: "user",
            content: `${instruccion}\n\nContexto del formulario (JSON):\n${JSON.stringify(contexto, null, 2)}`,
          },
        ],
        thinking: { type: "disabled" },
      }),
      new Promise<never>((_, rechazar) => setTimeout(() => rechazar(new Error("Tiempo de espera agotado")), 25000)),
    ]);

    const crudo = completion.choices[0]?.message?.content ?? "";
    const opciones = extraerOpciones(crudo);
    if (!opciones.length) {
      return NextResponse.json({ error: "El modelo no devolvió redacciones" }, { status: 502 });
    }
    return NextResponse.json({ opciones });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Error del asistente IA" },
      { status: 500 }
    );
  }
}

/** Extrae las alternativas de la respuesta del modelo (JSON o líneas sueltas). */
function extraerOpciones(texto: string): string[] {
  if (!texto) return [];
  const limpio = texto.trim().replace(/```json/gi, "").replace(/```/g, "");
  const inicio = limpio.indexOf("{");
  const fin = limpio.lastIndexOf("}");
  if (inicio >= 0 && fin > inicio) {
    try {
      const obj = JSON.parse(limpio.slice(inicio, fin + 1)) as { opciones?: unknown };
      if (Array.isArray(obj.opciones)) {
        return obj.opciones.map((x) => String(x).trim()).filter(Boolean).slice(0, 4);
      }
    } catch {
      /* continúa con el respaldo por líneas */
    }
  }
  const lineas = limpio
    .split("\n")
    .map((l) => l.replace(/^[-*\d.)\s"[\]]+/, "").replace(/["\s]+$/, "").trim())
    .filter((l) => l.length > 12);
  return lineas.slice(0, 3);
}
