import assert from "node:assert/strict";
import test from "node:test";
import { alcanceTareo, crearCsv } from "../../src/components/app/datosOficina.ts";

const cuadrillas = [
  { id: "civ-a", frente: "civil", expedienteId: "a" },
  { id: "em-a", frente: "electromecanico", expedienteId: "a" },
  { id: "civ-b", frente: "civil", expedienteId: "b" },
];
const tareos = [
  { id: "a1", cuadrillaId: "civ-a", expedienteId: "a" },
  { id: "a2", cuadrillaId: "em-a", expedienteId: "a" },
  { id: "b1", cuadrillaId: "civ-b", expedienteId: "b" },
  { id: "desajuste", cuadrillaId: "civ-a", expedienteId: "b" },
];

test("el tareo del Supervisor limita cuadrillas y registros a su obra y frente", () => {
  const alcance = alcanceTareo({ rol: "supervisor_frente", expedienteId: "a", frente: "civil" }, [{ id: "a" }, { id: "b" }], cuadrillas, tareos);
  assert.deepEqual(alcance.cuadrillas.map((c) => c.id), ["civ-a"]);
  assert.deepEqual(alcance.tareos.map((t) => t.id), ["a1"]);
  assert.deepEqual(alcanceTareo({ rol: "supervisor_frente", expedienteId: "a" }, [{ id: "a" }], cuadrillas, tareos).tareos, []);
});

test("el tareo del Líder incorpora ambas cuadrillas de su obra sin mezclar otras OC", () => {
  const alcance = alcanceTareo({ rol: "lider_proyecto" }, [{ id: "a" }], cuadrillas, tareos);
  assert.deepEqual(alcance.tareos.map((t) => t.id), ["a1", "a2"]);
});

test("la exportación de oficina conserva comas, comillas y montos negativos como números", () => {
  assert.equal(crearCsv([["Obra", "Monto"], ['Zona "A", civil', -40.5], ["+Texto", null]]), '"Obra","Monto"\r\n"Zona ""A"", civil",-40.5\r\n"\'+Texto",""');
});
