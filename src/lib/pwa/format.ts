/*
 * Formato regional: español (Perú).
 * Fechas dd/mm/aaaa, hora 24 h, miles con coma, decimales con punto, USD.
 */

export function fmtFecha(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

export function fmtFechaHora(iso: string | null | undefined): string {
  if (!iso) return "—";
  const f = fmtFecha(iso);
  const hhmm = iso.slice(11, 16);
  return hhmm ? `${f} ${hhmm}` : f;
}

export function hoyISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function ahoraHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function fmtNum(n: number | null | undefined, dec = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

export function fmtUSD(n: number | null | undefined, dec = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return `USD ${fmtNum(n, dec)}`;
}

/** fracción 0..1 → "32.9 %" */
export function fmtPct(frac: number | null | undefined, dec = 1): string {
  if (frac === null || frac === undefined || Number.isNaN(frac)) return "—";
  return `${fmtNum(frac * 100, dec)} %`;
}

/** "7:30" → 7.5 */
export function hhmmAHoras(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) + (m || 0) / 60;
}

/** 7.5 → "7:30" */
export function horasAHHMM(h: number): string {
  const horas = Math.floor(h);
  const min = Math.round((h - horas) * 60);
  return `${horas}:${String(min).padStart(2, "0")}`;
}

export function sumarDias(iso: string, dias: number): string {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "id-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function descargar(nombre: string, contenido: string, tipo = "text/csv;charset=utf-8") {
  const blob = new Blob(["\uFEFF" + contenido], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
