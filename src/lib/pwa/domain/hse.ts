/*
 * Plantillas dinámicas de checklist HSE (IPERC) por tipo de trabajo.
 * El paso 7 del reporte activa los checklists según los tipos de trabajo del día.
 */
import type { ItemHSE, TipoTrabajoHSE } from "../types";

export const ETIQUETA_TIPO_HSE: Record<TipoTrabajoHSE, string> = {
  altura: "Trabajo en altura",
  energias: "Energías peligrosas (bloqueo y etiquetado)",
  izaje: "Izaje y montaje de cargas",
  espacio: "Espacio confinado",
  excavacion: "Excavaciones y zanjas",
  electrico: "Trabajo eléctrico en tableros",
};

interface PlantillaHSE {
  tipo: TipoTrabajoHSE;
  items: string[];
}

export const PLANTILLAS_HSE: PlantillaHSE[] = [
  {
    tipo: "altura",
    items: [
      "ARN con doble cabo y absorbedor inspeccionado",
      "Punto de anclaje certificado identificado (resistencia ≥ 22 kN)",
      "Línea de vida vertical u horizontal instalada",
      "Barandales y cubrimiento de aberturas en plataformas",
      "Zona de proyección de herramientas señalizada",
      "Certificado médico y curso de altura vigentes del personal",
    ],
  },
  {
    tipo: "energias",
    items: [
      "Bloqueo y etiquetado (LOTO) aplicado a todas las fuentes",
      "Candados personales asignados a cada trabajador expuesto",
      "Ausencia de energía verificada con detector/multímetro",
      "Tarjetas de advertencia colocadas en tableros",
      "Liberación de energías residenciales (descarga a tierra)",
      "Autorización de trabajo escrita vigente",
    ],
  },
  {
    tipo: "izaje",
    items: [
      "Certificación vigente de grúa/equipo de izaje y operador",
      "Plan de izaje aprobado y radio de maniobra delimitado",
      "Estrobos, grilletes y eslingas inspeccionados (código de color)",
      "Tarjeta de identificación de carga colocada",
      "Señalero designado y comunicación probada",
      "Vientos ≤ límite del plan; zona exclusiva despejada",
    ],
  },
  {
    tipo: "espacio",
    items: [
      "Permiso de entrada a espacio confinado vigente",
      "Medición de gases (O₂, LEL, H₂S, CO) antes y durante",
      "Ventilación forzada operando",
      "Guardián de entrada permanente en boca de acceso",
      "Sistema de rescate y arnés de recuperación listos",
      "Iluminación a prueba de explosión 12/24 V",
    ],
  },
  {
    tipo: "excavacion",
    items: [
      "Ubicación de servicios enterrados verificada (SCOUT/plano)",
      "Taludes y entibación según tipo de suelo (>1.5 m obligatorio)",
      "Barandas, señalética y luces perimetrales",
      "Material retirado a ≥ 1 m del borde de la zanja",
      "Escaleras o medios de acceso cada 7.5 m",
      "Inspección post-lluvia antes de reingresar",
    ],
  },
  {
    tipo: "electrico",
    items: [
      "Permiso de trabajo eléctrico emitido y vigente",
      "EPP dieléctrico (guantes clase, careta arco) inspeccionado",
      "Tablero energizado señalizado y delimitado",
      "Herramientas aisladas con certificación",
      "Límites de aproximación respetados por terceros",
      "Extintor PQS/CO₂ y manta ignífuga en el frente",
    ],
  },
];

/** Construye los ítems vacíos de un checklist para un tipo de trabajo. */
export function crearChecklist(tipo: TipoTrabajoHSE): ChecklistHSELite {
  const plantilla = PLANTILLAS_HSE.find((p) => p.tipo === tipo);
  const items: ItemHSE[] = (plantilla?.items ?? []).map((texto, i) => ({
    id: `${tipo}-${i + 1}`,
    texto,
    respuesta: null,
    nota: "",
  }));
  return { tipo, items };
}

/** Alias local para evitar acoplamiento del import. */
export type ChecklistHSELite = { tipo: TipoTrabajoHSE; items: ItemHSE[] };

/** ¿Hay respuestas "no" (no conformidades de seguridad)? */
export function checklistConHallazgos(cl: ChecklistHSELite): ItemHSE[] {
  return cl.items.filter((i) => i.respuesta === "no");
}

/** Resumen textual de un checklist para observaciones del reporte. */
export function resumenChecklist(cl: ChecklistHSELite): string {
  const no = checklistConHallazgos(cl);
  const ok = cl.items.filter((i) => i.respuesta === "ok").length;
  const na = cl.items.filter((i) => i.respuesta === "na").length;
  const base = `${ETIQUETA_TIPO_HSE[cl.tipo]}: ${ok} conforme(s)${na ? `, ${na} N/A` : ""}`;
  return no.length ? `${base} · hallazgos: ${no.map((i) => i.texto).join("; ")}` : base;
}
