import test from "node:test";
import assert from "node:assert/strict";
import { resumirSemana, semanasDeObra } from "../../src/lib/pwa/domain/informeSemanal.ts";
import { semilla } from "./semilla.mjs";

const linea = semilla("lineasBase").find(({ id }) => id === "lb-exp-001-1");
const reportes = semilla("reportes").filter((r) => r.expedienteId === linea.expedienteId);
const tareos = semilla("tareo");

test("el informe usa bloques de siete días desde el inicio e incluye el trabajo fuera de plazo", () => {
  assert.deepEqual(semanasDeObra([{ fecha: "2026-12-01" }, { fecha: "2026-12-07" }], [{ fecha: "2026-12-10" }]), [
    { numero: 1, inicio: "2026-12-01", fin: "2026-12-07" },
    { numero: 2, inicio: "2026-12-08", fin: "2026-12-10" },
  ]);
});

test("el informe coincide con el avance validado de la semana y excluye cifras económicas", () => {
  const semana = semanasDeObra(linea.programado)[1];
  const informe = resumirSemana(linea, [linea], reportes, tareos, semana, semana.fin);
  assert.equal(informe.avance, .277);
  assert.equal(informe.programado, linea.programado[13].programadoAcum);
  assert.equal(informe.diasConReporte, 7);
  assert.ok(informe.partidas.length > 0);
  assert.ok(!JSON.stringify(informe).match(/precio|costo|USD/i));
});

test("el corte actual excluye datos futuros, rectificaciones y tareos sin validar", () => {
  const semana = semanasDeObra(linea.programado)[1];
  const fecha = semana.inicio;
  const futuro = semana.fin;
  const reporte = (id, estado, cuando = fecha) => ({ ...reportes[0], id, estado, fecha: cuando, numero: 500 });
  const tareo = (estado, cuando = fecha) => ({ expedienteId: linea.expedienteId, fecha: cuando, estado, registros: [{ estado: "presente", horasNormales: 7, horasExtra: 1 }] });
  const informe = resumirSemana(linea, [linea], [reporte("b", "rectificado"), reporte("a", "validado"), reporte("c", "validado", futuro)], [tareo("borrador"), tareo("validado"), tareo("validado", futuro)], semana, fecha);
  assert.equal(informe.filas.length, 1);
  assert.deepEqual(informe.filas[0].reportes, ["a"]);
  assert.equal(informe.reportes, 1);
  assert.equal(informe.programado, linea.programado[7].programadoAcum);
  assert.equal(informe.horas, 8);
});
