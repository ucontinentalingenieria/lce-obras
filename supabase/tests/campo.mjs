// Solo memoria. Ningún correo, registro o sesión sale de la prueba.
import {createRequire, registerHooks} from "node:module";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {entorno} from "./demo.mjs";

createRequire(import.meta.url)("fake-indexeddb/auto");
registerHooks({resolve(spec,ctx,next) {
  return next(spec.startsWith(".") && !/\.[a-z]+$/.test(spec) ? spec+".ts" : spec,ctx);
}});
const {db}=await entorno(true);
const memoria=()=>{
  const entradas=new Map();
  return {getItem:k=>entradas.get(k)??null, setItem:(k,v)=>entradas.set(k,v), removeItem:k=>entradas.delete(k)};
};
Object.assign(globalThis,{window:{location:{search:"?entorno=real"}},sessionStorage:memoria(),localStorage:memoria()});
const repo=await import("../../src/lib/pwa/repository.ts");
const auth=await import("../../src/lib/pwa/auth.ts");
const ruta=await import("../../src/app/api/demo/route.ts");
const claves=new Map();
const cookie=new Map();
const correo=i=>"cuenta"+i+"@example.invalid";
const id=i=>"a0000000-0000-4000-8000-00000000000"+i;
let sinRed=false;
globalThis.fetch=async(url,init)=>{
  if(sinRed)throw Error("Sin conexión");
  const entrada=JSON.parse(init.body);
  if(url==="/api/demo"){
    assert.equal(entrada.entorno,"real");
    const headers=new Headers(init.headers);
    headers.set("cookie",Array.from(cookie,par=>par.join("=")).join("; "));
    const r=await ruta.POST(new Request("https://prueba.invalid/api/demo",{...init,headers}));
    for(const c of r.headers.getSetCookie()){
      assert.match(c,/HttpOnly; SameSite=Strict/);
      const [k,v]=c.split(";")[0].split("=");
      if(v)cookie.set(k,v);else cookie.delete(k);
    }
    const respuesta=await r.clone().json();
    assert.equal(respuesta.access_token,undefined);
    assert.equal(respuesta.refresh_token,undefined);
    return r;
  }
  if(url.includes("/auth/v1/token?grant_type=password")){
    const usuario=claves.get(entrada.email);
    if(!usuario||entrada.password!=="prueba-local")return Response.json({},{status:400});
    return Response.json({access_token:usuario,refresh_token:"prueba",expires_at:Math.floor(Date.now()/1000)+3600});
  }
  if(url.includes("/auth/v1/logout"))return new Response(null,{status:204});
  assert.ok(url.endsWith("/rest/v1/rpc/lce_campo_api"));
  const usuario=init.headers.Authorization.split(" ")[1];
  assert.ok([...claves.values()].includes(usuario));
  await db.exec("reset role;set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[usuario]);
  const r=await db.query("select public.lce_campo_api($1::jsonb) r",[JSON.stringify(entrada.p)]);
  return Response.json(r.rows[0].r);
};
try{
  await db.exec("reset role");
  for(let i=1;i<=3;i++){
    await db.query("insert into auth.users values($1,$2,now())",[id(i),correo(i)]);
    claves.set(correo(i),id(i));
  }
  await db.query("select lce_privado.activar_administrador($1,'Administrador de prueba')",[correo(1)]);
  await repo.sembrar();
  assert.equal((await repo.getExpedientes()).length,0);
  assert.equal((await repo.getUsuarios()).length,0);
  const login=i=>auth.iniciarSesion(correo(i),"prueba-local",[],false);
  assert.equal((await auth.iniciarSesion("admin","demo123",[],false)).ok,false);
  assert.equal((await login(3)).ok,false);
  const admin=(await login(1)).usuario;
  assert.equal(admin.rol,"administrador");
  const alta=await auth.administrarCuenta(admin,{id:"cliente-local",usuario:correo(2),nombre:"Líder de prueba",rol:"lider_proyecto",activo:true},"alta");
  assert.equal(alta.id,id(2));
  await auth.cerrarSesion();
  assert.equal((await repo.getUsuarios()).length,0);
  const lider=(await login(2)).usuario;
  assert.equal((await auth.getSesionVigente()).id,lider.id);
  const obra={...JSON.parse(readFileSync("public/data/expedientes.json","utf8"))[0],id:"exp-campo",codigo:"EXP-CAMPO",liderId:lider.id,
    jefeObraId:null,jefesObraIds:[],supervisoresIds:[],asignaciones:[],estado:"LISTO_PARA_ASIGNAR"};
  await repo.guardarExpediente(obra,lider,"Prueba sin conexión");
  sinRed=true;
  await assert.rejects(repo.sincronizar(true,lider),{codigo:"servicio"});
  assert.equal((await repo.getOutbox()).length,1);
  sinRed=false;
  const sincronizacion=await repo.sincronizar(true,lider,undefined,true);
  assert.equal(sincronizacion.sincronizados,1);
  assert.equal((await repo.getOutbox()).length,0);
  await auth.cerrarSesion();
  assert.equal((await auth.getSesionVigente()),null);
  assert.equal((await repo.getExpedientes()).length,0);
  await db.exec("reset role");
  const conteo=(await db.query("select (select count(*)::int from public.expedientes) as campo,(select count(*)::int from lce_demo.expedientes) as demo")).rows[0];
  assert.deepEqual(conteo,{campo:1,demo:3});
  console.log("OK · acceso real aislado, sesión en cookie, alta, cola sin red, persistencia y cierre. Auth simulado en memoria.");
}finally{await db.close()}
