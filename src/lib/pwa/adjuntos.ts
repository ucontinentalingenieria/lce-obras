import * as idb from "./db";
import { esCampo } from "./entorno";
import { ErrorNube, solicitar } from "./nube";
import type { ReporteDiario } from "./types";
import { getSesionVigente, tokenPara } from "./auth";

type Archivo = {archivo:string; reporte:string; obra:string; frenteInfo:{frente:string}};
type Referencia = {ruta:string; sha:string; mime:string; existe:boolean};

function referencias(r: ReporteDiario): Archivo[] {
  const ids = [...(r.evidencias??[]).map(e=>e.archivoId), r.firmaJefe?.imagenId, r.conformidadCliente?.firmaId];
  return [...new Set(ids)].filter((id):id is string=>Boolean(id && (esCampo() || !/^blob-\d+$/.test(id)))).map(archivo=>({
    archivo, reporte:r.id, obra:r.expedienteId, frenteInfo:{frente:r.frente},
  }));
}

async function huella(blob: Blob) {
  const digest=await crypto.subtle.digest("SHA-256",await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}

function url(r:Referencia){
  return "/api/demo?entorno="+(esCampo()?"real":"demo")+"&ruta="+encodeURIComponent(r.ruta);
}

export function indiceArchivos(r: ReporteDiario): idb.Escritura[] {
  return referencias(r).map(valor=>({store:"kv",id:"archivo:"+valor.archivo,valor}));
}

async function bajar(ref: Archivo,token:string){
  const r=await solicitar<Referencia>("archivo",{...ref,token});
  if(!r.existe)throw new ErrorNube("archivo");
  const respuesta=await fetch(url(r),{headers:{"x-lce-sesion":token},cache:"no-store",signal:AbortSignal.timeout(30000)});
  if(!respuesta.ok)throw new ErrorNube("archivo");
  const blob=await respuesta.blob();
  if(await huella(blob)!==r.sha)throw new ErrorNube("archivo");
  await idb.guardarBlob(ref.archivo,blob);
  return blob;
}

export async function obtenerArchivo(id:string):Promise<Blob|undefined>{
  const blob=await idb.obtenerBlob(id);
  if(blob)return blob;
  const ref=await idb.kvGet<Archivo>("archivo:"+id);
  if(!ref || (typeof navigator!=="undefined"&&navigator.onLine===false))return;
  const u=await getSesionVigente();
  if(!u)return;
  try{return await bajar(ref,await tokenPara(u.id));}catch{return;}
}

export async function enviarArchivos(r:ReporteDiario,token:string){
  for(const ref of referencias(r)){
    let blob=await idb.obtenerBlob(ref.archivo);
    if(!blob){
      const anterior=await idb.kvGet<Archivo>("archivo:"+ref.archivo);
      if(anterior && anterior.reporte!==ref.reporte)blob=await bajar(anterior,token);
      else {
        const presente=await solicitar<Referencia>("archivo",{...ref,token});
        if(presente.existe)continue;
        throw new ErrorNube("archivo");
      }
    }
    if(!blob.size||blob.size>5242880)throw new ErrorNube("archivo");
    const sha=await huella(blob);
    const reserva=await solicitar<Referencia>("reservar",{...ref,token,sha,bytes:blob.size,mime:blob.type});
    if(reserva.sha!==sha)throw new ErrorNube("archivo");
    if(!reserva.existe){
      try{
        const envio=await fetch(url(reserva),{method:"PUT",body:blob,headers:{"Content-Type":blob.type,"x-lce-sesion":token},signal:AbortSignal.timeout(30000)});
        if(!envio.ok)throw new ErrorNube("archivo");
      }catch(e){throw e instanceof ErrorNube?e:new ErrorNube("servicio");}
    }
    await idb.kvSet("archivo:"+ref.archivo,ref);
  }
}
