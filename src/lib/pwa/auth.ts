/*
 * Autenticación simulada del prototipo (§B del prompt adicional).
 * SHA-256 con sal fija de demostración; en producción se reemplaza por
 * Supabase Auth + RLS (documentado en README).
 */
import * as idb from "./db";
import type { Sesion, Usuario } from "./types";
import { uuid } from "./format";

const SAL_DEMO = "lce-obras-demo::";
const DURACION_SESION_MS = 12 * 60 * 60 * 1000; // 12 h (sesión efímera)
const DURACION_PERSISTENTE_MS = 30 * 24 * 60 * 60 * 1000; // 30 días (mantener sesión)
const CLAVE_SESION_EFIMERA = "lce-sesion-efimera";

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
    let d = localStorage.getItem("dispositivoId");
    if (!d) {
      d = uuid();
      localStorage.setItem("dispositivoId", d);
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
  /* Guardia defensiva: ignora registros corruptos (sin campo `usuario`) que
     puedan quedar en IndexedDB de iteraciones anteriores del prototipo. */
  const u = usuarios.find(
    (x) =>
      !!x &&
      typeof x.usuario === "string" &&
      x.usuario.toLowerCase() === nombreUsuario.trim().toLowerCase() &&
      x.activo
  );
  if (!u) return { ok: false, error: "Usuario no encontrado o inactivo" };
  const h = await hashClave(clave);
  if (u.hash && u.hash !== h) return { ok: false, error: "Contraseña incorrecta" };
  const duracion = mantenerSesion ? DURACION_PERSISTENTE_MS : DURACION_SESION_MS;
  const sesion: Sesion = {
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
  await idb.kvDel("sesion");
  await idb.kvDel("usuarioActual");
  borrarSesionEfimera();
}

/** Cambio de contraseña simulado. */
export async function cambiarClave(usuario: Usuario, nueva: string): Promise<Usuario> {
  const hash = await hashClave(nueva);
  const actualizado = { ...usuario, hash, claveProvisional: false };
  await idb.guardar("usuarios", actualizado);
  return actualizado;
}
