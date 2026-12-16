/*
 * Envoltorio mínimo de IndexedDB (sin dependencias).
 * Almacenes: kv, meta de entidades, blobs de evidencias, outbox, conflictos y telemetría.
 */

import { nombreBase } from "./entorno";
let nombre = "";
const DB_VERSION = 4;

let dbPromise: Promise<IDBDatabase> | null = null;

function abrirDB(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB no disponible"));
  }
  const DB_NAME = nombreBase();
  if (nombre !== DB_NAME) {
    dbPromise?.then(db => db.close()).catch(() => undefined);
    dbPromise = null;
    nombre = DB_NAME;
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        // Almacén clave-valor para sesión, config y banderas
        if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
        // Entidades con clave "id"
        for (const store of [
          "usuarios", "expedientes", "lineasBase", "componentes", "solicitudesCambio",
          "reportes", "tareos", "cuadrillas", "personal", "recursos", "valorizaciones",
          "bitacora", "actividad",
          /* v3: gestión ampliada — equipos, órdenes, pedidos, NC, incidentes, actas */
          "equiposParte", "ordenes", "pedidos", "ncs", "incidentes", "actas",
        ]) {
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "id" });
        if (!db.objectStoreNames.contains("conflictos")) db.createObjectStore("conflictos", { keyPath: "id" });
        if (!db.objectStoreNames.contains("telemetria")) db.createObjectStore("telemetria", { keyPath: "id" });
        // Blobs de evidencias: clave = archivoId
        if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
      };
      req.onblocked = () => {
        if (typeof window !== "undefined") window.dispatchEvent(new Event("lce-actualizacion-bloqueada"));
      };
      req.onsuccess = () => {
        const base = req.result;
        base.onversionchange = () => {
          base.close();
          if (nombre === DB_NAME) dbPromise = null;
          if (typeof window !== "undefined") window.dispatchEvent(new Event("lce-actualizacion-disponible"));
        };
        resolve(base);
      };
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(
  store: string,
  modo: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T> | void
): Promise<T | undefined> {
  return abrirDB().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const t = db.transaction(store, modo);
        const s = t.objectStore(store);
        let req: IDBRequest<T> | void;
        try {
          req = fn(s);
        } catch (e) {
          reject(e);
          return;
        }
        t.oncomplete = () => resolve(req ? (req as IDBRequest<T>).result : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

/* ---------- kv ---------- */
export async function kvGet<T>(clave: string): Promise<T | undefined> {
  return tx<T>("kv", "readonly", (s) => s.get(clave) as IDBRequest<T>);
}
export async function kvSet<T>(clave: string, valor: T): Promise<void> {
  await tx("kv", "readwrite", (s) => {
    s.put(valor, clave);
  });
}
export async function kvDel(clave: string): Promise<void> {
  await tx("kv", "readwrite", (s) => {
    s.delete(clave);
  });
}

/* ---------- entidades genéricas (keyPath id) ---------- */
export async function todos<T>(store: string): Promise<T[]> {
  const r = await tx<T[]>("" + store, "readonly", (s) => s.getAll() as IDBRequest<T[]>);
  return r ?? [];
}
export async function porId<T>(store: string, id: string): Promise<T | undefined> {
  const r = await tx<T>(store, "readonly", (s) => s.get(id) as IDBRequest<T>);
  return r;
}
export async function guardar<T extends { id: string }>(store: string, obj: T): Promise<void> {
  await tx(store, "readwrite", (s) => {
    s.put(obj);
  });
}
export async function guardarMuchos<T extends { id: string }>(store: string, objs: T[]): Promise<void> {
  await tx(store, "readwrite", (s) => {
    for (const o of objs) s.put(o);
  });
}
export async function eliminar(store: string, id: string): Promise<void> {
  await tx(store, "readwrite", (s) => {
    s.delete(id);
  });
}
export async function vaciar(store: string): Promise<void> {
  await tx(store, "readwrite", (s) => {
    s.clear();
  });
}

export type Escritura = { store: string; id: string; valor?: unknown };

/** Confirmar siempre juntos el registro, su revisión y la operación pendiente. */
export async function lote(cambios: Escritura[]): Promise<void> {
  if (!cambios.length) return;
  const db = await abrirDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction([...new Set(cambios.map(c => c.store))], "readwrite");
    t.oncomplete = () => resolve();
    t.onabort = () => reject(t.error ?? new Error("Escritura cancelada"));
    try {
      for (const {store, id, valor} of cambios) {
        const s = t.objectStore(store);
        if (valor === undefined) s.delete(id);
        else if (s.keyPath === null) s.put(valor, id);
        else s.put(valor);
      }
    } catch (e) {
      t.abort();
      reject(e);
    }
  });
}

/* ---------- blobs de evidencias ---------- */
export async function guardarBlob(archivoId: string, blob: Blob): Promise<void> {
  await tx("blobs", "readwrite", (s) => {
    s.put(blob, archivoId);
  });
}
export async function obtenerBlob(archivoId: string): Promise<Blob | undefined> {
  return tx<Blob>("blobs", "readonly", (s) => s.get(archivoId) as IDBRequest<Blob>);
}
export async function eliminarBlob(archivoId: string): Promise<void> {
  await tx("blobs", "readwrite", (s) => {
    s.delete(archivoId);
  });
}

/* ---------- reinicio total (datos de demostración) ---------- */
export async function reiniciarTodo(): Promise<void> {
  const db = await abrirDB();
  const nombres = Array.from(db.objectStoreNames);
  await Promise.all(
    nombres.map(
      (n) =>
        tx(n, "readwrite", (s) => {
          s.clear();
        }).catch(() => undefined)
    )
  );
}
