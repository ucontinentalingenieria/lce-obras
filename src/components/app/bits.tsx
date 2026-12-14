"use client";

/*
 * Piezas de interfaz compartidas — sistema de diseño «Relate».
 * Un solo acento (azul real var(--chart-1)), tarjetas suaves, chips píldora con
 * punto de color por estado + símbolo de respaldo (accesibilidad).
 */
import type { ReactNode } from "react";
import { fmtPct, fmtFecha } from "@/lib/pwa/format";
import type { PuntoCurva } from "@/lib/pwa/types";
import { GraficoSeries } from "./charts";

/* ---------- etiquetas de estado ---------- */

const MAPA_ESTADO: Record<string, { simbolo: string; texto: string; clase: string }> = {
  borrador: { simbolo: "○", texto: "Borrador", clase: "estado-borrador" },
  enviado: { simbolo: "◐", texto: "Enviado", clase: "estado-enviado" },
  devuelto: { simbolo: "!", texto: "Devuelto", clase: "estado-conflicto" },
  validado: { simbolo: "●", texto: "Validado", clase: "estado-validado" },
  rectificado: { simbolo: "◐", texto: "Rectificado", clase: "estado-rectificado" },
  pendiente: { simbolo: "↻", texto: "Pendiente", clase: "estado-pendiente" },
  pending: { simbolo: "↻", texto: "Pendiente", clase: "estado-pendiente" },
  synced: { simbolo: "✓", texto: "Sincronizado", clase: "estado-sincronizado" },
  conflict: { simbolo: "!", texto: "Conflicto", clase: "estado-conflicto" },
  presentada: { simbolo: "◐", texto: "Presentada", clase: "estado-presentada" },
  conformada: { simbolo: "●", texto: "Conformada", clase: "estado-conformada" },
  facturable: { simbolo: "●", texto: "Facturable", clase: "estado-facturable" },
  conforme: { simbolo: "●", texto: "Conforme", clase: "estado-conforme" },
  observado: { simbolo: "!", texto: "Observado", clase: "estado-observado" },
  aprobada: { simbolo: "●", texto: "Aprobada", clase: "estado-aprobada" },
  rechazada: { simbolo: "!", texto: "Rechazada", clase: "estado-rechazada" },
  enviada: { simbolo: "◐", texto: "Enviada", clase: "estado-enviada" },
};

export function EstadoChip({ estado, sync }: { estado?: string; sync?: boolean }) {
  if (!estado) return null;
  const m = MAPA_ESTADO[estado] ?? { simbolo: "○", texto: estado, clase: "" };
  return (
    <span className={`estado ${m.clase}`} role="status">
      <span aria-hidden="true">{m.simbolo}</span> {m.texto}
      {sync ? "" : ""}
    </span>
  );
}

export function SyncChip({ syncEstado }: { syncEstado?: string | null }) {
  if (!syncEstado || syncEstado === "synced") return null;
  return <EstadoChip estado={syncEstado} />;
}

/* ---------- contenedores ---------- */

export function Tarjeta({ children, className = "", enlace = false }: { children: ReactNode; className?: string; enlace?: boolean }) {
  return (
    <div className={`rounded-xl border border-border/80 bg-card text-card-foreground p-4 shadow-relate-sm ${enlace ? "tarjeta-link" : ""} ${className}`}>
      {children}
    </div>
  );
}

export function CabeceraPantalla({ titulo, detalle, accion }: { titulo: string; detalle?: string; accion?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold leading-tight md:text-3xl">{titulo}</h1>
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
          <div className="min-w-0">
            <h2 className="text-base font-semibold">{titulo}</h2>
            {desc && <p className="mt-0.5 text-sm text-muted-foreground">{desc}</p>}
          </div>
        </div>
        {accion}
      </div>
      {children}
    </section>
  );
}

/**
 * Cifra con tono opcional de color (lavanda/violeta/teal/ámbar/coral) e icono.
 * El tono activa el degradado sutil de fondo y la barra de acento superior.
 */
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
      <span aria-hidden="true" className="font-bold text-amber-pending leading-5">!</span>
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
  etiquetaReal = "Real validado", onSeleccionarDia, mostrarProgramado = true, diaSeleccionado,
}: {
  puntos: PuntoCurva[];
  alto?: number;
  mostrarTabla?: boolean;
  compacto?: boolean;
  etiquetaReal?: string;
  onSeleccionarDia?: (dia: number) => void;
  mostrarProgramado?: boolean;
  diaSeleccionado?: number;
}) {
  const plan = {
    nombre: "Programado",
    color: "var(--chart-axis)",
    valores: puntos.map((p) => p.programadoAcum),
    discontinuo: true,
  };
  const real = {
    nombre: etiquetaReal,
    color: "var(--chart-1)",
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
      textoSeleccionar="Ver reportes del día"
    />
  );
}

