import * as idb from "./db";
import { solicitar } from "./nube";
import { uuid } from "./format";
import type { ConfigApp } from "./types";

type Categoria="telemetria"|"bitacora"|"evaluacion"|"parametros";
type Evento={id:string;orden:number;autor:string;categoria:Categoria;datos:{id:string}};
type Cambio={categoria:Categoria;datos:Record<string,unknown>&{id:string};modificado:string};

export function pendiente<T extends {id:string}>(categoria:Categoria,autor:string,datos:T):idb.Escritura {
  const id=uuid();
  return {store:"actividad",id,valor:{id,autor,categoria,datos,orden:Date.now()}};
}

export async function pendientesActividad(autor:string){
  return (await idb.todos<Evento>("actividad")).filter(e=>e.autor===autor).sort((a,b)=>a.orden-b.orden);
}

export async function cambiosConfig(autor:string, c:Partial<ConfigApp>, actual:ConfigApp,admin:boolean){
  const {susRespuestas,likertRespuestas,...comun}=actual;
  const lote:idb.Escritura[]=[{store:"kv",id:"config",valor:comun}];
  if ("susRespuestas" in c || "likertRespuestas" in c) {
    lote.push({store:"kv",id:"evaluacion:"+autor,valor:{susRespuestas,likertRespuestas}},
      pendiente("evaluacion",autor,{id:"evaluacion",susRespuestas,likertRespuestas}));
  }
  if(admin && "jornadaNormalHoras" in c){
    const {jornadaNormalHoras,horaLimiteEnvio,umbralParalizacionHoras,umbralAtrasoPp,regimenTurnos,diasProyeccion,motivosParalizacion}=actual;
    lote.push(pendiente("parametros",autor,{id:"general",jornadaNormalHoras,horaLimiteEnvio,umbralParalizacionHoras,umbralAtrasoPp,regimenTurnos,diasProyeccion,motivosParalizacion}));
  }
  await idb.lote(lote);
}

export async function sincronizarActividad(autor:string,token:string){
  const clave="actividad:ultimo:"+autor;
  let despues=await idb.kvGet<string>(clave);
  let procesados=0;
  let configuracion=false;
  let mas=true;
  while(mas){
    const ops=(await pendientesActividad(autor)).slice(0,50);
    const {eventos,parametros}=await solicitar<{eventos:Cambio[];parametros?:Partial<ConfigApp>}>("actividad",{
      token, despues, eventos:ops.map(o=>({categoria:o.categoria,datos:o.datos})),
    });
    if(!Array.isArray(eventos))throw new Error("No se pudo verificar la actividad.");
    const lote:idb.Escritura[]=ops.map(o=>({store:"actividad",id:o.id}));
    const cfg=await idb.kvGet<Partial<ConfigApp>>("config")??{};
    const anterior=JSON.stringify(cfg);
    const nuevos=(await pendientesActividad(autor)).filter(o=>!ops.some(e=>e.id===o.id));
    if(parametros && !nuevos.some(o=>o.categoria==="parametros")){
      for(const k of ["jornadaNormalHoras","horaLimiteEnvio","umbralParalizacionHoras","umbralAtrasoPp","regimenTurnos","diasProyeccion","motivosParalizacion"] as const)
        if(parametros[k]!==undefined)Object.assign(cfg,{[k]:parametros[k]});
    }
    for(const {categoria,datos,modificado} of eventos){
      if(categoria==="bitacora"||categoria==="telemetria")lote.push({store:categoria,id:datos.id,valor:datos});
      if(categoria==="evaluacion" && !nuevos.some(o=>o.categoria==="evaluacion")){
        lote.push({store:"kv",id:"evaluacion:"+autor,valor:{susRespuestas:datos.susRespuestas,likertRespuestas:datos.likertRespuestas}});
        configuracion=true;
      }
      despues=modificado;
    }
    if(anterior!==JSON.stringify(cfg)){
      lote.push({store:"kv",id:"config",valor:cfg});
      configuracion=true;
    }
    if(despues)lote.push({store:"kv",id:clave,valor:despues});
    await idb.lote(lote);
    procesados+=eventos.length+ops.length;
    mas=eventos.length===100||ops.length===50;
  }
  return {procesados,configuracion};
}
