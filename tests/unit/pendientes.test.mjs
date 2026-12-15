import test from "node:test";
import assert from "node:assert/strict";
import { contadoresMenu, pendientesDe } from "../../src/lib/pwa/domain/pendientes.ts";

const hoy = "2026-12-13";
const obra = { id: "obra-a", codigo: "EXP-A", estado: "EN_EJECUCION", jefeObraId: "jefe" };
const otra = { id: "obra-b", codigo: "EXP-B", estado: "EN_EJECUCION", jefeObraId: "otro" };
const jefe = { id: "jefe", rol: "jefe_obra" };
const supervisor = { id: "supervisor", rol: "supervisor_frente", frente: "civil", expedienteId: obra.id, cuadrillaId: "cuadrilla-civil" };
const reporte = (id, expedienteId, frente, estado, fecha = hoy) => ({ id, expedienteId, frente, estado, fecha, numero: 18 });
const nc = (id, expedienteId, estado, fechaCompromiso) => ({ id, expedienteId, estado, fechaCompromiso });

test("sin cuadrilla explícita el supervisor corrige solo devoluciones de su frente y obra", () => {
  const cuadrillas = [
    { id: "a", frente: "civil", expedienteId: obra.id },
    { id: "b", frente: "electromecanico", expedienteId: obra.id },
    { id: "c", frente: "civil", expedienteId: otra.id },
  ];
  const tareos = cuadrillas.map((c) => ({ id: "t-" + c.id, cuadrillaId: c.id, expedienteId: c.expedienteId, estado: "devuelto", fecha: hoy }));
  const pendientes = pendientesDe({
    usuario: { ...supervisor, cuadrillaId: undefined }, hoy, cuadrillas, expedientes: [obra, otra], tareos,
    reportes: [], ncs: [], ordenes: [], pedidos: [],
  });
  assert.deepEqual(pendientes.filter((p) => p.seccion === "tareo").map((p) => [p.accion, p.hash, p.cantidad]),
    [["Corregir", "#/tareo/obra-a/t-a", 1]]);
});

test("jefatura puede retomar un borrador, iniciar el otro frente y abrir solo las NC vencidas de su obra", () => {
  const pendientes = pendientesDe({ usuario: jefe, hoy, expedientes: [obra, otra],
    reportes: [reporte("civil", obra.id, "civil", "borrador"), reporte("ajeno", otra.id, "civil", "devuelto")],
    ncs: [nc("a", obra.id, "abierta", "2026-12-12"), nc("b", obra.id, "cerrada", "2026-12-12"),
      nc("c", otra.id, "abierta", "2026-12-12"), nc("d", obra.id, "abierta", hoy)], tareos: [], pedidos: [], ordenes: [],
  });
  assert.deepEqual(pendientes.map((p) => [p.accion, p.hash]), [
    ["Continuar", "#/reporte/civil"], ["Empezar", "#/reporte/nuevo/obra-a/electromecanico"], ["Actualizar", "#/nc/obra-a"],
  ]);
  assert.deepEqual(contadoresMenu(pendientes), { reportes: 2, nc: 1 });
});

test("supervisión solo ve su frente, sus tareos y los reportes que requieren una acción", () => {
  const base = { usuario: supervisor, hoy, expedientes: [obra, otra],
    reportes: [reporte("corregir", obra.id, "civil", "devuelto", "2026-12-12"), reporte("enviado", obra.id, "civil", "enviado"),
      reporte("ajeno", obra.id, "electromecanico", "devuelto")],
    tareos: [{ expedienteId: obra.id, cuadrillaId: "cuadrilla-civil", estado: "borrador", fecha: hoy },
      { expedienteId: obra.id, cuadrillaId: "ajena", estado: "borrador", fecha: hoy }],
    ncs: [nc("a", obra.id, "abierta", "2026-12-12")], pedidos: [], ordenes: [],
  };
  assert.deepEqual(pendientesDe(base).map((p) => [p.accion, p.hash, p.cantidad]), [
    ["Corregir", "#/reporte/corregir", 1], ["Registrar", "#/tareo/obra-a", 1],
  ]);
  assert.deepEqual(pendientesDe({ ...base, usuario: { ...supervisor, frente: undefined } }), []);
});

test("un reporte rectificado vigente conserva la consulta de hoy sin generar otro borrador", () => {
  const pendientes = pendientesDe({ usuario: supervisor, hoy, expedientes: [obra],
    reportes: [reporte("reemplazado", obra.id, "civil", "rectificado"), reporte("vigente", obra.id, "civil", "validado")],
    ncs: [], tareos: [], pedidos: [], ordenes: [],
  });
  assert.deepEqual(pendientes, []);
});
