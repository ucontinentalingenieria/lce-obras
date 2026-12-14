"use client";

/*
 * Firma manuscrita en pantalla (v3) — canvas táctil para firmar reportes,
 * tareos y conformidades. Guarda PNG (data URL) que el llamante persiste
 * en "blobs" junto con el hash de verificación.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface FirmaCanvasProps {
  abierto: boolean;
  onCerrar: () => void;
  titulo: string;
  subtitulo?: string;
  /** Recibe el PNG en data URL (ya recortado con fondo blanco). */
  onFirmar: (dataUrl: string) => void | Promise<void>;
}

const ANCHO = 560;
const ALTO = 220;

export default function FirmaCanvas({ abierto, onCerrar, titulo, subtitulo, onFirmar }: FirmaCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dibujando = useRef(false);
  const tieneTrazos = useRef(false);
  const ultimo = useRef<{ x: number; y: number } | null>(null);
  const [tinta, setTinta] = useState<"azul" | "negro">("azul");
  const [guardo, setGuardo] = useState(false);
  const [tengoTrazos, setTengoTrazos] = useState(false);

  const limpiar = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, cv.width, cv.height);
    // línea de firma
    ctx.strokeStyle = "#cbd5e1";
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(24, ALTO - 44);
    ctx.lineTo(ANCHO - 24, ALTO - 44);
    ctx.stroke();
    ctx.setLineDash([]);
    tieneTrazos.current = false;
    setTengoTrazos(false);
  }, []);

  useEffect(() => {
    if (!abierto) return;
    const t = setTimeout(() => limpiar(), 0);
    return () => clearTimeout(t);
  }, [abierto, limpiar]);

  const pos = (e: PointerEvent | React.PointerEvent): { x: number; y: number } => {
    const cv = canvasRef.current!;
    const rect = cv.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * cv.width,
      y: ((e.clientY - rect.top) / rect.height) * cv.height,
    };
  };

  const inicio = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dibujando.current = true;
    ultimo.current = pos(e);
  };

  const mover = (e: React.PointerEvent) => {
    if (!dibujando.current) return;
    e.preventDefault();
    const cv = canvasRef.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const p = pos(e);
    ctx.strokeStyle = tinta === "azul" ? "#0a2f8a" : "#0b1220";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(ultimo.current?.x ?? p.x, ultimo.current?.y ?? p.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ultimo.current = p;
    tieneTrazos.current = true;
    if (!tengoTrazos) setTengoTrazos(true);
  };

  const fin = () => {
    dibujando.current = false;
    ultimo.current = null;
  };

  const guardar = async () => {
    const cv = canvasRef.current;
    if (!cv || !tieneTrazos.current) return;
    setGuardo(true);
    await onFirmar(cv.toDataURL("image/png"));
    setGuardo(false);
  };

  return (
    <Dialog open={abierto} onOpenChange={(v) => (!v ? onCerrar() : undefined)}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <span aria-hidden="true" className="text-royal-signal">✎</span>
            {titulo}
          </DialogTitle>
          <DialogDescription>{subtitulo ?? "Firma con el dedo o el puntero. La imagen queda guardada offline junto al registro."}</DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border-2 border-dashed border-border bg-white p-2">
          <canvas
            ref={canvasRef}
            width={ANCHO}
            height={ALTO}
            className="w-full touch-none rounded-lg"
            style={{ aspectRatio: `${ANCHO}/${ALTO}` }}
            onPointerDown={inicio}
            onPointerMove={mover}
            onPointerUp={fin}
            onPointerCancel={fin}
            role="img"
            aria-label={`Área de firma: ${titulo}`}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Color de tinta">
            {(["azul", "negro"] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={tinta === c}
                onClick={() => setTinta(c)}
                className={`tap rounded-full border px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${tinta === c ? "border-royal-signal bg-lavender-wash text-royal-deep" : "border-border text-muted-foreground hover:bg-secondary"}`}
              >
                ● {c}
              </button>
            ))}
            <Button type="button" variant="outline" size="sm" className="tap" onClick={limpiar}>
              ↻ Limpiar
            </Button>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" className="tap" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="button" size="sm" className="tap" onClick={guardar} disabled={!tengoTrazos || guardo}>
              {guardo ? "Guardando…" : "Aplicar firma"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
