import test from "node:test";
import assert from "node:assert/strict";
import { semilla } from "./semilla.mjs";

const p = await import("../../src/lib/pwa/domain/permisos.ts");
const { reportesVigentes } = await import("../../src/lib/pwa/domain/rectificacion.ts");

const usuarios = semilla("usuarios");
const u = (id) => usuarios.find((x) => x.id === id);
const exp = { id: "exp-001", jefeObraId: "u-020", jefesObraIds: ["u-020"], liderId: "u-lider1", estado: "EN_EJECUCION" };

const ve = (rol, ...rutas) => rutas.forEach((r) => assert.ok(p.rutaPermitida(rol, r), `${rol} debe ver ${r}`));
const noVe = (rol, ...rutas) => rutas.forEach((r) => assert.ok(!p.rutaPermitida(rol, r), `${rol} NO debe ver ${r}`));

test("el administrador gestiona el sistema, no opera obras", () => {
  ve("administrador", "panel", "usuarios", "config", "bitacora", "indicadores");
  noVe("administrador", "expedientes", "reportes", "reporte", "tareo", "equipos", "materiales", "ordenes", "nc", "hse", "costos", "validar");
});

test("solo el administrador ve usuarios y configuración", () => {
  for (const rol of ["lider_proyecto", "jefe_obra", "supervisor_frente", "gerencia", "cliente"]) noVe(rol, "usuarios", "config");
});

test("el Jefe de Obra no ve costos, actas, bitácora ni indicadores", () => {
  ve("jefe_obra", "expedientes", "reportes", "tareo", "curva-s", "materiales");
  noVe("jefe_obra", "costos", "actas", "bitacora", "indicadores", "validar", "cliente");
});

test("el cliente solo ve su portal y la curva S", () => {
  ve("cliente", "panel", "cliente", "curva-s", "acerca");
  noVe("cliente", "ordenes", "nc", "organigrama", "costos", "reportes", "expedientes", "materiales");
});

test("gerencia consulta, pero no escribe", () => {
  ve("gerencia", "expedientes", "reportes", "curva-s", "costos", "indicadores");
  noVe("gerencia", "tareo", "validar", "usuarios", "config");
  assert.ok(p.esSoloLectura("gerencia") && p.esSoloLectura("cliente"));
  assert.ok(!p.esSoloLectura("jefe_obra") && !p.esSoloLectura("lider_proyecto"));
});

test("el cliente no ve obras que aún no empiezan", () => {
  assert.ok(p.puedeVerExpediente(u("u-cli"), exp));
  for (const estado of ["BORRADOR", "LISTO_PARA_ASIGNAR"]) assert.ok(!p.puedeVerExpediente(u("u-cli"), { ...exp, estado }));
});

test("el portal requiere una obra compartida y conserva el acceso durante una paralización", () => {
  const cliente = { ...u("u-cli"), obrasCompartidasIds: ["exp-001"] };
  assert.ok(p.puedeVerExpediente(cliente, { ...exp, estado: "PARALIZADO" }));
  assert.ok(!p.puedeVerExpediente(cliente, { ...exp, id: "exp-otras" }));
  assert.ok(!p.puedeVerExpediente({ ...cliente, obrasCompartidasIds: [] }, exp));
});

test("un supervisor necesita frente explícito para consultar y registrar partes de obra", () => {
  const supervisor = { ...u("u-sup1"), expedienteId: exp.id, frente: undefined };
  assert.equal(p.puedeVerReporte(supervisor, { estado: "borrador", frente: "civil" }), false);
  assert.deepEqual(p.opcionesReporte(supervisor, [exp]), []);
});

test("el Jefe de Obra reporta los dos frentes; el supervisor, solo el suyo", () => {
  assert.deepEqual(p.opcionesReporte(u("u-020"), [exp]), [
    { expedienteId: "exp-001", frente: "civil" },
    { expedienteId: "exp-001", frente: "electromecanico" },
  ]);
  const sup = { ...u("u-sup2"), expedienteId: "exp-001" };
  assert.deepEqual(p.opcionesReporte(sup, [exp]), [{ expedienteId: "exp-001", frente: "electromecanico" }]);
  assert.deepEqual(p.opcionesReporte(u("u-021"), [exp]), []);
});

test("una rectificación abierta no cuenta, y el reporte rectificado tampoco", () => {
  const rs = [
    { id: "a", estado: "validado" }, { id: "a2", estado: "devuelto", rectificadoDe: "a" },
    { id: "b", estado: "rectificado" }, { id: "b2", estado: "validado", rectificadoDe: "b" },
    { id: "c", estado: "borrador" },
  ];
  assert.deepEqual(reportesVigentes(rs).map((r) => r.id), ["a", "b2", "c"]);
});

test("el cliente abre solo reportes validados; el supervisor, solo los de su frente", () => {
  assert.ok(p.rutaPermitida("cliente", "reporte"));
  assert.ok(p.puedeVerReporte(u("u-cli"), { estado: "validado", frente: "civil" }));
  for (const estado of ["borrador", "enviado", "devuelto", "rectificado"]) assert.ok(!p.puedeVerReporte(u("u-cli"), { estado, frente: "civil" }));
  assert.ok(p.puedeVerReporte(u("u-sup1"), { estado: "borrador", frente: "civil" }));
  assert.ok(!p.puedeVerReporte(u("u-sup1"), { estado: "validado", frente: "electromecanico" }));
});
