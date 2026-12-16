"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Plus, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { Cuadrilla, Expediente, Frente, Recurso, Trabajador, Usuario } from "@/lib/pwa/types";
import { uuid } from "@/lib/pwa/format";
import { nombreFrente } from "@/lib/pwa/cuadrillasDemo";
import * as repo from "@/lib/pwa/repository";
import { useApp } from "./AppRoot";
import { Tarjeta } from "./bits";

const clases = { cuadrilla: "Cuadrilla", trabajador: "Trabajador", material: "Material", equipo: "Equipo", subcontrata: "Subcontrata" };
type Clase = keyof typeof clases;
const selector = "h-11 w-full rounded-lg border bg-background px-3 text-sm";

export default function CatalogoObra({exp, usuarios, frentes}: {exp: Expediente; usuarios: Usuario[]; frentes: Frente[]}) {
  const {sesion, version, bump} = useApp();
  const [abierto, abrir] = useState(false);
  const [guardando, guardar] = useState(false);
  const [tipo, cambiar] = useState<Clase>("cuadrilla");
  const [frente, elegir] = useState<Frente>(frentes[0] ?? "civil");
  const [grupos, listar] = useState<Cuadrilla[]>([]);
  const [error, avisar] = useState("");
  useEffect(() => {
    let vigente = true;
    repo.getCuadrillas().then(cs => {
      if (vigente) listar(cs.filter(c => c.expedienteId === exp.id));
    }).catch(() => { if (vigente) avisar("No se pudieron consultar las cuadrillas."); });
    return () => { vigente = false; };
  }, [exp.id, version, abierto]);

  const responsables = usuarios.filter(u => u.activo && (
    (u.rol === "jefe_obra" && (u.id === exp.jefeObraId || exp.jefesObraIds?.includes(u.id))) ||
    (u.rol === "supervisor_frente" && u.expedienteId === exp.id && u.frente === frente)
  ));
  const bloqueo = tipo === "cuadrilla" && !responsables.length ? "Asigna un jefe de obra o un supervisor de este frente antes de crear la cuadrilla."
    : tipo === "trabajador" && !grupos.length ? "Primero registra una cuadrilla en esta obra." : "";

  async function registrar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (guardando || bloqueo || sesion.id !== exp.liderId || sesion.rol !== "lider_proyecto") return;
    const datos = new FormData(event.currentTarget);
    const leer = (k:string) => String(datos.get(k) ?? "").trim();
    const nombre = leer("nombre");
    const valor = leer("valor") ? Number(leer("valor")) : undefined;
    if (!nombre || (valor !== undefined && (!Number.isFinite(valor) || valor < 0))) return avisar("Revisa el nombre y la tarifa.");
    const base = {id: uuid(), nombre, expedienteId: exp.id};
    const nota = clases[tipo] + " · " + exp.codigo + " · " + nombre;
    guardar(true);
    try {
      if (tipo === "cuadrilla") {
        const supervisorId = leer("responsable");
        if (!responsables.some(u => u.id === supervisorId) || !frentes.includes(frente)) return avisar("Elige un responsable asignado a este frente.");
        if (grupos.some(c => c.frente === frente && c.nombre.toLowerCase() === nombre.toLowerCase())) return avisar("Ya existe esa cuadrilla en el frente.");
        await repo.guardarConOutbox("cuadrillas", {...base, frente, supervisorId} satisfies Cuadrilla, sesion, nota);
      } else if (tipo === "trabajador") {
        const cuadrilla = leer("cuadrilla"), categoria = leer("categoria");
        if (!grupos.some(c => c.id === cuadrilla) || !categoria) return avisar("Indica la cuadrilla y la categoría.");
        const persona: Trabajador = {id: base.id, nombre, cuadrilla, categoria, activo: true, tarifaHH: valor};
        await repo.guardarConOutbox("personal", persona, sesion, nota);
      } else {
        const unidad = leer("unidad");
        if (!unidad) return avisar("Indica la unidad de medida.");
        await repo.guardarConOutbox("recursos", {...base, tipo, unidad, precio: valor} satisfies Recurso, sesion, nota);
      }
      bump();
      abrir(false);
      toast.success("Se registró " + nombre + " en " + exp.codigo + ".");
    } catch {
      avisar("No se guardó el registro. Revisa los datos e inténtalo de nuevo.");
    } finally { guardar(false); }
  }

  return <Tarjeta className="flex flex-wrap items-center justify-between gap-4">
    <div className="space-y-1">
      <h2 className="flex items-center gap-2 font-semibold"><UsersRound className="size-5" aria-hidden />Personal y recursos</h2>
      <p className="text-sm text-muted-foreground">Registra cuadrillas, trabajadores, materiales y equipos para esta obra.</p>
    </div>
    <Dialog open={abierto} onOpenChange={v => { if (!guardando) { abrir(v); avisar(""); } }}>
      <DialogTrigger asChild><Button variant="outline"><Plus aria-hidden />Agregar a la obra</Button></DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-auto">
        <DialogHeader>
          <DialogTitle>Agregar a la obra</DialogTitle>
          <DialogDescription>{exp.codigo} · {exp.nombre}</DialogDescription>
        </DialogHeader>
        <form onSubmit={registrar}>
          <fieldset className="space-y-4" disabled={guardando}>
            <div className="campo-form">
              <Label htmlFor="cat-tipo">Tipo de registro</Label>
              <select className={selector} id="cat-tipo" value={tipo} onChange={e => { cambiar(e.target.value as Clase); avisar(""); }}>
                {Object.entries(clases).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="campo-form" key={tipo}>
              <Label htmlFor="cat-nombre">{tipo === "trabajador" ? "Nombre completo" : "Nombre"}</Label>
              <Input required id="cat-nombre" name="nombre" maxLength={100} />
            </div>
            {tipo === "cuadrilla" && <>
              <div className="campo-form">
                <Label htmlFor="cat-frente">Frente de trabajo</Label>
                <select className={selector} id="cat-frente" required value={frente} onChange={e => elegir(e.target.value as Frente)}>
                  {frentes.map(f => <option key={f} value={f}>{nombreFrente[f]}</option>)}
                </select>
              </div>
              <div className="campo-form">
                <Label htmlFor="cat-resp">Responsable</Label>
                <select className={selector} required id="cat-resp" name="responsable">
                  {responsables.map(u => <option key={u.id} value={u.id}>{u.nombre}</option>)}
                </select>
              </div>
            </>}
            {tipo === "trabajador" && <>
              <div className="campo-form">
                <Label htmlFor="cat-cuad">Cuadrilla</Label>
                <select className={selector} id="cat-cuad" name="cuadrilla" required>
                  {grupos.map(c => <option key={c.id} value={c.id}>{c.nombre} · {nombreFrente[c.frente]}</option>)}
                </select>
              </div>
              <div className="campo-form">
                <Label htmlFor="cat-cargo">Categoría</Label>
                <Input id="cat-cargo" name="categoria" required maxLength={60} placeholder="Ej. Operario" />
              </div>
            </>}
            {tipo !== "cuadrilla" && <>
              {tipo !== "trabajador" && <div className="campo-form">
                <Label htmlFor="cat-und">Unidad de medida</Label>
                <Input key={tipo} name="unidad" id="cat-und" maxLength={20} required defaultValue={tipo === "equipo" ? "h" : ""} placeholder="Ej. m, kg, und" />
              </div>}
              <div className="campo-form">
                <Label htmlFor="cat-tarifa">{tipo === "trabajador" ? "Tarifa por hora" : "Precio unitario"} en USD (opcional)</Label>
                <Input id="cat-tarifa" name="valor" type="number" inputMode="decimal" min={0} max={999999999} step="0.01" />
              </div>
            </>}
            {(bloqueo || error) && <p role="alert" className="text-sm text-destructive">{bloqueo || error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => abrir(false)}>Cancelar</Button>
              <Button type="submit" disabled={!!bloqueo}>{guardando ? "Guardando…" : "Guardar"}</Button>
            </div>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  </Tarjeta>;
}
