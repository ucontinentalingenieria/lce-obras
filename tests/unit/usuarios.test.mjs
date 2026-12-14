import test from "node:test";
import assert from "node:assert/strict";
import { servirSemillaPorFetch } from "./semilla.mjs";

servirSemillaPorFetch();
const repo = await import("../../src/lib/pwa/repository.ts");
const db = await import("./db-memoria.mjs");

test("los cambios hechos a un usuario sobreviven a una recarga", async () => {
  await repo.sembrar();
  const jefe = await db.porId("usuarios", "u-020");
  await db.guardar("usuarios", { ...jefe, rol: "gerencia", activo: false });
  const sup = await db.porId("usuarios", "u-sup1");
  await db.guardar("usuarios", { ...sup, expedienteId: "exp-003" });

  await repo.sembrar(); // recargar la página

  assert.equal((await db.porId("usuarios", "u-020")).rol, "gerencia");
  assert.equal((await db.porId("usuarios", "u-020")).activo, false);
  assert.equal((await db.porId("usuarios", "u-sup1")).expedienteId, "exp-003");
});

test("un usuario de la semilla que falte se vuelve a crear", async () => {
  await db.eliminar("usuarios", "u-cli");
  await repo.sembrar();
  assert.equal((await db.porId("usuarios", "u-cli")).usuario, "cliente");
});
