import type { ReactNode } from "react";

/** Contexto de la obra en curso y progreso de su plazo contractual. */
export function Cajetin({
  obra,
  datos,
  estado,
  dia,
  plazoDias,
}: {
  obra: string;
  datos: [string, ReactNode][];
  estado: ReactNode;
  dia: number;
  plazoDias: number;
}) {
  const progreso = plazoDias > 0 ? Math.min(1, Math.max(0, dia / plazoDias)) : 0;
  return (
    <header className="cajetin">
      <div className="cajetin-obra">
        <h1 className="max-w-[30ch] text-2xl font-semibold leading-[1.16] md:text-3xl">{obra}</h1>
        {estado}
      </div>
      <dl className="cajetin-datos">
        {datos.map(([rotulo, valor]) => (
          <div key={rotulo}>
            <dt>{rotulo}</dt>
            <dd className="tnum">{valor}</dd>
          </div>
        ))}
      </dl>
      <div className="cajetin-plazo">
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-muted-foreground">
          <span>Plazo contractual</span>
          <span className="tnum font-medium text-foreground">Día {dia} de {plazoDias}{dia > plazoDias ? " · Vencido" : ""}</span>
        </div>
        <div className="regla-plazo barra-avance" aria-hidden="true"><div style={{ width: `${progreso * 100}%` }} /></div>
      </div>
    </header>
  );
}
