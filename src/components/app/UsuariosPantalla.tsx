"use client";

import { esCampo } from "@/lib/pwa/entorno";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Building2, KeyRound, Search, ShieldCheck, UserPlus, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { administrarCuenta } from "@/lib/pwa/auth";
import { esOriginal } from "@/lib/pwa/nube";
import { uuid } from "@/lib/pwa/format";
import * as repo from "@/lib/pwa/repository";
import { ETIQUETA_ROL, type Frente, type Rol, type Usuario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useApp } from "./AppRoot";
import { useConfirmar } from "./Confirmacion";
import { CabeceraPantalla, Tarjeta, Vacio } from "./bits";
import styles from "./Administracion.module.css";

const ROLES = Object.keys(ETIQUETA_ROL) as Rol[];
const VACIO = { nombre: "", usuario: "", rol: "supervisor_frente" as Rol, frente: "civil" as Frente };
const FRENTES: Record<Frente, string> = { civil: "Civil y montaje", electromecanico: "Electromecánico" };

function ElegirFrente({ id, valor, alCambiar, disabled }: {
  id: string; valor: Frente; alCambiar: (frente: Frente) => void; disabled: boolean;
}) {
  return <div className="campo-form">
    <Label htmlFor={id}>Frente de trabajo</Label>
    <Select value={valor} disabled={disabled} onValueChange={alCambiar}>
      <SelectTrigger id={id}><SelectValue /></SelectTrigger>
      <SelectContent>{Object.entries(FRENTES).map(([key, nombre]) =>
        <SelectItem key={key} value={key}>{nombre}</SelectItem>)}</SelectContent>
    </Select>
    <p>El Líder de Proyecto asigna la obra desde el expediente.</p>
  </div>;
}
const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const iniciales = (s: string) => s.trim().split(/\s+/).slice(0, 2).map((palabra) => palabra.charAt(0)).join("").toUpperCase();

function OpcionesRol() {
  return ROLES.map((rol) => <SelectItem key={rol} value={rol}>{ETIQUETA_ROL[rol]}</SelectItem>);
}

export default function UsuariosPantalla() {
  const { sesion, bump, expedientes, version, enLinea } = useApp();
  const confirmar = useConfirmar();
  const [usuarios, setUsuarios] = useState<Usuario[]>();
  const [errorCarga, setErrorCarga] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [nuevo, setNuevo] = useState(VACIO);
  const [supervision, setSupervision] = useState<{ cuenta: Usuario; frente: Frente }>();
  const [acceso, setAcceso] = useState<{ usuario: Usuario; ids: string[] }>();
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [texto, setTexto] = useState("");
  const [rol, setRol] = useState("todos");
  const [estado, setEstado] = useState("todos");
  const ocupado = useRef(false);
  const puede = sesion.rol === "administrador";

  useEffect(() => {
    if (!puede) return;
    let activo = true;
    repo.getUsuarios().then((lista) => {
      if (!activo) return;
      setUsuarios(lista.sort((a, b) => a.nombre.localeCompare(b.nombre, "es")));
      setErrorCarga(false);
    }).catch(() => { if (activo) setErrorCarga(true); });
    return () => { activo = false; };
  }, [puede, version]);

  if (!puede) return <Vacio>Acceso exclusivo de Administración.</Vacio>;
  if (errorCarga) return <Vacio>No se pudieron cargar los usuarios. <Button variant="outline" onClick={bump}>Reintentar</Button></Vacio>;
  if (!usuarios) return <p role="status" className="text-sm text-muted-foreground">Cargando usuarios…</p>;

  const palabras = normalizar(texto).split(/\s+/);
  const visibles = usuarios.filter((u) => {
    const datos = normalizar([u.nombre, u.usuario, ETIQUETA_ROL[u.rol]].join(" "));
    return (rol === "todos" || u.rol === rol) && (estado === "todos" || u.activo === (estado === "activo"))
      && palabras.every((palabra) => datos.includes(palabra));
  });
  const activos = usuarios.filter((u) => u.activo).length;
  const filtrando = texto.trim() || rol !== "todos" || estado !== "todos";
  const limpiar = () => {
    setTexto("");
    setRol("todos");
    setEstado("todos");
  };

  async function guardar(operacion: (actuales: Usuario[]) => Promise<string>) {
    if (ocupado.current) return;
    ocupado.current = true;
    setGuardando(true);
    setError("");
    try {
      if (!enLinea) throw new Error("Conéctate para administrar las cuentas compartidas.");
      const actuales = await repo.getUsuarios();
      if (!actuales.some((usuario) => usuario.id === sesion.id && usuario.activo && usuario.rol === "administrador")) {
        throw new Error("Tu acceso de administración ha cambiado. Vuelve a iniciar sesión.");
      }
      const mensaje = await operacion(actuales);
      bump();
      setAbierto(false);
      setAcceso(undefined);
      setSupervision(undefined);
      setNuevo(VACIO);
      toast.success(mensaje);
    } catch (e) {
      const mensaje = e instanceof Error ? e.message : "No se pudo guardar el cambio.";
      setError(mensaje);
      if (!abierto && !acceso) toast.error(mensaje);
    } finally {
      ocupado.current = false;
      setGuardando(false);
    }
  }

  function alta(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const nombre = nuevo.nombre.trim();
    const usuario = nuevo.usuario.trim().toLowerCase();
    if (!nombre || !usuario) {
      setError("Escribe un nombre y un usuario.");
      return;
    }
    void guardar(async (actuales) => {
      if (actuales.some((u) => u.usuario.toLowerCase() === usuario)) throw new Error("Ese nombre de usuario ya existe.");
      const cuenta: Usuario = {
        id: "u-" + uuid(), usuario, nombre, rol: nuevo.rol, activo: true,
        frente: nuevo.rol === "supervisor_frente" ? nuevo.frente : undefined,
        claveProvisional: !esCampo(),
      };
      const creada = await administrarCuenta(sesion, cuenta, "alta");
      await repo.registrarBitacora(sesion, "usuarios", creada.id, "crear", "Alta de " + usuario + " como " + ETIQUETA_ROL[cuenta.rol]);
      limpiar();
      return esCampo() ? "Se vinculó el correo al equipo." : "Se creó la cuenta " + usuario + " con la clave provisional demo123.";
    });
  }

  function actualizar(u: Usuario, cambios: Partial<Usuario>, detalle: string, accion: "editar" | "asignar" = "editar") {
    if (u.id === sesion.id) return;
    return guardar(async (actuales) => {
      const actual = actuales.find((v) => v.id === u.id);
      if (!actual || actual.rol !== u.rol || actual.activo !== u.activo || actual.frente !== u.frente || actual.expedienteId !== u.expedienteId) {
        bump();
        throw new Error("La cuenta ha cambiado. Revisa sus datos antes de volver a guardar.");
      }
      await administrarCuenta(sesion, { ...actual, ...cambios }, cambios.claveProvisional ? "restablecer" : "editar");
      await repo.registrarBitacora(sesion, "usuarios", u.id, accion, detalle);
      return detalle;
    });
  }

  async function cambiarRol(u: Usuario, rol: Rol) {
    if (rol === u.rol || u.id === sesion.id) return;
    if (rol === "supervisor_frente") {
      setSupervision({ cuenta: u, frente: u.frente ?? "civil" });
      return;
    }
    const acepta = await confirmar({
      titulo: "Cambiar rol de " + u.usuario,
      mensaje: "El acceso pasará de " + ETIQUETA_ROL[u.rol] + " a " + ETIQUETA_ROL[rol] + ". El nuevo menú estará disponible al iniciar sesión.",
      accion: "Cambiar rol",
    });
    if (acepta) await actualizar(u, { rol, frente: undefined, cuadrillaId: undefined, expedienteId: undefined, obrasCompartidasIds: [] }, "Nuevo rol de " + u.usuario + " · " + ETIQUETA_ROL[rol], "asignar");
  }

  async function cambiarEstado(u: Usuario) {
    if (u.id === sesion.id) return;
    if (u.activo && !await confirmar({
      titulo: "Desactivar a " + u.usuario,
      mensaje: "La cuenta dejará de admitir nuevos inicios de sesión. Podrás reactivarla desde Usuarios.",
      accion: "Desactivar", destructiva: true,
    })) return;
    await actualizar(u, { activo: !u.activo }, (u.activo ? "Cuenta desactivada" : "Cuenta activada") + " · " + u.usuario);
  }

  async function restablecer(u: Usuario) {
    if (u.id === sesion.id) return;
    if (!await confirmar({
      titulo: "Restablecer clave de " + u.usuario,
      mensaje: "La cuenta de " + u.nombre + " volverá a usar la clave provisional demo123 y se cerrarán sus sesiones conectadas.",
      accion: "Restablecer clave", destructiva: true,
    })) return;
    try {
      await actualizar(u, { claveProvisional: true }, "Clave provisional restablecida para " + u.usuario);
    } catch {
      toast.error("No se pudo crear la clave provisional.");
    }
  }

  return (
    <div className="space-y-5">
      <CabeceraPantalla titulo="Usuarios y accesos"
        detalle={esCampo() ? "Vincula cuentas confirmadas en Supabase Auth y asigna su rol y sus obras." : "Las cuentas nuevas se guardan en Supabase. Los accesos originales del jurado están protegidos."}
        accion={
          <Dialog open={abierto} onOpenChange={(valor) => {
            if (guardando) return;
            setAbierto(valor);
            setError("");
            setNuevo(VACIO);
          }}>
            <DialogTrigger asChild><Button disabled={guardando}><UserPlus aria-hidden="true" /> Nuevo usuario</Button></DialogTrigger>
            <DialogContent className="max-h-[90dvh] overflow-auto">
              <DialogHeader>
                <DialogTitle>Nuevo usuario</DialogTitle>
                <DialogDescription>{esCampo() ? "Escribe el correo que ya confirmó su titular en Supabase Auth. Se conservará su contraseña." : "Usa datos ficticios. Podrás iniciar sesión desde otro equipo con la clave provisional demo123."}</DialogDescription>
              </DialogHeader>
              <form className="space-y-4" onSubmit={alta}>
                <div className={styles.campo}>
                  <Label htmlFor="us-n">Nombre completo</Label>
                  <Input id="us-n" required maxLength={100} disabled={guardando} value={nuevo.nombre} autoComplete="off"
                    onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
                </div>
                <div className={styles.campo}>
                  <Label htmlFor="us-u">{esCampo() ? "Correo confirmado" : "Usuario"}</Label>
                  <Input id="us-u" type={esCampo() ? "email" : "text"} required minLength={2} maxLength={esCampo() ? 254 : 48} disabled={guardando} value={nuevo.usuario} autoCapitalize="none" autoComplete="off"
                    onChange={(e) => setNuevo({ ...nuevo, usuario: e.target.value })} />
                </div>
                <div className={styles.campo}>
                  <Label htmlFor="us-r">Rol</Label>
                  <Select disabled={guardando} value={nuevo.rol} onValueChange={(rol: Rol) => setNuevo({ ...nuevo, rol })}>
                    <SelectTrigger id="us-r"><SelectValue /></SelectTrigger>
                    <SelectContent><OpcionesRol /></SelectContent>
                  </Select>
                  {nuevo.rol === "cliente" && <p>Después del alta, elige las obras que podrá consultar.</p>}
                </div>
                {nuevo.rol === "supervisor_frente" && <ElegirFrente id="us-frente" valor={nuevo.frente} disabled={guardando}
                  alCambiar={(frente) => setNuevo({ ...nuevo, frente })} />}
                {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                <DialogFooter>
                  <Button type="button" variant="outline" disabled={guardando} onClick={() => setAbierto(false)}>Cancelar</Button>
                  <Button disabled={guardando} type="submit">{guardando ? "Guardando…" : "Crear usuario"}</Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        }
      />
      <Tarjeta className={styles.superficie}>
        <div className={styles.filtros}>
          <div className={styles.campo}>
            <Label htmlFor="us-buscar">Buscar</Label>
            <div className={styles.buscador}>
              <Search aria-hidden="true" />
              <Input id="us-buscar" type="search" placeholder="Nombre o usuario" value={texto} onChange={(e) => setTexto(e.target.value)} />
            </div>
          </div>
          <div className={styles.campo}>
            <Label htmlFor="us-rol">Rol</Label>
            <Select value={rol} onValueChange={setRol}>
              <SelectTrigger id="us-rol"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="todos">Todos los roles</SelectItem><OpcionesRol /></SelectContent>
            </Select>
          </div>
          <div className={styles.campo}>
            <Label htmlFor="us-estado">Estado</Label>
            <Select value={estado} onValueChange={setEstado}>
              <SelectTrigger id="us-estado"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                <SelectItem value="activo">Activos</SelectItem>
                <SelectItem value="inactivo">Inactivos</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className={styles.recuento}>
          <span role="status"><UsersRound aria-hidden="true" /> {visibles.length} de {usuarios.length} usuarios</span>
          {filtrando ? <Button size="sm" variant="ghost" onClick={limpiar}>Limpiar filtros</Button> :
            <span className="tnum">{activos} activos · {usuarios.length - activos} inactivos</span>}
        </div>

        {!visibles.length && <Vacio>Sin usuarios para los filtros seleccionados.</Vacio>}
        <ul className="divide-y divide-border">
          {visibles.map((u) => {
            const propio = u.id === sesion.id;
            return (
              <li key={u.id} className={styles.usuario}>
                <div className={styles.persona}>
                  <span aria-hidden="true" className={styles.avatar} data-activo={u.activo}>{iniciales(u.nombre)}</span>
                  <span className="min-w-0">
                    <strong>{u.nombre}</strong>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{u.usuario}{u.claveProvisional && " · Clave provisional"}</span>
                    {u.rol === "supervisor_frente" && <button type="button" className={styles.compartir} disabled={guardando}
                      aria-label={"Editar frente de " + u.usuario} onClick={() => setSupervision({ cuenta: u, frente: u.frente ?? "civil" })}>
                      <Building2 aria-hidden />{u.frente ? FRENTES[u.frente] : "Asignar frente"}
                    </button>}
                    {u.rol === "cliente" && (
                      <button type="button" className={styles.compartir} disabled={guardando} onClick={() => {
                        setAcceso({ usuario: u, ids: u.obrasCompartidasIds ?? [] });
                        setError("");
                      }}>
                        <Building2 aria-hidden="true" /> Obras compartidas ({u.obrasCompartidasIds?.length ?? 0})
                      </button>
                    )}
                  </span>
                </div>
                <div className="campo-form">
                  <Label htmlFor={"rol-" + u.id}>Rol de acceso</Label>
                  <Select disabled={propio || esOriginal(u) || guardando} value={u.rol} onValueChange={(rol: Rol) => cambiarRol(u, rol)}>
                    <SelectTrigger id={"rol-" + u.id} aria-label={"Rol de " + u.nombre}><SelectValue /></SelectTrigger>
                    <SelectContent><OpcionesRol /></SelectContent>
                  </Select>
                </div>
                <div className={styles.estado}>
                  <Switch checked={u.activo} disabled={propio || esOriginal(u) || guardando} onCheckedChange={() => cambiarEstado(u)}
                    aria-label={"Activar o desactivar a " + u.nombre} />
                  {u.activo ? "Activo" : "Inactivo"}
                </div>
                {propio || esOriginal(u)
                  ? <span className={styles.propio}><ShieldCheck aria-hidden="true" /> {propio ? "Tu cuenta" : "Acceso de demo"}</span>
                  : esCampo() ? null : !u.versionCuenta ? <Button variant="outline" disabled={guardando} onClick={async () => {
                    if (await confirmar({ titulo: "Vincular cuenta de este equipo", mensaje: "Se compartirá el perfil de prueba en Supabase con clave provisional demo123.", accion: "Vincular" })) {
                      await guardar(async () => {
                        await administrarCuenta(sesion, u, "alta");
                        return "Cuenta vinculada a la demostración compartida.";
                      });
                    }
                  }}>Vincular cuenta local</Button>
                  : <Button type="button" size="sm" variant="outline" disabled={guardando} onClick={() => restablecer(u)}
                      aria-label={"Restablecer clave de " + u.usuario}><KeyRound aria-hidden="true" /> Restablecer clave</Button>}
              </li>
            );
          })}
        </ul>
      </Tarjeta>

      <Dialog open={!!supervision} onOpenChange={(abierto) => { if (!abierto && !guardando) setSupervision(undefined); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Supervisor de frente · {supervision?.cuenta.usuario}</DialogTitle>
            <DialogDescription>
              {supervision?.cuenta.rol === "supervisor_frente"
                ? "El cambio de frente se aplicará al volver a iniciar sesión. Se conservará la obra asignada."
                : "Al guardar, se sustituirá el rol actual por Supervisor de frente. Tendrás que asignar la obra desde su expediente."}
            </DialogDescription>
          </DialogHeader>
          {supervision && <ElegirFrente id="us-supervision" valor={supervision.frente} disabled={guardando}
            alCambiar={(frente) => setSupervision({ ...supervision, frente })} />}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSupervision(undefined)} disabled={guardando}>Cancelar</Button>
            <Button disabled={guardando || !supervision || (supervision.cuenta.rol === "supervisor_frente" && supervision.cuenta.frente === supervision.frente)}
              onClick={() => {
                if (!supervision) return;
                const { cuenta, frente } = supervision;
                void actualizar(cuenta, {
                  rol: "supervisor_frente", frente, cuadrillaId: undefined, obrasCompartidasIds: [],
                  expedienteId: cuenta.rol === "supervisor_frente" ? cuenta.expedienteId : undefined,
                }, "Supervisión de " + cuenta.usuario + " · " + FRENTES[frente], "asignar");
              }}>Guardar asignación</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!acceso} onOpenChange={(valor) => { if (!valor && !guardando) setAcceso(undefined); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Obras para {acceso?.usuario.usuario}</DialogTitle>
            <DialogDescription>El cliente verá las obras seleccionadas una vez iniciada su ejecución.</DialogDescription>
          </DialogHeader>
          {acceso && (
            <fieldset className="space-y-2" disabled={guardando}>
              <legend className="sr-only">Obras compartidas</legend>
              {expedientes.map((obra) => (
                <label key={obra.id} className={styles.obra}>
                  <input type="checkbox" checked={acceso.ids.includes(obra.id)} onChange={(e) => {
                    const ids = e.target.checked ? [...acceso.ids, obra.id] : acceso.ids.filter((id) => id !== obra.id);
                    setAcceso({ ...acceso, ids });
                  }} />
                  <span><strong>{obra.codigo}</strong><span className="block text-xs text-muted-foreground">{obra.nombre}</span></span>
                </label>
              ))}
              {!expedientes.length && <p>No hay obras disponibles.</p>}
            </fieldset>
          )}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <Button variant="outline" disabled={guardando} onClick={() => setAcceso(undefined)}>Cancelar</Button>
            <Button disabled={guardando || !expedientes.length} onClick={() => {
              if (!acceso || acceso.usuario.rol !== "cliente") return;
              const ids = acceso.ids.filter((id) => expedientes.some((e) => e.id === id));
              void actualizar(acceso.usuario, { obrasCompartidasIds: ids }, "Acceso a obras actualizado para " + acceso.usuario.usuario, "asignar");
            }}>{guardando ? "Guardando…" : "Guardar acceso"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
