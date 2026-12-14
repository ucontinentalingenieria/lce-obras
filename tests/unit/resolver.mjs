/* Resuelve imports sin extensión y sustituye IndexedDB por una base en memoria. */
export async function resolve(spec, ctx, next) {
  if (spec === "./db") return { url: new URL("./db-memoria.mjs", import.meta.url).href, shortCircuit: true };
  if (spec.startsWith(".") && !/\.[cm]?[jt]s$/.test(spec)) {
    try { return await next(spec + ".ts", ctx); } catch {}
  }
  return next(spec, ctx);
}
