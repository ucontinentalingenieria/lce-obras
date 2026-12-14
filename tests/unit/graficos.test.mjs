import test from "node:test";
import assert from "node:assert/strict";
import { dominioGrafico, segmentosGrafico } from "../../src/lib/pwa/graficos.ts";

test("el dominio conserva una escala común con valores positivos y negativos", () => {
  assert.deepEqual(dominioGrafico([-20, 80]), [-20, 80]);
  assert.deepEqual(dominioGrafico([32, 80]), [0, 80]);
  assert.deepEqual(dominioGrafico([-20, -6]), [-20, 0]);
  assert.deepEqual(dominioGrafico([0, null, NaN]), [0, 1]);
});

test("la línea distingue un dato de cero de un día sin registro", () => {
  assert.deepEqual(segmentosGrafico([0, null, 4, 0, null, 6]), [
    [{ indice: 0, valor: 0 }],
    [{ indice: 2, valor: 4 }, { indice: 3, valor: 0 }],
    [{ indice: 5, valor: 6 }],
  ]);
});
