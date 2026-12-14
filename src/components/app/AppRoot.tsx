"use client";

/*
 * Raíz de la aplicación: login, enrutador por hash con guardia de rutas (§B),
 * encabezado con estado de conexión y navegación por rol.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import type { ConfigApp, Expediente, Rol, Usuario } from "@/lib/pwa/types";
import { ETIQUETA_ROL } from "@/lib/pwa/types";
import * as repo from "@/lib/pwa/repository";
import { cerrarSesion, getSesionVigente } from "@/lib/pwa/auth";
import { filtroExpedientesPorRol, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { calcularAlertas } from "@/lib/pwa/domain/alertas";
import { fmtFechaHora, hoyISO } from "@/lib/pwa/format";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Buscador } from "./Buscador";
import {
  BadgeCheck, Bell, Boxes, Building2, CalendarDays, ClipboardList, FolderKanban, Gauge,
  HardHat, Info, KeyRound, LayoutGrid, LineChart, LogOut, MoreHorizontal, Network,
  NotebookPen, Package, RefreshCcw, ScrollText, Settings2, ShieldAlert, Stamp, Timer,
  TriangleAlert, UsersRound, Wallet, Wifi, WifiOff, ChevronRight, Contrast,
  type LucideIcon,
} from "lucide-react";
import styles from "./AppRoot.module.css";

/* ---------- contexto global ---------- */

interface AppCtx {
  sesion: Usuario;
  setSesion: (u: Usuario | null) => void;
  config: ConfigApp;
  actualizarConfig: (c: Partial<ConfigApp>) => void;
  enLinea: boolean;
  simOffline: boolean;
  setSimOffline: (v: boolean) => void;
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
  titulo: string;
  icono: LucideIcon;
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
  cliente: ["cliente", "curva-s", "alertas"],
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
  const [ultimaSync, setUltimaSync] = useState<string | null>(null);
  const sincronizando = useRef(false);
  const ultimoDenegado = useRef<string | null>(null);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  /* arranque: service worker + semilla + sesión */
  useEffect(() => {
    (async () => {
      try {
        if ("serviceWorker" in navigator) {
          navigator.serviceWorker.register("/sw.js").catch(() => undefined);
        }
        await repo.sembrar();
        const s = await getSesionVigente();
        setSesionEstado(s);
        setConfigEstado(await repo.getConfig());
        setUltimaSync(await repo.getUltimaSync());
        setExpedientes(await repo.getExpedientes());
      } catch (e) {
        console.error("ARRANQUE:", e);
        toast.error("No se pudieron cargar los datos de demostración");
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
    setPendientes(ops.length);
    setUltimaSync(await repo.getUltimaSync());
  }, []);

  useEffect(() => {
    refrescarPendientes();
  }, [version, refrescarPendientes]);

  /* la lista global de expedientes se relee tras cada escritura */
  useEffect(() => {
    if (version > 0) repo.getExpedientes().then(setExpedientes);
  }, [version]);

  const enLinea = !simOffline && !navegOfflineReal;

  /* sincronización simulada automática */
  const ejecutarSync = useCallback(
    async (silencioso = false) => {
      if (sincronizando.current || !enLinea) return;
      const ops = await repo.getOutbox();
      if (!ops.length) return;
      sincronizando.current = true;
      if (!silencioso) toast.info(`Sincronizando ${ops.length} operación(es)…`);
      const res = await repo.sincronizar(true, sesion ?? { id: "u-admin" });
      await refrescarPendientes();
      bump();
      sincronizando.current = false;
      if (res.conflictos > 0) {
        toast.warning(`Sincronización con ${res.conflictos} conflicto(s). Revísalos en Sincronización.`);
      } else if (res.sincronizados > 0) {
        toast.success(`${res.sincronizados} operación(es) sincronizada(s) ✓`);
      }
    },
    [enLinea, sesion, refrescarPendientes, bump]
  );

  useEffect(() => {
    if (enLinea && listo) ejecutarSync(true);
  }, [enLinea, listo, pendientes, ejecutarSync]);

  const setSimOffline = useCallback(
    (v: boolean) => {
      setSimOfflineEstado(v);
      if (!v) {
        toast.success("Con conexión — iniciando sincronización…");
        setTimeout(() => ejecutarSync(), 400);
      } else {
        toast.info("Sin conexión — los registros quedan en cola local (↻ Pendiente)");
      }
    },
    [ejecutarSync]
  );

  const setSesion = useCallback(async (u: Usuario | null) => {
    // Reinicia el menú lateral: evita que el Sheet quede abierto al cambiar de sesión.
    setMenuAbierto(false);
    if (u) {
      const actual = window.location.hash;
      const destino = rutaPermitida(u.rol, seccionDe(actual)) ? actual : inicioPorRol(u.rol);
      setHash(destino);
      setSesionEstado(u);
      if (actual !== destino) window.location.hash = destino;
    } else {
      await cerrarSesion();
      setHash("");
      setSesionEstado(null);
      window.location.hash = "";
    }
  }, []);

  const actualizarConfig = useCallback((c: Partial<ConfigApp>) => {
    setConfigEstado((prev) => {
      const nuevo = { ...prev, ...c };
      repo.setConfig(nuevo);
      return nuevo;
    });
  }, []);

  const hoy = config.fechaSimulada ?? hoyISO();
  const ruta = hash || (sesion ? inicioPorRol(sesion.rol) : "#/panel");
  const partes = ruta.replace(/^#\//, "").split("/");
  const seccion = partes[0] || "panel";
  const autorizado = !sesion || rutaPermitida(sesion.rol, seccion);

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

  if (!listo) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-5 bg-background">
        <img src="/assets/logo-lce.png" alt="LCE Ingeniería y Construcción S.A.C." className="h-24" />
        <div className="h-1.5 w-40 rounded-full bg-secondary overflow-hidden" aria-hidden="true">
          <div className="h-full w-1/2 rounded-full bg-[linear-gradient(90deg,#145aff,#0099ff)] animate-pulse" />
        </div>
        <div className="text-sm text-muted-foreground">Cargando LCE Obras…</div>
      </div>
    );
  }

  if (!sesion) {
    return <LoginPantalla onIngresar={setSesion} />;
  }

  /* cada usuario trabaja solo con las obras que le corresponden */
  const misExpedientes = filtroExpedientesPorRol(sesion, expedientes);
  const miExpediente =
    misExpedientes.find(
      (e) =>
        (sesion.rol === "jefe_obra" && (e.jefeObraId === sesion.id || (e.jefesObraIds ?? []).includes(sesion.id))) ||
        (sesion.expedienteId && e.id === sesion.expedienteId)
    ) ?? null;
  const expedienteParam = partes[1];
  const expedienteActual = expedienteParam ? misExpedientes.find((e) => e.id === expedienteParam) ?? null : null;

  const ctx: AppCtx = {
    sesion, setSesion, config, actualizarConfig, enLinea, simOffline, setSimOffline,
    pendientes, version, bump, hoy, expedientes: misExpedientes, miExpediente, expedienteActual,
  };

  /* El menú usa el permiso de ruta y evita repetir el inicio de Administrador y Cliente. */
  const items = NAV_ITEMS.filter(
    (i) => rutaPermitida(sesion.rol, seccionDe(i.hash)) && !(INICIOS[sesion.rol] !== "panel" && i.hash === "#/panel")
  ).map((i) => i.hash === "#/panel" ? { ...i, titulo: TITULOS_PANEL[sesion.rol] ?? i.titulo } : i);
  const itemActivo = menuActivo(ruta, sesion.rol);

  return (
    <Ctx.Provider value={ctx}>
      <div className={styles.shell}>
        <a href="#contenido-lce" className={styles.saltar} onClick={(event) => {
          event.preventDefault();
          document.getElementById("contenido-lce")?.focus();
        }}>Ir al contenido</a>
        <Encabezado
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
      {autorizado && <TourGuiado rol={sesion.rol} nombreRol={ETIQUETA_ROL[sesion.rol]} />}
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
      const [expedientes, reportes, tareos, valorizaciones, pedidos, ordenes, ncs, outbox] = await Promise.all([
        repo.getExpedientes(), repo.getReportes(), repo.getTareos(), repo.getValorizaciones(),
        repo.getPedidos(), repo.getOrdenes(), repo.getNcs(), repo.getOutbox(),
      ]);
      const { ahoraHHMM } = await import("@/lib/pwa/format");
      const lista = calcularAlertas({
        sesion, hoy, ahoraHHMM: ahoraHHMM(), horaLimite: config.horaLimiteEnvio,
        expedientes, reportes, tareos, valorizaciones, pedidos, ordenes, ncs, outbox, climaHoy,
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
    <div className="fixed bottom-20 md:bottom-6 right-4 z-40 no-print animate-in fade-in slide-in-from-bottom-2" role="status">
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
  enLinea, pendientes, ultimaSync, menuAbierto, setMenuAbierto, modulo,
}: {
  enLinea: boolean;
  pendientes: number;
  ultimaSync: string | null;
  menuAbierto: boolean;
  setMenuAbierto: (v: boolean) => void;
  modulo?: string;
}) {
  const { sesion, setSesion, config, actualizarConfig, simOffline, setSimOffline, miExpediente, expedienteActual } = useApp();
  const expediente = expedienteActual ?? miExpediente;
  const iniciales = sesion.nombre.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("");
  const conexion = simOffline ? "Sin red (simulado)" : enLinea ? "En línea" : "Sin conexión";
  const indicador = (
    <>
      {enLinea ? <Wifi className="size-4" aria-hidden="true" /> : <WifiOff className="size-4" aria-hidden="true" />}
      <span>{conexion}</span>
      {pendientes > 0 && <strong>{pendientes}</strong>}
    </>
  );

  return (
    <header className={styles.header + " no-print"}>
      <a href={inicioPorRol(sesion.rol)} className={styles.marca} aria-label="LCE Obras, inicio">
        <img src="/assets/logo-lce-blanco.png" alt="" className={styles.logo} />
      </a>
      <div className={styles.cabecera}>
        <div className={styles.contexto}>
          <span>LCE Obras</span>
          {modulo && <><ChevronRight className="size-3.5 shrink-0" aria-hidden="true" /><strong>{modulo}</strong></>}
          {expediente && (
            <span className={styles.contextoObra} title={expediente.nombre}>
              {expediente.codigo}{expediente.adjudicacion.oc ? ` · OC ${expediente.adjudicacion.oc.replace(/^OC\s+/i, "")}` : ""}
            </span>
          )}
        </div>
        <span className={styles.rolMovil}>{ETIQUETA_ROL[sesion.rol]}</span>
        <div className={styles.acciones}>
          {rutaPermitida(sesion.rol, "reporte") && <Buscador />}
          <div aria-live="polite">
            {rutaPermitida(sesion.rol, "outbox") ? (
              <a href="#/outbox" className={styles.estadoConexion} data-online={enLinea}
                aria-label={pendientes ? conexion + ", " + pendientes + " operaciones locales pendientes" : conexion}>
                {indicador}
              </a>
            ) : <span className={styles.estadoConexion} data-online={enLinea} aria-label={conexion}>{indicador}</span>}
          </div>
          {rutaPermitida(sesion.rol, "alertas") && <CampanaAlertas />}
          {(sesion.rol === "jefe_obra" || sesion.rol === "supervisor_frente") && (
            <label className="hidden shrink-0 items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-xs xl:flex">
              <Switch checked={simOffline} onCheckedChange={setSimOffline} aria-label="Simular sin conexión" />
              Simular sin conexión
            </label>
          )}
          <Sheet open={menuAbierto} onOpenChange={setMenuAbierto}>
            <SheetTrigger asChild>
              <button type="button" className={styles.cuenta} aria-label="Cuenta y preferencias">
                <Avatar className="size-8">
                  <AvatarFallback className={styles.iniciales}>{iniciales}</AvatarFallback>
                </Avatar>
                <span className={styles.usuario}>
                  <strong>{sesion.nombre}</strong>
                  <span>{ETIQUETA_ROL[sesion.rol]}</span>
                </span>
              </button>
            </SheetTrigger>
            <SheetContent side="right" className="flex h-full w-[min(22rem,90vw)] flex-col gap-0 p-0">
              <SheetHeader className="border-b p-5">
                <SheetTitle>Cuenta y preferencias</SheetTitle>
                <SheetDescription>{sesion.nombre} · {ETIQUETA_ROL[sesion.rol]}</SheetDescription>
              </SheetHeader>
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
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
                <button
                  className={styles.accionCuenta}
                  type="button"
                  onClick={async () => {
                    const nueva = window.prompt("Nueva contraseña (mínimo 6 caracteres):");
                    if (!nueva || nueva.length < 6) return;
                    const { cambiarClave } = await import("@/lib/pwa/auth");
                    const actualizado = await cambiarClave(sesion, nueva);
                    if (actualizado) setSesion(actualizado);
                    toast.success("Contraseña actualizada");
                  }}
                >
                  <KeyRound className="size-4 shrink-0" aria-hidden="true" />
                  Cambiar contraseña
                </button>
                <button className={styles.accionCuenta} type="button" onClick={() => setSesion(null)}>
                  <LogOut className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                  Cerrar sesión
                </button>
              </div>
              {ultimaSync && rutaPermitida(sesion.rol, "outbox") && (
                <div className="border-t p-5 text-xs text-muted-foreground">
                  Último procesamiento local · {fmtFechaHora(ultimaSync)}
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
      <div className={styles.pieLateral}>Entorno de demostración</div>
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
    <a href={item.hash} onClick={onNavegar} aria-current={activo ? "page" : undefined} className={styles.item}>
      <Icono className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      <span>{item.titulo}</span>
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
          <a key={i.hash} href={i.hash} className={styles.enlaceMovil} aria-current={activo ? "page" : undefined} aria-label={i.titulo}>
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
      return <ExpedientesPantalla expedienteId={param} pestaña={partes[2]} />;
    case "reportes":
      return <ReportesLista />;
    case "reporte":
      if (param === "nuevo") return <ReporteWizard modo="nuevo" expedienteNuevo={partes[2]} frenteNuevo={partes[3]} />;
      if (param) return <ReporteWizard modo="editar" reporteId={param} />;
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
      return <TareoPantalla key={param ?? "general"} expedienteId={param} />;
    case "recursos":
      return <RecursosPantalla key={param ?? "general"} expedienteId={param} />;
    case "costos":
      return <CostosPantalla key={param ?? "general"} expedienteId={param} />;
    case "cliente":
      return <PortalCliente />;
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
      return <PantallaEquipos />;
    case "ordenes":
      return <PantallaOrdenes />;
    case "materiales":
      return <PantallaMateriales />;
    case "nc":
      return <PantallaNC />;
    case "hse":
      return <PantallaHSE />;
    case "actas":
      return <PantallaActas />;
    case "alertas":
      return <CentroAlertas />;
    default:
      return <Dashboard />;
  }
}

