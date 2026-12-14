"use client";

/*
 * Tour de primera vez por rol (v3) — 3 pasos que explican el flujo del rol
 * dentro del sistema. Se muestra una vez por rol (bandera en localStorage).
 */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Rol } from "@/lib/pwa/types";

interface PasoTour {
  titulo: string;
  texto: string;
}

const TOURS: Record<Rol, { bienvenida: string; pasos: PasoTour[] }> = {
  jefe_obra: {
    bienvenida: "Como Jefe de Obra reportas la ejecución diaria de tu obra.",
    pasos: [
      { titulo: "1. Crea el reporte diario", texto: "En Reportes → Nuevo reporte. Son 8 pasos con autoguardado: clima, paralizaciones, avance por partida, personal, recursos, evidencias, seguridad y envío." },
      { titulo: "2. Registra el tareo", texto: "Marca asistencia con hora (o escanea el carné) y firma el tareo antes de enviarlo antes de las 18:30." },
      { titulo: "3. Responde y firma", texto: "Si el Líder devuelve un reporte, corrígelo y reenvíalo. Firma digitalmente tu envío; el cliente da la conformidad después." },
    ],
  },
  supervisor_frente: {
    bienvenida: "Como Supervisor de frente reportas únicamente tu frente (civil o electromecánico).",
    pasos: [
      { titulo: "1. Reporte de tu frente", texto: "Crea el reporte diario del día con el avance de tus partidas y evidencias fotográficas." },
      { titulo: "2. Tareo de cuadrilla", texto: "Marca la asistencia de tu cuadrilla y envía el tareo del día." },
      { titulo: "3. Atiende devoluciones", texto: "Si un reporte es devuelto, corrige y reenvía. Todo funciona sin conexión y se sincroniza al reconectar." },
    ],
  },
  lider_proyecto: {
    bienvenida: "Como Líder de Proyecto controlas el ciclo completo de tus expedientes.",
    pasos: [
      { titulo: "1. Crea y asigna", texto: "Crea el expediente con su línea base (asistente de 5 pasos) y asigna el Jefe de Obra — eso congela la línea base." },
      { titulo: "2. Valida o devuelve", texto: "En «Aprobar reportes» valida el avance (recalcula la Curva S) o devuelve con comentarios. También apruebas solicitudes de cambio y pedidos de materiales." },
      { titulo: "3. Controla con datos", texto: "Curva S con SPI y proyección, alertas, no conformidades y actas. Todo queda en bitácora para la trazabilidad." },
    ],
  },
  administrador: {
    bienvenida: "Como Administrador tienes el control total del sistema.",
    pasos: [
      { titulo: "1. Usuarios y acceso", texto: "Gestiona cuentas, roles y restablecimiento de claves en «Usuarios». Los menús se adaptan al rol de cada persona." },
      { titulo: "2. Configuración", texto: "Jornada, hora límite de envío, umbrales, turnos, modo noche y modo una mano en «Configuración»." },
      { titulo: "3. Auditoría total", texto: "Bitácora, indicadores de uso y sincronización visibles para toda la organización." },
    ],
  },
  gerencia: {
    bienvenida: "Como Gerencia observas la ejecución de todas las obras en tiempo ejecutivo.",
    pasos: [
      { titulo: "1. Panel corporativo", texto: "El panel resume todas las obras: avance, desvíos, alertas y estado de la sincronización." },
      { titulo: "2. Curva S y EVM", texto: "Revisa SPI, proyección de término y costo por obra en «Curva S» y «Costos»." },
      { titulo: "3. Solo lectura segura", texto: "Tu rol no modifica el campo; todo lo que ves está validado o marcado como pendiente." },
    ],
  },
  cliente: {
    bienvenida: "Como Cliente supervisas la obra y das la conformidad formal.",
    pasos: [
      { titulo: "1. Portal del cliente", texto: "Ve el avance validado de tu obra, reportes y valorizaciones presentadas." },
      { titulo: "2. Da conformidad", texto: "Revisa cada reporte validado y registra conformidad u observación — con tu firma digital en pantalla." },
      { titulo: "3. Órdenes y NC", texto: "Consulta el libro de órdenes con tus instrucciones y el estado de las no conformidades." },
    ],
  },
};

export default function TourGuiado({ rol, nombreRol }: { rol: Rol; nombreRol: string }) {
  const [abierto, setAbierto] = useState(false);
  const [paso, setPaso] = useState(0);

  useEffect(() => {
    const clave = `lce-tour-${rol}`;
    let debe = false;
    try {
      if (!window.localStorage.getItem(clave)) {
        debe = true;
        window.localStorage.setItem(clave, "1");
      }
    } catch {
      /* sin localStorage: no mostrar */
    }
    if (!debe) return;
    const t = setTimeout(() => setAbierto(true), 500);
    return () => clearTimeout(t);
  }, [rol]);

  const tour = TOURS[rol];
  const ultimo = paso >= tour.pasos.length - 1;

  const cerrar = () => {
    setAbierto(false);
    setPaso(0);
  };

  return (
    <Dialog open={abierto} onOpenChange={(v) => (!v ? cerrar() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">
            Bienvenido, {nombreRol} · <span className="text-royal-signal">{tour.bienvenida}</span>
          </DialogTitle>
          <DialogDescription>
            Paso {paso + 1} de {tour.pasos.length} — lo esencial de tu rol.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border border-border/80 bg-lavender-wash/60 p-4">
          <h3 className="text-sm font-semibold text-royal-deep">{tour.pasos[paso].titulo}</h3>
          <p className="mt-1 text-sm text-slate-caption dark:text-foreground/85">{tour.pasos[paso].texto}</p>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-1.5" aria-hidden="true">
            {tour.pasos.map((_, i) => (
              <span key={i} className={`h-1.5 rounded-full transition-all ${i === paso ? "w-5 bg-royal-signal" : "w-1.5 bg-stone-divider"}`} />
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" className="tap" onClick={cerrar}>
              Omitir
            </Button>
            {paso > 0 && (
              <Button variant="outline" size="sm" className="tap" onClick={() => setPaso((p) => Math.max(0, p - 1))}>
                ← Anterior
              </Button>
            )}
            <Button size="sm" className="tap" onClick={() => (ultimo ? cerrar() : setPaso((p) => p + 1))}>
              {ultimo ? "Empezar" : "Siguiente →"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
