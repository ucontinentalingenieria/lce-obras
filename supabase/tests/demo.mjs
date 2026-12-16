import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const {PGlite} = require("@electric-sql/pglite");
const {pgcrypto} = require("@electric-sql/pglite/contrib/pgcrypto");
export async function entorno(integral=false) {
  const db = await PGlite.create({extensions:{pgcrypto}});
  if (integral) await (await import("./motor.mjs")).instalar(db);
  else {
  await db.exec("create role anon; create role authenticated; create schema extensions;");
  await db.exec(readFileSync(new URL("../migrations/20261215000200_demo_compartida.sql", import.meta.url),"utf8"));
  }
  await db.exec("set role anon");
  const rpc = async p => (await db.query("select public.lce_demo_api($1::jsonb) as r",[JSON.stringify(p)])).rows[0].r;
  const login = async (usuario,clave="demo123") => rpc({accion:"ingresar",usuario,clave});
  return {db,rpc,login};
}

export async function pruebas() {
  const {db,rpc,login} = await entorno();
  try {
    for(const tabla of ["sesiones","cuentas","registros","operaciones"]) {
      await assert.rejects(db.exec("select * from lce_demo."+tabla), {code:"42501"});
    }
    assert.equal((await rpc({accion:"leer"})).error,"sesion");
    assert.equal((await login("admin","erronea")).error,"credenciales");
    const admin = await login("admin"), lider=await login("lider1"), cliente=await login("cliente"), jefe=await login("jefe1");
    const alta = {accion:"alta", datos:{id:"u-abc",nombre:"Cuenta de prueba",usuario:"prueba",activo:true,rol:"jefe_obra"}};
    assert.equal((await rpc({...alta,token:lider.token})).error,"permiso");
    assert.equal((await rpc({...alta,token:admin.token})).usuario.usuario,"prueba");
    assert.equal((await rpc({...alta,token:admin.token})).error,"duplicado");
    const nueva=await login("prueba");
    assert.equal(nueva.usuario.rol,"jefe_obra");
    assert.equal((await rpc({accion:"clave",clave:"test2026",token:admin.token})).error,"protegida");
    assert.equal((await rpc({accion:"clave",clave:"test2026",token:nueva.token})).usuario.claveProvisional,false);
    assert.equal((await login("prueba")).error,"credenciales");
    const cambio=await login("prueba","test2026");
    assert.equal((await rpc({accion:"editar",token:admin.token,datos:{...cambio.usuario,activo:false}})).usuario.activo,false);
    assert.equal((await rpc({accion:"leer",token:cambio.token})).error,"sesion");
    assert.equal((await login("prueba","test2026")).error,"credenciales");
    const datos={id:"exp-prueba",nombre:"Prueba",codigo:"EXP-A",estado:"EN_EJECUCION",liderId:lider.usuario.id,asignaciones:[],jefesObraIds:[],adjudicacion:{}};
    const pet={accion:"guardar",entidad:"expedientes",id:datos.id,datos,base:0,operacion:"op1"};
    assert.equal((await rpc({...pet,token:cliente.token})).error,"permiso");
    assert.equal((await rpc({...pet,token:jefe.token})).error,"permiso");
    assert.equal((await rpc({...pet,token:lider.token})).revision,1);
    assert.equal((await rpc({...pet,token:lider.token})).revision,1);
    assert.equal((await rpc({...pet,operacion:"op2",token:lider.token})).error,"conflicto");
    const lectura = async sesion=>rpc({accion:"leer",token:sesion.token});
    assert.equal((await lectura(jefe)).cambios.length,0);
    const leido=await lectura(lider);
    assert.equal(leido.cambios[0].datos.nombre,"Prueba");
    assert.ok(leido.usuarios.every(u=>!u.verificador&&!u.hash&&!u.token));
    assert.equal((await rpc({...pet,base:1,datos:{...datos,jefesObraIds:[jefe.usuario.id]},operacion:"op3",token:lider.token})).revision,2);
    assert.equal((await lectura(jefe)).cambios[0].revision,2);
    assert.equal((await lectura(cliente)).cambios.length,0);
    const equipo={accion:"guardar",entidad:"equiposParte",id:"pt",datos:{id:"pt",expedienteId:datos.id},base:0,operacion:"op4",token:jefe.token};
    assert.equal((await rpc(equipo)).revision,3);
    assert.equal((await rpc({...equipo,base:3,operacion:"op5",datos:null})).revision,4);
    assert.equal((await lectura(lider)).cambios.at(-1).datos,null);
    await rpc({accion:"salir",token:jefe.token});
    assert.equal((await lectura(jefe)).error,"sesion");
    console.log("OK · Accesos, administración, permisos, asignación, conflicto, recibo, baja y cierre de sesión");
  } finally { await db.close(); }
}
