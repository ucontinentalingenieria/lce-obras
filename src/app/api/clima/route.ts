/*
 * Clima automático (v3): consulta la condición del día para Apurímac
 * (Open-Meteo, sin API key) y la mapea a las 4 condiciones del reporte.
 * Respuesta ligera y cacheable; si no hay internet devuelve error claro.
 */
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const COORD = { lat: -13.7167, lng: -72.8833 }; // Chuquibambilla, Grau — Apurímac

function mapear(weatherCode: number): { condicion: "despejado" | "nublado" | "lluvia" | "tormenta"; detalle: string } {
  if (weatherCode === 0 || weatherCode === 1) return { condicion: "despejado", detalle: "Cielo despejado o casi despejado" };
  if (weatherCode <= 3) return { condicion: "nublado", detalle: "Parcial a totalmente nublado" };
  if (weatherCode === 45 || weatherCode === 48) return { condicion: "nublado", detalle: "Neblina / bruma" };
  if (weatherCode >= 95) return { condicion: "tormenta", detalle: "Tormenta eléctrica" };
  if (weatherCode >= 51) return { condicion: "lluvia", detalle: weatherCode >= 80 ? "Chubascos" : "Lluvia" };
  if (weatherCode >= 71 && weatherCode <= 77) return { condicion: "nublado", detalle: "Nieve / aguanieve" };
  return { condicion: "nublado", detalle: "Condición mixta" };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const fecha = url.searchParams.get("fecha") ?? new Date().toISOString().slice(0, 10);
  const lat = Number(url.searchParams.get("lat")) || COORD.lat;
  const lng = Number(url.searchParams.get("lng")) || COORD.lng;
  const control = new AbortController();
  const t = setTimeout(() => control.abort(), 8000);
  try {
    /* Estrategia según la fecha pedida:
       - dentro de [-92, 0] días → forecast API con start/end exactos
       - más de 92 días en el pasado → Archive API (histórico real)
       - futura → horizonte de pronóstico disponible (aproximado) */
    const hoyUTC = new Date().toISOString().slice(0, 10);
    const diasDelta = Math.round((new Date(fecha + "T12:00:00Z").getTime() - new Date(hoyUTC + "T12:00:00Z").getTime()) / 86400000);
    const DAILY = "weather_code,temperature_2m_max,precipitation_sum";
    const BASE = `latitude=${lat}&longitude=${lng}&daily=${DAILY}&timezone=America%2FLima`;

    let api: string;
    let aproximado = false;
    if (diasDelta < -92) {
      api = `https://archive-api.open-meteo.com/v1/archive?${BASE}&start_date=${fecha}&end_date=${fecha}`;
    } else if (diasDelta <= 0) {
      api = `https://api.open-meteo.com/v1/forecast?${BASE}&start_date=${fecha}&end_date=${fecha}`;
    } else {
      aproximado = true;
      const horizonte = Math.min(16, diasDelta);
      api = `https://api.open-meteo.com/v1/forecast?${BASE}&forecast_days=${horizonte}`;
    }

    let res = await fetch(api, { signal: control.signal, next: { revalidate: 1800 } });
    if (!res.ok && diasDelta > 0) {
      /* último intento: pronóstico mínimo */
      res = await fetch(
        `https://api.open-meteo.com/v1/forecast?${BASE}&forecast_days=1`,
        { signal: control.signal, next: { revalidate: 1800 } }
      );
      aproximado = true;
    }
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    const data = (await res.json()) as {
      daily?: {
        time?: string[];
        weather_code?: number[];
        temperature_2m_max?: number[];
        precipitation_sum?: number[];
      };
    };
    const tiempos = data.daily?.time ?? [];
    let idx = tiempos.indexOf(fecha);
    if (idx < 0) idx = diasDelta > 0 ? Math.min(diasDelta, (data.daily?.weather_code?.length ?? 1) - 1) : 0;
    const code = data.daily?.weather_code?.[idx];
    if (code === undefined) throw new Error("Sin datos del día");
    const m = mapear(code);
    return NextResponse.json({
      condicion: m.condicion,
      detalle: m.detalle,
      tempMax: data.daily?.temperature_2m_max?.[idx] ?? null,
      precipitacion: data.daily?.precipitation_sum?.[idx] ?? null,
      fecha,
      aproximado,
      fuente: "Open-Meteo",
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Clima no disponible" },
      { status: 502 }
    );
  } finally {
    clearTimeout(t);
  }
}
