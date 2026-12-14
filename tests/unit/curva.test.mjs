import test from "node:test";
import assert from "node:assert/strict";
import { semilla } from "./semilla.mjs";

const { construirCurvaS, lecturaCurvaAlCorte, resumenCurva } = await import("../../src/lib/pwa/domain/curvaS.ts");
const lb = semilla("lineasBase").find((l) => l.id === "lb-exp-001-1");
const reportes = semilla("reportes").filter((r) => r.expedienteId === "exp-001");
const curva = construirCurvaS(lb, reportes);

test("«programado hoy» es el del día consultado, no el del final de la obra", () => {
  assert.equal((resumenCurva(curva, "2026-12-13").programadoHoy * 100).toFixed(1), "76.1");
});

test("el desvío se expresa en puntos porcentuales", () => {
  assert.equal(resumenCurva(curva, "2026-12-13").desvioPp, -40.15);
});

test("antes del inicio no hay nada programado y después del fin, todo", () => {
  assert.equal(resumenCurva(curva, "2026-11-01").programadoHoy, 0);
  assert.equal(resumenCurva(curva, "2027-03-01").programadoHoy, 1);
});

test("la comparación al corte usa el mismo plan para el desvío, IDC y valor planificado", () => {
  const corte = lecturaCurvaAlCorte(curva, "2026-12-13", lb.costoDirecto);
  assert.equal(corte.fechaUltimoReal, "2026-12-10");
  assert.equal(corte.real, 0.3);
  assert.equal(corte.plan, 0.7612);
  assert.equal(corte.desvioPp, -46.12);
  assert.equal(corte.idc, 0.39);
  assert.equal(corte.valorPlanificado, Math.round(corte.plan * lb.costoDirecto * 100) / 100);
});

test("una partida al 100 % completa su propio alcance y carece de plan e IDC parciales", () => {
  const partida = lb.partidas[0];
  const fecha = lb.programado[0].fecha;
  const registro = { ...reportes[0], fecha, avances: [{ partidaId: partida.id, metradoDia: partida.metrado }] };
  const filtrada = construirCurvaS(lb, [registro], { partidasIds: [partida.id] });
  const corte = lecturaCurvaAlCorte(filtrada, fecha, lb.costoDirecto);
  assert.equal(filtrada.realAcumUltimoValidado, 1);
  assert.equal(corte.real, 1);
  assert.equal(corte.plan, null);
  assert.equal(corte.desvioPp, null);
  assert.equal(corte.idc, null);
  assert.equal(corte.valorGanado, null);
});

test("la revisión reasocia los metrados por código y la fecha real prevalece sobre el número de reporte", () => {
  const partida = lb.partidas[0];
  const ultimaFecha = lb.programado.at(-1).fecha;
  const fecha = new Date(Date.parse(`${ultimaFecha}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const partidaRevisada = { ...partida, id: "partida-revisada", metrado: partida.metrado * 2 };
  const revisada = { ...lb, partidas: [partidaRevisada, ...lb.partidas.slice(1)] };
  const registro = { ...reportes[0], numero: 1, fecha, avances: [{ partidaId: partida.id, metradoDia: partida.metrado }] };
  const filtrada = construirCurvaS(revisada, [registro], { versiones: [lb], partidasIds: [partidaRevisada.id] });
  assert.equal(filtrada.fechaUltimoValidado, fecha);
  assert.equal(filtrada.realAcumUltimoValidado, 0.5);
  assert.equal(filtrada.puntos.at(-1).reportes[0].id, registro.id);
});

test("la vista preliminar usa solo registros admitidos hasta el corte y no duplica una rectificación abierta", () => {
  const valido = reportes[0];
  const copia = { ...valido, id: "rectificacion-enviada", rectificadoDe: valido.id, estado: "enviado" };
  const futuro = { ...reportes[2], id: "reporte-futuro", estado: "enviado" };
  const opciones = { fechaCorte: valido.fecha };
  const oficial = construirCurvaS(lb, [valido, copia, futuro], opciones);
  const preliminar = construirCurvaS(lb, [valido, copia, futuro], { ...opciones, incluirPendientes: true });
  assert.equal(preliminar.realAcumUltimoValidado, oficial.realAcumUltimoValidado);
  assert.deepEqual(preliminar.puntos.flatMap((p) => p.reportes.map((r) => r.id)), [valido.id]);
});

test("la proyección respeta la ventana configurada y omite la vista preliminar", () => {
  const uno = construirCurvaS(lb, reportes, { diasProyeccion: 1 });
  const cinco = construirCurvaS(lb, reportes, { diasProyeccion: 5 });
  const preliminar = construirCurvaS(lb, reportes, { incluirPendientes: true });
  assert.notEqual(uno.proyeccionFecha, cinco.proyeccionFecha);
  assert.equal(preliminar.proyeccionFecha, null);
});
