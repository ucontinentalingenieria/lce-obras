import test from "node:test";
import assert from "node:assert/strict";
import * as db from "./db-memoria.mjs";
import * as repo from "../../src/lib/pwa/repository.ts";
import { prepararCuadrillasDemo, estadoCuadrillas } from "../../src/lib/pwa/cuadrillasDemo.ts";

const lider = { id: "l1", usuario: "lider1", hash: "demo", activo: true, rol: "lider_proyecto" };
const obra = { id: "nueva", codigo: "EXP-2", liderId: lider.id, estado: "ASIGNADO" };
const estado = async () => estadoCuadrillas(obra.id, await repo.getPartidas(obra.id), await repo.getCuadrillas(), await repo.getPersonal());

test.beforeEach(async () => {
  await db.reiniciarTodo();
  await db.guardar("usuarios", lider);
  await db.guardar("expedientes", obra);
  await db.guardar("lineasBase", {
    id: "lb", expedienteId: obra.id, vigente: true, version: 1,
    grupos: [{ id: "c", frente: "civil" }, { id: "e", frente: "electromecanico" }],
    partidas: [{ id: "p1", grupoId: "c" }, { id: "p2", grupoId: "c" }, { id: "p3", grupoId: "e" }],
  });
});

test("prepara una cuadrilla por frente sin duplicar ni modificar otra obra", async () => {
  const otra = { id: "otra", expedienteId: "anterior", frente: "civil" };
  const persona = { id: "p", cuadrilla: otra.id, activo: true };
  await db.guardar("cuadrillas", otra);
  await db.guardar("personal", persona);
  assert.ok((await estado()).every((f) => f.pendiente));
  assert.equal(await prepararCuadrillasDemo(obra.id, lider), 2);
  assert.deepEqual((await estado()).map((f) => f.activos), [2, 2]);
  assert.equal(await prepararCuadrillasDemo(obra.id, lider), 0);
  assert.equal((await repo.getCuadrillas()).length, 3);
  assert.equal((await repo.getPersonal()).length, 5);
  assert.equal((await db.todos("outbox")).length, 6);
  assert.deepEqual(await db.porId("cuadrillas", otra.id), otra);
  assert.deepEqual(await db.porId("personal", persona.id), persona);
});

test("conserva el frente operativo y completa una cuadrilla sin integrantes activos", async () => {
  for (const frente of ["civil", "electromecanico"]) {
    await db.guardar("cuadrillas", { id: frente, expedienteId: obra.id, frente });
    await db.guardar("personal", { id: frente, cuadrilla: frente, activo: frente === "civil" });
  }
  assert.equal(await prepararCuadrillasDemo(obra.id, lider), 1);
  assert.deepEqual((await estado()).map((f) => f.activos), [1, 2]);
  assert.equal((await repo.getCuadrillas()).length, 2);
  const ultimo = (await repo.getPersonal()).at(-1);
  await db.eliminar("personal", ultimo.id);
  assert.equal(await prepararCuadrillasDemo(obra.id, lider), 1);
  assert.deepEqual((await estado()).map((f) => f.activos), [1, 2]);
});

test("rechaza otro perfil, otro líder y expedientes cerrados", async () => {
  await assert.rejects(prepararCuadrillasDemo(obra.id, { ...lider, rol: "jefe_obra" }), /Líder/);
  await db.guardar("expedientes", { ...obra, liderId: "l2" });
  await assert.rejects(prepararCuadrillasDemo(obra.id, lider), /Líder/);
  await db.guardar("expedientes", { ...obra, estado: "CERRADO" });
  await assert.rejects(prepararCuadrillasDemo(obra.id, lider), /Líder/);
  assert.deepEqual(await repo.getCuadrillas(), []);
  assert.deepEqual(await repo.getPersonal(), []);
});
