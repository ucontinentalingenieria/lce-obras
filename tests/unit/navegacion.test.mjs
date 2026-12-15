import test from "node:test";
import assert from "node:assert/strict";
import { destinoDeMenu, idObraEnRuta } from "../../src/lib/pwa/domain/navegacion.ts";

test("la obra elegida en el panel o portal se mantiene al navegar al análisis y regresar", () => {
  const obra = { id: "exp-003", estado: "EN_EJECUCION" };
  for (const seccion of ["panel", "cliente", "control", "curva-s", "informe", "costos", "tareo", "materiales"]) {
    const ruta = destinoDeMenu("#/" + seccion, obra);
    assert.equal(ruta, "#/" + seccion + "/exp-003");
    assert.equal(idObraEnRuta(ruta.slice(2).split("/")), obra.id);
  }
});

test("las vistas globales y los identificadores de reporte no cambian el expediente", () => {
  const obra = { id: "exp-003", estado: "EN_EJECUCION" };
  for (const ruta of ["#/validar", "#/usuarios", "#/expedientes", "#/reportes", "#/alertas"]) {
    assert.equal(destinoDeMenu(ruta, obra), ruta);
  }
  assert.equal(idObraEnRuta(["reporte", "rd-3"]), undefined);
  assert.equal(idObraEnRuta(["reporte", "nuevo", obra.id, "civil"]), obra.id);
  assert.equal(idObraEnRuta(["expediente", obra.id, "asignacion"]), obra.id);
  assert.equal(destinoDeMenu("#/informe", null), "#/informe");
  assert.equal(destinoDeMenu("#/curva-s", { ...obra, estado: "BORRADOR" }), "#/curva-s");
});
