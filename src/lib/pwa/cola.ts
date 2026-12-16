import * as idb from "./db";
import { tokenPara } from "./auth";
import { uuid } from "./format";
import { ErrorNube, solicitar, unirPerfil, type Lectura, type Recibo, type Registro } from "./nube";
import type { Conflicto, OutboxOp, ReporteDiario, Usuario } from "./types";
import { esCampo } from "./entorno";
import { enviarArchivos, indiceArchivos } from "./adjuntos";

const ENTIDADES = new Set(["expedientes", "lineasBase", "componentes", "solicitudesCambio", "reportes",
  "tareos", "cuadrillas", "personal", "recursos", "valorizaciones", "equiposParte", "ordenes", "pedidos", "ncs", "incidentes", "actas"]);
const clave = (entidad: string, id: string) => "nube:v1:" + entidad + ":" + id;
const revision = (entidad: string, id: string, valor: number): idb.Escritura => ({store:"kv", id:clave(entidad, id), valor});
const cola = () => idb.todos<OutboxOp>("outbox");
const pendientesDe = (ops: OutboxOp[], entidad: string, id: string) =>
  ops.filter(o => o.entidad === entidad && o.entidadId === id);

export async function exclusivo<T>(nombre: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks) return await navigator.locks.request("lce-nube:" + nombre, fn);
  return fn();
}

export async function encolar<T extends {id: string}>(entidad: string, dato: T, autor: string,
  opciones: { eliminar?: boolean; asignar?: boolean } = {}) {
  if (!ENTIDADES.has(entidad)) throw new Error("Este tipo de registro no admite sincronización.");
  return exclusivo("escritura", async () => {
    const anteriores = pendientesDe(await cola(), entidad, dato.id);
    const previas = anteriores.filter(o => o.autor);
    const anterior = previas.find(o => !previas.some(s => s.anterior === o.id));
    const payload = { ...dato, borradorLocal: undefined };
    const op: OutboxOp = {
      id: uuid(), entidad, entidadId: dato.id, autor, accion: opciones.eliminar ? "eliminar" : "guardar",
      fechaEncolada: new Date().toISOString(), reintentos: 0, asignar: opciones.asignar,
      obra: (dato as {expedienteId?: string}).expedienteId, payload: opciones.eliminar ? null : payload,
      anterior: anterior?.id, base: await idb.kvGet<number>(clave(entidad, dato.id)) ?? 0,
      dispositivo: typeof localStorage === "undefined" ? undefined : localStorage.getItem(esCampo() ? "lce-dispositivo-campo" : "dispositivoId") ?? undefined,
      sinConexion: typeof navigator!=="undefined" && navigator.onLine===false,
    };
    await idb.lote([
      // Las referencias sin autor de la antigua simulación no tienen payload.
      // Una nueva edición explícita de ese registro sustituye la referencia.
      ...anteriores.filter(o => !o.autor).map(o => ({store:"outbox",id:o.id})),
      { store: entidad, id: dato.id, valor: opciones.eliminar ? undefined : payload },
      { store: "outbox", id: op.id, valor: op },
    ]);
  });
}

export function backoffSegundos(reintentos: number): number {
  return Math.min(10 * reintentos * reintentos, 300);
}

export async function reprogramar(op: OutboxOp, error: string) {
  await exclusivo("escritura", async () => {
    const vigente = await idb.porId<OutboxOp>("outbox", op.id);
    if (!vigente) return;
    const reintentos = vigente.reintentos + 1;
    const siguienteIntento = new Date(Date.now() + backoffSegundos(reintentos) * 1000).toISOString();
    await idb.guardar("outbox", { ...vigente, error, reintentos, siguienteIntento });
  });
}

export async function enviar(op: OutboxOp, token: string): Promise<"conflicto" | "enviado"> {
  if (!ENTIDADES.has(op.entidad) || op.payload === undefined || !op.autor) throw new ErrorNube("datos");
  const datos = structuredClone(op.payload) as Registro | null;
  // La demo es compartida. Las coordenadas del dispositivo permanecen en IndexedDB.
  if (op.entidad === "reportes" && datos) await enviarArchivos(datos as unknown as ReporteDiario,token);
  if (!esCampo() && op.entidad === "reportes" && Array.isArray(datos?.evidencias)) {
    for (const foto of datos.evidencias) if (foto && typeof foto === "object") delete foto.gps;
  }
  const r = await solicitar<Recibo>("guardar", {
    token, operacion: op.id, id: op.entidadId, entidad: op.entidad, datos,
    base: op.base, obra: op.obra, asignar: op.asignar,
    dispositivo: op.dispositivo, fecha: op.fechaEncolada, sinConexion: op.sinConexion,
  });
  if (!Number.isSafeInteger(r.revision) || r.revision < 0) throw new ErrorNube("servicio");
  return exclusivo("escritura", async () => {
    if (r.error === "conflicto") {
      const caso: Conflicto = {
        id: op.id, autor: op.autor, entidad: op.entidad, entidadId: op.entidadId,
        fecha: new Date().toISOString(), local: op.payload, servidor: r.datos, revisionNube: r.revision,
      };
      await idb.lote([
        {store:"conflictos", id:op.id, valor:caso},
        {store:"outbox", id:op.id, valor:{...op,error:"conflicto",siguienteIntento:undefined}},
      ]);
      return "conflicto";
    }
    const otros = pendientesDe(await cola(), op.entidad, op.entidadId).filter(o => o.id !== op.id);
    const lote: idb.Escritura[] = [
      { store: "outbox", id: op.id },
      revision(op.entidad, op.entidadId, r.revision),
    ];
    // Un envío en curso nunca reemplaza la edición posterior del mismo registro.
    for (const o of otros.filter(o => o.anterior === op.id)) {
      lote.push({store:"outbox", id:o.id, valor:{...o, anterior:undefined, base:r.revision}});
    }
    const actual = await idb.porId<Registro>(op.entidad,op.entidadId);
    if (!otros.length && actual?.syncEstado === "pending" && !actual.borradorLocal) {
      lote.push({store:op.entidad,id:op.entidadId,valor:{...actual,syncEstado:"synced"}});
    }
    await idb.lote(lote);
    return "enviado";
  });
}

export async function resolverEnNube(caso: Conflicto, conservar: boolean, autor: string) {
  await exclusivo("escritura", async () => {
    const actual = await idb.porId<Conflicto>("conflictos",caso.id);
    const op = await idb.porId<OutboxOp>("outbox",caso.id);
    if (!actual || actual.revisionNube === undefined || actual.autor !== autor || op?.autor !== autor ||
        actual.revisionNube !== caso.revisionNube || op.error !== "conflicto") throw new ErrorNube("cambio");
    const lote: idb.Escritura[] = [{store:"conflictos",id:actual.id}];
    if (conservar) {
      lote.push({store:"outbox",id:op.id,valor:{...op,error:undefined,base:actual.revisionNube}});
    } else {
      await solicitar("resolver",{token:await tokenPara(autor),operacion:op.id});
      const posteriores = pendientesDe(await cola(),op.entidad,op.entidadId).filter(o=>o.id!==op.id);
      lote.push({store:"outbox",id:op.id}, revision(op.entidad,op.entidadId,actual.revisionNube));
      if (posteriores.length) {
        // Un envío posterior se compara por separado con esta versión compartida.
        for (const o of posteriores.filter(o=>o.anterior===op.id)) {
          lote.push({store:"outbox",id:o.id,valor:{...o,anterior:undefined}});
        }
      } else {
        const local = await idb.porId<Registro>(op.entidad,op.entidadId);
        if (!local?.borradorLocal) {
          if (op.entidad === "reportes" && actual.servidor) lote.push(...indiceArchivos(actual.servidor as ReporteDiario));
          lote.push({store:op.entidad,id:op.entidadId,valor:actual.servidor ?? undefined});
        }
      }
    }
    await idb.lote(lote);
  });
}

// Una lectura completa al entrar o al actualizar manualmente. En segundo plano
// solo se descargan cambios posteriores a la última revisión de este usuario.
const cursores = new Map<string,number>();
export async function recibir(autor: string, token: string, completa: boolean) {
  let desde = completa ? 0 : cursores.get(autor) ?? 0;
  let recibidos = 0;
  let perfil: Usuario | undefined;
  for (;;) {
    const {usuarios,cambios} = await solicitar<Lectura>("leer",{token,desde});
    if (!Array.isArray(usuarios) || !Array.isArray(cambios)) throw new ErrorNube("servicio");
    if (await tokenPara(autor) !== token) throw new ErrorNube("sesion");
    await exclusivo("escritura", async () => {
      const ops = await cola();
      const lote: idb.Escritura[] = [];
      for (const u of usuarios) {
        const local = await idb.porId<Usuario>("usuarios",u.id);
        const nuevo = unirPerfil(u,local);
        // Una respuesta iniciada antes de una edición administrativa no debe revertirla.
        if ((local?.versionCuenta ?? 0) > (nuevo.versionCuenta ?? 0)) continue;
        if (u.id === autor) perfil = nuevo;
        if (!local || local.versionCuenta !== nuevo.versionCuenta || local.expedienteId !== nuevo.expedienteId) {
          lote.push({store:"usuarios",id:u.id,valor:nuevo});
        }
      }
      for (const cambio of cambios) {
        const {entidad,id,datos,revision:rev} = cambio;
        if (!ENTIDADES.has(entidad) || (datos && datos.id !== id) || !Number.isSafeInteger(rev) || rev <= desde) {
          throw new ErrorNube("datos");
        }
        desde = rev;
        if (pendientesDe(ops,entidad,id).length) continue;
        if ((await idb.kvGet<number>(clave(entidad,id)) ?? 0) >= rev) continue;
        const local = await idb.porId<Registro>(entidad,id);
        if (local?.borradorLocal || local?.syncEstado === "conflict") continue;
        if (entidad==="reportes" && datos) lote.push(...indiceArchivos(datos as unknown as ReporteDiario));
        lote.push({store:entidad,id,valor:datos ?? undefined},revision(entidad,id,rev));
      }
      await idb.lote(lote);
      recibidos += lote.length;
    });
    if (cambios.length < 40) break;
  }
  cursores.set(autor,desde);
  await idb.kvSet("ultimaSyncSupabase", new Date().toISOString());
  return {recibidos,perfil};
}
