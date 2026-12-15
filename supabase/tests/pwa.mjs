// Dos equipos independientes, API Next, código de la PWA y PostgreSQL en memoria.
import {createRequire, registerHooks} from "node:module";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {entorno} from "./demo.mjs";

const require = createRequire(import.meta.url);
require("fake-indexeddb/auto");
registerHooks({
  resolve(spec,ctx,next) {
    return next(spec.startsWith(".") && !/\.[a-z]+$/.test(spec) ? spec+".ts" : spec,ctx);
  }
});
const {db,rpc}=await entorno();
const repo=await import("../../src/lib/pwa/repository.ts");
const auth=await import("../../src/lib/pwa/auth.ts");
const idb=await import("../../src/lib/pwa/db.ts");
const ruta=await import("../../src/app/api/demo/route.ts");
let caida=false, perderAcuse=false;
const solicitudes=[];
globalThis.fetch=async (url,init)=>{
  if(caida) throw new Error("Sin red");
  if(url.startsWith("/data/")) return new Response(readFileSync(new URL("../../public"+url,import.meta.url)));
  if(url==="/api/demo") return ruta.POST(new Request("https://prueba.invalid/api/demo",init));
  assert.ok(url.endsWith("/rest/v1/rpc/lce_demo_api"));
  const {p}=JSON.parse(init.body);
  solicitudes.push(p.accion);
  const r=await rpc(p);
  if(perderAcuse && p.accion==="guardar") {
    perderAcuse=false;
    throw new Error("Respuesta perdida");
  }
  return Response.json(r);
};
async function ingresar(nombre,clave="demo123") {
  const r=await auth.iniciarSesion(nombre,clave,await repo.getUsuarios(),true);
  assert.ok(r.ok,r.error);
  return r.usuario;
}
async function otroEquipo() {
  await idb.reiniciarTodo();
  await repo.sembrar();
}
try {
  await otroEquipo();
  const admin=await ingresar("admin");
  await repo.sincronizar(true,admin);
  await auth.administrarCuenta(admin,{id:"u-estudiante",usuario:"estudiante",nombre:"Prueba",rol:"lider_proyecto",activo:true},"alta");
  await otroEquipo();
  const alumno=await ingresar("estudiante");
  assert.equal(alumno.rol,"lider_proyecto");
  assert.equal(alumno.hash,undefined);
  const obra={...(await repo.getExpedientes())[0],id:"exp-prueba",codigo:"EXP-101",liderId:alumno.id,nombre:"Prueba local",jefesObraIds:[],jefeObraId:null};
  await repo.guardarExpediente(obra,alumno,"Prueba");
  const lb={...(await repo.getLineasBase())[0],id:"lb-prueba",expedienteId:obra.id};
  await repo.guardarLineaBase(lb,alumno,"Plan");
  const fallido=await auth.iniciarSesion("estudiante","otra",await repo.getUsuarios(),true);
  assert.equal(fallido.ok,false);
  caida=true;
  await assert.rejects(repo.sincronizar(true,alumno),{codigo:"servicio"});
  assert.equal((await repo.getOutbox()).length,2);
  assert.equal(await repo.getUltimaSync(),null);
  caida=false;
  perderAcuse=true;
  await assert.rejects(repo.sincronizar(true,alumno,undefined,true),{codigo:"servicio"});
  assert.equal((await repo.getOutbox()).length,2);
  await repo.sincronizar(true,alumno,undefined,true);
  assert.equal((await repo.getOutbox()).length,0);
  assert.ok(await repo.getUltimaSync());
  const leer=async (u,token)=>(await rpc({accion:"leer",token})).cambios;
  const token=await auth.tokenPara(alumno.id);
  assert.equal((await leer(alumno,token)).length,2);
  await otroEquipo();
  const segundo=await ingresar("estudiante");
  await repo.sincronizar(true,segundo,undefined,true);
  assert.equal((await repo.getExpediente(obra.id)).nombre,obra.nombre);
  assert.equal((await repo.getLineaBaseVigente(obra.id)).id,lb.id);
  const local=await repo.getExpediente(obra.id);
  await repo.guardarExpediente({...local,nombre:"Equipo B"},segundo,"Cambio B");
  const cliente=await ingresar("cliente");
  await repo.sincronizar(true,cliente,undefined,true);
  assert.equal((await repo.getOutbox()).length,1,"No enviar en nombre de otro perfil");
  const revision=(await leer(alumno,token)).find(x=>x.id===obra.id).revision;
  const cambio=await rpc({token,accion:"guardar",entidad:"expedientes",id:obra.id,base:revision,operacion:"op-3",datos:{...obra,nombre:"Equipo A"}});
  assert.ok(cambio.revision>revision);
  const reingreso=await ingresar("estudiante");
  assert.equal((await repo.sincronizar(true,reingreso,undefined,true)).conflictos,1);
  assert.equal((await repo.getExpediente(obra.id)).nombre,"Equipo B");
  const caso=(await repo.getConflictos())[0];
  assert.equal(caso.servidor.nombre,"Equipo A");
  await repo.resolverEnNube(caso,true,reingreso.id);
  await repo.sincronizar(true,reingreso,undefined,true);
  assert.equal((await leer(alumno,token)).find(x=>x.id===obra.id).datos.nombre,"Equipo B");
  const cambio1=await repo.guardarExpediente({...local,nombre:"Uno"},reingreso,"1");
  await repo.guardarExpediente({...cambio1,nombre:"Dos"},reingreso,"2");
  await repo.sincronizar(true,reingreso,undefined,true);
  await repo.sincronizar(true,reingreso,undefined,true);
  assert.equal((await leer(alumno,token)).find(x=>x.id===obra.id).datos.nombre,"Dos");
  assert.equal((await repo.getOutbox()).length,0);
  caida=true;
  const offline=await ingresar("jefe1");
  assert.equal(offline.rol,"jefe_obra");
  caida=false;
  await repo.sincronizar(true,offline);
  assert.equal((await auth.getSesionVigente()).id,offline.id);
  console.log("OK · PWA → Next → SQL, alta y acceso en otro equipo, caída, reintento, cambios enlazados, conflicto, recuperación y modo sin red ·",solicitudes.length,"operaciones");
} finally { await db.close(); }
