"use client";

/* Organigrama de referencia con personal y contactos ficticios. */
import { useState } from "react";
import { ORGANIGRAMA_LCE, ORGANIGRAMA_META, type NodoOrg } from "@/lib/pwa/organigrama";
import { Label } from "@/components/ui/label";
import { ChevronDown, ChevronRight, Printer, Search } from "lucide-react";
import { CabeceraPantalla, Vacio, Tarjeta } from "./bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/* resalta coincidencias de búsqueda dentro de un texto */
function Resaltar({ texto, q }: { texto: string; q: string }) {
  if (!q.trim()) return <>{texto}</>;
  const i = normalizar(texto).indexOf(normalizar(q));
  if (i < 0) return <>{texto}</>;
  return (
    <>
      {texto.slice(0, i)}
      <mark className="bg-[#fff3cd] text-[#122b44] rounded px-0.5">{texto.slice(i, i + q.length)}</mark>
      {texto.slice(i + q.length)}
    </>
  );
}

const normalizar = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function contiene(n: NodoOrg, q: string): boolean {
  return !q || [n.cargo, ...n.personas].some((v) => normalizar(v).includes(normalizar(q))) || !!n.hijos?.some((h) => contiene(h, q));
}

function Nodo({ nodo, nivel, q }: { nodo: NodoOrg; nivel: number; q: string }) {
  const [abierto, setAbierto] = useState(true);
  const hijos = (nodo.hijos ?? []).filter((h) => contiene(h, q));
  if (!contiene(nodo, q)) return null;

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
        {hijos.length > 0 && (
          <button
            type="button"
            onClick={() => setAbierto((v) => !v)}
            className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-current/30 hover:bg-primary/10"
            aria-expanded={abierto}
            aria-label={abierto ? `Colapsar ${nodo.cargo}` : `Expandir ${nodo.cargo}`}
          >
            {abierto ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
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
        <ul className={`ml-1 md:ml-7 pl-2 md:pl-5 border-l-2 ${nivel === 0 ? "border-[#145aff]/30" : "border-border"}`} role="group">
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
      <CabeceraPantalla titulo="Organigrama" detalle={"Estructura de referencia de LCE con " + totalPersonas(ORGANIGRAMA_LCE) + " perfiles de demostración."}
        accion={<Button variant="outline" onClick={() => window.print()}><Printer aria-hidden />Imprimir</Button>} />
      <Tarjeta className="no-print">
        <div className="campo-form">
          <Label htmlFor="org-q">Buscar cargo o persona</Label>
          <div className="relative">
            <Search aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground size-4" />
            <Input id="org-q" className="pl-9" type="search" placeholder="Ej. Oficina técnica" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      </Tarjeta>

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

        </div>

        <ul className="pt-4 space-y-2" role="tree" aria-label="Organigrama LCE 2026">
          <Nodo key={q} nodo={ORGANIGRAMA_LCE} nivel={0} q={q.trim()} />
        </ul>
        {!contiene(ORGANIGRAMA_LCE, q.trim()) && <Vacio>Sin coincidencias. <Button variant="link" onClick={() => setQ("")}>Limpiar búsqueda</Button></Vacio>}

        <p className="pt-3 text-[11px] text-muted-foreground border-t border-border mt-4">
          Los nombres de los usuarios de demostración del sistema corresponden a estos cargos.
        </p>
      </Tarjeta>
    </div>
  );
}
