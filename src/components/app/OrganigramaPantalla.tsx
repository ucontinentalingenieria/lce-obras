"use client";

/*
 * Organigrama LCE (observación de documento del Ing. José: «en el Excel está el
 * organigrama»). Renderiza la estructura oficial 2026 con cargos, personas y
 * teléfonos, tomada de ORGANIGRAMA_EMPRESA.xlsx (hoja «Org 2026»).
 */
import { useState } from "react";
import { ORGANIGRAMA_LCE, ORGANIGRAMA_META, type NodoOrg } from "@/lib/pwa/organigrama";
import { Tarjeta } from "./bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/* resalta coincidencias de búsqueda dentro de un texto */
function Resaltar({ texto, q }: { texto: string; q: string }) {
  if (!q.trim()) return <>{texto}</>;
  const i = texto.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return <>{texto}</>;
  return (
    <>
      {texto.slice(0, i)}
      <mark className="bg-[#fff3cd] text-inherit rounded px-0.5">{texto.slice(i, i + q.length)}</mark>
      {texto.slice(i + q.length)}
    </>
  );
}

function Nodo({ nodo, nivel, q }: { nodo: NodoOrg; nivel: number; q: string }) {
  const [abierto, setAbierto] = useState(true);
  const coincide = (n: NodoOrg): boolean =>
    !q.trim() ||
    n.cargo.toLowerCase().includes(q.toLowerCase()) ||
    n.personas.some((p) => p.toLowerCase().includes(q.toLowerCase()));
  const hijos = (nodo.hijos ?? []).filter((h) => coincide(h) || (h.hijos ?? []).some(coincide));
  const visible = coincide(nodo);

  if (!visible && hijos.length === 0) return null;

  return (
    <li className="relative">
      <div
        className={`flex flex-wrap items-center gap-2 py-2 px-3 rounded-xl border transition-colors ${
          nodo.cargo.includes("Gerencia") && nivel <= 1
            ? "cromo-oscuro border-transparent text-white"
            : nivel === 0
              ? "border-[#145aff]/40 bg-lavender-wash"
              : "border-border bg-card hover:bg-secondary/60"
        }`}
      >
        {(nodo.hijos?.length ?? 0) > 0 && (
          <button
            type="button"
            onClick={() => setAbierto((v) => !v)}
            className="tap flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border text-[11px] font-bold hover:bg-secondary"
            aria-expanded={abierto}
            aria-label={abierto ? `Colapsar ${nodo.cargo}` : `Expandir ${nodo.cargo}`}
          >
            {abierto ? "−" : "+"}
          </button>
        )}
        <div className="min-w-0">
          <div className={`font-semibold text-sm leading-snug ${nodo.cargo.includes("Gerencia") && nivel <= 1 ? "text-white" : ""}`}>
            <Resaltar texto={nodo.cargo} q={q} />
          </div>
          {nodo.personas.length > 0 && (
            <div className={`text-xs leading-snug ${nodo.cargo.includes("Gerencia") && nivel <= 1 ? "text-white/80" : "text-foreground/85"}`}>
              {nodo.personas.map((p, i) => (
                <span key={p}>
                  <Resaltar texto={p} q={q} />
                  {i < nodo.personas.length - 1 ? " · " : ""}
                </span>
              ))}
            </div>
          )}
          {nodo.telefonos && (
            <div className={`text-[11px] tnum ${nodo.cargo.includes("Gerencia") && nivel <= 1 ? "text-white/60" : "text-muted-foreground"}`}>
              {nodo.telefonos.join(" · ")}
            </div>
          )}
          {nodo.nota && (
            <div className={`text-[11px] ${nodo.cargo.includes("Gerencia") && nivel <= 1 ? "text-white/60" : "text-muted-foreground"}`}>
              {nodo.nota}
            </div>
          )}
        </div>
      </div>
      {abierto && hijos.length > 0 && (
        <ul className={`ml-4 md:ml-7 pl-4 md:pl-5 border-l-2 ${nivel === 0 ? "border-[#145aff]/30" : "border-border"}`} role="group">
          {hijos.map((h) => (
            <Nodo key={h.cargo} nodo={h} nivel={nivel + 1} q={q} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function OrganigramaPantalla() {
  const [q, setQ] = useState("");
  const totalPersonas = (n: NodoOrg): number =>
    n.personas.length + (n.hijos ?? []).reduce((s, h) => s + totalPersonas(h), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--heading-ink)]">Organigrama</h1>
          <p className="text-sm text-muted-foreground">
            Estructura organizacional oficial de LCE Ingeniería y Construcción S.A.C. — {totalPersonas(ORGANIGRAMA_LCE)} colaboradores en la operación.
          </p>
        </div>
        <div className="w-full sm:w-56">
          <Input
            className="tap"
            placeholder="Buscar cargo o persona…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Buscar en el organigrama"
          />
        </div>
      </div>

      <Tarjeta className="overflow-x-auto">
        {/* encabezado formal según formato OPE PROY-002 */}
        <div className="flex flex-wrap items-center gap-3 border-b border-border pb-3">
          <img src="/assets/logo-lce.png" alt="LCE Ingeniería y Construcción S.A.C." className="h-12 w-auto" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-sm uppercase tracking-wide text-[var(--heading-ink)]">{ORGANIGRAMA_META.titulo}</div>
            <div className="text-[11px] text-muted-foreground tnum">
              Área: {ORGANIGRAMA_META.area} · Formato: {ORGANIGRAMA_META.formato} · Versión: {ORGANIGRAMA_META.version} · Emisión: {ORGANIGRAMA_META.fechaEmision}
            </div>
          </div>
          <Button variant="outline" size="sm" className="tap" onClick={() => window.print()}>Imprimir</Button>
        </div>

        <ul className="pt-4 space-y-2" role="tree" aria-label="Organigrama LCE 2026">
          <Nodo nodo={ORGANIGRAMA_LCE} nivel={0} q={q} />
        </ul>

        <p className="pt-3 text-[11px] text-muted-foreground border-t border-border mt-4">
          Fuente: ORGANIGRAMA_EMPRESA.xlsx (hoja «Org 2026» · formato {ORGANIGRAMA_META.formato} v{ORGANIGRAMA_META.version}).
          Los nombres de los usuarios de demostración del sistema corresponden a estos cargos.
        </p>
      </Tarjeta>
    </div>
  );
}
