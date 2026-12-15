/* Misma interfaz que src/lib/pwa/db.ts, sin navegador. */
const stores = new Map();
const kv = new Map();
const store = (n) => stores.get(n) ?? stores.set(n, new Map()).get(n);
const copia = (o) => (o === undefined ? undefined : structuredClone(o));

export const todos = async (n) => [...store(n).values()].map(copia);
export const porId = async (n, id) => copia(store(n).get(id));
export const guardar = async (n, o) => void store(n).set(o.id, copia(o));
export const guardarMuchos = async (n, os) => os.forEach((o) => store(n).set(o.id, copia(o)));
export const eliminar = async (n, id) => void store(n).delete(id);
export const vaciar = async (n) => void store(n).clear();
export const kvGet = async (k) => copia(kv.get(k));
export const kvSet = async (k, v) => void kv.set(k, copia(v));
export const kvDel = async (k) => void kv.delete(k);
export const guardarBlob = async () => {};
export const obtenerBlob = async () => undefined;
export const eliminarBlob = async () => {};
export const reiniciarTodo = async () => { stores.clear(); kv.clear(); };
export async function lote(cambios) {
  for (const {store:n,id,valor} of cambios) {
    const destino = n === "kv" ? kv : store(n);
    if (valor === undefined) destino.delete(id);
    else destino.set(id,copia(valor));
  }
}
