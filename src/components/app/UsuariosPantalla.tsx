"use client";

/*
 * H9 — Gestión de usuarios (Administrador): alta, rol, estado, restablecer clave.
 * Cambiar el rol altera de inmediato las rutas permitidas (prueba K11).
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { ETIQUETA_ROL } from "@/lib/pwa/types";
import type { Expediente, Rol, Usuario } from "@/lib/pwa/types";
import { CabeceraPantalla, Tarjeta, Vacio } from "./bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

const ROLES: Rol[] = ["administrador", "lider_proyecto", "jefe_obra", "supervisor_frente", "gerencia", "cliente"];

/* Iniciales para el avatar (presentacional) */
const iniciales = (nombre: string) =>
  nombre.trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join("");

export default function UsuariosPantalla() {
  const { sesion, bump } = useApp();
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [obras, setObras] = useState<Expediente[]>([]);
  const [edicionAcceso, setEdicionAcceso] = useState<{ usuarioId: string; ids: string[] }>();
  const [guardandoAcceso, setGuardandoAcceso] = useState(false);
  const [nuevo, setNuevo] = useState({ nombre: "", usuario: "", rol: "supervisor_frente" as Rol });
  const puede = sesion.rol === "administrador";

  const cargar = () => repo.getUsuarios().then(setUsuarios);
  useEffect(() => {
    cargar();
    if (puede) repo.getExpedientes().then(setObras);
  }, [puede]);

  if (!puede) {
    return <Vacio>Sección restringida al rol Administrador.</Vacio>;
  }

  const alta = async () => {
    if (!nuevo.nombre.trim() || !nuevo.usuario.trim()) {
      toast.error("Completa el nombre y el usuario");
      return;
    }
    if (usuarios.some((u) => u.usuario.toLowerCase() === nuevo.usuario.trim().toLowerCase())) {
      toast.error("Ese nombre de usuario ya existe");
      return;
    }
    const hash = await (await import("@/lib/pwa/auth")).hashClave("demo123");
    const u: Usuario = {
      id: "u-" + Date.now().toString(36), nombre: nuevo.nombre.trim(), usuario: nuevo.usuario.trim().toLowerCase(),
      hash, rol: nuevo.rol, activo: true, claveProvisional: true,
    };
    await repo.guardarConOutbox("usuarios", u, sesion, `Usuario creado: ${u.nombre} (${ETIQUETA_ROL[u.rol]})`);
    await cargar();
    setNuevo({ nombre: "", usuario: "", rol: "supervisor_frente" });
    toast.success("Usuario creado con la clave demo123 (cámbiala al ingresar)");
    bump();
  };

  const cambiarRol = async (u: Usuario, rol: Rol) => {
    await repo.guardarConOutbox("usuarios", { ...u, rol }, sesion, `Rol de ${u.nombre} cambiado a ${ETIQUETA_ROL[rol]}`);
    await cargar();
    bump();
    toast.success(`Rol actualizado — ${u.nombre} ahora es ${ETIQUETA_ROL[rol]}. Sus rutas permitidas cambiaron de inmediato.`);
  };

  const toggleActivo = async (u: Usuario) => {
    await repo.guardarConOutbox("usuarios", { ...u, activo: !u.activo }, sesion, `Usuario ${u.activo ? "desactivado" : "activado"}: ${u.nombre}`);
    await cargar();
    bump();
  };

  const restablecer = async (u: Usuario) => {
    const hash = await (await import("@/lib/pwa/auth")).hashClave("demo123");
    await repo.guardarConOutbox("usuarios", { ...u, hash, claveProvisional: true }, sesion, `Clave restablecida para ${u.nombre}`);
    await cargar();
    toast.success("Clave restablecida a demo123");
  };

  const compartirObras = async (usuario: Usuario) => {
    if (usuario.rol !== "cliente" || edicionAcceso?.usuarioId !== usuario.id || guardandoAcceso) return;
    const ids = edicionAcceso.ids.filter((id) => obras.some((obra) => obra.id === id));
    setGuardandoAcceso(true);
    try {
      await repo.guardarConOutbox("usuarios", { ...usuario, obrasCompartidasIds: ids }, sesion, `Se actualizaron las obras compartidas con ${usuario.usuario}`);
      await cargar();
      setEdicionAcceso(undefined);
      bump();
      toast.success("Acceso a obras actualizado");
    } catch {
      toast.error("No se pudo guardar la asignación de obras");
    } finally {
      setGuardandoAcceso(false);
    }
  };

  return (
    <div className="space-y-5">
      <CabeceraPantalla titulo="Usuarios y accesos" detalle="Administra roles, activación de cuentas y obras compartidas con cada cliente." />

      <Tarjeta className="space-y-3">
        <div className="font-semibold text-sm">Nuevo usuario</div>
        <div className="grid sm:grid-cols-4 gap-3 items-end">
          <div className="sm:col-span-2">
            <Label htmlFor="us-n">Nombre completo</Label>
            <Input id="us-n" className="tap" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="us-u">Usuario</Label>
            <Input id="us-u" className="tap" value={nuevo.usuario} onChange={(e) => setNuevo({ ...nuevo, usuario: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="us-r">Rol</Label>
            <Select value={nuevo.rol} onValueChange={(v) => setNuevo({ ...nuevo, rol: v as Rol })}>
              <SelectTrigger id="us-r" className="tap"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ROLES.map((r) => <SelectItem key={r} value={r}>{ETIQUETA_ROL[r]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <Button className="tap" onClick={alta}>Crear usuario (clave demo123)</Button>
      </Tarjeta>

      <div className="space-y-2">
        {usuarios.map((u) => (
          <Tarjeta key={u.id}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span aria-hidden="true" className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-royal-signal text-sm font-semibold text-white">
                  {iniciales(u.nombre)}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm">{u.nombre}</span>
                    <span className="inline-flex items-center rounded-full bg-lavender-wash px-2.5 py-0.5 text-[11px] font-medium text-royal-signal">{ETIQUETA_ROL[u.rol]}</span>
                  </div>
                  <div className="text-xs text-muted-foreground tnum">usuario: {u.usuario} {u.claveProvisional ? "· clave provisional" : ""}</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Activo</span>
                  <Switch checked={u.activo} onCheckedChange={() => toggleActivo(u)} aria-label={`Activar o desactivar a ${u.nombre}`} />
                </div>
                <div className="w-48">
                  <Select value={u.rol} onValueChange={(v) => cambiarRol(u, v as Rol)}>
                    <SelectTrigger className="tap h-9" aria-label={`Rol de ${u.nombre}`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ROLES.map((r) => <SelectItem key={r} value={r}>{ETIQUETA_ROL[r]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <Button size="sm" variant="outline" className="tap" onClick={() => restablecer(u)}>Restablecer clave</Button>
                {u.rol === "cliente" && <Button size="sm" variant="outline" disabled={guardandoAcceso}
                  onClick={() => setEdicionAcceso({ usuarioId: u.id, ids: u.obrasCompartidasIds ?? [] })}>
                  Obras compartidas ({u.obrasCompartidasIds?.length ?? 0})
                </Button>}
              </div>
            </div>
            {u.rol === "cliente" && edicionAcceso?.usuarioId === u.id && (
              <fieldset className="mt-4 space-y-3 rounded-lg border border-border p-3" disabled={guardandoAcceso}>
                <legend className="px-2 text-sm font-semibold">Obras para {u.usuario}</legend>
                <div className="grid gap-2 md:grid-cols-2">
                  {obras.map((obra) => (
                    <label key={obra.id} className="flex min-h-11 items-center gap-2 rounded-md border border-border px-3 text-sm">
                      <input type="checkbox" checked={edicionAcceso.ids.includes(obra.id)} onChange={(e) => {
                        const marcado = e.target.checked;
                        setEdicionAcceso((actual) => actual?.usuarioId === u.id ? { ...actual,
                          ids: marcado ? [...actual.ids, obra.id] : actual.ids.filter((id) => id !== obra.id),
                        } : actual);
                      }} />
                      <span><strong className="tnum">{obra.codigo}</strong> · {obra.nombre}</span>
                    </label>
                  ))}
                  {!obras.length && <p className="text-sm text-muted-foreground">No hay obras disponibles.</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => compartirObras(u)}>{guardandoAcceso ? "Guardando…" : "Guardar acceso"}</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEdicionAcceso(undefined)}>Cancelar</Button>
                </div>
              </fieldset>
            )}
          </Tarjeta>
        ))}
      </div>
    </div>
  );
}
