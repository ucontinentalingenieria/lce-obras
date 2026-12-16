import type { Usuario } from "./types";
import { esCampo } from "./entorno";

export type CambioNube = { entidad: string; id: string; datos: Registro | null; revision: number };
export type Registro = { id: string; syncEstado?: string; borradorLocal?: boolean; [campo: string]: unknown };
export type Lectura = { usuarios: Usuario[]; cambios: CambioNube[] };
export type Recibo = { revision: number; error?: "conflicto"; datos?: Registro | null };

const MENSAJES: Record<string, string> = {
  sinPerfil: "El correo está confirmado, pero aún no tiene un perfil activo en Datos reales. Solicita acceso al administrador.",
  correo: "Primero registra y confirma este correo en Supabase Auth.",
  archivo: "No se pudo verificar el archivo. Usa PNG, WebP o JPG de hasta 5 MB.",
  estructura: "No se pudo vincular el registro con la obra. Revisa el frente, la partida y los envíos anteriores.",
  duplicadoRegistro: "Ya existe un registro con ese código, fecha o número en la obra.",
  credenciales: "Usuario o contraseña incorrectos, o cuenta inactiva. Si hubo varios intentos, espera dos minutos.",
  sesion: "La sesión de Supabase terminó. Vuelve a ingresar para sincronizar.",
  permiso: "El perfil o la asignación de obra no permiten esta operación.",
  obra: "La obra o la cuadrilla aún no está disponible en Supabase.",
  datos: "Revisa los datos del registro o su tamaño antes de volver a enviarlo.",
  cuenta: "Revisa el nombre, el rol y el usuario. Usa de 2 a 48 letras sin tilde, cifras, punto, guion o guion bajo.",
  clave: "Usa una contraseña de al menos 6 caracteres y hasta 72 bytes.",
  duplicado: "Ese nombre de usuario ya existe en Supabase.",
  protegida: "El acceso original de demostración está protegido.",
  cambio: "La cuenta ha cambiado. Sincroniza y vuelve a intentarlo.",
  servicio: "Supabase no está disponible. Los cambios pendientes siguen en este equipo.",
  configuracion: "Revisa la configuración de Supabase en el servidor.",
};

export class ErrorNube extends Error {
  codigo: string;
  constructor(codigo: string) {
    super(MENSAJES[codigo] ?? MENSAJES.servicio);
    this.codigo = codigo;
  }
}

export async function solicitar<T>(accion: string, datos: Record<string, unknown>): Promise<T> {
  let salida;
  try {
    const r = await fetch("/api/demo", {
      method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...datos, accion, entorno: esCampo() ? "real" : "demo" }), signal: AbortSignal.timeout(17000),
    });
    salida = await r.json();
    if (!r.ok && !salida?.error) throw new Error();
  } catch { throw new ErrorNube("servicio"); }
  if (!salida || typeof salida !== "object") throw new ErrorNube("servicio");
  if (salida.error && salida.error !== "conflicto") throw new ErrorNube(salida.error);
  return salida as T;
}

const INICIALES = new Set(["u-admin","u-lider1","u-lider2","u-020","u-021","u-022","u-sup1","u-sup2","u-ger","u-cli"]);
export function esOriginal(u: Usuario): boolean {
  return INICIALES.has(u.id);
}

export function unirPerfil(remoto: Usuario, local?: Usuario): Usuario {
  // Nunca copiar el hash de otro usuario, ni admitir roles antiguos desde la caché.
  if (remoto.id !== local?.id) local = undefined;
  return {
    ...remoto,
    nombre: remoto.nombre ?? local?.nombre ?? remoto.usuario,
    hash: esOriginal(remoto) ? local?.hash : undefined,
  };
}
