"use client";

/*
 * 8.12 — Bitácora de auditoría filtrable por usuario, entidad, acción y texto.
 */
import { useEffect, useMemo, useState } from "react";
import * as repo from "@/lib/pwa/repository";
import { fmtFechaHora } from "@/lib/pwa/format";
import { EstadoChip, Tarjeta, Vacio } from "./bits";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { BitacoraEntrada, Usuario } from "@/lib/pwa/types";

const ACCIONES = ["crear", "editar", "enviar", "validar", "rectificar", "sync", "conflicto", "demo"];

/* Color del punto de la línea de tiempo por tipo de evento (paleta Relate) */
const COLOR_POR_ACCION: Record<string, string> = {
  crear: "#145aff",
  editar: "#3b82f6",
  enviar: "#3b82f6",
  validar: "#16ca2e",
  rectificar: "#3b82f6",
  sync: "#16ca2e",
  conflicto: "#f26052",
  demo: "#6b7280",
};

export default function BitacoraPantalla() {
  const [entradas, setEntradas] = useState<BitacoraEntrada[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [fUsuario, setFUsuario] = useState("todos");
  const [fEntidad, setFEntidad] = useState("todos");
  const [fAccion, setFAccion] = useState("todas");
  const [texto, setTexto] = useState("");

  useEffect(() => {
    (async () => {
      setEntradas((await repo.getBitacora()).sort((a, b) => b.fecha.localeCompare(a.fecha)));
      setUsuarios(await repo.getUsuarios());
    })();
  }, []);

  const lista = useMemo(
    () =>
      entradas
        .filter((e) => fUsuario === "todos" || e.usuarioId === fUsuario)
        .filter((e) => fEntidad === "todos" || e.entidad === fEntidad)
        .filter((e) => fAccion === "todas" || e.accion === fAccion)
        .filter((e) => !texto || e.detalle.toLowerCase().includes(texto.toLowerCase()) || e.entidadId.toLowerCase().includes(texto.toLowerCase())),
    [entradas, fUsuario, fEntidad, fAccion, texto]
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold tracking-tight">Bitácora de auditoría</h1>
        <p className="text-sm text-muted-foreground">Quién cambió qué y cuándo. Toda operación de negocio deja constancia.</p>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="text-xs text-muted-foreground" htmlFor="b-u">Usuario</label>
          <Select value={fUsuario} onValueChange={setFUsuario}>
            <SelectTrigger id="b-u" className="tap"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              {usuarios.map((u) => <SelectItem key={u.id} value={u.id}>{u.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-xs text-muted-foreground" htmlFor="b-e">Entidad</label>
          <Select value={fEntidad} onValueChange={setFEntidad}>
            <SelectTrigger id="b-e" className="tap"><SelectValue /></SelectTrigger>
            <SelectContent>
              {["todos", "reportes", "tareos", "expedientes", "lineasBase", "solicitudesCambio", "valorizaciones", "outbox"].map((x) => (
                <SelectItem key={x} value={x}>{x === "todos" ? "Todas" : x}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-xs text-muted-foreground" htmlFor="b-a">Acción</label>
          <Select value={fAccion} onValueChange={setFAccion}>
            <SelectTrigger id="b-a" className="tap"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              {ACCIONES.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-xs text-muted-foreground" htmlFor="b-t">Buscar</label>
          <Input id="b-t" className="tap" placeholder="Detalle o id…" value={texto} onChange={(e) => setTexto(e.target.value)} />
        </div>
      </div>

      {lista.length === 0 ? (
        <Vacio>Sin entradas para el filtro.</Vacio>
      ) : (
        <div className="max-h-[34rem] overflow-y-auto pr-1">
          <div className="relative space-y-2">
            <div aria-hidden="true" className="absolute left-[2.5px] top-3 bottom-3 w-px bg-border" />
            {lista.map((e) => (
              <div key={e.id} className="relative pl-5">
                <span aria-hidden="true" className="punto absolute left-0 top-1/2 -translate-y-1/2" style={{ background: COLOR_POR_ACCION[e.accion] ?? "#6b7280" }} />
                <Tarjeta>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm">
                        <strong className="capitalize">{e.accion}</strong> · {e.entidad} <span className="tnum text-muted-foreground">({e.entidadId})</span>
                      </div>
                      <div className="text-xs text-muted-foreground">{e.detalle}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs tnum text-muted-foreground">{fmtFechaHora(e.fecha)}</div>
                      <span className="text-xs">{usuarios.find((u) => u.id === e.usuarioId)?.nombre ?? e.usuarioId}</span>
                    </div>
                  </div>
                </Tarjeta>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        Total de entradas: {lista.length} <EstadoChip estado="synced" />
      </div>
    </div>
  );
}
