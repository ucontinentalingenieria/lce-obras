/*
 * VLM — descripción técnica de evidencias fotográficas (v3).
 * Recibe una imagen en data URL y devuelve una descripción breve de obra
 * lista para usarse como pie de foto / observación (z-ai-web-dev-sdk, solo backend).
 */
import { NextResponse } from "next/server";
import ZAI from "z-ai-web-dev-sdk";

export const runtime = "nodejs";

const PROMPT = `Analiza la fotografía de obra. Devuelve SOLO JSON válido:
{"descripcion": "descripción técnica breve (1-2 frases) de lo que se ve, en español de obra",
 "pie": "pie de foto máximo 15 palabras",
 "hallazgos": "observación puntual si detectas un problema visible de seguridad o calidad; cadena vacía si no hay"}
No inventes nombres de personas ni marcas.`;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { imagen?: string };
    const imagen = String(body?.imagen ?? "");
    if (!imagen.startsWith("data:image/")) {
      return NextResponse.json({ error: "Imagen no válida" }, { status: 400 });
    }
    if (imagen.length > 4_000_000) {
      return NextResponse.json({ error: "Imagen demasiado grande" }, { status: 413 });
    }

    const zai = await ZAI.create();
    const visionBody = {
      messages: [
        {
          role: "user" as const,
          content: [
            { type: "text" as const, text: PROMPT },
            { type: "image_url" as const, image_url: { url: imagen } },
          ],
        },
      ],
    };
    const completion = await Promise.race([
      zai.chat.completions.createVision(visionBody as Parameters<typeof zai.chat.completions.createVision>[0]),
      new Promise<never>((_, rechazar) => setTimeout(() => rechazar(new Error("Tiempo de espera agotado")), 30000)),
    ]);

    const crudo = completion.choices[0]?.message?.content ?? "";
    const limpio = crudo.trim().replace(/```json/gi, "").replace(/```/g, "");
    const inicio = limpio.indexOf("{");
    const fin = limpio.lastIndexOf("}");
    if (inicio >= 0 && fin > inicio) {
      try {
        const obj = JSON.parse(limpio.slice(inicio, fin + 1)) as {
          descripcion?: string; pie?: string; hallazgos?: string;
        };
        return NextResponse.json({
          descripcion: String(obj.descripcion ?? "").slice(0, 500),
          pie: String(obj.pie ?? "").slice(0, 120),
          hallazgos: String(obj.hallazgos ?? "").slice(0, 300),
        });
      } catch {
        /* sigue al respaldo */
      }
    }
    return NextResponse.json({ descripcion: limpio.slice(0, 500), pie: "", hallazgos: "" });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Error de visión IA" },
      { status: 500 }
    );
  }
}
