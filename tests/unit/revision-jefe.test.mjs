import assert from "node:assert/strict";
import test from "node:test";
import { servirSemillaPorFetch } from "./semilla.mjs";

servirSemillaPorFetch();
const repo = await import("../../src/lib/pwa/repository.ts");
const db = await import("./db-memoria.mjs");

test("el supervisor entrega al jefe de su obra y el líder recibe solo el reporte que este firma", async () => {
  await db.reiniciarTodo();
  await repo.sembrar(true);
  const [supervisor, jefe, otroJefe, lider] = await Promise.all(
    ["u-sup1", "u-020", "u-021", "u-lider1"].map((id) => db.porId("usuarios", id)),
  );
  const borrador = (await repo.getReportes()).find((r) => r.expedienteId === "exp-001" && r.frente === "civil" && r.estado === "borrador");
  assert.ok(borrador);
  const firma = { por: jefe.id, rol: jefe.rol, porNombre: jefe.nombre, en: "2026-12-14T14:00:00.000Z", hash: "abc", imagenId: "firma-demo" };

  await assert.rejects(repo.guardarReporte({ ...borrador, estado: "enviado" }, supervisor, "envío directo"), /entregar al Jefe/);
  const enRevision = await repo.entregarReporteAlJefe(borrador, supervisor);
  assert.equal(enRevision.estado, "borrador");
  assert.equal(enRevision.revisionJefe.por, supervisor.id);
  await assert.rejects(repo.guardarBorrador(borrador, supervisor), /revisión/);
  await assert.rejects(repo.devolverReporteAlSupervisor(enRevision, "Falta evidencia", otroJefe), /Sin permiso/);
  await assert.rejects(repo.validarReporte(enRevision, lider), /pendiente de revisión/);

  const corregir = await repo.devolverReporteAlSupervisor(enRevision, "  Falta evidencia  ", jefe);
  assert.equal(corregir.revisionJefe, null);
  assert.equal(corregir.notaJefe, "Falta evidencia");
  const reenviado = await repo.entregarReporteAlJefe(corregir, supervisor);
  assert.equal(reenviado.notaJefe, undefined);
  await assert.rejects(repo.guardarReporte({ ...reenviado, estado: "enviado" }, jefe, "envío sin firma"), /firma del Jefe/);
  const firmado = await repo.guardarReporte({ ...reenviado, estado: "enviado", firmaJefe: firma }, jefe, "Firmado y enviado");
  assert.equal(firmado.estado, "enviado");
  assert.equal(firmado.revisionJefe, null);
  await repo.validarReporte(firmado, lider);
  assert.equal((await repo.getReporte(firmado.id)).estado, "validado");
});
