import test from "node:test";
import assert from "node:assert/strict";
import { semilla, partidasDe } from "./semilla.mjs";

const { costoPorPartida } = await import("../../src/lib/pwa/domain/costos.ts");
const lb = semilla("lineasBase").find((l) => l.id === "lb-exp-001-1");
const partidas = partidasDe(lb);
const [civilA, civilB] = partidas.filter((p) => p.frente === "civil");
const electro = partidas.find((p) => p.frente === "electromecanico");
const suma = (cs, k) => Math.round(cs.reduce((s, c) => s + c[k], 0));
const de = (cs, p) => cs.find((c) => c.partidaId === p.id);

const reporte = (extra) => ({
  expedienteId: "exp-001", fecha: "2026-11-26", frente: "civil", estado: "validado",
  avances: [{ partidaId: civilA.id, metradoDia: 1 }],
  personal: [{ personalId: "t-001", horas: 10 }, { personalId: "t-002", horas: 8 }],
  recursos: { materiales: [], equipos: [] }, ...extra,
});
const tareo = (registro) => ({
  expedienteId: "exp-001", fecha: "2026-11-26",
  registros: [{ estado: "reasignado", horasNormales: 8, horasExtra: 2, ...registro }],
});

test("las horas validadas del reporte se cargan a las partidas con avance", () => {
  const cs = costoPorPartida(partidas, [reporte()], [], []);
  assert.equal(de(cs, civilA).hh, 18);
  assert.equal(de(cs, civilA).costoHH, 81); // 18 HH × USD 4.50
});

test("un reporte sin validar no genera costo de mano de obra", () => {
  assert.equal(suma(costoPorPartida(partidas, [reporte({ estado: "enviado" })], [], []), "hh"), 0);
});

test("la partida anotada en el tareo manda, sin contar dos veces las horas", () => {
  const cs = costoPorPartida(partidas, [reporte()], [tareo({ personalId: "t-001", partidaId: electro.id })], []);
  assert.equal(de(cs, electro).hh, 10);
  assert.equal(de(cs, civilA).hh, 8);
  assert.equal(suma(cs, "hh"), 18);
});

test("un día sin avance conserva sus horas, repartidas en las partidas del frente", () => {
  const cs = costoPorPartida(partidas, [reporte({ avances: [] })], [], []);
  assert.equal(suma(cs, "hh"), 18);
  assert.equal(de(cs, electro).hh, 0);
});

test("el desvío compara el costo real con el valor ganado, no con todo el presupuesto", () => {
  const cs = costoPorPartida(partidas, [reporte()], [], []);
  const c = de(cs, civilA);
  const ganado = Math.round((civilA.precioRef / civilA.metradoTotal) * 100) / 100; // 1 unidad ejecutada
  assert.equal(c.ganado, ganado);
  assert.equal(c.desvio, Math.round((c.costoReal - ganado) * 100) / 100);
  assert.equal(de(cs, civilB).ganado, 0);
  assert.equal(de(cs, civilB).desvio, 0);
});

test("con los datos de demostración ya no sale mano de obra en cero", () => {
  const reportes = semilla("reportes").filter((r) => r.expedienteId === "exp-001");
  const horas = reportes.filter((r) => r.estado === "validado")
    .flatMap((r) => r.personal).reduce((s, p) => s + p.horas, 0);
  const cs = costoPorPartida(partidas, reportes, semilla("tareo"), semilla("recursos"));
  assert.equal(suma(cs, "hh"), Math.round(horas));
});

test("el desvío total es real contra valor ganado; sin avance no hay porcentaje", async () => {
  const { totalesCosto } = await import("../../src/lib/pwa/domain/costos.ts");
  assert.deepEqual(
    totalesCosto([{ costoReal: 150, ganado: 100, presupuestado: 1000 }, { costoReal: 10, ganado: 0, presupuestado: 500 }]),
    { presupuestado: 1500, real: 160, ganado: 100, desvio: 60, desvioPct: 60 }
  );
  assert.equal(totalesCosto([{ costoReal: 5, ganado: 0, presupuestado: 10 }]).desvioPct, null);
});
