"use client";

/*
 * Dictado por voz (v3) — Web Speech API del navegador.
 * Fallback honesto: si el navegador no lo soporta, el botón se deshabilita
 * con la explicación (offline-first: no dependemos de servicios externos).
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onend: (() => void) | null;
}

function reconocerDisponible(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function DictadoVoz({
  onTexto,
  compacto = false,
}: {
  onTexto: (texto: string, esParcial: boolean) => void;
  compacto?: boolean;
}) {
  const [activo, setActivo] = useState(false);
  const ref = useRef<SpeechRecognitionLike | null>(null);
  const soportado = reconocerDisponible();
  const baseRef = useRef("");

  useEffect(() => {
    return () => {
      try {
        ref.current?.stop();
      } catch {
        /* noop */
      }
    };
  }, []);

  const iniciar = () => {
    const w = window as unknown as Record<string, unknown>;
    const Ctor = (w.SpeechRecognition || w.webkitSpeechRecognition) as
      | (new () => SpeechRecognitionLike)
      | undefined;
    if (!Ctor) {
      toast.error("Tu navegador no soporta dictado por voz");
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = "es-PE";
      rec.continuous = true;
      rec.interimResults = false;
      baseRef.current = "";
      rec.onresult = (e) => {
        let nuevo = "";
        for (let i = 0; i < e.results.length; i++) nuevo += e.results[i][0].transcript + " ";
        if (nuevo.trim()) onTexto(nuevo.trim(), false);
      };
      rec.onerror = () => {
        setActivo(false);
        toast.error("No se pudo escuchar — intenta de nuevo");
      };
      rec.onend = () => setActivo(false);
      rec.start();
      ref.current = rec;
      setActivo(true);
    } catch {
      toast.error("El dictado no está disponible ahora");
    }
  };

  const detener = () => {
    try {
      ref.current?.stop();
    } catch {
      /* noop */
    }
    setActivo(false);
  };

  if (!soportado) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={`tap ${compacto ? "px-2.5" : ""}`}
        disabled
        title="El dictado por voz no está disponible en este navegador"
      >
        <span aria-hidden="true">🎙</span>
        {!compacto && <span className="text-xs">Dictado</span>}
      </Button>
    );
  }

  return (
    <Button
      type="button"
      variant={activo ? "destructive" : "outline"}
      size="sm"
      className={`tap ${compacto ? "px-2.5" : ""}`}
      onClick={activo ? detener : iniciar}
      aria-pressed={activo}
      title={activo ? "Detener dictado" : "Dictar por voz (es-PE)"}
    >
      <span aria-hidden="true" className={activo ? "animate-pulse" : ""}>🎙</span>
      {!compacto && <span className="text-xs">{activo ? "Detener" : "Dictar"}</span>}
    </Button>
  );
}
