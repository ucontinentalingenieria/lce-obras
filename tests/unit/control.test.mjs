import test from "node:test";
import assert from "node:assert/strict";
import { semilla, partidasDe } from "./semilla.mjs";

const c = await import("../../src/lib/pwa/domain/control.ts");
const lb = semilla("lineasBase").find((l) => l.id === "lb-exp-001-1");
const reportes = semilla("reportes").filter((r) => r.expedienteId === "exp-001");

const rep = (numero, extra = {}) => ({
  id: `r${numero}-${extra.frente ?? "civil"}`, numero, fecha: `2026-01-${String(numero).padStart(2, "0")}`,
  estado: "validado", frente: "civil", paralizaciones: [], avances: [], personal: [],
  clima: { condicion: "despejado" }, ...extra,
});
const miniLb = (partidas) => ({ partidas });
const partida = (extra) => ({ id: "p1", codigo: "1.1", descripcion: "X", grupoId: "g", metrado: 10, ...extra });

test("gantt: atrasada si el avance queda por debajo de lo esperado al día de corte", () => {
  const [f] = c.ventanasPartidas(miniLb([partida({ diaInicio: 1, diaFin: 10 })]), [
    rep(2, { avances: [{ partidaId: "p1", metradoDia: 1 }] }),
    rep(5, { avances: [{ partidaId: "p1", metradoDia: 1 }] }),
  ], 5);
  assert.deepEqual(f.real, { ini: 2, fin: 5 });
  assert.equal(f.avance, 0.2);
  assert.equal(f.esperado, 0.5);
  assert.equal(f.estado, "atrasada");
});

test("gantt: terminada, aún no inicia y sin fechas programadas", () => {
  const filas = c.ventanasPartidas(
    miniLb([partida({ diaInicio: 1, diaFin: 3 }), partida({ id: "p2", diaInicio: 8, diaFin: 9 }), partida({ id: "p3" })]),
    [rep(1, { avances: [{ partidaId: "p1", metradoDia: 10 }] })],
    5
  );
  assert.deepEqual(filas.map((f) => f.estado), ["terminada", "pendiente", "sin_programa"]);
});

test("gantt: los reportes sin validar no cuentan como avance", () => {
  const [f] = c.ventanasPartidas(miniLb([partida({ diaInicio: 1, diaFin: 10 })]), [
    rep(2, { estado: "enviado", avances: [{ partidaId: "p1", metradoDia: 4 }] }),
  ], 5);
  assert.equal(f.avance, 0);
  assert.equal(f.real, null);
});

test("calendario: el estado del día es el del reporte que más falta, y suma horas paradas", () => {
  const dias = c.calendarioObra(
    [{ dia: 1, fecha: "2026-01-01" }, { dia: 2, fecha: "2026-01-02" }, { dia: 3, fecha: "2026-01-03" }],
    [
      rep(1),
      rep(1, { frente: "electromecanico", estado: "enviado", clima: { condicion: "lluvia" }, paralizaciones: [{ motivo: "lluvia", horas: 2 }] }),
      rep(2),
    ]
  );
  assert.deepEqual(dias.map((d) => d.estado), ["enviado", "validado", "sin_reporte"]);
  assert.equal(dias[0].horasParadas, 2);
  assert.equal(dias[0].clima, "lluvia");
});

test("pareto: ordena las causas por horas y acumula el porcentaje", () => {
  const p = c.paretoParalizaciones([
    rep(1, { paralizaciones: [{ motivo: "lluvia", horas: 1 }] }),
    rep(2, { paralizaciones: [{ motivo: "tormenta_electrica", horas: 3 }] }),
    rep(3, { estado: "borrador", paralizaciones: [{ motivo: "otros", horas: 9 }] }),
  ]);
  assert.deepEqual(p.map((x) => [x.motivo, x.horas, x.acumulado]), [["tormenta_electrica", 3, 0.75], ["lluvia", 1, 1]]);
});

test("curva de costos: coincide con la pantalla de costos y no dibuja días sin validar", () => {
  const partidas = partidasDe(lb);
  const serie = c.serieCostos(partidas, reportes, semilla("tareo"), semilla("recursos"), lb.programado);
  const presupuesto = partidas.reduce((s, p) => s + p.precioRef, 0);
  assert.equal(serie.length, lb.programado.length);
  assert.equal(Math.round(serie.at(-1).planificado), Math.round(presupuesto));
  const conDato = serie.filter((d) => d.real !== null);
  assert.ok(conDato.length > 0 && conDato.length < serie.length);
  for (let i = 1; i < conDato.length; i++) assert.ok(conDato[i].real >= conDato[i - 1].real - 0.01);
});

test("la línea base de demostración trae fechas programadas por partida dentro del plazo", () => {
  for (const p of lb.partidas) assert.ok(p.diaInicio >= 1 && p.diaFin >= p.diaInicio && p.diaFin <= lb.programado.length, p.codigo);
});

test("gantt: con avance antes de su fecha va en plazo, no «pendiente»", () => {
  const [f] = c.ventanasPartidas(miniLb([partida({ diaInicio: 8, diaFin: 9 })]), [
    rep(2, { avances: [{ partidaId: "p1", metradoDia: 2 }] }),
  ], 5);
  assert.equal(f.estado, "en_plazo");
});
