"use client";

/*
 * 8.6 — Generación automática del reporte para cliente y empresa.
 * Replica el formato del Excel: encabezado con logos, cuadro de paralización,
 * avance general, tabla de partidas con incidencia y metrados, personal del día,
 * registro fotográfico. Exportación a PDF (impresión) y CSV; versiones
 * «Interno» (con HH y recursos) y «Cliente» (sin costos).
 */
import { useEffect, useRef, useState } from "react";
import { Download, Printer, Share2 } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { esCopiaPendiente, reportesVigentes } from "@/lib/pwa/domain/rectificacion";
import { descargar, fmtFecha, fmtNum, fmtPct, hoyISO } from "@/lib/pwa/format";
import { AlertaTexto, CabeceraPantalla, EstadoChip, SyncChip, Tarjeta, Vacio } from "./bits";
import { DecisionReporte } from "./BandejaValidacion";
import { crearCsv } from "./datosOficina";
import { puedeVerExpediente, puedeVerReporte } from "@/lib/pwa/domain/permisos";
import styles from "./Reportes.module.css";
import { esperaRevisionJefe } from "@/lib/pwa/domain/revision";
import AsistenteIA from "./AsistenteIA";
import FirmaCanvas from "./FirmaCanvas";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Expediente, Partida, GrupoPartida, ReporteDiario, Firma } from "@/lib/pwa/types";

export function ReporteVista({ reporte: inicial }: { reporte: ReporteDiario }) {
  const { sesion, enLinea, bump } = useApp();
  const [reporte, setReporte] = useState(inicial);
  const [error, setError] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const ocupado = useRef(false);
  const [proyecto, setProyecto] = useState<Expediente | null>(null);
  const [partidas, setPartidas] = useState<Partida[]>([]);
  const [grupos, setGrupos] = useState<GrupoPartida[]>([]);
  const [personalTodo, setPersonalTodo] = useState<Record<string, string>>({});
  const [version, setVersion] = useState<"cliente" | "interno">(sesion.rol === "lider_proyecto" ? "interno" : "cliente");
  const [fotos, setFotos] = useState<{ ev: ReporteDiario["evidencias"][0]; url: string }[]>([]);
  const [comentario, setComentario] = useState("");
  const [motivo, setMotivo] = useState("");
  const [todosReportes, setTodosReportes] = useState<ReporteDiario[]>([]);
  const [firmaAbierta, setFirmaAbierta] = useState(false);
  const [urlFirmaJefe, setUrlFirmaJefe] = useState<string | null>(null);
  const [urlFirmaCliente, setUrlFirmaCliente] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;
    const urls: string[] = [];
    (async () => {
      const obra = await repo.getExpediente(reporte.expedienteId);
      if (!obra || !puedeVerExpediente(sesion, obra)) throw new Error("Obra no disponible");
      const [pt, gs, per, rs, usuarios] = await Promise.all([
        repo.getPartidas(obra.id), repo.getGrupos(obra.id), sesion.rol === "cliente" ? [] : repo.getPersonal(),
        repo.getReportes(), sesion.rol === "cliente" ? [] : repo.getUsuarios(),
      ]);
      if (!activo) return;
      setProyecto(obra);
      setPartidas(pt);
      setGrupos(gs);
      setPersonalTodo(Object.fromEntries([...per, ...usuarios].map((p) => [p.id, p.nombre])));
      setTodosReportes(rs.filter((r) => r.expedienteId === obra.id && puedeVerReporte(sesion, r)));
      const fs: { ev: ReporteDiario["evidencias"][0]; url: string }[] = [];
      for (const ev of reporte.evidencias) {
        const b = await repo.getBlob(ev.archivoId);
        if (!activo) return;
        if (b) {
          const url = URL.createObjectURL(b);
          urls.push(url);
          fs.push({ ev, url });
        }
      }
      setFotos(fs);
    })().catch(() => { if (activo) setError(true); });
    return () => {
      activo = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [reporte, sesion]);

  const rectificar = async () => {
    if (!motivo.trim()) {
      toast.error("Escribe el motivo de la rectificación");
      return;
    }
    if (ocupado.current) return;
    ocupado.current = true;
    setGuardando(true);
    try {
      const copia = await repo.solicitarRectificacion(reporte, motivo.trim(), sesion);
      setMotivo("");
      setTodosReportes((previos) => [...previos, copia]);
      bump();
      toast.info("Rectificación enviada al Jefe de Obra");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo pedir la rectificación");
    } finally {
      ocupado.current = false;
      setGuardando(false);
    }
  };

  const esValidado = reporte.estado === "validado" || reporte.estado === "rectificado";
  const anterior = todosReportes
    .filter((r) => r.expedienteId === reporte.expedienteId && r.frente === reporte.frente && r.numero === reporte.numero - 1)
    .find((r) => r.estado !== "rectificado" && !esCopiaPendiente(r));

  const tareasFrente = partidas.filter((p) => p.frente === reporte.frente);
  const gruposFrente = grupos.filter((g) => tareasFrente.some((t) => t.grupoId === g.id));
  const pesoGrupo = new Map(gruposFrente.map((g) => [g.id, g.peso ?? 0]));

  const filasPartidas = tareasFrente.map((t) => {
    const hoy = reporte.avances.find((a) => a.partidaId === t.id)?.metradoDia ?? 0;
    const ant = anterior?.avances.find((a) => a.partidaId === t.id)?.metradoDia ?? 0;
    /* del propio día cuenta este reporte, no su original ni su corrección */
    const acum = [...reportesVigentes(todosReportes).filter((r) => r.numero < reporte.numero), reporte]
      .filter((r) => r.expedienteId === reporte.expedienteId && r.frente === reporte.frente)
      .reduce((s, r) => s + (r.avances.find((a) => a.partidaId === t.id)?.metradoDia ?? 0), 0);
    return { t, ant, hoy, acum, pct: t.metradoTotal ? Math.min(1, acum / t.metradoTotal) : 0 };
  });

  const csv = () => {
    const filas = crearCsv([
      ["Expediente", proyecto?.codigo, "Orden de compra", proyecto?.adjudicacion.oc],
      ["Reporte N.º", reporte.numero, "Fecha", fmtFecha(reporte.fecha), "Frente", reporte.frente],
      ["Código", "Partida", "Unidad", "Metrado total", "Ejecutado anterior", "Ejecutado hoy", "Acumulado", "% avance"],
      ...filasPartidas.map((f) =>
        [f.t.codigo, f.t.nombre, f.t.unidad ?? "", f.t.metradoTotal ?? 0, f.ant, f.hoy, Math.round(f.acum * 100) / 100, (f.pct * 100).toFixed(2) + "%"]
      ),
      [],
      ["Avance del frente", (reporte.avanceDia * 100).toFixed(3) + "%", "Acumulado", (reporte.avanceAcumulado * 100).toFixed(3) + "%"],
    ]);
    descargar(`reporte-${proyecto?.codigo}-${reporte.numero}-${reporte.frente}.csv`, filas);
    toast.success("CSV de avance descargado");
  };

  const compartir = async () => {
    const resumen = `Reporte N.º ${reporte.numero} (${fmtFecha(reporte.fecha)}) — ${reporte.frente === "civil" ? "Civil" : "Electromecánico"} · Avance día ${(reporte.avanceDia * 100).toFixed(2)} % · acumulado ${(reporte.avanceAcumulado * 100).toFixed(2)} %`;
    if (typeof navigator !== "undefined" && "share" in navigator) {
      try {
        await navigator.share({ title: `Reporte N.º ${reporte.numero}`, text: resumen });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(resumen);
      toast.success("Resumen copiado al portapapeles");
    } catch {
      toast.error("No se pudo copiar el resumen. Puedes descargar el reporte en PDF o CSV.");
    }
  };

  const conformidad = async (estado: "conforme" | "observado", firma?: Firma) => {
    if (sesion.rol !== "cliente") {
      toast.error("Solo el usuario del cliente puede registrar conformidad");
      return;
    }
    if (ocupado.current || (estado === "conforme" && !firma)) return;
    ocupado.current = true;
    setGuardando(true);
    try {
      const vigente = await repo.getReporte(reporte.id);
      if (!vigente || vigente.estado !== "validado" || vigente.versionLocal !== reporte.versionLocal ||
        vigente.conformidadCliente.estado !== "pendiente" || !proyecto || !puedeVerExpediente(sesion, proyecto)) {
        throw new Error("Este reporte cambió. Vuelve a abrirlo desde el portal.");
      }
      const actualizada: ReporteDiario = {
        ...vigente,
        conformidadCliente: {
          estado, por: sesion.id, en: new Date().toISOString(), comentario: comentario.trim(),
          firmaId: firma?.imagenId ?? null, firmaPorNombre: firma?.porNombre ?? null, firmaHash: firma?.hash ?? null,
        },
      };
      const guardado = await repo.guardarConOutbox("reportes", actualizada, sesion, `Conformidad del cliente: ${estado}${firma ? " con firma digital" : ""}`);
      setReporte(guardado);
      bump();
      toast.success(estado === "conforme" ? "Conformidad registrada con firma" : "Reporte observado con comentario");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo registrar la conformidad.");
    } finally {
      ocupado.current = false;
      setGuardando(false);
    }
  };

  /* miniaturas de las firmas guardadas (blob → objectURL) */
  useEffect(() => {
    let u1: string | null = null;
    let u2: string | null = null;
    let activo = true;
    setUrlFirmaJefe(null);
    setUrlFirmaCliente(null);
    (async () => {
      if (reporte.firmaJefe?.imagenId) {
        const b = await repo.getBlob(reporte.firmaJefe.imagenId);
        if (!activo) return;
        if (b) {
          u1 = URL.createObjectURL(b);
          setUrlFirmaJefe(u1);
        }
      } else setUrlFirmaJefe(null);
      if (reporte.conformidadCliente.firmaId) {
        const b = await repo.getBlob(reporte.conformidadCliente.firmaId);
        if (!activo) return;
        if (b) {
          u2 = URL.createObjectURL(b);
          setUrlFirmaCliente(u2);
        }
      } else setUrlFirmaCliente(null);
    })().catch(() => { if (activo) toast.error("No se pudo cargar la firma del reporte."); });
    return () => {
      activo = false;
      if (u1) URL.revokeObjectURL(u1);
      if (u2) URL.revokeObjectURL(u2);
    };
  }, [reporte.firmaJefe?.imagenId, reporte.conformidadCliente.firmaId]);

  if (error) return <Vacio>No se pudo abrir el documento. Vuelve a consultar la obra.</Vacio>;
  if (!proyecto) return <p role="status">Preparando el reporte…</p>;

  return (
    <div className="min-w-0 space-y-4">
      {/* barra de acciones (no se imprime) */}
      <div className="no-print space-y-3">
        <CabeceraPantalla titulo={`Reporte diario N.º ${reporte.numero}`}
          detalle={`${proyecto.codigo} · ${proyecto.adjudicacion.oc} · ${fmtFecha(reporte.fecha)} · ${reporte.frente === "civil" ? "Civil y montaje" : "Electromecánico"}`}
          accion={<div className="flex flex-wrap items-center gap-2">
            <EstadoChip estado={esperaRevisionJefe(reporte) ? "revision_jefe" : reporte.estado === "borrador" && reporte.notaJefe ? "devuelto" : reporte.estado} />
            <SyncChip syncEstado={reporte.syncEstado} />
          </div>} />
        {sesion.rol === "lider_proyecto" && reporte.estado === "enviado" && (
          <Tarjeta className="flex flex-wrap items-center justify-between gap-3">
            <a href="#/validar" className="text-sm font-semibold text-primary hover:underline">Volver a la bandeja de validación</a>
            <DecisionReporte reporte={reporte} obra={proyecto} alResolver={() => { window.location.hash = "#/validar"; }} />
          </Tarjeta>
        )}

        {sesion.rol === "supervisor_frente" && esperaRevisionJefe(reporte) && (
          <AlertaTexto>El Jefe de Obra tiene el reporte en revisión. Si te pide correcciones, podrás editarlo de nuevo.</AlertaTexto>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {sesion.rol !== "cliente" && <div className="mr-auto flex rounded-xl border border-border bg-card p-1 gap-1" role="group" aria-label="Versión del reporte">
            <Button size="sm" className="tap" aria-pressed={version === "cliente"} variant={version === "cliente" ? "default" : "ghost"} onClick={() => setVersion("cliente")}>Versión cliente</Button>
            <Button size="sm" className="tap" aria-pressed={version === "interno"} variant={version === "interno" ? "default" : "ghost"} onClick={() => setVersion("interno")}>Versión interna</Button>
          </div>}
          <Button variant="outline" size="sm" className="tap" onClick={() => window.print()}><Printer aria-hidden="true" />Imprimir / PDF</Button>
          <Button variant="outline" size="sm" className="tap" onClick={csv}><Download aria-hidden="true" />CSV de avance</Button>
          <Button variant="outline" size="sm" className="tap" onClick={compartir}><Share2 aria-hidden="true" />Compartir</Button>
        </div>

        {reporte.rectificadoDe && sesion.rol !== "cliente" && (
          <AlertaTexto>
            <a className="font-semibold underline" href={`#/reporte/${reporte.rectificadoDe}`}>Ver reporte original</a> · {reporte.motivoRectificacion}
          </AlertaTexto>
        )}

        {reporte.estado === "validado" && sesion.rol === "lider_proyecto" && proyecto?.liderId === sesion.id && (
          <Tarjeta className="space-y-2">
            <span className="text-sm font-semibold">Rectificación</span>
            {todosReportes.some((r) => r.rectificadoDe === reporte.id && esCopiaPendiente(r)) ? (
              <p className="text-xs text-muted-foreground">Ya hay una corrección pedida al Jefe de Obra. Este reporte sigue vigente hasta que la valides.</p>
            ) : (
              <>
                <Label htmlFor="rectificar-motivo">Motivo de la rectificación</Label>
                <Textarea id="rectificar-motivo" required placeholder="Indica la partida y el dato que debe corregirse" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                <Button size="sm" variant="outline" className="tap" onClick={rectificar} disabled={guardando || !motivo.trim()}>Pedir rectificación</Button>
              </>
            )}
          </Tarjeta>
        )}

        {/* conformidad del cliente */}
        {esValidado && (
          <Tarjeta className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-sm font-semibold">Conformidad del cliente</span>
              <EstadoChip estado={reporte.conformidadCliente.estado} />
            </div>
            {reporte.conformidadCliente.estado !== "pendiente" ? (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  {reporte.conformidadCliente.estado === "conforme" ? "Conforme" : "Observado"} por {reporte.conformidadCliente.firmaPorNombre ?? reporte.conformidadCliente.por} el {fmtFecha(reporte.conformidadCliente.en?.slice(0, 10) ?? "")}. {reporte.conformidadCliente.comentario}
                </p>
                {urlFirmaCliente && (
                  <div className="flex items-center gap-2 flex-wrap">
                    { }
                    <img src={urlFirmaCliente} alt="Firma del supervisor del cliente" className="h-14 rounded-lg border border-border bg-white" />
                    <span className="text-[11px] tnum text-muted-foreground">Firma digital · verificación {reporte.conformidadCliente.firmaHash?.slice(0, 16) ?? "—"}…</span>
                  </div>
                )}
              </div>
            ) : sesion.rol === "cliente" ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="cliente-comentario">Comentario de conformidad</Label>
                  <AsistenteIA
                    compacto
                    tarea="conformidad"
                    contexto={{ numero: reporte.numero, fecha: reporte.fecha, frente: reporte.frente, avanceDia: reporte.avanceDia }}
                    onAplicar={setComentario}
                  />
                </div>
                <Textarea id="cliente-comentario" aria-describedby="cliente-ayuda" placeholder="Describe lo que verificaste en el reporte" value={comentario} onChange={(e) => setComentario(e.target.value)} disabled={guardando} />
                <p id="cliente-ayuda" className="text-xs text-muted-foreground">Para observar el reporte debes indicar el motivo.</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="success" className="tap" onClick={() => setFirmaAbierta(true)} disabled={!enLinea || guardando}>Firmar y dar conformidad</Button>
                  <Button size="sm" variant="outline-danger" className="tap" onClick={() => void conformidad("observado")} disabled={!enLinea || guardando || !comentario.trim()}>Observar</Button>
                </div>
                <FirmaCanvas
                  abierto={firmaAbierta}
                  onCerrar={() => setFirmaAbierta(false)}
                  titulo="Firma de conformidad del cliente"
                  subtitulo="Tu firma queda guardada offline junto al reporte y su código de verificación."
                  onFirmar={async (dataUrl) => {
                    try {
                      const archivoId = `firma-conf-${reporte.id}-${Date.now()}`;
                      const [meta, b64] = dataUrl.split(",");
                      const mime = /:(.*?);/.exec(meta)?.[1] ?? "image/png";
                      const bin = atob(b64);
                      const arr = new Uint8Array(bin.length);
                      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
                      await repo.guardarBlob(archivoId, new Blob([arr], { type: mime }));
                      const { hashEntidad } = await import("@/lib/pwa/domain/verificacion");
                      const firma: Firma = {
                        imagenId: archivoId, por: sesion.id, porNombre: sesion.nombre, rol: sesion.rol,
                        en: new Date().toISOString(),
                        hash: await hashEntidad("firma", [reporte.id, sesion.id, archivoId, "conformidad"]),
                      };
                      setFirmaAbierta(false);
                      await conformidad("conforme", firma);
                    } catch {
                      toast.error("No se pudo guardar la firma. Inténtalo de nuevo.");
                    }
                  }}
                />
                {!enLinea && <p className="text-xs text-muted-foreground">Recupera la conexión para firmar u observar este reporte.</p>}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Pendiente de conformidad del supervisor del cliente.</p>
            )}
          </Tarjeta>
        )}
      </div>

      {/* ============ documento imprimible ============ */}
        <div className={`print-area min-w-0 p-4 md:p-6 space-y-5 text-[13px] shadow-relate-sm ${styles.documento}`}>
        {/* encabezado */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
          <img src="/assets/logo-lce.png" alt="Logo LCE Ingeniería y Construcción S.A.C." className="h-auto w-28 rounded bg-white p-1 md:w-36" />
          <div className="text-center flex-1">
            <div className="font-semibold">REPORTE DIARIO DE AVANCE DE OBRA</div>
            <div className="text-xs">{proyecto?.nombre}</div>
            <div className="text-[11px] text-muted-foreground">
              {version === "interno" ? "Versión interna (con HH y recursos)" : "Versión cliente (sin costos)"}
            </div>
          </div>
          <div className="text-sm md:text-right">
            <div className="font-semibold">{proyecto.adjudicacion.cliente}</div>
            <div className="text-xs text-muted-foreground">{proyecto.codigo}</div>
          </div>
        </div>

        {/* datos generales */}
        <table className="print-table w-full" aria-label="Datos generales del reporte">
          <tbody>
            <tr>
              <th className="w-1/6">Orden de compra</th><td>{proyecto?.adjudicacion.oc}</td>
              <th className="w-1/6">Duración</th><td>{proyecto?.adjudicacion.plazoDias} días calendario</td>
            </tr>
            <tr>
              <th>Inicio de obra</th><td>{fmtFecha(proyecto?.adjudicacion.fechaInicioPrevista)}</td>
              <th>Fin programado</th><td>{fmtFecha(finEstimado(proyecto?.adjudicacion.fechaInicioPrevista, proyecto?.adjudicacion.plazoDias))}</td>
            </tr>
            <tr>
              <th>Fecha del reporte</th><td>{fmtFecha(reporte.fecha)}</td>
              <th>N.º de reporte</th><td>{reporte.numero} — {reporte.frente === "civil" ? "Civil y montaje" : "Electromecánico"}</td>
            </tr>
            <tr>
              <th>Clima</th><td>{reporte.clima.condicion}{reporte.clima.nota ? ` — ${reporte.clima.nota}` : ""}</td>
              <th>Elaborado por</th><td>{personalTodo[reporte.autorId ?? reporte.creadoPor ?? ""] ?? reporte.firmaJefe?.porNombre ?? "Equipo de obra"}</td>
            </tr>
          </tbody>
        </table>

        {/* cuadro de paralización */}
        <div>
          <div className="font-semibold mb-1">Paralización de labores</div>
          <div className="overflow-x-auto print:overflow-visible"><table className="print-table w-full" aria-label="Paralizaciones del día">
            <thead>
              <tr><th>Inicio</th><th>Fin</th><th>Motivo</th><th>Horas</th><th>Nota</th></tr>
            </thead>
            <tbody>
              {reporte.paralizaciones.length ? (
                reporte.paralizaciones.map((p, i) => (
                  <tr key={i}>
                    <td className="tnum">{p.inicio}</td><td className="tnum">{p.fin}</td>
                    <td>{etiquetaMotivo(p.motivo)}</td><td className="tnum">{fmtNum(p.horas, 1)}</td><td>{p.nota}</td>
                  </tr>
                ))
              ) : (
                <tr><td colSpan={5} className="text-center text-muted-foreground">Sin paralización</td></tr>
              )}
            </tbody>
          </table></div>
        </div>

        {/* avance del frente (ponderado a la obra) */}
        <table className="print-table w-full" aria-label="Avance del frente">
          <tbody>
            <tr>
              <th>Avance acumulado del frente</th><td className="tnum">{fmtPct(reporte.avanceAcumulado, 3)}</td>
              <th>Avance anterior</th><td className="tnum">{fmtPct(anterior?.avanceAcumulado ?? 0, 3)}</td>
              <th>Avance del día</th><td className="tnum">{fmtPct(reporte.avanceDia, 3)}</td>
            </tr>
          </tbody>
        </table>
        <p className="text-xs text-muted-foreground">
          El avance indica cuánto aporta este frente al total de la obra según los pesos de las partidas.
        </p>

        {/* tabla de partidas */}
        <div>
          <div className="font-semibold mb-1">Avance por partida (frente {reporte.frente === "civil" ? "civil y montaje" : "electromecánico"})</div>
          <div className={styles.tabla} tabIndex={0} role="region" aria-label="Metrados por partida">
          <table className="print-table w-full" aria-label="Avance por partida">
            <thead>
              <tr>
                <th>Ítem</th><th className="text-left">Descripción</th><th>Und.</th>
                <th>Metrado total</th><th>Ejec. anterior</th><th>Ejec. hoy</th><th>Acumulado</th><th>% avance</th>
                {version === "interno" && <th>Incidencia</th>}
              </tr>
            </thead>
            <tbody>
              {filasPartidas.map((f) => (
                <tr key={f.t.id}>
                  <td className="tnum">{f.t.codigo}</td>
                  <td className="text-left">{f.t.nombre}</td>
                  <td className="tnum">{f.t.unidad}</td>
                  <td className="tnum">{fmtNum(f.t.metradoTotal ?? 0)}</td>
                  <td className="tnum">{fmtNum(f.ant)}</td>
                  <td className="tnum">{fmtNum(f.hoy)}</td>
                  <td className="tnum">{fmtNum(f.acum)}</td>
                  <td className="tnum">{fmtPct(f.pct, 1)}</td>
                  {version === "interno" && <td className="tnum">{fmtPct((f.t.pesoEnGrupo ?? 0) * (pesoGrupo.get(f.t.grupoId) ?? 0), 2)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>

        {/* personal del día (solo versión interna) */}
        {version === "interno" && (
          <div>
            <div className="font-semibold mb-1">Personal del día (staff y cuadrilla)</div>
            <table className="print-table w-full" aria-label="Personal del día">
              <thead>
                <tr><th className="w-1/2">Nombre</th><th>Categoría</th><th>HH</th></tr>
              </thead>
              <tbody>
                {reporte.personal.map((p) => (
                  <tr key={p.personalId}>
                    <td>{personalTodo[p.personalId] ?? p.personalId}</td>
                    <td>{p.rolEnObra || "—"}</td>
                    <td className="tnum">{fmtNum(p.horas, 1)}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={2} className="text-right font-semibold">Total HH</td>
                  <td className="tnum font-semibold">{fmtNum(reporte.personal.reduce((s, p) => s + p.horas, 0), 1)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {/* seguridad y observaciones */}
        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          <div>
            <div className="font-semibold">Seguridad</div>
            <div>Charla de 5 minutos: {reporte.seguridad.charla5min ? "Sí" : "No"} · Incidentes: {reporte.seguridad.incidentes}</div>
            {reporte.seguridad.observaciones && <div className="text-muted-foreground">{reporte.seguridad.observaciones}</div>}
          </div>
          {version === "interno" && (reporte.recursos.materiales.length > 0 || reporte.recursos.equipos.length > 0) && (
            <div>
              <div className="font-semibold">Recursos del día</div>
              <div>{reporte.recursos.materiales.length} material(es) · {reporte.recursos.equipos.length} equipo(s)</div>
            </div>
          )}
        </div>

        {/* registro fotográfico */}
        {fotos.length > 0 && (
          <div>
            <div className="font-semibold mb-1">Registro fotográfico</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {fotos.map(({ ev, url }) => (
                <figure key={ev.id} className="border border-stone-divider rounded-lg overflow-hidden shadow-relate-sm">
                  <img src={url} alt={ev.pie || "Evidencia fotográfica"} className="w-full h-32 object-cover" />
                  <figcaption className="p-2 text-[11px]">
                    <div className="tnum text-muted-foreground">{fmtFecha(ev.tomadaEn.slice(0, 10))} {ev.tomadaEn.slice(11, 16)}</div>
                    <div>{ev.pie || "Evidencia"}</div>
                    <div className="text-muted-foreground">Partida: {partidas.find((p) => p.id === ev.partidaId)?.codigo ?? "—"}</div>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        )}

        {/* resumen ejecutivo del día (IA o manual) */}
        {version === "interno" && reporte.resumenEjecutivo ? (
          <div className="rounded-lg border border-stone-divider p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Resumen ejecutivo del día</div>
            <p className="mt-1">{reporte.resumenEjecutivo}</p>
          </div>
        ) : null}

        {/* pie con logos y firma */}
        <div className="border-t pt-3 flex flex-wrap items-end justify-between gap-3 text-[11px]">
          <img src="/assets/logo-lce.png" alt="Logo LCE" className="logo-grayscale h-10 w-auto" />
          {urlFirmaJefe && (
            <div className="text-center shrink-0">
              { }
              <img src={urlFirmaJefe} alt="Firma del responsable del envío" className="h-12 mx-auto" />
              <div className="border-t w-40 pt-1">Firma del responsable<br /><span className="text-muted-foreground">{reporte.firmaJefe?.porNombre ?? ""}</span></div>
            </div>
          )}
          <div className="text-center flex-1">
            <div className="border-t w-48 mx-auto pt-1">Conformidad del cliente</div>
            <div className="text-muted-foreground">
              {reporte.conformidadCliente.estado === "conforme" ? "Conforme" : reporte.conformidadCliente.estado === "observado" ? "Observado" : "Pendiente"}
            </div>
          </div>
          <div className="text-right text-muted-foreground">
            Generado {fmtFecha(hoyISO())} · PWA offline-first<br />
            Datos de demostración
          </div>
        </div>
      </div>
    </div>
  );
}

function finEstimado(inicio?: string, dias?: number): string {
  if (!inicio || !dias) return "—";
  const d = new Date(inicio + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias - 1);
  return d.toISOString().slice(0, 10);
}
function etiquetaMotivo(m: string): string {
  return ({
    tormenta_electrica: "Tormenta eléctrica",
    lluvia: "Lluvia",
    coordinacion_cliente: "Coordinación con el cliente",
    falta_permiso: "Falta de permiso",
    otros: "Otros",
  } as Record<string, string>)[m] ?? m;
}
