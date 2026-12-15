"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import { useApp, type ItemNav } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { buscar } from "@/lib/pwa/domain/buscar";
import { puedeVerReporte, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { esperaRevisionJefe } from "@/lib/pwa/domain/revision";
import { fmtFecha } from "@/lib/pwa/format";
import styles from "./AppRoot.module.css";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

interface Item {
  titulo: string;
  detalle: string;
  tipo: string;
  hash: string;
}

/** Buscador de obras, reportes y partidas (también con Ctrl+K). Respeta los permisos. */
export function Buscador({ secciones }: { secciones: ItemNav[] }) {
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
      if (!rutaPermitida(sesion.rol, "reporte")) {
        setResultados({ items: [], error: false });
        return;
      }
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
          const estado = esperaRevisionJefe(r) ? "En revisión del Jefe" : r.estado;
          out.push({ tipo: "Reporte", titulo: `Reporte día ${r.numero} · ${r.frente === "civil" ? "Civil y montaje" : "Electromecánico"}`, detalle: `${e.codigo} · ${fmtFecha(r.fecha)} · ${estado}`, hash: `#/reporte/${r.id}` });
        }
      }
      if (activo) setResultados({ items: out, error: false });
    })().catch(() => {
      if (activo) setResultados({ items: [], error: true });
    });
    return () => { activo = false; };
  }, [abierto, expedientes, sesion, version]);

  const accesos = secciones.map(({ hash, destino, titulo }) => ({ titulo, hash: destino ?? hash, tipo: "Sección", detalle: "" }));
  const hallados = texto.trim()
    ? buscar(texto, [...accesos, ...(resultados?.items ?? [])])
    : accesos.slice(0, 6);
  const cambiarApertura = (valor: boolean) => {
    setAbierto(valor);
    if (!valor) {
      setResultados(null);
      setTexto("");
    }
  };

  return (
    <>
      <button type="button" onClick={() => cambiarApertura(true)} aria-label="Buscar (Ctrl+K)" title="Buscar (Ctrl+K)" className={styles.buscador}>
        <Search aria-hidden="true" className="size-[18px] shrink-0" />
        <span>Buscar</span><kbd>Ctrl K</kbd>
      </button>
      <Dialog open={abierto} onOpenChange={cambiarApertura}>
        <DialogContent className="sm:max-w-lg max-h-[80vh] overflow-y-auto grid-cols-[minmax(0,1fr)]">
          <DialogHeader>
            <DialogTitle className="text-base">Buscar</DialogTitle>
            <DialogDescription>{sesion.rol === "administrador" ? "Busca una sección de administración." : "Encuentra una sección, obra o reporte de tu perfil."}</DialogDescription>
          </DialogHeader>
          <div className="campo-form">
          <label htmlFor="buscador-texto">Texto a buscar</label>
          <Input id="buscador-texto" type="search" autoFocus className="tap" placeholder={sesion.rol === "administrador" ? "Usuarios, configuración…" : "Obra, día, sección…"} onKeyDown={(event) => {
            if (event.key === "Enter" && hallados.length && !event.nativeEvent.isComposing) {
              window.location.hash = hallados[0].hash;
              cambiarApertura(false);
            }
          }} value={texto} onChange={(e) => setTexto(e.target.value)} />
          </div>
          {resultados?.error && <p role="status" className="text-sm text-muted-foreground">No se pudo cargar la búsqueda. Vuelve a abrirla para reintentar.</p>}
          {texto.trim() && !resultados && <p role="status" className="text-sm text-muted-foreground">Buscando…</p>}
          {texto.trim() && resultados && !resultados.error && !hallados.length && <p role="status" className="text-sm text-muted-foreground">Sin resultados. Prueba con menos palabras.</p>}
          {!texto.trim() && <h3 className="text-xs font-semibold text-muted-foreground">Accesos rápidos</h3>}
          <ul className="divide-y divide-border">
            {hallados.map((i) => (
              <li key={`${i.tipo}-${i.hash}-${i.titulo}`}>
                <a href={i.hash} onClick={() => cambiarApertura(false)} className="flex min-h-11 items-center gap-3 rounded-md px-2 py-2 hover:bg-secondary focus-visible:bg-accent">
                  <span className="text-xs text-muted-foreground w-16 shrink-0 pt-0.5">{i.tipo}</span>
                  <span className="min-w-0 grow"><span className="block text-sm font-semibold">{i.titulo}</span><span className="block text-xs text-muted-foreground truncate">{i.detalle}</span></span>
                  <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
