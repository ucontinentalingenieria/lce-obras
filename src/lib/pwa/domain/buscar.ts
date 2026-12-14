const plano = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Coinciden los elementos que contienen todas las palabras, sin importar tildes. */
export function buscar<T extends { titulo: string; detalle: string }>(texto: string, items: T[], maximo = 20): T[] {
  const palabras = plano(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return [];
  return items.filter((i) => {
    const t = plano(`${i.titulo} ${i.detalle}`);
    return palabras.every((p) => t.includes(p));
  }).slice(0, maximo);
}
