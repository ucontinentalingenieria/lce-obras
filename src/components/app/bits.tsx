"use client";

import type { ReactNode } from "react";
import { CircleDashed, CircleCheck, Clock3, CircleAlert, Send, RefreshCw, PencilLine, TriangleAlert, type LucideIcon } from "lucide-react";
import { fmtPct, fmtFecha } from "@/lib/pwa/format";
import type { PuntoCurva } from "@/lib/pwa/types";
import { GraficoSeries } from "./charts";

/* ---------- etiquetas de estado ---------- */

const MAPA_ESTADO: Record<string, { simbolo: LucideIcon; texto: string; clase: string }> = {
  revision_jefe: { simbolo: Clock3, texto: "En revisión del Jefe", clase: "estado-pendiente" },
  borrador: { simbolo: CircleDashed, texto: "Borrador", clase: "estado-borrador" },
  enviado: { simbolo: Send, texto: "Enviado", clase: "estado-enviado" },
  devuelto: { simbolo: CircleAlert, texto: "Devuelto", clase: "estado-conflicto" },
  validado: { simbolo: CircleCheck, texto: "Validado", clase: "estado-validado" },
  rectificado: { simbolo: PencilLine, texto: "Rectificado", clase: "estado-rectificado" },
  pendiente: { simbolo: RefreshCw, texto: "Pendiente", clase: "estado-pendiente" },
  pending: { simbolo: RefreshCw, texto: "Pendiente", clase: "estado-pendiente" },
  synced: { simbolo: CircleCheck, texto: "Sincronizado", clase: "estado-sincronizado" },
  conflict: { simbolo: CircleAlert, texto: "Conflicto", clase: "estado-conflicto" },
  presentada: { simbolo: Send, texto: "Presentada", clase: "estado-presentada" },
  conformada: { simbolo: CircleCheck, texto: "Conformada", clase: "estado-conformada" },
  facturable: { simbolo: CircleCheck, texto: "Facturable", clase: "estado-facturable" },
  conforme: { simbolo: CircleCheck, texto: "Conforme", clase: "estado-conforme" },
  observado: { simbolo: CircleAlert, texto: "Observado", clase: "estado-observado" },
  aprobada: { simbolo: CircleCheck, texto: "Aprobada", clase: "estado-aprobada" },
  rechazada: { simbolo: CircleAlert, texto: "Rechazada", clase: "estado-rechazada" },
  enviada: { simbolo: Send, texto: "Enviada", clase: "estado-enviada" },
};

export function EstadoChip({ estado, sync }: { estado?: string; sync?: boolean }) {
  if (!estado) return null;
  const m = MAPA_ESTADO[estado] ?? { simbolo: CircleDashed, texto: estado, clase: "" };
  return (
    <span className={`estado ${m.clase}`} role="status">
      <m.simbolo className="size-3.5 shrink-0" aria-hidden="true" /> {m.texto}
      {sync && <span className="sr-only">de sincronización</span>}
    </span>
  );
}

export function SyncChip({ syncEstado }: { syncEstado?: string | null }) {
  if (!syncEstado || syncEstado === "synced") return null;
  return <EstadoChip estado={syncEstado} sync />;
}

/* ---------- contenedores ---------- */

export function Tarjeta({ children, className = "", enlace = false }: { children: ReactNode; className?: string; enlace?: boolean }) {
  return (
    <div className={`superficie rounded-xl border border-border bg-card text-card-foreground p-4 shadow-relate-sm ${enlace ? "tarjeta-link" : ""} ${className}`}>
      {children}
    </div>
  );
}

export function CabeceraPantalla({ titulo, detalle, accion }: { titulo: string; detalle?: string; accion?: ReactNode }) {
  return (
    <header className="cabecera-pantalla flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold leading-tight tracking-tight md:text-[1.75rem]">{titulo}</h1>
        {detalle && <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{detalle}</p>}
      </div>
      {accion}
    </header>
  );
}

export function Bloque({ titulo, accion, children, desc, className = "" }: { titulo: string; accion?: ReactNode; children: ReactNode; desc?: string; className?: string }) {
  return (
    <section className={`space-y-3 ${className}`}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
            <h2 className="text-base font-semibold">{titulo}</h2>
            {desc && <p className="mt-0.5 text-sm text-muted-foreground">{desc}</p>}
        </div>
        {accion}
      </div>
      {children}
    </section>
  );
}

export function Cifra({
  etiqueta, valor, sub, tono, icono: Icono,
}: {
  etiqueta: string;
  valor: ReactNode;
  sub?: ReactNode;
  tono?: "lavanda" | "violeta" | "teal" | "ámbar" | "coral";
  icono?: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}) {
  const tonoClase = tono === "lavanda" ? "kpi-lavanda" : tono === "violeta" ? "kpi-violeta" : tono === "teal" ? "kpi-teal" : tono === "ámbar" ? "kpi-ambar" : tono === "coral" ? "kpi-coral" : "";
  return (
    <div className={`kpi ${tonoClase}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-medium text-muted-foreground">{etiqueta}</div>
        {Icono && (
          <span className="icono-kpi" aria-hidden="true">
            <Icono className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </span>
        )}
      </div>
      <div className="mt-1 break-words text-xl font-semibold leading-tight tracking-tight tnum text-[var(--heading-ink)] sm:text-2xl">
        {valor}
      </div>
      {sub && <div className="text-xs text-muted-foreground mt-1">{sub}</div>}
    </div>
  );
}

export function AlertaTexto({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 border-l-[3px] border-amber-pending bg-[#fff7ec] dark:bg-[#2a2113] px-3 py-2.5 text-sm rounded-r-xl">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--chart-4)]" />
      <div className="flex-1 text-slate-caption dark:text-foreground/90">{children}</div>
    </div>
  );
}

export function BarraAvance({ frac }: { frac: number }) {
  const pct = Math.min(100, Math.max(0, frac * 100));
  return (
    <div className="barra-avance" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${pct}%` }} />
    </div>
  );
}

export function FilaDato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 border-b border-dashed border-border last:border-0">
      <span className="text-xs text-muted-foreground">{etiqueta}</span>
      <span className="text-sm text-right tnum">{children}</span>
    </div>
  );
}

export function Vacio({ children }: { children: ReactNode }) {
  return (
    <div className="border border-dashed border-border rounded-xl p-6 text-center text-sm text-muted-foreground bg-card/60 dark:bg-transparent">{children}</div>
  );
}

/** Comparación de avance acumulado con datos del día y referencia a sus reportes. */
export function CurvaSGrafico({
  puntos, alto = 260, mostrarTabla = false, compacto = false,
  etiquetaReal = "Real validado", onSeleccionarDia, onVerDetalleDia, mostrarProgramado = true, diaSeleccionado,
}: {
  puntos: PuntoCurva[];
  alto?: number;
  mostrarTabla?: boolean;
  compacto?: boolean;
  etiquetaReal?: string;
  onSeleccionarDia?: (dia: number) => void;
  onVerDetalleDia?: (dia: number) => void;
  mostrarProgramado?: boolean;
  diaSeleccionado?: number;
}) {
  const plan = {
    nombre: "Programado",
    color: "var(--chart-1)",
    valores: puntos.map((p) => p.programadoAcum),
    discontinuo: true,
  };
  const real = {
    nombre: etiquetaReal,
    color: /preliminar|pendiente/i.test(etiquetaReal) ? "var(--chart-4)" : "var(--chart-3)",
    valores: puntos.map((p) => p.realAcum),
    area: true,
  };
  const filas = mostrarTabla ? {
    columnas: ["Día y fecha", ...(mostrarProgramado ? ["Plan del día", "Plan acumulado"] : []),
      "Real del día", "Real acumulado", ...(mostrarProgramado ? ["Desvío (pp)", "IDC"] : []), "Reportes"],
    filas: puntos.map((p) => [
      p.dia + " · " + fmtFecha(p.fecha),
      ...(mostrarProgramado ? [fmtPct(p.programadoDia, 2), fmtPct(p.programadoAcum, 2)] : []),
      fmtPct(p.realDia, 2),
      fmtPct(p.realAcum, 2),
      ...(mostrarProgramado ? [p.desvioPp === null ? "—" : (p.desvioPp * 100).toFixed(2), p.idc?.toFixed(2) ?? "—"] : []),
      String(p.reportes.length),
    ]),
  } : undefined;
  const seleccionado = puntos.findIndex((p) => p.dia === diaSeleccionado);

  return (
    <GraficoSeries
      aria={"Curva S · " + (mostrarProgramado ? "Programado y " + etiquetaReal.toLowerCase() : etiquetaReal)}
      etiquetas={puntos.map((p) => "D" + p.dia)}
      descripcionIndice={(i) => "Día " + puntos[i].dia + " · " + fmtFecha(puntos[i].fecha)}
      series={mostrarProgramado ? [plan, real] : [real]}
      formato={(valor) => fmtPct(valor, compacto ? 0 : 1)}
      alto={alto}
      tabla={mostrarTabla}
      datosTabla={filas}
      seleccion={seleccionado >= 0 ? seleccionado : undefined}
      onSeleccionar={onSeleccionarDia ? (i) => onSeleccionarDia(puntos[i].dia) : undefined}
      onVerDetalle={onVerDetalleDia ? (i) => onVerDetalleDia(puntos[i].dia) : undefined}
      textoSeleccionar="Ver reportes del día"
    />
  );
}

