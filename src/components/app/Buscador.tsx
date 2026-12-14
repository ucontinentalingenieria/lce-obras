"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { buscar } from "@/lib/pwa/domain/buscar";
import { puedeVerReporte, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

interface Item {
  titulo: string;
  detalle: string;
  tipo: string;
  hash: string;
}

/** Buscador de obras, reportes y partidas (también con Ctrl+K). Respeta los permisos. */
export function Buscador() {
  const { sesion, expedientes, version } = useApp();
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState("");
  const [resultados, setResultados] = useState<{ items: Item[]; error: boolean } | null>(null);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setAbierto(true);
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  useEffect(() => {
    if (!abierto) return;
    let activo = true;
    (async () => {
      const reportes = await repo.getReportes();
      const out: Item[] = [];
      for (const e of expedientes) {
        const tieneControl = e.estado !== "BORRADOR" && rutaPermitida(sesion.rol, "control");
        const hash = rutaPermitida(sesion.rol, "expediente")
          ? `#/expediente/${e.id}` : tieneControl ? `#/control/${e.id}` : `#/curva-s/${e.id}`;
        out.push({ tipo: "Obra", titulo: e.nombre, detalle: `${e.codigo} · ${e.adjudicacion.oc} · ${e.adjudicacion.cliente}`, hash });
        if (tieneControl) {
          for (const p of await repo.getPartidas(e.id)) {
            if (sesion.rol === "supervisor_frente" && (!sesion.frente || p.frente !== sesion.frente)) continue;
            out.push({ tipo: "Partida", titulo: `${p.codigo} ${p.nombre}`, detalle: e.codigo, hash: `#/control/${e.id}/${p.id}` });
          }
        }
        for (const r of reportes.filter((r) => r.expedienteId === e.id && puedeVerReporte(sesion, r)).sort((a, b) => b.numero - a.numero)) {
          out.push({ tipo: "Reporte", titulo: `Reporte día ${r.numero} · ${r.frente === "civil" ? "Civil y montaje" : "Electromecánico"}`, detalle: `${e.codigo} · ${r.fecha} · ${r.estado}`, hash: `#/reporte/${r.id}` });
        }
      }
      if (activo) setResultados({ items: out, error: false });
    })().catch(() => {
      if (activo) setResultados({ items: [], error: true });
    });
    return () => { activo = false; };
  }, [abierto, expedientes, sesion, version]);

  const hallados = buscar(texto, resultados?.items ?? []);
  const cambiarApertura = (valor: boolean) => {
    setAbierto(valor);
    if (!valor) {
      setResultados(null);
      setTexto("");
    }
  };

  return (
    <>
      <Button type="button" variant="outline" size="icon" onClick={() => cambiarApertura(true)}
        aria-label="Buscar (Ctrl+K)" title="Buscar (Ctrl+K)" className="tap shrink-0">
        <Search aria-hidden="true" />
      </Button>
      <Dialog open={abierto} onOpenChange={cambiarApertura}>
        <DialogContent className="sm:max-w-lg max-h-[80vh] overflow-y-auto grid-cols-[minmax(0,1fr)]">
          <DialogHeader>
            <DialogTitle className="text-base">Buscar</DialogTitle>
            <DialogDescription>Obras, reportes y partidas que puedes ver.</DialogDescription>
          </DialogHeader>
          <Input autoFocus className="tap" aria-label="Texto a buscar" placeholder="p. ej. pozo, día 15, EXP-2026" value={texto} onChange={(e) => setTexto(e.target.value)} />
          {resultados?.error && <p role="status" className="text-sm text-muted-foreground">No se pudo cargar la búsqueda. Vuelve a abrirla para reintentar.</p>}
          {texto.trim() && !resultados && <p role="status" className="text-sm text-muted-foreground">Buscando…</p>}
          {texto.trim() && resultados && !resultados.error && !hallados.length && <p role="status" className="text-sm text-muted-foreground">Sin resultados. Prueba con menos palabras.</p>}
          <ul className="divide-y divide-border">
            {hallados.map((i) => (
              <li key={`${i.tipo}-${i.hash}-${i.titulo}`}>
                <a href={i.hash} onClick={() => cambiarApertura(false)} className="flex items-start gap-3 py-2 hover:bg-secondary">
                  <span className="text-xs text-muted-foreground w-16 shrink-0 pt-0.5">{i.tipo}</span>
                  <span className="min-w-0"><span className="block text-sm font-semibold truncate">{i.titulo}</span><span className="block text-xs text-muted-foreground truncate">{i.detalle}</span></span>
                </a>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
