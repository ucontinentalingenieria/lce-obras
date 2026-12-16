import { randomUUID } from "node:crypto";

const urlDemo = "https://vftcftmudhtqdayulzng.supabase.co";
const clavePublicable = "sb_publishable_VS4tjlQDruYqFDORyPL0pQ_2UgyTZ82";
const url = process.env.LCE_SUPABASE_URL || urlDemo;
const apikey = process.env.LCE_SUPABASE_PUBLISHABLE_KEY || (url === urlDemo ? clavePublicable : "");
const limite = 1_500_000;
const acciones = new Set(["ingresar","salir","alta","editar","restablecer","clave","leer","guardar",
  "reservar","archivo","actividad","resolver"]);
const privado = { "Cache-Control": "private, no-store" };

function respuesta(datos: unknown, status = 200) {
  return Response.json(datos, {status, headers:privado});
}

function consultar(ruta: string, cuerpo: unknown, jwt?: string, method="POST") {
  const headers: Record<string,string> = {apikey, "Content-Type":"application/json"};
  if (jwt) headers.Authorization = "Bearer " + jwt;
  return fetch(url + ruta, {method, headers, cache:"no-store", redirect:"error",
    signal:AbortSignal.timeout(12000), body:JSON.stringify(cuerpo)});
}

type Credencial = { access_token:string; refresh_token:string; expires_at:number; persistir?:boolean };

// Cada pestaña conserva un identificador aleatorio. Los tokens reales quedan
// en cookies HttpOnly limitadas a esta ruta, incluso en un equipo compartido.
function cookies(r: Response, id: string, claves?: Credencial) {
  const atributos = "; Path=/api/demo; HttpOnly; SameSite=Strict" +
    (process.env.NODE_ENV === "production" ? "; Secure" : "") +
    (!claves ? "; Max-Age=0" : claves.persistir ? "; Max-Age=2592000" : "");
  for (const [k,v] of [["a", claves?.access_token],["r",claves?.refresh_token],["e",claves?.expires_at],["p",claves?.persistir ? 1 : 0]]) {
    r.headers.append("Set-Cookie", "lce-"+id+"-"+k+"="+(v??"")+atributos);
  }
  return r;
}

async function campo(req: Request,p: Record<string,unknown>): Promise<Response> {
  const login=p.accion==="ingresar";
  const id=login ? randomUUID() : String(p.token);
  if (!/^[a-f0-9-]{36}$/.test(id)) return respuesta({error:"sesion"});
  const leer=(k:string)=>req.headers.get("cookie")?.split(/;\s*/).find(s=>s.startsWith("lce-"+id+"-"+k+"="))?.split("=")[1];
  let acceso=leer("a");
  const renovar=leer("r");
  let claves: Credencial | undefined;
  if (p.accion==="salir") {
    if (acceso) await consultar("/auth/v1/logout?scope=local",{},acceso).catch(()=>undefined);
    return cookies(respuesta({ok:true}),id);
  }
  if (!login && (!acceso || !renovar)) return respuesta({error:"sesion"});
  if (login || Number(leer("e")??0)*1000 < Date.now()+45000) {
    const r=await consultar("/auth/v1/token?grant_type="+(login?"password":"refresh_token"),login ?
      {email:p.usuario,password:p.clave} : {refresh_token:renovar});
    if (!r.ok) return respuesta({error:r.status>=500||r.status===429?"servicio":login?"credenciales":"sesion"});
    const datos=await r.json();
    claves={access_token:datos.access_token,refresh_token:datos.refresh_token,expires_at:datos.expires_at,
      persistir:login ? Boolean(p.persistente) : leer("p")==="1"};
    acceso=claves.access_token;
  }
  if (p.accion==="clave") {
    const cambio=await consultar("/auth/v1/user",{password:p.clave},acceso,"PUT");
    if(!cambio.ok)return respuesta({error:"clave"});
  }
  const rpc = login || p.accion==="clave" ? {accion:"perfil"} : {...p,token:undefined,clave:undefined};
  const res=await consultar("/rest/v1/rpc/lce_campo_api",{p:rpc},acceso);
  if(!res.ok)return respuesta({error:res.status===401?"sesion":"servicio"},res.status===401?200:502);
  const salida=await res.json();
  if(salida.error==="sinPerfil" && !login) return cookies(respuesta({error:"sesion"}),id);
  if(login && salida.error) {
    await consultar("/auth/v1/logout?scope=local",{},acceso).catch(()=>undefined);
    return respuesta(salida);
  }
  const result=respuesta(login?{...salida,token:id}:salida);
  return claves ? cookies(result,id,claves) : result;
}

export async function POST(req: Request) {
  if (req.headers.get("sec-fetch-site")==="cross-site" || req.headers.get("content-type")?.split(";")[0]!=="application/json")
    return respuesta({error:"datos"},400);
  if (Number(req.headers.get("content-length"))>limite) return respuesta({error:"datos"},413);
  const texto=await req.text();
  if (Buffer.byteLength(texto)>limite) return respuesta({error:"datos"},413);
  let p;
  try { p=JSON.parse(texto); } catch { return respuesta({error:"datos"},400); }
  if (!acciones.has(p?.accion)) return respuesta({error:"accion"},400);
  if (!apikey.startsWith("sb_publishable_")) return respuesta({error:"configuracion"},503);
  try {
    if (p.entorno==="real") return await campo(req,p);
    const res=await consultar("/rest/v1/rpc/lce_demo_api",{p});
    return res.ok ? respuesta(await res.json()) : respuesta({error:"servicio"},502);
  } catch {
    return respuesta({error:"servicio"},503);
  }
}

// El cliente recibe únicamente la ruta devuelta por la RPC. Las políticas del
// depósito vuelven a comprobar el permiso antes de atender la petición.
async function archivo(req: Request, subir:boolean) {
  const q=new URL(req.url).searchParams;
  const ruta=q.get("ruta")??"";
  if (!/^[a-f0-9-]{36}\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(ruta)
    || req.headers.get("sec-fetch-site")==="cross-site")return respuesta({error:"datos"},400);
  const headers:Record<string,string>={apikey};
  const sesion=req.headers.get("x-lce-sesion");
  if(!sesion || !/^[a-zA-Z0-9_-]{32,128}$/.test(sesion))return respuesta({error:"sesion"},401);
  if(!subir)headers["x-lce-archivo"]=ruta;
  if(q.get("entorno")==="real"){
    const id=sesion;
    const jwt=req.headers.get("cookie")?.split(/;\s*/).find(s=>s.startsWith("lce-"+id+"-a="))?.split("=")[1];
    if(!jwt)return respuesta({error:"sesion"},401);
    headers.Authorization="Bearer "+jwt;
  }else if(!subir)headers["x-lce-sesion"]=sesion;
  let cuerpo:ArrayBuffer|undefined;
  if (subir) {
    if(Number(req.headers.get("content-length"))>5242880)return respuesta({error:"archivo"},413);
    cuerpo=await req.arrayBuffer();
    if(cuerpo.byteLength>5242880 || !cuerpo.byteLength)return respuesta({error:"archivo"},413);
    const b=Buffer.from(cuerpo);
    const mime=b[0]===255&&b[1]===216&&b[2]===255?"image/jpeg":
      b.subarray(0,8).toString("hex")==="89504e470d0a1a0a"?"image/png":
      b.subarray(0,4).toString()==="RIFF"&&b.subarray(8,12).toString()==="WEBP"?"image/webp":null;
    if(!mime||mime!==req.headers.get("content-type"))return respuesta({error:"archivo"},400);
    headers["Content-Type"]=mime;
    headers["x-upsert"]="false";
  }
  try{
    const r=await fetch(url+"/storage/v1/object/"+(subir?"":"authenticated/")+"lce-evidencias/"+ruta,{
      method:subir?"POST":"GET",headers,body:cuerpo,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(30000)});
    if(!r.ok)return respuesta({error:"archivo"},r.status);
    if(subir)return respuesta({ok:true});
    return new Response(r.body,{headers:{...privado,"Content-Type":r.headers.get("content-type")??"application/octet-stream","X-Content-Type-Options":"nosniff"}});
  }catch{return respuesta({error:"servicio"},503);}
}
export const GET=(req:Request)=>archivo(req,false);
export const PUT=(req:Request)=>archivo(req,true);
