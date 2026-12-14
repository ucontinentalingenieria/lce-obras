/** Mantiene el orden de escritura local cuando se guarda y se envía en sucesión. */
export function crearColaDeGuardado() {
  let ultima = Promise.resolve();

  return {
    encolar<T>(operacion: () => Promise<T>): Promise<T> {
      const resultado = ultima.then(operacion);
      ultima = resultado.then(() => undefined, () => undefined);
      return resultado;
    },
  };
}
