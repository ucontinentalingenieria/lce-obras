"use client";

import { ArrowUpRight, BookOpen } from "lucide-react";
import type { Rol } from "@/lib/pwa/types";
import { rutaPermitida } from "@/lib/pwa/domain/permisos";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Paso = [seccion: string, titulo: string, texto: string];

const GUIA: Record<Rol, Paso[]> = {
  jefe_obra: [
    ["panel", "Continúa el turno", "Retoma el borrador de cada frente y revisa las incidencias del día."],
    ["reportes", "Revisa y firma", "Abre un reporte del Supervisor. Puedes devolverlo con observaciones o firmarlo y enviarlo al Líder."],
    ["tareo", "Registra las horas", "Revisa la asistencia de la cuadrilla y envía el tareo."],
    ["control", "Comprueba el avance", "Abre una partida del cronograma para ver los reportes que sustentan el avance."],
  ],
  supervisor_frente: [
    ["reportes", "Registra tu frente", "Completa metrados, evidencias y seguridad. Entrega el reporte al Jefe de Obra."],
    ["tareo", "Registra la asistencia", "Revisa los horarios y las horas trabajadas por tu cuadrilla."],
    ["panel", "Atiende las observaciones", "Retoma los reportes devueltos y entrégalos nuevamente al Jefe de Obra."],
  ],
  lider_proyecto: [
    ["expedientes", "Prepara el expediente", "Revisa la línea base y asigna el equipo responsable de la obra."],
    ["validar", "Revisa la bandeja", "Valida el avance o devuelve el reporte al Jefe de Obra con un motivo."],
    ["curva-s", "Compara con el plan", "Consulta el desvío y abre el detalle de un día para verificar sus reportes."],
    ["costos", "Revisa la valorización", "Contrasta el costo real y el valor ganado según el avance validado."],
  ],
  administrador: [
    ["usuarios", "Gestiona los accesos", "Asigna roles, activa cuentas y comparte las obras de cada cliente."],
    ["config", "Configura la demostración", "Revisa la jornada, la fecha de corte y los umbrales de la operación."],
    ["bitacora", "Consulta la trazabilidad", "Filtra la actividad por usuario, tipo de operación y fecha."],
    ["indicadores", "Evalúa el prototipo", "Consulta las métricas de uso registradas en este equipo."],
  ],
  gerencia: [
    ["panel", "Consulta la cartera", "Identifica las obras que requieren atención."],
    ["control", "Analiza los retrasos", "Revisa el cronograma y las causas de paralización."],
    ["costos", "Compara los costos", "Contrasta el presupuesto, el valor ganado y el costo real."],
    ["informe", "Prepara el informe", "Selecciona la semana para imprimir el avance o descargar los datos."],
  ],
  cliente: [
    ["cliente", "Revisa los reportes", "En las obras compartidas, abre un reporte validado y registra tu conformidad u observación."],
    ["curva-s", "Consulta la Curva S", "Compara el avance validado con el avance programado para la misma fecha."],
    ["informe", "Descarga el informe", "Elige una semana para revisar las partidas, paralizaciones y evidencias."],
  ],
};

export default function TourGuiado({ rol, nombreRol, cerrar }: { rol: Rol; nombreRol: string; cerrar: () => void }) {
  return (
    <Dialog open onOpenChange={(visible) => { if (!visible) cerrar(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <BookOpen className="mb-1 text-primary" aria-hidden />
          <DialogTitle>Guía de {nombreRol}</DialogTitle>
          <DialogDescription>Elige una tarea para abrir su sección.</DialogDescription>
        </DialogHeader>
        <ol className="divide-y">
          {GUIA[rol].filter(([seccion]) => rutaPermitida(rol, seccion)).map(([seccion, titulo, texto]) => (
            <li key={seccion}>
              <a href={"#/" + seccion} onClick={cerrar} className="group flex items-center gap-4 rounded-lg p-3 hover:bg-muted">
                <div>
                  <h3 className="font-semibold">{titulo}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{texto}</p>
                </div>
                <ArrowUpRight className="size-4 shrink-0 text-primary" aria-hidden />
              </a>
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
