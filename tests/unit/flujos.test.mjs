import test from "node:test";
import assert from "node:assert/strict";
import { servirSemillaPorFetch } from "./semilla.mjs";

servirSemillaPorFetch();
const repo = await import("../../src/lib/pwa/repository.ts");
const db = await import("./db-memoria.mjs");

async function preparar() {
  await db.reiniciarTodo();
  await repo.sembrar(true);
  const u = (id) => db.porId("usuarios", id);
  const reportes = await db.todos("reportes");
  const de = (estado) => reportes.find((r) => r.expedienteId === "exp-001" && r.estado === estado);
  return {
    lider: await u("u-lider1"), otroLider: await u("u-lider2"), jefe: await u("u-020"),
    validado: de("validado"), enviado: de("enviado"),
  };
}
const estadoDe = async (id) => (await db.porId("reportes", id)).estado;
const enCola = async (store, id) => (await db.todos("outbox")).some((o) => o.entidad === store && o.entidadId === id);

test("rectificar deja el original vigente y manda una copia al Jefe de Obra", async () => {
  const { lider, jefe, validado } = await preparar();
  const copia = await repo.solicitarRectificacion(validado, "metrado mal medido", lider);

  assert.equal(await estadoDe(validado.id), "validado");
  assert.equal(copia.estado, "devuelto");
  assert.equal(copia.rectificadoDe, validado.id);
  assert.equal(copia.observaciones, "metrado mal medido");
  assert.equal(copia.firmaJefe, null);
  await repo.guardarReporte({ ...copia, estado: "enviado" }, jefe, "corregido");
  assert.equal(await estadoDe(copia.id), "enviado");
});

test("no se abren dos rectificaciones del mismo reporte", async () => {
  const { lider, validado } = await preparar();
  await repo.solicitarRectificacion(validado, "uno", lider);
  await assert.rejects(repo.solicitarRectificacion(validado, "dos", lider), /ya tiene una rectificación/);
});

test("al validar la corrección, el original queda rectificado", async () => {
  const { lider, jefe, validado } = await preparar();
  const copia = await repo.solicitarRectificacion(validado, "motivo", lider);
  const corregido = await repo.guardarReporte({ ...copia, estado: "enviado" }, jefe, "Corrección enviada");
  await repo.validarReporte(corregido, lider);

  assert.equal(await estadoDe(copia.id), "validado");
  assert.equal(await estadoDe(validado.id), "rectificado");
});

test("un líder no valida ni devuelve reportes de la obra de otro líder", async () => {
  const { otroLider, enviado, validado } = await preparar();
  await assert.rejects(repo.validarReporte(enviado, otroLider), /Sin permiso/);
  await assert.rejects(repo.devolverReporte(enviado, "x", otroLider), /Sin permiso/);
  await assert.rejects(repo.solicitarRectificacion(validado, "x", otroLider), /Sin permiso/);
  assert.equal(await estadoDe(enviado.id), "enviado");
});

test("validar queda en la cola de sincronización y en la bitácora como validación", async () => {
  const { lider, enviado } = await preparar();
  await repo.validarReporte(enviado, lider);

  assert.ok(await enCola("reportes", enviado.id));
  assert.ok((await db.todos("bitacora")).some((b) => b.entidadId === enviado.id && b.accion === "validar"));
  assert.equal((await db.porId("reportes", enviado.id)).validadoPorId, lider.id);
});

test("devolver, validar un tareo y emitir línea base también se sincronizan", async () => {
  const { lider, jefe, enviado } = await preparar();
  await repo.devolverReporte(enviado, "falta foto", lider);
  assert.equal(await estadoDe(enviado.id), "devuelto");
  assert.ok(await enCola("reportes", enviado.id));

  const tareo = (await db.todos("tareos")).find((t) => t.expedienteId === "exp-001" && t.estado === "devuelto");
  const reenviado = await repo.guardarTareo({ ...tareo, estado: "enviado" }, jefe, "Corregido");
  await repo.validarTareo(reenviado, lider);
  await assert.rejects(repo.validarTareo(reenviado, lider), /ya fue revisado/);
  await assert.rejects(repo.guardarBorradorTareo(tareo, jefe), /ya se envió/);
  assert.ok(await enCola("tareos", tareo.id));

  const lb = await repo.getLineaBaseVigente("exp-001");
  await repo.guardarLineaBase({ ...lb, id: "lb-exp-001-2", version: 2 }, lider, "v2");
  assert.ok(await enCola("lineasBase", "lb-exp-001-2"));
});

test("solo se rectifica un reporte validado; el enviado se devuelve", async () => {
  const { lider, enviado } = await preparar();
  await assert.rejects(repo.solicitarRectificacion(enviado, "x", lider), /Solo se rectifica un reporte validado/);
});

test("la decisión del Líder exige un motivo al devolver y rechaza decisiones obsoletas", async () => {
  const { lider, enviado } = await preparar();
  await assert.rejects(repo.devolverReporte(enviado, "   ", lider), /motivo/);
  await repo.validarReporte(enviado, lider);
  await assert.rejects(repo.devolverReporte(enviado, "Llegó tarde", lider), /ya fue revisado/);
  assert.equal(await estadoDe(enviado.id), "validado");
});

test("solo el líder de la obra puede reasignarla y el jefe retirado pierde el acceso", async () => {
  const { lider, otroLider, jefe } = await preparar();
  const { puedeVerExpediente } = await import("../../src/lib/pwa/domain/permisos.ts");
  const obra = await db.porId("expedientes", "exp-001");
  const supervisor = (await db.todos("usuarios")).find((u) => u.rol === "supervisor_frente" && u.expedienteId === obra.id);
  assert.equal(puedeVerExpediente(jefe, obra), true);
  await assert.rejects(repo.asignarEquipo(obra, [], [supervisor.id], "Relevo", otroLider), /Sin permiso/);
  const nueva = await repo.asignarEquipo(obra, [], [supervisor.id], "Relevo", lider);
  assert.equal(puedeVerExpediente(jefe, nueva), false);
  assert.equal(puedeVerExpediente(supervisor, nueva), true);
});

test("el historial y las alertas muestran una sola hora peruana aunque se guarde en UTC", async () => {
  const { fmtFechaHora } = await import("../../src/lib/pwa/format.ts");
  assert.equal(fmtFechaHora("2026-12-15T03:43:00Z"), "14/12/2026 22:43");
  assert.equal(fmtFechaHora("2026-12-14T22:43:00-05:00"), "14/12/2026 22:43");
  assert.equal(fmtFechaHora("2026-12-14"), "14/12/2026");
});
