type ValorGrafico = number | null | undefined;

export function dominioGrafico(valores: readonly ValorGrafico[]): [number, number] {
  let minimo = 0;
  let maximo = 0;
  for (const valor of valores) {
    if (typeof valor !== "number" || !Number.isFinite(valor)) continue;
    minimo = Math.min(minimo, valor);
    maximo = Math.max(maximo, valor);
  }
  return minimo === maximo ? [0, 1] : [minimo, maximo];
}

export function segmentosGrafico(valores: readonly ValorGrafico[]) {
  const segmentos: { indice: number; valor: number }[][] = [];
  let tramo: { indice: number; valor: number }[] = [];
  valores.forEach((valor, indice) => {
    if (typeof valor !== "number" || !Number.isFinite(valor)) {
      if (tramo.length) segmentos.push(tramo);
      tramo = [];
      return;
    }
    tramo.push({ indice, valor });
  });
  if (tramo.length) segmentos.push(tramo);
  return segmentos;
}
