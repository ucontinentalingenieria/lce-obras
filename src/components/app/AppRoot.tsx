"use client";

import { esCampo } from "@/lib/pwa/entorno";

/*
 * Raíz de la aplicación: login, enrutador por hash con guardia de rutas (§B),
 * encabezado con estado de conexión y navegación por rol.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import type { ConfigApp, Expediente, Rol, Usuario } from "@/lib/pwa/types";
import { ETIQUETA_ROL } from "@/lib/pwa/types";
import * as repo from "@/lib/pwa/repository";
import { ErrorNube, esOriginal } from "@/lib/pwa/nube";
import { cambiosConfig, pendientesActividad } from "@/lib/pwa/actividad";
import { cerrarSesion, getSesionVigente } from "@/lib/pwa/auth";
import { filtroExpedientesPorRol, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { destinoDeMenu, idObraEnRuta } from "@/lib/pwa/domain/navegacion";
import { calcularAlertas } from "@/lib/pwa/domain/alertas";
import { fmtFechaHora, hoyISO } from "@/lib/pwa/format";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { contadoresMenu, pendientesDe } from "@/lib/pwa/domain/pendientes";
import { Input } from "@/components/ui/input";
import { Buscador } from "./Buscador";
import {
  BadgeCheck, Bell, Boxes, Building2, CalendarDays, ClipboardList, FolderKanban, Gauge,
  HardHat, Info, KeyRound, LayoutGrid, LineChart, LogOut, MoreHorizontal, Network,
  NotebookPen, Package, RefreshCcw, ScrollText, Settings2, ShieldAlert, Stamp, Timer,
  TriangleAlert, UsersRound, Wallet, Wifi, WifiOff, ChevronRight, Contrast,
  PanelLeftClose, PanelLeftOpen, CircleHelp, Moon, ChevronDown,
  type LucideIcon,
} from "lucide-react";
import styles from "./AppRoot.module.css";

/* ---------- contexto global ---------- */

interface AppCtx {
  sesion: Usuario;
  setSesion: (u: Usuario | null) => void;
  config: ConfigApp;
  actualizarConfig: (c: Partial<ConfigApp>) => Promise<boolean>;
  estadoNube: "consultando" | "conectada" | "sinAcceso";
  enLinea: boolean;
  simOffline: boolean;
  setSimOffline: (v: boolean) => void;
  ejecutarSync: () => Promise<void>;
  pendientes: number;
  version: number;
  bump: () => void;
  hoy: string;
  expedientes: Expediente[];
  miExpediente: Expediente | null; // expediente del usuario de campo
  expedienteActual: Expediente | null; // para pantallas de oficina
}
const Ctx = createContext<AppCtx | null>(null);
export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp fuera de AppRoot");
  return c;
}

/* ---------- navegación por rol ---------- */


export interface ItemNav {
  hash: string;
  destino?: string;
  titulo: string;
  icono: LucideIcon;
  cantidad?: number;
}

export const NAV_ITEMS: ItemNav[] = [
  { hash: "#/panel", titulo: "Panel", icono: LayoutGrid },
  { hash: "#/control", titulo: "Control de obra", icono: Gauge },
  { hash: "#/informe", titulo: "Informe semanal", icono: CalendarDays },
  { hash: "#/expedientes", titulo: "Expedientes", icono: FolderKanban },
  { hash: "#/reportes", titulo: "Reportes", icono: ClipboardList },
  { hash: "#/validar", titulo: "Aprobar reportes", icono: BadgeCheck },
  { hash: "#/tareo", titulo: "Tareo", icono: Timer },
  { hash: "#/equipos", titulo: "Parte de equipos", icono: HardHat },
  { hash: "#/materiales", titulo: "Materiales", icono: Package },
  { hash: "#/ordenes", titulo: "Libro de órdenes", icono: NotebookPen },
  { hash: "#/nc", titulo: "No conformidades", icono: TriangleAlert },
  { hash: "#/hse", titulo: "Seguridad HSE", icono: ShieldAlert },
  { hash: "#/curva-s", titulo: "Curva S", icono: LineChart },
  { hash: "#/organigrama", titulo: "Organigrama", icono: Network },
  { hash: "#/recursos", titulo: "Recursos", icono: Boxes },
  { hash: "#/costos", titulo: "Costos y valorización", icono: Wallet },
  { hash: "#/actas", titulo: "Actas", icono: Stamp },
  { hash: "#/cliente", titulo: "Portal del cliente", icono: Building2 },
  { hash: "#/usuarios", titulo: "Usuarios", icono: UsersRound },
  { hash: "#/bitacora", titulo: "Bitácora", icono: ScrollText },
  { hash: "#/indicadores", titulo: "Indicadores", icono: Gauge },
  { hash: "#/alertas", titulo: "Alertas", icono: Bell },
  { hash: "#/outbox", titulo: "Sincronización", icono: RefreshCcw },
  { hash: "#/config", titulo: "Configuración", icono: Settings2 },
  { hash: "#/acerca", titulo: "Acerca del sistema", icono: Info },
];

const INICIOS: Record<Rol, string> = {
  administrador: "usuarios",
  gerencia: "panel",
  lider_proyecto: "panel",
  jefe_obra: "panel",
  supervisor_frente: "panel",
  cliente: "cliente",
};

const PRINCIPALES_MOVIL: Record<Rol, string[]> = {
  administrador: ["usuarios", "config", "bitacora", "indicadores"],
  gerencia: ["panel", "expedientes", "curva-s", "costos"],
  lider_proyecto: ["panel", "validar", "expedientes", "curva-s"],
  jefe_obra: ["panel", "reportes", "tareo", "expedientes"],
  supervisor_frente: ["panel", "reportes", "tareo", "hse"],
  cliente: ["cliente", "curva-s", "informe", "alertas"],
};

const TITULOS_PANEL: Partial<Record<Rol, string>> = {
  gerencia: "Cartera de obras",
  lider_proyecto: "Panel del proyecto",
  jefe_obra: "Hoy",
  supervisor_frente: "Hoy",
};

const ROTULOS_MOVIL: Record<string, string> = {
  "#/panel": "Inicio",
  "#/validar": "Revisión",
  "#/costos": "Costos",
  "#/config": "Ajustes",
  "#/hse": "Seguridad",
  "#/cliente": "Mi obra",
  "#/informe": "Informe",
};

function inicioPorRol(rol: Rol): string {
  return "#/" + INICIOS[rol];
}

function seccionDe(hash: string): string {
  return hash.replace(/^#\//, "").split("/")[0];
}

function menuActivo(ruta: string, rol: Rol): string {
  const seccion = seccionDe(ruta);
  if (seccion === "expediente") return "#/expedientes";
  if (seccion === "reporte") return rol === "cliente" ? "#/cliente" : "#/reportes";
  if (seccion === "panel") return inicioPorRol(rol);
  return "#/" + seccion;
}

/* ---------- pantallas (carga diferida) ---------- */

const Cargando = () => (
  <div className="py-16 text-center text-sm text-muted-foreground animate-pulse">Cargando pantalla…</div>
);
const LoginPantalla = dynamic(() => import("./LoginPantalla"), { loading: Cargando });
const Dashboard = dynamic(() => import("./Dashboard"), { loading: Cargando });
const ExpedientesPantalla = dynamic(() => import("./ExpedientesPantalla"), { loading: Cargando });
const ReportesLista = dynamic(() => import("./ReportesLista"), { loading: Cargando });
const ReporteWizard = dynamic(() => import("./ReporteWizard"), { loading: Cargando });
const BandejaValidacion = dynamic(() => import("./BandejaValidacion"), { loading: Cargando });
const CurvaSPantalla = dynamic(() => import("./CurvaSPantalla"), { loading: Cargando });
const ControlPantalla = dynamic(() => import("./ControlPantalla"), { loading: Cargando });
const InformeSemanal = dynamic(() => import("./InformeSemanal"), { loading: Cargando });
const TareoPantalla = dynamic(() => import("./TareoPantalla"), { loading: Cargando });
const RecursosPantalla = dynamic(() => import("./RecursosPantalla"), { loading: Cargando });
const CostosPantalla = dynamic(() => import("./CostosPantalla"), { loading: Cargando });
const PortalCliente = dynamic(() => import("./PortalCliente"), { loading: Cargando });
const BitacoraPantalla = dynamic(() => import("./BitacoraPantalla"), { loading: Cargando });
const OutboxPantalla = dynamic(() => import("./OutboxPantalla"), { loading: Cargando });
const ConfigPantalla = dynamic(() => import("./ConfigPantalla"), { loading: Cargando });
const AcercaPantalla = dynamic(() => import("./AcercaPantalla"), { loading: Cargando });
const MetricasPantalla = dynamic(() => import("./MetricasPantalla"), { loading: Cargando });
const UsuariosPantalla = dynamic(() => import("./UsuariosPantalla"), { loading: Cargando });
const PantallaEquipos = dynamic(() => import("./PantallaEquipos"), { loading: Cargando });
const PantallaOrdenes = dynamic(() => import("./PantallaOrdenes"), { loading: Cargando });
const PantallaMateriales = dynamic(() => import("./PantallaMateriales"), { loading: Cargando });
const PantallaNC = dynamic(() => import("./PantallaNC"), { loading: Cargando });
const PantallaHSE = dynamic(() => import("./PantallaHSE"), { loading: Cargando });
const PantallaActas = dynamic(() => import("./PantallaActas"), { loading: Cargando });
const CentroAlertas = dynamic(() => import("./CentroAlertas"), { loading: Cargando });
const OrganigramaPantalla = dynamic(() => import("./OrganigramaPantalla"), { loading: Cargando });
const TourGuiado = dynamic(() => import("./TourGuiado"), { loading: Cargando });

/* ---------- shell ---------- */

export default function AppRoot() {
  const [actualizacion, setActualizacion] = useState<"bloqueada" | "disponible">();
  const [listo, setListo] = useState(false);
  const [sesion, setSesionEstado] = useState<Usuario | null>(null);
  const [config, setConfigEstado] = useState<ConfigApp>(repo.CONFIG_DEFECTO);
  const [simOffline, setSimOfflineEstado] = useState(false);
  const [navegOfflineReal, setNavegOfflineReal] = useState(false);
  const [pendientes, setPendientes] = useState(0);
  const [version, setVersion] = useState(0);
  const [expedientes, setExpedientes] = useState<Expediente[]>([]);
  const [hash, setHash] = useState("");
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [compacto, setCompacto] = useState(false);
  const [guia, setGuia] = useState(false);
  const [cuentas, setCuentas] = useState<{ usuario: string; secciones: Record<string, number> }>();
  const [ultimaSync, setUltimaSync] = useState<string | null>(null);
  const sincronizando = useRef(false);
  const ultimoDenegado = useRef<string | null>(null);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    const esperar = () => setActualizacion("bloqueada");
    const recargar = () => setActualizacion("disponible");
    window.addEventListener("lce-actualizacion-bloqueada", esperar);
    window.addEventListener("lce-actualizacion-disponible", recargar);
    return () => {
      window.removeEventListener("lce-actualizacion-bloqueada", esperar);
      window.removeEventListener("lce-actualizacion-disponible", recargar);
    };
  }, []);

  /* arranque: service worker + semilla + sesión */
  useEffect(() => {
    (async () => {
      try {
        if ("serviceWorker" in navigator) {
          navigator.serviceWorker.register("/sw.js").catch(() => undefined);
        }
        await repo.sembrar();
        const s = await getSesionVigente();
        const url = new URL(window.location.href);
        if (s && url.searchParams.has("perfil")) {
          if (url.searchParams.get("perfil") !== s.usuario) {
            toast.info("Ya tienes una sesión abierta. Para probar otro perfil, cierra sesión desde tu cuenta.");
          }
          url.searchParams.delete("perfil");
          window.history.replaceState(window.history.state, "", url);
        }
        setSesionEstado(s);
        setConfigEstado(await repo.getConfig());
        setUltimaSync(await repo.getUltimaSync());
        setExpedientes(await repo.getExpedientes());
      } catch (e) {
        console.error("ARRANQUE:", e);
        toast.error("No se pudieron cargar los datos de este entorno");
      } finally {
        setListo(true);
      }
    })();
  }, []);

  /* detección real de conexión */
  useEffect(() => {
    const act = () => setNavegOfflineReal(!navigator.onLine);
    act();
    window.addEventListener("online", act);
    window.addEventListener("offline", act);
    return () => {
      window.removeEventListener("online", act);
      window.removeEventListener("offline", act);
    };
  }, []);

  /* enrutador por hash */
  useEffect(() => {
    const act = () => {
      setHash(window.location.hash);
      window.scrollTo({ top: 0 });
    };
    act();
    window.addEventListener("hashchange", act);
    return () => window.removeEventListener("hashchange", act);
  }, []);

  /* contador de pendientes */
  const refrescarPendientes = useCallback(async () => {
    const ops = await repo.getOutbox();
    const eventos = sesion ? await pendientesActividad(sesion.id) : [];
    setPendientes(ops.length + eventos.length);
    setUltimaSync(await repo.getUltimaSync());
  }, [sesion]);

  useEffect(() => {
    refrescarPendientes();
  }, [version, refrescarPendientes]);

  /* la lista global de expedientes se relee tras cada escritura */
  useEffect(() => {
    if (version > 0) repo.getExpedientes().then(setExpedientes);
  }, [version]);

  const enLinea = !simOffline && !navegOfflineReal;

  const activa = useRef<string | null>(null);
  const [estadoNube, setEstadoNube] = useState<AppCtx["estadoNube"]>("consultando");
  useEffect(() => {
    activa.current = sesion?.id ?? null;
    setEstadoNube("consultando");
  }, [sesion?.id]);

  const sincronizar = useCallback(async (completa = false, manual = false) => {
    if (sincronizando.current || !enLinea || !sesion) return;
    sincronizando.current = true;
    try {
      const res = await repo.sincronizar(true, sesion, undefined, completa);
      if (activa.current !== sesion.id) return;
      setEstadoNube("conectada");
      if (res.perfil && res.perfil.versionCuenta !== sesion.versionCuenta) setSesionEstado(res.perfil);
      if (res.configuracion) setConfigEstado(await repo.getConfig());
      if (res.procesados || res.conflictos || res.sincronizados || res.recibidos || manual || res.reprogramados) bump();
      if (res.conflictos) toast.warning("Hay dos versiones de un registro. Revísalas en Sincronización.");
      else if (res.sincronizados) toast.success(res.sincronizados === 1 ? "Cambio guardado en Supabase" : res.sincronizados + " cambios guardados en Supabase");
      else if (manual) toast.info(res.reprogramados ? "Hay envíos pendientes de revisión." : "Datos actualizados desde Supabase.");
    } catch (e) {
      if (activa.current !== sesion.id) return;
      setEstadoNube("sinAcceso");
      if (e instanceof ErrorNube && e.codigo === "sesion") {
        await cerrarSesion();
        setSesionEstado(null);
        if (esCampo()) setExpedientes([]);
        toast.warning(e.message);
      } else if (manual) toast.error(e instanceof ErrorNube ? e.message : "No se pudo sincronizar. Revisa los pendientes del equipo.");
      if (manual) bump();
    } finally {
      sincronizando.current = false;
      await refrescarPendientes();
    }
  }, [enLinea, sesion, refrescarPendientes, bump]);

  const ejecutarSync = useCallback(() => sincronizar(true, true), [sincronizar]);

  useEffect(() => {
    if (!listo || !enLinea || !sesion) return;
    void sincronizar(true);
    const volver = () => { if (!document.hidden) void sincronizar(true); };
    const temporizador = window.setInterval(() => {
      if (!document.hidden) void sincronizar();
    }, pendientes ? 15000 : 60000);
    document.addEventListener("visibilitychange", volver);
    return () => {
      clearInterval(temporizador);
      document.removeEventListener("visibilitychange", volver);
    };
  }, [listo, enLinea, sesion, sincronizar, pendientes]);

  const setSimOffline = useCallback((v: boolean) => {
    setSimOfflineEstado(v);
    if (v) toast.info("Sin conexión simulada. Los registros quedan pendientes en el equipo.");
    else toast.info(navigator.onLine ? "Conexión restablecida" : "Simulación desactivada. El equipo sigue sin conexión.");
  }, []);

  const setSesion = useCallback(async (u: Usuario | null) => {
    // Reinicia el menú lateral: evita que el Sheet quede abierto al cambiar de sesión.
    setMenuAbierto(false);
    setGuia(false);
    if (u) {
      const url = new URL(window.location.href);
      if (url.searchParams.has("perfil")) {
        url.searchParams.delete("perfil");
        window.history.replaceState(window.history.state, "", url);
      }
      setConfigEstado(await repo.getConfig());
      setExpedientes(await repo.getExpedientes());
      setUltimaSync(await repo.getUltimaSync());
      const actual = window.location.hash;
      const destino = rutaPermitida(u.rol, seccionDe(actual)) ? actual : inicioPorRol(u.rol);
      setHash(destino);
      setSesionEstado(u);
      if (actual !== destino) window.location.hash = destino;
    } else {
      await cerrarSesion();
      setSimOfflineEstado(false);
      setHash("");
      setSesionEstado(null);
      if (esCampo()) setExpedientes([]);
      window.location.hash = "";
    }
  }, []);

  const actualizarConfig = useCallback(async (c: Partial<ConfigApp>) => {
    try {
      const nuevo = { ...config, ...c };
      if (!sesion) return false;
      await cambiosConfig(sesion.id, c, nuevo, sesion.rol === "administrador");
      bump();
      setConfigEstado(nuevo);
      return true;
    } catch {
      toast.error("No se pudieron guardar los cambios en este equipo.");
      return false;
    }
  }, [config, sesion, bump]);

  const hoy = esCampo() ? hoyISO() : config.fechaSimulada ?? hoyISO();
  useEffect(() => {
    if (!sesion || !["jefe_obra", "supervisor_frente", "lider_proyecto"].includes(sesion.rol)) return;
    let vigente = true;
    Promise.all([repo.getReportes(), repo.getTareos(), repo.getPedidos(), repo.getOrdenes(), repo.getNcs(), repo.getCuadrillas()])
      .then(([reportes, tareos, pedidos, ordenes, ncs, cuadrillas]) => {
        if (!vigente) return;
        const tareas = pendientesDe({ usuario: sesion, hoy, expedientes, reportes, tareos, pedidos, ordenes, ncs, cuadrillas });
        setCuentas({ usuario: sesion.id, secciones: contadoresMenu(tareas) });
      }).catch(() => { if (vigente) setCuentas(undefined); });
    return () => { vigente = false; };
  }, [sesion, hoy, expedientes, version]);

  const ruta = hash || (sesion ? inicioPorRol(sesion.rol) : "#/panel");
  const partes = ruta.replace(/^#\//, "").split("/");
  const seccion = partes[0] || "panel";
  const misExpedientes = useMemo(() => sesion ? filtroExpedientesPorRol(sesion, expedientes) : [], [sesion, expedientes]);
  const expedienteParam = idObraEnRuta(partes);
  const expedienteActual = misExpedientes.find((e) => e.id === expedienteParam) ?? null;
  const autorizado = !sesion || (rutaPermitida(sesion.rol, seccion) && (!expedienteParam || !!expedienteActual));

  useEffect(() => {
    if (autorizado || !sesion) {
      ultimoDenegado.current = null;
      return;
    }
    if (ultimoDenegado.current === ruta) return;
    ultimoDenegado.current = ruta;
    void repo.registrarBitacora(
      sesion,
      "ruta",
      "/" + seccion,
      "permiso",
      `Acceso denegado a la sección «${seccion}» para el rol ${ETIQUETA_ROL[sesion.rol]}`,
    );
  }, [autorizado, ruta, seccion, sesion]);

  /* modo de contraste, oscuro, noche y una mano (monocromos) */
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("high-contrast", config.altaContraste);
    root.classList.toggle("dark", config.modoOscuro);
    root.classList.toggle("noche", Boolean(config.modoNoche));
    root.classList.toggle("una-mano", Boolean(config.modoUnaMano));
  }, [config.altaContraste, config.modoOscuro, config.modoNoche, config.modoUnaMano]);

  if (!listo || actualizacion === "disponible") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-5 bg-background">
        <img src="/assets/logo-lce.png" alt="LCE Ingeniería y Construcción S.A.C." className="h-24" />
        <div className="h-1.5 w-40 rounded-full bg-secondary overflow-hidden" aria-hidden="true">
          <div className="h-full w-1/2 rounded-full bg-[linear-gradient(90deg,#145aff,#0099ff)] animate-pulse" />
        </div>
        {actualizacion ? <div role="status" className="max-w-md space-y-3 px-6 text-center">
          <h1 className="text-lg font-semibold">Actualización de LCE Obras</h1>
          <p className="text-sm text-muted-foreground">{actualizacion === "bloqueada"
            ? "Guarda tu trabajo y cierra las otras pestañas de LCE Obras en este navegador. La actualización continuará automáticamente."
            : "Hay una nueva versión disponible. Actualiza esta pestaña para continuar."}</p>
          {actualizacion === "disponible" && <Button onClick={() => window.location.reload()}>Actualizar</Button>}
        </div> : <div className="text-sm text-muted-foreground">Cargando LCE Obras…</div>}
      </div>
    );
  }

  if (!sesion) {
    return <LoginPantalla onIngresar={setSesion} />;
  }

  /* cada usuario trabaja solo con las obras que le corresponden */
  const miExpediente =
    misExpedientes.find(
      (e) =>
        (sesion.rol === "jefe_obra" && (e.jefeObraId === sesion.id || (e.jefesObraIds ?? []).includes(sesion.id))) ||
        (sesion.expedienteId && e.id === sesion.expedienteId)
    ) ?? null;

  const ctx: AppCtx = {
    sesion, setSesion, config, actualizarConfig, enLinea, estadoNube, simOffline, setSimOffline, ejecutarSync,
    pendientes, version, bump, hoy, expedientes: misExpedientes, miExpediente, expedienteActual,
  };

  /* El menú usa el permiso de ruta y evita repetir el inicio de Administrador y Cliente. */
  const items: ItemNav[] = NAV_ITEMS.filter(
    (i) => rutaPermitida(sesion.rol, seccionDe(i.hash)) && !(INICIOS[sesion.rol] !== "panel" && i.hash === "#/panel")
  ).map((i) => ({
    ...i,
    destino: destinoDeMenu(i.hash, expedienteActual),
    titulo: i.hash === "#/panel" ? TITULOS_PANEL[sesion.rol] ?? i.titulo : i.titulo,
    cantidad: cuentas?.usuario === sesion.id ? cuentas.secciones[seccionDe(i.hash)] : undefined,
  }));
  const itemActivo = menuActivo(ruta, sesion.rol);

  return (
    <Ctx.Provider value={ctx}>
      <div className={styles.shell} data-compacto={compacto}>
        <a href="#contenido-lce" className={styles.saltar} onClick={(event) => {
          event.preventDefault();
          document.getElementById("contenido-lce")?.focus();
        }}>Ir al contenido</a>
        <Encabezado
          items={items}
          compacto={compacto}
          alternarMenu={() => setCompacto(!compacto)}
          abrirGuia={() => setGuia(true)}
          enLinea={enLinea}
          pendientes={pendientes}
          ultimaSync={ultimaSync}
          menuAbierto={menuAbierto}
          setMenuAbierto={setMenuAbierto}
          modulo={autorizado ? items.find((i) => i.hash === itemActivo)?.titulo : undefined}
        />
        <div className={styles.cuerpo}>
          <Lateral items={items} itemActivo={itemActivo} />
          <main id="contenido-lce" tabIndex={-1} className={styles.main}>
            {autorizado ? (
              <div className={styles.pagina}>
                <BarraRetroceso ruta={ruta} />
                <Contenido ruta={ruta} />
              </div>
            ) : (
              <section className={styles.denegado}>
                <ShieldAlert className="mx-auto h-8 w-8 text-destructive" aria-hidden="true" />
                <h1 className="text-lg font-semibold">Acceso restringido</h1>
                <p className="text-sm text-muted-foreground">Tu perfil de {ETIQUETA_ROL[sesion.rol]} no tiene acceso a esta sección.</p>
                <Button asChild><a href={inicioPorRol(sesion.rol)}>Volver al inicio</a></Button>
              </section>
            )}
          </main>
        </div>
        <NavInferior items={items} itemActivo={itemActivo} rol={sesion.rol} />
        <BadgeSync pendientes={pendientes} enLinea={enLinea} ruta={ruta} />
      </div>
      {guia && <TourGuiado cerrar={() => setGuia(false)} rol={sesion.rol} nombreRol={ETIQUETA_ROL[sesion.rol]} />}
    </Ctx.Provider>
  );
}

/* ---------- barra de retroceso (observación 6) ---------- */

/** Migas + botón «Volver» para rutas anidadas: el usuario ya no necesita
 *  recordar el menú de origen para salir de una posición avanzada. */
function BarraRetroceso({ ruta }: { ruta: string }) {
  const { expedienteActual, sesion } = useApp();
  const partes = ruta.replace(/^#\//, "").split("/");
  const [seccion, param, sub] = partes;

  const migas: { etiqueta: string; href?: string }[] = [];
  let volverA: string | null = null;

  if (seccion === "expediente" && param) {
    volverA = "#/expedientes";
    migas.push({ etiqueta: "Expedientes", href: "#/expedientes" });
    migas.push({ etiqueta: expedienteActual?.codigo ?? "Expediente", href: `#/expediente/${param}` });
    const pestanas: Record<string, string> = { resumen: "Resumen", plan: "Plan y programación", asignacion: "Asignación", detalle: "Detalle de la obra", solicitudes: "Solicitudes de cambio" };
    if (sub && pestanas[sub]) migas.push({ etiqueta: pestanas[sub] });
  } else if (seccion === "reporte" && param) {
    /* el cliente llega desde su portal, no tiene la lista de reportes */
    volverA = sesion.rol === "cliente" ? "#/cliente" : "#/reportes";
    migas.push({ etiqueta: sesion.rol === "cliente" ? "Portal del cliente" : "Reportes", href: volverA });
    migas.push({ etiqueta: param === "nuevo" ? "Nuevo reporte del día" : "Detalle del reporte" });
  } else {
    return null; // pantallas de primer nivel: el menú lateral ya orienta
  }

  return (
    <div className="flex items-center gap-2 flex-wrap mb-4 no-print" role="navigation" aria-label="Ruta de navegación">
      <Button variant="outline" size="sm" className="tap h-8 px-3" asChild>
        <a href={volverA ?? inicioPorRol(sesion.rol)} aria-label={`Volver a ${migas[0].etiqueta}`}>
          <span aria-hidden="true">←</span> Volver
        </a>
      </Button>
      <ol className="flex items-center gap-1.5 text-xs text-muted-foreground flex-wrap">
        {migas.map((m, i) => (
          <li key={i} className="flex items-center gap-1.5">
            {i > 0 && <span aria-hidden="true" className="opacity-50">›</span>}
            {m.href ? (
              <a href={m.href} className="hover:text-foreground hover:underline underline-offset-2">{m.etiqueta}</a>
            ) : (
              <span className="font-semibold text-foreground/80">{m.etiqueta}</span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ---------- campana de alertas (resumen en encabezado) ---------- */

function CampanaAlertas() {
  const { sesion, hoy, config, version } = useApp();
  const [abierta, setAbierta] = useState(false);
  const [alertas, setAlertas] = useState<import("@/lib/pwa/types").Alerta[]>([]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      let climaHoy: "despejado" | "nublado" | "lluvia" | "tormenta" | null = null;
      try {
        const cache = window.localStorage.getItem(`clima-${hoy}`);
        if (cache) climaHoy = (JSON.parse(cache) as { condicion: typeof climaHoy }).condicion ?? null;
      } catch { /* sin caché */ }
      const [expedientes, reportes, tareos, valorizaciones, pedidos, ordenes, ncs, outbox, cuadrillas] = await Promise.all([
        repo.getExpedientes(), repo.getReportes(), repo.getTareos(), repo.getValorizaciones(),
        repo.getPedidos(), repo.getOrdenes(), repo.getNcs(), repo.getOutbox(), repo.getCuadrillas(),
      ]);
      const { ahoraHHMM } = await import("@/lib/pwa/format");
      const lista = calcularAlertas({
        sesion, hoy, ahoraHHMM: ahoraHHMM(), horaLimite: config.horaLimiteEnvio,
        expedientes, reportes, tareos, valorizaciones, pedidos, ordenes, ncs, outbox, cuadrillas, climaHoy,
      });
      if (vivo) setAlertas(lista.filter((alerta) => rutaPermitida(sesion.rol, seccionDe(alerta.hash))));
    })();
    return () => { vivo = false; };
  }, [sesion, hoy, config.horaLimiteEnvio, version]);

  const altas = alertas.filter((a) => a.severidad === "alta").length;
  return (
    <div className="relative shrink-0" onKeyDown={(event) => {
      if (event.key === "Escape") setAbierta(false);
    }}>
      <button
        type="button"
        onClick={() => setAbierta((v) => !v)}
        className={styles.iconoCabecera}
        aria-label={`Alertas (${alertas.length} pendientes)`}
        aria-expanded={abierta}
      >
        <Bell strokeWidth={1.75} className="h-[18px] w-[18px]" />
        {alertas.length > 0 && (
          <span className={styles.contador} data-urgente={altas > 0}>
            {alertas.length}
          </span>
        )}
      </button>
      {abierta && (
        <>
          <button type="button" tabIndex={-1} className="fixed inset-0 z-40 cursor-default" aria-hidden="true" onClick={() => setAbierta(false)} />
          <div className={`${styles.alertas} no-print`} role="region" aria-label="Resumen de alertas">
            <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
              <div className="text-sm font-semibold">Alertas ({alertas.length})</div>
              <a href="#/alertas" className="text-xs font-semibold text-royal-signal" onClick={() => setAbierta(false)}>Ver todas ›</a>
            </div>
            <div className="max-h-80 overflow-y-auto">
              {alertas.length === 0 && (
                <div className="px-4 py-6 text-center text-sm text-muted-foreground">Estás al día</div>
              )}
              {alertas.slice(0, 6).map((a) => (
                <a key={a.id} href={a.hash} onClick={() => setAbierta(false)} className="flex items-start gap-2.5 border-b px-4 py-2.5 last:border-0 hover:bg-secondary/60">
                  <span aria-hidden="true" className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${a.severidad === "alta" ? "bg-[#f26052]" : a.severidad === "media" ? "bg-[#ffa64d]" : "bg-[#0fb5a6]"}`} />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold leading-snug">{a.titulo}</div>
                    <div className="text-[11px] text-muted-foreground line-clamp-2">{a.detalle}</div>
                  </div>
                </a>
              ))}
              {alertas.length > 6 && (
                <a href="#/alertas" onClick={() => setAbierta(false)} className="block px-4 py-2.5 text-center text-xs font-semibold text-royal-signal hover:bg-secondary/60">
                  + {alertas.length - 6} más
                </a>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- badge flotante de sincronización (todas las pantallas) ---------- */

function BadgeSync({ pendientes, enLinea, ruta }: { pendientes: number; enLinea: boolean; ruta: string }) {
  const { simOffline, setSimOffline, sesion } = useApp();
  if (!rutaPermitida(sesion.rol, "outbox") || pendientes === 0 || ruta.startsWith("#/outbox")) return null;
  return (
    <div className="hidden lg:block fixed bottom-6 right-4 z-40 no-print animate-in fade-in slide-in-from-bottom-2" role="status">
      <div className="flex items-center gap-2 rounded-full border border-border bg-card/95 backdrop-blur px-3.5 py-2.5 shadow-lift">
        <span className="relative flex h-2.5 w-2.5">
          <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${enLinea ? "bg-[#0fb5a6]" : "bg-[#ffa64d]"}`} />
          <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${enLinea ? "bg-[#0fb5a6]" : "bg-[#ffa64d]"}`} aria-hidden="true" />
        </span>
        <span className="text-xs font-semibold tnum">
          {pendientes} pendiente{pendientes === 1 ? "" : "s"} en este equipo
        </span>
        {simOffline && (
          <Button size="sm" variant="ghost" className="tap h-7 px-2 text-[11px]" onClick={() => setSimOffline(false)}>
            Salir de la simulación
          </Button>
        )}
        <a href="#/outbox" className="text-[11px] font-bold text-royal-signal hover:underline" aria-label="Ver cola de sincronización">
          Ver ›
        </a>
      </div>
    </div>
  );
}

/* ---------- encabezado ---------- */

function Encabezado({
  enLinea, pendientes, ultimaSync, menuAbierto, setMenuAbierto, modulo, items, compacto, alternarMenu, abrirGuia,
}: {
  enLinea: boolean;
  pendientes: number;
  ultimaSync: string | null;
  menuAbierto: boolean;
  items: ItemNav[];
  compacto: boolean;
  alternarMenu: () => void;
  abrirGuia: () => void;
  setMenuAbierto: (v: boolean) => void;
  modulo?: string;
}) {
  const { sesion, setSesion, config, actualizarConfig, estadoNube, simOffline, setSimOffline, miExpediente, expedienteActual } = useApp();
  const expediente = expedienteActual ?? miExpediente;
  const [cambioClave, setCambioClave] = useState(false);
  const [guardandoClave, setGuardandoClave] = useState(false);
  const [errorClave, setErrorClave] = useState("");
  const cambiar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (guardandoClave) return;
    const datos = new FormData(evento.currentTarget);
    const clave = String(datos.get("clave") ?? "");
    if (clave.trim().length < 6 || clave !== datos.get("repetida")) {
      setErrorClave("Usa al menos seis caracteres y escribe la misma contraseña en ambos campos.");
      return;
    }
    setGuardandoClave(true);
    try {
      const { cambiarClave } = await import("@/lib/pwa/auth");
      setSesion(await cambiarClave(sesion, clave));
      setCambioClave(false);
      toast.success("Contraseña de prueba actualizada en Supabase.");
    } catch (e) {
      setErrorClave(e instanceof ErrorNube ? e.message : "No se pudo guardar la contraseña.");
    } finally {
      setGuardandoClave(false);
    }
  };
  const iniciales = sesion.nombre.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("");
  const conexion = simOffline ? "Sin red (simulado)" : !enLinea ? "Sin conexión"
    : estadoNube === "sinAcceso" ? "Solo local" : estadoNube === "consultando" ? "Conectando…" : "En línea";
  const indicador = (
    <>
      {enLinea ? <Wifi className="size-4" aria-hidden="true" /> : <WifiOff className="size-4" aria-hidden="true" />}
      <span>{conexion}</span>
      {pendientes > 0 && <strong>{pendientes}</strong>}
    </>
  );

  return (
    <header className={styles.header + " no-print"}>
      <a href={destinoDeMenu(inicioPorRol(sesion.rol), expedienteActual)} className={styles.marca} aria-label="LCE Obras, inicio">
        <img src="/assets/logo-lce-blanco.png" alt="" className={styles.logo} />
      </a>
      <div className={styles.cabecera}>
        <div className={styles.contexto}>
          <button type="button" className={styles.iconoCabecera} aria-label={compacto ? "Ampliar menú" : "Contraer menú"} aria-expanded={!compacto} onClick={alternarMenu}>
            {compacto ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
          </button>
          <span>LCE Obras</span>
          {modulo && <><ChevronRight className="size-3.5 shrink-0" aria-hidden="true" /><strong>{modulo}</strong></>}
          {expediente && (
            <span className={styles.contextoObra} title={expediente.nombre}>
              {expediente.codigo}{expediente.adjudicacion.oc ? ` · OC ${expediente.adjudicacion.oc.replace(/^OC\s+/i, "")}` : ""}
            </span>
          )}
        </div>
        <span className={styles.rolMovil}>{esCampo() && "Datos reales · "}{ETIQUETA_ROL[sesion.rol]}</span>
        <div className={styles.acciones}>
          <Buscador secciones={items} />
          <button className={styles.ayuda} onClick={abrirGuia} type="button" title="Guía de mi perfil" aria-label="Guía de mi perfil">
            <CircleHelp className="size-[19px]" aria-hidden />
          </button>
          <div aria-live="polite">
            {rutaPermitida(sesion.rol, "outbox") ? (
              <a href="#/outbox" className={styles.estadoConexion} data-online={enLinea && estadoNube === "conectada"}
                aria-label={pendientes ? conexion + ", " + pendientes + " operaciones locales pendientes" : conexion}>
                {indicador}
              </a>
            ) : <span className={styles.estadoConexion} data-online={enLinea && estadoNube === "conectada"} aria-label={conexion}>{indicador}</span>}
          </div>
          {rutaPermitida(sesion.rol, "alertas") && <CampanaAlertas />}
          {!esCampo() && (sesion.rol === "jefe_obra" || sesion.rol === "supervisor_frente") && (
            <label className={styles.simular}>
              <Switch checked={simOffline} onCheckedChange={setSimOffline} aria-label="Simular sin conexión" />
              Simular sin conexión
            </label>
          )}
          <Sheet open={menuAbierto} onOpenChange={(v) => { setCambioClave(false); setErrorClave(""); setMenuAbierto(v); }}>
            <SheetTrigger asChild>
              <button type="button" className={styles.cuenta} aria-label="Cuenta y preferencias">
                <Avatar className="size-8">
                  <AvatarFallback className={styles.iniciales}>{iniciales}</AvatarFallback>
                </Avatar>
                <span className={styles.usuario}>
                  <strong>{sesion.nombre.split(" — ")[0]}</strong>
                  <span>{ETIQUETA_ROL[sesion.rol]}</span>
                </span>
                <ChevronDown aria-hidden className={styles.flechaCuenta} />
              </button>
            </SheetTrigger>
            <SheetContent side="right" className="flex h-full w-[min(22rem,90vw)] flex-col gap-0 p-0">
              <SheetHeader className="border-b p-5">
                <SheetTitle>Cuenta y preferencias</SheetTitle>
                <SheetDescription>{sesion.nombre} · {ETIQUETA_ROL[sesion.rol]}</SheetDescription>
              </SheetHeader>
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                <button type="button" className={styles.accionCuenta} onClick={() => { setMenuAbierto(false); abrirGuia(); }}>
                  <CircleHelp className="size-4" aria-hidden /> Guía de mi perfil
                </button>
                <button type="button" className={styles.accionCuenta} aria-pressed={config.modoOscuro}
                  onClick={() => actualizarConfig({ modoOscuro: !config.modoOscuro })}>
                  <Moon className="size-4" aria-hidden /> Modo oscuro
                  <span>{config.modoOscuro ? "Activado" : "Desactivado"}</span>
                </button>
                {(sesion.rol === "jefe_obra" || sesion.rol === "supervisor_frente") && (
                  <label className={styles.accionCuenta}>
                    <WifiOff className="size-4" aria-hidden /> Simular sin conexión
                    <Switch checked={simOffline} onCheckedChange={setSimOffline} className="ml-auto" />
                  </label>
                )}
                <button
                  className={styles.accionCuenta}
                  type="button"
                  aria-pressed={config.altaContraste}
                  onClick={() => actualizarConfig({ altaContraste: !config.altaContraste })}
                >
                  <Contrast className="size-4 shrink-0" aria-hidden="true" />
                  Alto contraste
                  <span>{config.altaContraste ? "Activado" : "Desactivado"}</span>
                </button>
                {!esOriginal(sesion) && <button
                  className={styles.accionCuenta}
                  type="button"
                  onClick={() => { setCambioClave(!cambioClave); setErrorClave(""); }}
                  aria-expanded={cambioClave}
                >
                  <KeyRound className="size-4 shrink-0" aria-hidden="true" />
                  Cambiar contraseña
                </button>}
                {cambioClave && (
                  <form onSubmit={cambiar} className="mx-2 mb-3 grid gap-3 rounded-xl bg-muted p-3 text-sm">
                    <label>Nueva contraseña<Input required type="password" name="clave" minLength={6} autoComplete="new-password" className="mt-1" /></label>
                    <label>Repetir contraseña<Input required type="password" name="repetida" minLength={6} autoComplete="new-password" className="mt-1" /></label>
                    <p className="text-xs text-muted-foreground">{esCampo() ? "Se actualizará tu contraseña en Supabase Auth." : "Usa una clave exclusiva para la demo. El cambio se aplica en todos los equipos."}</p>
                    {errorClave && <p role="alert" className="text-xs text-destructive">{errorClave}</p>}
                    <Button disabled={guardandoClave}>{guardandoClave ? "Guardando…" : "Guardar contraseña"}</Button>
                  </form>
                )}
                <button className={styles.accionCuenta} type="button" onClick={() => setSesion(null)}>
                  <LogOut className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                  Cerrar sesión
                </button>
              </div>
              {ultimaSync && rutaPermitida(sesion.rol, "outbox") && (
                <div className="border-t p-5 text-xs text-muted-foreground">
                  Última conexión a Supabase · {fmtFechaHora(ultimaSync)}
                </div>
              )}
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}

/* ---------- navegación por área de trabajo ---------- */

const GRUPOS_MENU: [string, string[]][] = [
  ["", ["panel", "validar", "cliente"]],
  ["Obra", ["control", "expedientes", "reportes", "curva-s", "informe"]],
  ["En campo", ["tareo", "equipos", "materiales", "recursos"]],
  ["Calidad y seguridad", ["ordenes", "nc", "hse"]],
  ["Gestión", ["costos", "actas", "alertas"]],
  ["Sistema", ["usuarios", "config", "bitacora", "indicadores", "organigrama", "outbox", "acerca"]],
];

function Lateral({ items, itemActivo }: { items: ItemNav[]; itemActivo: string }) {
  return (
    <aside className={styles.lateral + " no-print"}>
      <nav aria-label="Navegación principal">
        <MenuAgrupado items={items} itemActivo={itemActivo} />
      </nav>
      <div className={styles.pieLateral}>{esCampo() ? "Datos reales" : "Entorno de demostración"}</div>
    </aside>
  );
}

function MenuAgrupado({ items, itemActivo, onNavegar }: { items: ItemNav[]; itemActivo: string; onNavegar?: () => void }) {
  return GRUPOS_MENU.map(([grupo, rutas]) => {
    const delGrupo = rutas.map((r) => items.find((i) => i.hash === "#/" + r)).filter((i): i is ItemNav => Boolean(i));
    if (delGrupo.length === 0) return null;
    return (
      <div key={grupo} className={styles.grupo} role="group" aria-label={grupo || "Inicio"}>
        {grupo && <div className={styles.tituloGrupo}>{grupo}</div>}
        {delGrupo.map((i) => <ItemMenu key={i.hash} item={i} activo={itemActivo === i.hash} onNavegar={onNavegar} />)}
      </div>
    );
  });
}

function ItemMenu({ item, activo, onNavegar }: { item: ItemNav; activo: boolean; onNavegar?: () => void }) {
  const Icono = item.icono;
  return (
    <a href={item.destino ?? item.hash} onClick={onNavegar} aria-current={activo ? "page" : undefined} title={item.titulo} aria-label={item.titulo} className={styles.item}>
      <Icono className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      <span>{item.titulo}</span>
      {Boolean(item.cantidad) && <strong className={styles.pendientes}>{item.cantidad}</strong>}
    </a>
  );
}

/* ---------- barra de tareas en móvil ---------- */

function NavInferior({ items, itemActivo, rol }: { items: ItemNav[]; itemActivo: string; rol: Rol }) {
  const principales = PRINCIPALES_MOVIL[rol]
    .map((r) => items.find((i) => i.hash === "#/" + r))
    .filter((i): i is ItemNav => Boolean(i));
  const resto = items.filter((i) => !principales.includes(i));
  const [masAbierto, setMasAbierto] = useState(false);
  return (
    <nav className={styles.navMovil + " no-print"} aria-label="Accesos rápidos">
      {principales.map((i) => {
        const Icono = i.icono;
        const activo = i.hash === itemActivo;
        return (
          <a key={i.hash} href={i.destino ?? i.hash} className={styles.enlaceMovil} aria-current={activo ? "page" : undefined} aria-label={i.titulo}>
            <Icono className="size-5" strokeWidth={activo ? 2.1 : 1.7} aria-hidden="true" />
            <span>{ROTULOS_MOVIL[i.hash] ?? i.titulo}</span>
          </a>
        );
      })}
      {resto.length > 0 && (
        <Sheet open={masAbierto} onOpenChange={setMasAbierto}>
          <SheetTrigger asChild>
            <button className={styles.enlaceMovil} type="button" data-seccion-activa={resto.some((i) => i.hash === itemActivo)}>
              <MoreHorizontal className="size-5" strokeWidth={1.7} aria-hidden="true" />
              <span>Más</span>
            </button>
          </SheetTrigger>
          <SheetContent side="bottom" className="flex max-h-[75dvh] flex-col gap-0 p-0">
            <SheetHeader className="border-b p-4">
              <SheetTitle>Más secciones</SheetTitle>
              <SheetDescription>{ETIQUETA_ROL[rol]}</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 overflow-y-auto p-3">
              <MenuAgrupado items={resto} itemActivo={itemActivo} onNavegar={() => setMasAbierto(false)} />
            </div>
          </SheetContent>
        </Sheet>
      )}
    </nav>
  );
}


/* ---------- router de pantallas ---------- */

/** Conserva el enlace al inicio para quienes tengan guardada la ruta panel. */
function InicioPorRol() {
  const { sesion } = useApp();
  switch (sesion.rol) {
    case "administrador": return <UsuariosPantalla />;
    case "cliente": return <PortalCliente />;
    default: return <Dashboard />;
  }
}

function Contenido({ ruta }: { ruta: string }) {
  const partes = ruta.replace(/^#\//, "").split("/");
  const [seccion, param] = partes;

  switch (seccion) {
    case "":
    case "panel":
      return <InicioPorRol />;
    case "expedientes":
      return <ExpedientesPantalla />;
    case "expediente":
      return <ExpedientesPantalla key={param} expedienteId={param} pestaña={partes[2]} />;
    case "reportes":
      return <ReportesLista key={param ?? "todos"} />;
    case "reporte":
      if (param === "nuevo") return <ReporteWizard key={ruta} modo="nuevo" expedienteNuevo={partes[2]} frenteNuevo={partes[3]} />;
      if (param) return <ReporteWizard key={ruta} modo="editar" reporteId={param} />;
      return <ReportesLista />;
    case "validar":
      return <BandejaValidacion />;
    case "curva-s":
      return <CurvaSPantalla key={param ?? "general"} expedienteId={param} />;
    case "control":
      return <ControlPantalla key={ruta} expedienteId={param} partidaId={partes[2]} />;
    case "informe":
      return <InformeSemanal key={param ?? "general"} expedienteId={param} />;
    case "organigrama":
      return <OrganigramaPantalla />;
    case "tareo":
      return <TareoPantalla key={ruta} expedienteId={param} tareoId={partes[2]} />;
    case "recursos":
      return <RecursosPantalla key={param ?? "general"} expedienteId={param} />;
    case "costos":
      return <CostosPantalla key={param ?? "general"} expedienteId={param} />;
    case "cliente":
      return <PortalCliente key={param ?? "general"} />;
    case "bitacora":
      return <BitacoraPantalla />;
    case "outbox":
      return <OutboxPantalla />;
    case "config":
      return <ConfigPantalla />;
    case "acerca":
      return <AcercaPantalla />;
    case "indicadores":
      return <MetricasPantalla />;
    case "usuarios":
      return <UsuariosPantalla />;
    case "equipos":
      return <PantallaEquipos key={param ?? "general"} />;
    case "ordenes":
      return <PantallaOrdenes key={param ?? "general"} />;
    case "materiales":
      return <PantallaMateriales key={param ?? "general"} />;
    case "nc":
      return <PantallaNC key={param ?? "general"} />;
    case "hse":
      return <PantallaHSE key={param ?? "general"} />;
    case "actas":
      return <PantallaActas key={param ?? "general"} />;
    case "alertas":
      return <CentroAlertas />;
    default:
      return <Dashboard />;
  }
}

