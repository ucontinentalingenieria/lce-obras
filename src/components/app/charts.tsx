"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dominioGrafico, segmentosGrafico } from "@/lib/pwa/graficos";

const AZUL = "var(--chart-1)";
const PLAN = "var(--chart-axis)";
const VERDE = "var(--chart-3)";
const CORAL = "var(--chart-5)";
const AMBAR = "var(--chart-4)";
const valorLegible = (valor: number) => valor.toLocaleString("es-PE", { maximumFractionDigits: 2 });
type Formato = (valor: number) => string;
type Valor = number | null | undefined;

export type DatosGrafico = { columnas: string[]; filas: string[][] };

function SinDatos() {
  return <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">Sin datos para graficar.</p>;
}

export function TablaGrafico({ columnas, filas, nombre }: DatosGrafico & { nombre: string }) {
  if (!filas.length) return null;
  return (
    <details className="group/tabla rounded-lg border border-border">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-3 text-sm font-medium text-primary hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
        <Table2 size={16} aria-hidden="true" />
        Ver tabla de datos
        <span className="ml-auto text-xs font-normal text-muted-foreground tnum">{filas.length} {filas.length === 1 ? "fila" : "filas"}</span>
        <ChevronDown size={16} aria-hidden="true" className="group-open/tabla:rotate-180" />
      </summary>
      <div className="max-h-80 overflow-auto border-t border-border">
        <table className="tabla-monocroma text-sm">
          <caption className="sr-only">{nombre}</caption>
          <thead className="sticky top-0">
            <tr>
              {columnas.map((columna, i) => <th scope="col" key={columna} className={i ? "text-right whitespace-nowrap" : ""}>{columna}</th>)}
            </tr>
          </thead>
          <tbody>
            {filas.map((fila, i) => (
              <tr key={i}>
                <th scope="row" className="!bg-card !text-foreground">{fila[0]}</th>
                {fila.slice(1).map((valor, j) => <td className="whitespace-nowrap text-right tnum" key={j}>{valor}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

type Serie = {
  nombre: string;
  color: string;
  valores: readonly Valor[];
  tipo?: "barra" | "linea";
  colores?: readonly (string | undefined)[];
  discontinuo?: boolean;
  area?: boolean;
};

type Referencia = { valor: number; nombre: string; color: string };

function Leyenda({ serie }: { serie: Pick<Serie, "nombre" | "color" | "tipo" | "discontinuo"> }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs font-medium text-foreground">
      <span
        aria-hidden="true"
        className={serie.tipo === "barra" ? "size-2.5 rounded-sm" : "inline-block w-5 border-t-2"}
        style={serie.tipo === "barra" ? { background: serie.color } : { borderColor: serie.color, borderTopStyle: serie.discontinuo ? "dashed" : "solid" }}
      />
      {serie.nombre}
    </span>
  );
}

export function GraficoSeries({
  etiquetas, series, alto = 240, formato = valorLegible, aria = "Gráfico",
  tabla = true, datosTabla, referencias = [], onSeleccionar, textoSeleccionar = "Ver detalle",
  seleccion, descripcionIndice, onVerDetalle,
}: {
  etiquetas: string[];
  series: Serie[];
  alto?: number;
  formato?: Formato;
  aria?: string;
  tabla?: boolean;
  datosTabla?: DatosGrafico;
  referencias?: Referencia[];
  onSeleccionar?: (indice: number) => void;
  onVerDetalle?: (indice: number) => void;
  textoSeleccionar?: string;
  seleccion?: number;
  descripcionIndice?: (indice: number) => string;
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const idGrafico = useId();
  const [ancho, setAncho] = useState(520);
  const [fijado, setFijado] = useState<number>();
  const [hover, setHover] = useState<number>();
  const hayDatos = etiquetas.length > 0 && series.some((s) => s.valores.some((v) => typeof v === "number" && Number.isFinite(v)));

  useEffect(() => {
    const elemento = plotRef.current;
    if (!elemento || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setAncho(Math.max(240, Math.floor(entry.contentRect.width))));
    observer.observe(elemento);
    return () => observer.disconnect();
  }, [hayDatos]);

  if (!hayDatos) return <SinDatos />;

  const limite = etiquetas.length - 1;
  const ultimo = etiquetas.findLastIndex((_, i) => series.some((s) => Number.isFinite(s.valores[i])));
  const ultimoReal = etiquetas.findLastIndex((_, i) => series.some((s) => !s.discontinuo && Number.isFinite(s.valores[i])));
  const activo = Math.max(0, Math.min(limite, seleccion ?? fijado ?? (ultimoReal >= 0 ? ultimoReal : ultimo)));
  const indice = hover !== undefined && hover <= limite ? hover : activo;
  const [minimo, maximo] = dominioGrafico([...series.flatMap((s) => s.valores), ...referencias.map((r) => r.valor)]);
  const ticks = Array.from({ length: 5 }, (_, i) => minimo + (maximo - minimo) * i / 4);
  const longitudY = Math.max(...ticks.map((tick) => formato(tick).length));
  const margen = { izquierda: Math.max(38, Math.min(124, longitudY * 7 + 10)), derecha: 14, superior: 12, inferior: 30 };
  const h = Math.max(164, alto);
  const anchoGrafico = ancho - margen.izquierda - margen.derecha;
  const altoGrafico = h - margen.superior - margen.inferior;
  const paso = anchoGrafico / etiquetas.length;
  const x = (i: number) => margen.izquierda + (i + 0.5) * paso;
  const y = (valor: number) => margen.superior + (maximo - valor) / (maximo - minimo) * altoGrafico;
  const barras = series.filter((s) => s.tipo === "barra");
  const anchoBarra = Math.min(25, (paso * 0.74) / Math.max(1, barras.length));
  const largoEtiqueta = Math.min(11, Math.max(...etiquetas.map((etiqueta) => etiqueta.length)));
  const pasoEtiqueta = Math.max(1, Math.ceil((largoEtiqueta * 7 + 12) / paso));
  const valor = (v: Valor) => typeof v === "number" && Number.isFinite(v) ? formato(v) : "Sin dato";
  const cambiarIndice = (nuevo: number) => {
    if (nuevo < 0 || nuevo > limite) return;
    setHover(undefined);
    setFijado(nuevo);
    onSeleccionar?.(nuevo);
  };
  const detalle = onVerDetalle ?? onSeleccionar;
  const describirPunto = (i: number) => [
    descripcionIndice?.(i) ?? etiquetas[i],
    ...series.map((serie) => serie.nombre + " " + valor(serie.valores[i])),
  ].join(" · ");
  const datos = datosTabla ?? {
    columnas: ["Punto", ...series.map((s) => s.nombre)],
    filas: etiquetas.map((etiqueta, i) => [etiqueta, ...series.map((s) => valor(s.valores[i]))]),
  };

  return (
    <figure className="min-w-0 space-y-3" aria-label={aria}>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {series.map((s) => <Leyenda key={s.nombre} serie={s} />)}
        {referencias.filter((r) => r.nombre).map((r) => <Leyenda key={r.nombre} serie={{ ...r, discontinuo: true }} />)}
      </div>
      <div ref={plotRef} className="relative w-full min-w-0 rounded-lg outline-offset-2 focus-visible:outline-2 focus-visible:outline-primary"
        role="slider" tabIndex={0} aria-label={aria} aria-valuemin={1} aria-valuemax={etiquetas.length}
        aria-valuenow={activo + 1} aria-valuetext={describirPunto(activo)}
        onPointerLeave={() => setHover(undefined)}
        onKeyDown={(event) => {
          switch (event.key) {
            case "ArrowLeft": case "ArrowDown": cambiarIndice(activo - 1); break;
            case "ArrowRight": case "ArrowUp": cambiarIndice(activo + 1); break;
            case "Home": cambiarIndice(0); break;
            case "End": cambiarIndice(limite); break;
            case "Enter": if (!detalle) return; detalle(activo); break;
            default: return;
          }
          event.preventDefault();
        }}>
        <svg viewBox={"0 0 " + ancho + " " + h} aria-hidden="true" className="block w-full tnum" style={{ height: h }}>
          <defs>
            {series.map((serie, i) => serie.area && (
              <linearGradient key={serie.nombre} id={idGrafico + "-area-" + i} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={serie.color} stopOpacity={0.23} />
                <stop offset="100%" stopColor={serie.color} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={margen.izquierda} x2={ancho - margen.derecha} y1={y(tick)} y2={y(tick)} stroke="var(--chart-grid)" strokeDasharray={tick ? "3 4" : undefined} />
              <text textAnchor="end" x={margen.izquierda - 7} y={y(tick) + 4} fill="var(--chart-axis)" fontSize={11}>{formato(tick)}</text>
            </g>
          ))}
          {referencias.map((r) => <line key={r.valor} x1={margen.izquierda} x2={ancho - margen.derecha} y1={y(r.valor)} y2={y(r.valor)} stroke={r.color} strokeDasharray="5 4" />)}
          {minimo < 0 && maximo > 0 && <line x1={margen.izquierda} x2={ancho - margen.derecha} y1={y(0)} y2={y(0)} stroke="var(--chart-axis)" />}
          <rect x={x(indice) - paso / 2} y={margen.superior} width={paso} height={altoGrafico} rx={4} fill={AZUL} opacity={0.045} />
          <line x1={x(indice)} x2={x(indice)} y1={margen.superior} y2={h - margen.inferior} stroke="var(--chart-axis)" strokeDasharray="3 4" opacity={0.65} />
          {barras.map((s, grupo) => (
            <g key={s.nombre}>
              {s.valores.slice(0, etiquetas.length).map((v, i) => typeof v === "number" && Number.isFinite(v) ? (
                <rect key={i} x={x(i) + (grupo - barras.length / 2) * anchoBarra} y={Math.min(y(0), y(v))}
                  width={Math.max(1, anchoBarra - 1)} height={Math.abs(y(v) - y(0))}
                  rx={Math.min(3, anchoBarra / 4)} fill={s.colores?.[i] ?? s.color} opacity={hover === undefined || indice === i ? 1 : 0.58}
                />
              ) : null)}
            </g>
          ))}
          {series.filter((s) => s.tipo !== "barra").map((s) => (
            <g key={s.nombre}>
              {segmentosGrafico(s.valores.slice(0, etiquetas.length)).map((tramo) => {
                const inicio = tramo[0];
                const fin = tramo[tramo.length - 1];
                const linea = tramo.map(({ indice: i, valor: v }, j) => (j ? "L" : "M") + x(i) + " " + y(v)).join(" ");
                return (
                  <g key={inicio.indice}>
                    {s.area && tramo.length > 1 && <path d={linea + " L" + x(fin.indice) + " " + y(0) + " L" + x(inicio.indice) + " " + y(0) + " Z"} fill={`url(#${idGrafico}-area-${series.indexOf(s)})`} />}
                    <path d={linea} stroke={s.color} strokeWidth={s.discontinuo ? 2 : 2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray={s.discontinuo ? "6 5" : undefined} />
                    {tramo.map(({ indice: i, valor: v }) => (
                      <circle key={i} cx={x(i)} cy={y(v)} r={indice === i ? 5 : tramo.length === 1 ? 3.5 : s.discontinuo || paso < 10 ? 0 : 2.9}
                        fill={s.color} stroke="var(--card)" strokeWidth={indice === i ? 2 : 1} />
                    ))}
                  </g>
                );
              })}
            </g>
          ))}
          {etiquetas.map((etiqueta, i) => (
            <g key={i}>
              {i % pasoEtiqueta === 0 && (
                <text x={Math.min(x(i), ancho - largoEtiqueta * 3.5 - 3)} y={h - 8} textAnchor="middle" fill="var(--chart-axis)" fontSize={11}>
                  {etiqueta.length > 11 ? etiqueta.slice(0, 10) + "…" : etiqueta}
                </text>
              )}
              <rect x={margen.izquierda + paso * i} y={margen.superior} width={paso} height={altoGrafico} fill="transparent"
                className="cursor-crosshair"
                onPointerEnter={(e) => { if (e.pointerType === "mouse") setHover(i); }}
                onClick={() => { cambiarIndice(i); onVerDetalle?.(i); }}>
                <title>{describirPunto(i)}</title>
              </rect>
            </g>
          ))}
        </svg>
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/45 px-3 py-2">
        <div className="min-w-0" aria-live={hover === undefined ? "polite" : "off"}>
          <div className="text-xs font-semibold tnum">{descripcionIndice?.(indice) ?? etiquetas[indice]}</div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tnum">
            {series.map((s) => <span key={s.nombre} className="inline-flex items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-full" aria-hidden="true" style={{ backgroundColor: s.colores?.[indice] ?? s.color }} />
              {s.nombre} <strong className="text-foreground">{valor(s.valores[indice])}</strong>
            </span>)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1 no-print">
          <Button type="button" size="icon-sm" variant="outline" aria-label="Dato anterior" disabled={indice === 0}
            onClick={() => cambiarIndice(indice - 1)}><ChevronLeft aria-hidden="true" /></Button>
          <Button type="button" size="icon-sm" variant="outline" aria-label="Dato siguiente" disabled={indice === limite}
            onClick={() => cambiarIndice(indice + 1)}><ChevronRight aria-hidden="true" /></Button>
          {detalle && textoSeleccionar && <Button type="button" variant="ghost" size="sm" className="text-primary" onClick={() => detalle(indice)}>{textoSeleccionar}</Button>}
        </div>
      </div>
      {tabla && <TablaGrafico {...datos} nombre={aria} />}
    </figure>
  );
}

export interface DatoDonut {
  etiqueta: string;
  valor: number;
  color: string;
}

export function GraficoDonut({ datos, centroTitulo = "Total", tamano = 200, grosor = 26 }: {
  datos: DatoDonut[];
  centroTitulo?: string;
  tamano?: number;
  grosor?: number;
}) {
  const [seleccion, setSeleccion] = useState<number | null>(null);
  const total = datos.reduce((s, d) => s + Math.max(0, d.valor), 0);
  if (total <= 0) return <SinDatos />;
  const centro = tamano / 2;
  const r = Math.max(1, (tamano - grosor) / 2 - 6);
  const circunferencia = 2 * Math.PI * r;
  const segmentos: (DatoDonut & { frac: number; offset: number })[] = [];
  for (const dato of datos) {
    const previo = segmentos.at(-1);
    const offset = previo ? previo.offset + previo.frac : 0;
    segmentos.push({ ...dato, frac: Math.max(0, dato.valor) / total, offset });
  }
  const activo = seleccion === null ? undefined : segmentos[seleccion];

  return (
    <figure className="flex min-w-0 flex-wrap items-center justify-center gap-4">
      <svg viewBox={"0 0 " + tamano + " " + tamano} className="size-36 shrink-0 sm:size-40" role="img" aria-label="Distribución por categoría">
        <circle cx={centro} cy={centro} r={r} fill="none" stroke="var(--chart-track)" strokeWidth={grosor} />
        <g transform={"rotate(-90 " + centro + " " + centro + ")"}>
          {segmentos.map((s, i) => s.frac > 0 && (
            <circle key={i} cx={centro} cy={centro} r={r} fill="none" stroke={s.color} strokeWidth={seleccion === i ? grosor + 6 : grosor}
              strokeDasharray={s.frac * circunferencia - (s.frac < 1 ? Math.min(3, s.frac * circunferencia * 0.1) : 0) + " " + circunferencia}
              strokeDashoffset={-s.offset * circunferencia} opacity={!activo || seleccion === i ? 1 : 0.26}>
              <title>{s.etiqueta} · {valorLegible(s.valor)} ({valorLegible(s.frac * 100)} %)</title>
            </circle>
          ))}
        </g>
        <text x="50%" y="45%" textAnchor="middle" fontSize={27} fontWeight={700} fill="var(--foreground)">{activo ? valorLegible(activo.valor) : valorLegible(total)}</text>
        <text x="50%" y="59%" textAnchor="middle" fontSize={12} fill="var(--chart-axis)">{activo ? valorLegible(activo.frac * 100) + " %" : centroTitulo}</text>
      </svg>
      <ul className="min-w-40 flex-1 divide-y divide-border" aria-label="Categorías y valores">
        {segmentos.map((s, i) => (
          <li key={i}>
            <button type="button" aria-pressed={seleccion === i} onClick={() => setSeleccion(seleccion === i ? null : i)}
              className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-accent aria-pressed:bg-accent">
              <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: s.color }} aria-hidden="true" />
              <span className="min-w-0 flex-1 break-words">{s.etiqueta}</span>
              <strong className="tnum">{valorLegible(s.valor)}</strong>
              <span className="w-12 shrink-0 text-right text-muted-foreground tnum">{valorLegible(s.frac * 100)} %</span>
            </button>
          </li>
        ))}
      </ul>
    </figure>
  );
}

export interface DatoBarra {
  etiqueta: string;
  valor: number;
  color?: string;
  sub?: string;
}

export function GraficoBarras({ datos, alto, color = AZUL, formato, aria = "Gráfico de barras" }: {
  datos: DatoBarra[]; alto?: number; color?: string; formato?: Formato; aria?: string;
}) {
  return <GraficoSeries etiquetas={datos.map((d) => d.etiqueta)} alto={alto} formato={formato} aria={aria}
    series={[{ nombre: "Valor", tipo: "barra", color, colores: datos.map((d) => d.color), valores: datos.map((d) => d.valor) }]} />;
}

export interface DatoDoble {
  etiqueta: string;
  a: number | null;
  b: number | null;
}

export function GraficoBarrasDuales({ datos, nombreA = "Serie A", nombreB = "Serie B", colorA = PLAN, colorB = AZUL, formato, alto, aria }: {
  datos: DatoDoble[]; nombreA?: string; nombreB?: string; colorA?: string; colorB?: string;
  formato?: Formato; alto?: number; aria?: string;
}) {
  return <GraficoSeries etiquetas={datos.map((d) => d.etiqueta)} alto={alto} formato={formato} aria={aria} series={[
    { nombre: nombreA, tipo: "barra", color: colorA, valores: datos.map((d) => d.a) },
    { nombre: nombreB, tipo: "barra", color: colorB, valores: datos.map((d) => d.b) },
  ]} />;
}

export type DatoBarraH = DatoBarra;

export function GraficoBarrasH({ datos, formato = valorLegible, aria = "Comparativa", alto = 22 }: {
  datos: DatoBarraH[]; formato?: Formato; aria?: string; alto?: number;
}) {
  const válidos = datos.filter((d) => Number.isFinite(d.valor));
  if (!válidos.length) return <SinDatos />;
  const [min, max] = dominioGrafico(válidos.map((d) => d.valor));
  const porcentaje = (v: number) => (v - min) / (max - min) * 100;
  const origen = porcentaje(0);

  return (
    <figure aria-label={aria}>
      <ol className="divide-y divide-border">
        {válidos.map((d, i) => (
          <li key={i} className="py-2">
            <div className="flex justify-between gap-3 text-xs">
              <span className="min-w-0">{d.etiqueta}</span>
              <span className="shrink-0 text-right font-semibold tnum">{formato(d.valor)}{d.sub && <span className="ml-1.5 font-normal text-muted-foreground">{d.sub}</span>}</span>
            </div>
            <div className="relative" style={{ height: alto }} aria-hidden="true">
              <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded bg-[var(--chart-track)]" />
              <div className="absolute inset-y-1 w-px bg-[var(--chart-axis)]" style={{ left: origen + "%" }} />
              <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded" style={{
                left: Math.min(origen, porcentaje(d.valor)) + "%",
                width: Math.abs(porcentaje(d.valor) - origen) + "%",
                background: d.color ?? (d.valor < 0 ? CORAL : AZUL),
              }} />
            </div>
          </li>
        ))}
      </ol>
      {min < 0 && max > 0 && <div className="flex justify-between text-xs text-muted-foreground tnum" aria-hidden="true"><span>{formato(min)}</span><span>{formato(max)}</span></div>}
    </figure>
  );
}

export function Sparkline({ valores, color = AZUL, alto = 38 }: { valores: number[]; color?: string; alto?: number }) {
  const validos = valores.filter(Number.isFinite);
  if (validos.length < 2) return null;
  const min = Math.min(...validos);
  const rango = Math.max(...validos) - min || 1;
  const points = validos.map((v, i) => 3 + i / (validos.length - 1) * 114 + "," + (alto - 4 - (v - min) / rango * (alto - 8))).join(" ");
  return <svg className="w-full" style={{ height: alto }} viewBox={"0 0 120 " + alto} preserveAspectRatio="none" aria-hidden="true">
    <polyline points={points} vectorEffect="non-scaling-stroke" fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
  </svg>;
}

export function GaugeIDC({ idc }: { idc: number | null }) {
  if (idc === null) return null;
  const min = 0.5;
  const max = 1.5;
  const posicion = (Math.max(min, Math.min(max, idc)) - min) * 100;
  return (
    <div role="img" aria-label={"IDC " + valorLegible(idc) + " · Referencia 1,00"}>
      <div className="relative mx-1 h-2 rounded bg-[var(--chart-track)]">
        <span aria-hidden="true" className="absolute top-0 bottom-0 left-1/2 border-l border-[var(--chart-axis)]" />
        <span aria-hidden="true" className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary" style={{ left: posicion + "%" }} />
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted-foreground tnum" aria-hidden="true">
        <span>0,50</span><span>1,00 · En plazo</span><span>1,50</span>
      </div>
    </div>
  );
}

export interface DatoBarraMeta {
  etiqueta: string;
  valor: number | null;
  meta: number;
}

export function GraficoBarrasConMeta({ datos, nombreReal = "Real", nombreMeta = "Meta", color = AZUL, alto, formato, aria }: {
  datos: DatoBarraMeta[]; nombreReal?: string; nombreMeta?: string; color?: string;
  alto?: number; formato?: Formato; aria?: string;
}) {
  return <GraficoSeries etiquetas={datos.map((d) => d.etiqueta)} alto={alto} formato={formato} aria={aria} series={[
    { nombre: nombreReal, tipo: "barra", color, valores: datos.map((d) => d.valor) },
    { nombre: nombreMeta, color: PLAN, discontinuo: true, valores: datos.map((d) => d.meta) },
  ]} />;
}

export interface DatoDesvio {
  etiqueta: string;
  valor: number;
}

export function GraficoDesvio({ datos, umbral, alto, formato = (v) => valorLegible(v) + " pp", aria = "Desvío acumulado" }: {
  datos: DatoDesvio[]; umbral: number; alto?: number; formato?: Formato; aria?: string;
}) {
  return <GraficoSeries etiquetas={datos.map((d) => d.etiqueta)} alto={alto} formato={formato} aria={aria}
    referencias={umbral > 0 ? [{ valor: -umbral, nombre: "Umbral de atraso: " + formato(-umbral), color: CORAL }] : []}
    series={[{ nombre: "Desvío", tipo: "barra", color: PLAN, valores: datos.map((d) => d.valor),
      colores: datos.map((d) => d.valor >= 0 ? VERDE : d.valor < -umbral ? CORAL : AMBAR) }]} />;
}

export interface SerieLinea {
  nombre: string;
  color: string;
  valores: number[];
  area?: boolean;
  discontinuo?: boolean;
}

export function GraficoLineas({ etiquetas, series, alto, formato, aria }: {
  etiquetas: string[]; series: SerieLinea[]; alto?: number; formato?: Formato; aria?: string;
}) {
  return <GraficoSeries etiquetas={etiquetas} series={series} alto={alto} formato={formato} aria={aria} />;
}

