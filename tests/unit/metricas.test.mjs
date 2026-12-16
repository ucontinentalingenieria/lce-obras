import test from "node:test";
import assert from "node:assert/strict";

const repo = await import("../../src/lib/pwa/repository.ts");
const db = await import("./db-memoria.mjs");
const { calcularMetricas, getEventos, resumenSincronizacion } = await import("../../src/lib/pwa/telemetry.ts");

const usuario = { id: "u-lider1", rol: "lider_proyecto" };

test("cada operación sincronizada queda registrada, con o sin conflicto", async (t) => {
  await db.reiniciarTodo();
  await db.kvSet("sesion", {usuarioId:usuario.id, tokenDemo:"prueba", expiraEn:"2099-01-01"});
  const rpc = t.mock.method(globalThis, "fetch", async (_url, op) => {
    const p = JSON.parse(op.body);
    return Response.json(p.accion === "guardar" ? {revision:1} : {usuarios:[],cambios:[],eventos:[]});
  });
  await repo.guardarConOutbox("ordenes", { id: "o-1" }, usuario, "prueba");
  await repo.guardarConOutbox("ordenes", { id: "o-2", conflictoForzado: true }, usuario, "prueba");
  await repo.sincronizar(true, usuario);
  assert.deepEqual(rpc.mock.calls.map(c=>JSON.parse(c.arguments[1].body).accion),["guardar","leer","actividad"]);

  assert.deepEqual(resumenSincronizacion(await getEventos()), { total: 2, sinConflicto: 1 });
});

const reporte = (extra) => ({
  id: "r", expedienteId: "exp-001", fecha: "2026-11-26", frente: "civil", estado: "validado",
  avanceDia: 0.01, avances: [], evidencias: [], personal: [{ horas: 10 }], telemetria: {}, ...extra,
});
const cuadrillas = [
  { id: "c-civil-1", expedienteId: "exp-001", frente: "civil" },
  { id: "c-civil-9", expedienteId: "exp-009", frente: "civil" },
];
const tareo = (expedienteId, cuadrillaId, horas) => ({
  expedienteId, cuadrillaId, fecha: "2026-11-26",
  registros: [{ estado: "presente", horasNormales: horas, horasExtra: 0 }],
});

test("la exactitud de HH compara tareo y reporte del mismo expediente y frente", () => {
  const reportes = [
    reporte({ id: "b", expedienteId: "exp-009", personal: [{ horas: 20 }] }),
    reporte({ id: "a" }),
  ];
  // exp-001 cuadra exacto (10 = 10); exp-009 difiere un 20 % (25 vs 20)
  const tareos = [tareo("exp-001", "c-civil-1", 10), tareo("exp-009", "c-civil-9", 25)];
  assert.equal(calcularMetricas(reportes, tareos, null, null, cuadrillas).exactitudHHPct, 90);
});

test("un borrador de rectificación todavía no mide desvío enviado vs. validado", () => {
  const reportes = [
    reporte({ id: "orig", estado: "rectificado" }),
    reporte({ id: "copia", estado: "borrador", rectificadoDe: "orig" }),
    reporte({ id: "copia-2", estado: "devuelto", rectificadoDe: "orig" }),
  ];
  assert.equal(calcularMetricas(reportes, [], null, null, cuadrillas).desvioAvanceMedioPp, null);
});
