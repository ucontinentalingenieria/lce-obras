import test from "node:test";
import assert from "node:assert/strict";
import { semilla } from "./semilla.mjs";

const { revisarMetrado } = await import("../../src/lib/pwa/domain/lineaBase.ts");
const lb = semilla("lineasBase").find((l) => l.id === "lb-exp-001-1");
const partida = lb.partidas.find((p) => p.codigo === "1.4"); // 8 und × USD 622.75
const suma = (xs) => xs.reduce((a, b) => a + b, 0);

test("subir el metrado de 8 a 9 sube el costo en un precio unitario", () => {
  const r = revisarMetrado(lb, partida.id, 9);
  const nueva = r.partidas.find((p) => p.id === partida.id);
  assert.equal(nueva.metrado, 9);
  assert.equal(nueva.precioRef, 5604.77); // 4982.02 + 622.75
  assert.equal(r.costoDirecto, 39725.2); // 39102.45 + 622.75
});

test("las demás partidas conservan su costo", () => {
  const r = revisarMetrado(lb, partida.id, 9);
  for (const p of r.partidas) {
    if (p.id !== partida.id) assert.equal(p.precioRef, lb.partidas.find((x) => x.id === p.id).precioRef);
  }
});

test("los pesos se recalculan y siguen sumando 1", () => {
  const r = revisarMetrado(lb, partida.id, 9);
  assert.ok(Math.abs(suma(r.grupos.map((g) => g.peso)) - 1) < 0.001);
  for (const g of r.grupos) {
    assert.ok(Math.abs(suma(r.partidas.filter((p) => p.grupoId === g.id).map((p) => p.peso)) - 1) < 0.002);
  }
  const antes = lb.grupos.find((g) => g.id === partida.grupoId).peso;
  assert.ok(r.grupos.find((g) => g.id === partida.grupoId).peso > antes);
});

test("la solicitud resuelta conserva el metrado que había al pedirla", async () => {
  const { metradoAnteriorDe } = await import("../../src/lib/pwa/domain/lineaBase.ts");
  // pendiente: el vigente; aprobada: el guardado al aprobar, aunque la línea base ya cambió
  assert.equal(metradoAnteriorDe({}, 8), 8);
  assert.equal(metradoAnteriorDe({ metradoAnterior: 8 }, 9), 8);
});
