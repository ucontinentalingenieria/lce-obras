/*
 * Sesión de la demo. Los diez perfiles iniciales admiten ingreso sin red.
 * Las cuentas creadas por Administración se verifican en el servidor.
 */
import * as idb from "./db";
import type { Sesion, Usuario } from "./types";
import { uuid } from "./format";
import { ErrorNube, esOriginal, solicitar, unirPerfil } from "./nube";
import { esCampo, seleccionarCuenta } from "./entorno";

const SAL_DEMO = "lce-obras-demo::";
const DURACION_SESION_MS = 12 * 60 * 60 * 1000; // 12 h (sesión efímera)
const DURACION_PERSISTENTE_MS = 30 * 24 * 60 * 60 * 1000; // 30 días (mantener sesión)
const CLAVE_SESION_EFIMERA = esCampo() ? "lce-campo-sesion" : "lce-sesion-efimera";

export async function hashClave(clave: string): Promise<string> {
  const datos = new TextEncoder().encode(SAL_DEMO + clave);
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", datos);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  // respaldo sin WebCrypto (no debería ocurrir en navegador moderno)
  let h = 0;
  for (const b of datos) h = (h * 31 + b) | 0;
  return "fallback-" + (h >>> 0).toString(16);
}

function dispositivoId(): string {
  if (typeof localStorage !== "undefined") {
    const key = esCampo() ? "lce-dispositivo-campo" : "dispositivoId";
    let d = localStorage.getItem(key);
    if (!d) {
      d = uuid();
      localStorage.setItem(key, d);
    }
    return d;
  }
  return "sin-id";
}

export async function iniciarSesion(
  nombreUsuario: string,
  clave: string,
  usuarios: Usuario[],
  mantenerSesion = false
): Promise<{ ok: boolean; error?: string; usuario?: Usuario }> {
  const login = nombreUsuario.trim().toLowerCase();
  const local = usuarios.find(x => typeof x?.usuario === "string" && x.usuario.toLowerCase() === login);
  let u: Usuario;
  let tokenDemo: string | undefined;
  try {
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw new ErrorNube("servicio");
    const entrada = await solicitar<{usuario: Usuario; token: string}>("ingresar", { usuario: login, clave, persistente: mantenerSesion });
    if (!entrada.token || entrada.usuario?.usuario !== login) throw new ErrorNube("credenciales");
    u = unirPerfil(entrada.usuario, local);
    tokenDemo = entrada.token;
    if (esCampo()) seleccionarCuenta(u.id, mantenerSesion);
    await idb.guardar("usuarios", u);
  } catch (e) {
    if (!(e instanceof ErrorNube)) throw e;
    if (e.codigo !== "servicio") return { ok: false, error: e.message };
    if (esCampo()) return {ok:false,error:"Se requiere conexión para iniciar una nueva sesión de Datos reales."};
    if (!local?.activo || !esOriginal(local) || !local.hash || local.hash !== await hashClave(clave)) {
      return { ok: false, error: "Sin acceso a Supabase. Conéctate para ingresar con cuentas nuevas o usa un perfil de demostración disponible en el equipo." };
    }
    u = local;
  }
  const duracion = mantenerSesion ? DURACION_PERSISTENTE_MS : DURACION_SESION_MS;
  const sesion: Sesion = {
    tokenDemo,
    usuarioId: u.id,
    iniciadaEn: new Date().toISOString(),
    expiraEn: new Date(Date.now() + duracion).toISOString(),
    dispositivoId: dispositivoId(),
    persistente: mantenerSesion,
  };
  await idb.kvSet("usuarioActual", u.id);
  if (mantenerSesion) {
    /* «Mantener sesión iniciada»: sobrevive al cierre de la app (kv, 30 días). */
    await idb.kvSet("sesion", sesion);
    borrarSesionEfimera();
  } else {
    /* Sin «mantener sesión»: la sesión vive SOLO en esta pestaña/aplicación
       (sessionStorage). Al cerrar la app el siguiente usuario debe ingresar
       sus credenciales — necesario en dispositivos compartidos con relevo. */
    try {
      sessionStorage.setItem(CLAVE_SESION_EFIMERA, JSON.stringify(sesion));
    } catch { /* almacenamiento no disponible: sesión no persiste */ }
    await idb.kvDel("sesion");
  }
  return { ok: true, usuario: u };
}

function leerSesionEfimera(): Sesion | null {
  try {
    const raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(CLAVE_SESION_EFIMERA) : null;
    return raw ? (JSON.parse(raw) as Sesion) : null;
  } catch {
    return null;
  }
}

function borrarSesionEfimera(): void {
  try {
    sessionStorage.removeItem(CLAVE_SESION_EFIMERA);
  } catch { /* nada que limpiar */ }
}

/** Sesión vigente: primero la efímera de la pestaña, luego la persistente (kv).
 *  Valida expiración y que el usuario siga activo. */
export async function getSesionVigente(): Promise<Usuario | null> {
  const efimera = leerSesionEfimera();
  if (efimera) {
    if (new Date(efimera.expiraEn).getTime() >= Date.now()) {
      const usuarios = await idb.todos<Usuario>("usuarios");
      const u = usuarios.find((x) => x.id === efimera.usuarioId);
      if (u && u.activo) return u;
    }
    borrarSesionEfimera();
  }
  const s = await idb.kvGet<Sesion>("sesion");
  if (!s) return null;
  if (new Date(s.expiraEn).getTime() < Date.now()) {
    await cerrarSesion();
    return null;
  }
  const usuarioId = await idb.kvGet<string>("usuarioActual");
  if (!usuarioId || usuarioId !== s.usuarioId) return null;
  const usuarios = await idb.todos<Usuario>("usuarios");
  const u = usuarios.find((x) => x.id === usuarioId);
  if (!u || !u.activo) return null;
  return u;
}

export async function cerrarSesion(): Promise<void> {
  const actual = leerSesionEfimera() ?? await idb.kvGet<Sesion>("sesion");
  if (actual?.tokenDemo) void solicitar("salir", { token: actual.tokenDemo }).catch(() => undefined);
  await idb.kvDel("sesion");
  await idb.kvDel("usuarioActual");
  borrarSesionEfimera();
  if (esCampo()) {
    sessionStorage.removeItem("lce-perfil-campo");
    localStorage.removeItem("lce-perfil-campo");
  }
}

export async function tokenPara(usuarioId: string): Promise<string> {
  const s = leerSesionEfimera() ?? await idb.kvGet<Sesion>("sesion");
  if (!s || s.usuarioId !== usuarioId || Date.parse(s.expiraEn) <= Date.now()) throw new ErrorNube("sesion");
  if (s.tokenDemo) return s.tokenDemo;
  // Una sesión iniciada sin conexión solo puede renovarse automáticamente
  // para los perfiles públicos. Nunca se guarda la clave de una cuenta nueva.
  const local = await idb.porId<Usuario>("usuarios", usuarioId);
  if (esCampo() || !local || !esOriginal(local)) throw new ErrorNube("sesion");
  const r = await solicitar<{usuario: Usuario; token: string}>("ingresar", {
    usuario: local.usuario, clave: "demo123", persistente: s.persistente,
  });
  const vigente = leerSesionEfimera() ?? await idb.kvGet<Sesion>("sesion");
  if (!r.token || r.usuario.id !== usuarioId || vigente?.iniciadaEn !== s.iniciadaEn) throw new ErrorNube("sesion");
  s.tokenDemo = r.token;
  if (s.persistente) await idb.kvSet("sesion", s);
  else sessionStorage.setItem(CLAVE_SESION_EFIMERA, JSON.stringify(s));
  return r.token;
}

export async function administrarCuenta(actor: Usuario, cuenta: Usuario, accion: "alta" | "editar" | "restablecer") {
  if (actor.rol !== "administrador") throw new ErrorNube("permiso");
  const datos = { ...cuenta, hash: undefined };
  const res = await solicitar<{usuario: Usuario}>(accion, { token: await tokenPara(actor.id), datos });
  const guardada = unirPerfil(res.usuario, cuenta);
  await idb.guardar("usuarios", guardada);
  return guardada;
}

export async function cambiarClave(usuario: Usuario, nueva: string): Promise<Usuario> {
  const respuesta = await solicitar<{usuario: Usuario}>("clave", { token: await tokenPara(usuario.id), clave: nueva });
  const actualizado = unirPerfil(respuesta.usuario, usuario);
  await idb.guardar("usuarios", actualizado);
  return actualizado;
}
