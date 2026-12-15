"use client";

import { useEffect, useMemo, useState } from "react";
import { History, RefreshCw, Search } from "lucide-react";
import { rutaPermitida } from "@/lib/pwa/domain/permisos";
import { fmtFechaHora } from "@/lib/pwa/format";
import * as repo from "@/lib/pwa/repository";
import { ETIQUETA_ROL, type BitacoraEntrada, type Usuario } from "@/lib/pwa/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApp } from "./AppRoot";
import { CabeceraPantalla, Tarjeta, Vacio } from "./bits";
import styles from "./Administracion.module.css";

const ACCIONES: Record<BitacoraEntrada["accion"], string> = {
  crear: "Creación", editar: "Edición", enviar: "Envío", validar: "Validación", rectificar: "Rectificación",
  sync: "Sincronización", conflicto: "Conflicto", demo: "Simulación", login: "Inicio de sesión",
  logout: "Cierre de sesión", permiso: "Acceso denegado", asignar: "Asignación", aprobar: "Aprobación",
  rechazar: "Rechazo", eliminar: "Eliminación",
};
const ENTIDADES: Record<string, string> = {
  expedientes: "Expedientes", lineasBase: "Líneas base", solicitudesCambio: "Solicitudes de cambio",
  reportes: "Reportes", tareos: "Tareos", equiposParte: "Partes de equipos", componentes: "Componentes",
  ordenes: "Órdenes", pedidos: "Pedidos de materiales", ncs: "No conformidades", incidentes: "Incidentes",
  actas: "Actas", valorizaciones: "Valorizaciones", usuarios: "Usuarios", sesion: "Sesiones",
  ruta: "Navegación", outbox: "Cola de sincronización",
};

const FUENTES: Record<string, () => Promise<{ id: string; expedienteId: string }[]>> = {
  lineasBase: repo.getLineasBase, solicitudesCambio: repo.getSolicitudesCambio,
  reportes: repo.getReportes, tareos: repo.getTareos, equiposParte: repo.getEquiposParte,
  ordenes: repo.getOrdenes, pedidos: repo.getPedidos, ncs: repo.getNcs, incidentes: repo.getIncidentes,
  actas: repo.getActas, valorizaciones: repo.getValorizaciones,
};

// El Líder solo puede consultar las operaciones de sus obras y sus propios accesos.
async function entradasVisibles(entradas: BitacoraEntrada[], usuario: Usuario, obras: Set<string>) {
  if (usuario.rol === "administrador") return entradas;
  const registros = new Map<string, Set<string>>();
  const entidades = new Set(entradas.map((e) => e.entidad));
  await Promise.all(Object.entries(FUENTES).map(async ([entidad, leer]) => {
    if (!entidades.has(entidad)) return;
    const visibles = (await leer()).filter((item) => obras.has(item.expedienteId));
    registros.set(entidad, new Set(visibles.map((item) => item.id)));
  }));
  return entradas.filter((e) => {
    if (e.entidad === "sesion" || e.entidad === "ruta") return e.usuarioId === usuario.id;
    if (e.entidad === "expedientes" || e.entidad === "componentes") return obras.has(e.entidadId);
    if (registros.get(e.entidad)?.has(e.entidadId)) return true;
    // Los reportes históricos de la semilla usan el código anterior de la obra.
    const obra = e.entidad === "reportes" && /^rd-(exp-\d+)-\d+-(?:civi|elec)$/.exec(e.entidadId)?.[1];
    return Boolean(obra && obras.has(obra));
  });
}

// La semilla usa -05:00 y cada registro nuevo llega en UTC. Filtrar y mostrar el mismo día en Lima.
const reloj = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const INICIAL = { usuario: "todos", entidad: "todos", accion: "todos", texto: "", desde: "", hasta: "" };
const PAGINA = 40;

type Datos = { entradas: BitacoraEntrada[]; usuarios: Map<string, Usuario> };

export default function BitacoraPantalla() {
  const { sesion, expedientes, version } = useApp();
  const [datos, setDatos] = useState<Datos>();
  const [errorCarga, setErrorCarga] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [filtros, setFiltros] = useState(INICIAL);
  const [limite, setLimite] = useState(PAGINA);
  const puede = rutaPermitida(sesion.rol, "bitacora");

  useEffect(() => {
    if (!puede) return;
    let activo = true;
    const obras = new Set(expedientes.map((e) => e.id));
    Promise.all([repo.getBitacora().then((lista) => entradasVisibles(lista, sesion, obras)), repo.getUsuarios()])
      .then(([entradas, usuarios]) => {
        if (!activo) return;
        setDatos({
          entradas: entradas.sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha)),
          usuarios: new Map(usuarios.map((u) => [u.id, u])),
        });
        setErrorCarga(false);
      })
      .catch(() => { if (activo) setErrorCarga(true); });
    return () => { activo = false; };
  }, [puede, sesion, expedientes, version, recarga]);

  const filas = useMemo(() => datos?.entradas.map((e) => {
    const cuenta = datos.usuarios.get(e.usuarioId);
    const nombre = cuenta?.nombre ?? e.usuarioId;
    const rol = e.rol ? ETIQUETA_ROL[e.rol] : "";
    const accion = ACCIONES[e.accion] ?? e.accion;
    const entidad = ENTIDADES[e.entidad] ?? e.entidad;
    const fecha = reloj.format(new Date(e.fecha));
    const indice = normalizar([nombre, cuenta?.usuario, rol, accion, entidad, e.detalle, e.entidadId, e.usuarioId, e.id].join(" "));
    return { e, nombre, rol, accion, entidad, fecha, indice };
  }) ?? [], [datos]);

  if (!puede) return <Vacio>Tu perfil no tiene acceso a la bitácora.</Vacio>;
  if (errorCarga) return <Vacio>No se pudo cargar la bitácora. <Button variant="outline" onClick={() => setRecarga(recarga + 1)}>Reintentar</Button></Vacio>;
  if (!datos) return <p role="status" className="text-sm text-muted-foreground">Cargando bitácora…</p>;

  const { desde, hasta } = filtros;
  const rangoInvalido = Boolean(desde && hasta && desde > hasta);
  const palabras = normalizar(filtros.texto).split(/\s+/);
  const visibles = filas.filter(({ e, fecha, indice }) => {
    const dia = fecha.slice(0, 10);
    return (!desde || dia >= desde) && (!hasta || dia <= hasta)
      && (filtros.usuario === "todos" || filtros.usuario === e.usuarioId)
      && (filtros.entidad === "todos" || filtros.entidad === e.entidad)
      && (filtros.accion === "todos" || filtros.accion === e.accion)
      && palabras.every((palabra) => indice.includes(palabra));
  });
  const filtrando = Object.entries(INICIAL).some(([clave, valor]) => filtros[clave as keyof typeof INICIAL] !== valor);
  function filtrar(cambios: Partial<typeof INICIAL>) {
    setFiltros((anterior) => ({ ...anterior, ...cambios }));
    setLimite(PAGINA);
  }

  function selector(clave: "usuario" | "entidad" | "accion", label: string, general: string, opciones: Map<string, string>) {
    const id = "bitacora-" + clave;
    return (
      <div className={styles.campo}>
        <Label htmlFor={id}>{label}</Label>
        <Select value={filtros[clave]} onValueChange={(valor) => filtrar({ [clave]: valor })}>
          <SelectTrigger id={id}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">{general}</SelectItem>
            {Array.from(opciones).sort((a, b) => a[1].localeCompare(b[1], "es")).map(([valor, nombre]) => (
              <SelectItem key={valor} value={valor}>{nombre}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <CabeceraPantalla titulo="Bitácora de auditoría"
        detalle={sesion.rol === "administrador"
          ? "Consulta los accesos y las operaciones registradas en este navegador. Horario de Lima."
          : "Consulta tus accesos y los cambios de tus obras. Horario de Lima."}
        accion={<Button variant="outline" onClick={() => setRecarga(recarga + 1)}><RefreshCw aria-hidden="true" /> Actualizar</Button>}
      />
      <Tarjeta className={styles.superficie}>
        <div className={styles.filtros}>
          <div className={styles.campo}>
            <Label htmlFor="bitacora-buscar">Buscar</Label>
            <div className={styles.buscador}>
              <Search aria-hidden="true" />
              <Input type="search" id="bitacora-buscar" placeholder="Nombre, detalle o código" value={filtros.texto}
                onChange={(evento) => filtrar({ texto: evento.target.value })} />
            </div>
          </div>
          <div className={styles.campo}>
            <Label htmlFor="bitacora-desde">Desde</Label>
            <Input id="bitacora-desde" type="date" value={desde} max={hasta || undefined} aria-invalid={rangoInvalido}
              onChange={(evento) => filtrar({ desde: evento.target.value })} />
          </div>
          <div className={styles.campo}>
            <Label htmlFor="bitacora-hasta">Hasta</Label>
            <Input id="bitacora-hasta" type="date" value={hasta} min={desde || undefined} aria-invalid={rangoInvalido}
              onChange={(evento) => filtrar({ hasta: evento.target.value })} />
          </div>
        </div>
        <div className={styles.filtros + " mt-3"}>
          {selector("usuario", "Usuario", "Todos los usuarios", new Map(filas.map(({ e, nombre }) => [e.usuarioId, nombre])))}
          {selector("entidad", "Entidad", "Todas las entidades", new Map(filas.map(({ e, entidad }) => [e.entidad, entidad])))}
          {selector("accion", "Acción", "Todas las acciones", new Map(filas.map(({ e, accion }) => [e.accion, accion])))}
        </div>
        <div className={styles.recuento}>
          <span role="status"><History aria-hidden="true" /> {visibles.length} de {filas.length} registros</span>
          {filtrando && <Button size="sm" variant="ghost" onClick={() => filtrar(INICIAL)}>Limpiar filtros</Button>}
        </div>
        {rangoInvalido ? <p role="alert" className="mt-4 text-sm text-destructive">La fecha final debe ser igual o posterior a la inicial.</p>
          : !visibles.length && <Vacio>{filtrando ? "Sin registros para los filtros seleccionados." : "Todavía no hay actividad registrada."}</Vacio>}
        <ol className="divide-y divide-border">
          {visibles.slice(0, limite).map(({ e, nombre, rol, accion, entidad, fecha }) => (
            <li key={e.id} className={styles.entrada}>
              <time dateTime={e.fecha}>{fmtFechaHora(fecha)}</time>
              <div>
                <strong>
                  <span className={["rechazar", "permiso", "eliminar", "conflicto"].includes(e.accion) ? "text-destructive" : "text-primary"}>{accion}</span>
                  {" · "}{entidad}
                </strong>
                <p>{e.detalle}</p>
                <details className="mt-1 text-xs text-muted-foreground">
                  <summary className="cursor-pointer py-1.5">Identificadores</summary>
                  <p>Registro · {e.id}</p>
                  <p>Entidad · {e.entidadId}</p>
                  <p>Usuario · {e.usuarioId}</p>
                </details>
              </div>
              <div>
                <strong>{nombre.split(" — ")[0]}</strong>
                {rol && <p>{rol}</p>}
              </div>
            </li>
          ))}
        </ol>
        {visibles.length > limite && (
          <div className="flex justify-center pt-3">
            <Button variant="outline" onClick={() => setLimite(limite + PAGINA)}>Mostrar más registros ({limite} de {visibles.length})</Button>
          </div>
        )}
      </Tarjeta>
    </div>
  );
}
