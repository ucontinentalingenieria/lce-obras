/*
 * Puente exclusivo a la RPC de la demostración. No necesita credenciales
 * privilegiadas de Postgres, Auth ni del almacenamiento de investigación.
 */
const urlDemo = "https://vftcftmudhtqdayulzng.supabase.co";
const clavePublicable = "sb_publishable_VS4tjlQDruYqFDORyPL0pQ_2UgyTZ82";
const limite = 1_500_000;
const acciones = new Set(["ingresar", "salir", "alta", "editar", "restablecer", "clave", "leer", "guardar"]);

function respuesta(datos: unknown, status = 200) {
  return Response.json(datos, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request) {
  if (req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return respuesta({ error: "datos" }, 400);
  }
  if (Number(req.headers.get("content-length")) > limite) return respuesta({ error: "datos" }, 413);
  const texto = await req.text();
  if (Buffer.byteLength(texto) > limite) return respuesta({ error: "datos" }, 413);
  let p;
  try { p = JSON.parse(texto); } catch { return respuesta({ error: "datos" }, 400); }
  if (!acciones.has(p?.accion)) return respuesta({ error: "accion" }, 400);
  const url = process.env.LCE_SUPABASE_URL || urlDemo;
  const apikey = process.env.LCE_SUPABASE_PUBLISHABLE_KEY || (url === urlDemo ? clavePublicable : "");
  if (!apikey.startsWith("sb_publishable_")) return respuesta({ error: "configuracion" }, 503);
  try {
    const upstream = await fetch(url + "/rest/v1/rpc/lce_demo_api", {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { apikey, "Content-Type": "application/json" },
      body: JSON.stringify({ p }),
    });
    if (upstream.ok) return respuesta(await upstream.json());
    // No propagar los mensajes ni los parámetros SQL de PostgREST.
    return respuesta({ error: "servicio" }, 502);
  } catch {
    return respuesta({ error: "servicio" }, 503);
  }
}
