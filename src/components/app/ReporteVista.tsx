"use client";

/*
 * 8.6 — Generación automática del reporte para cliente y empresa.
 * Replica el formato del Excel: encabezado con logos, cuadro de paralización,
 * avance general, tabla de partidas con incidencia y metrados, personal del día,
 * registro fotográfico. Exportación a PDF (impresión) y CSV; versiones
 * «Interno» (con HH y recursos) y «Cliente» (sin costos).
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { esCopiaPendiente, reportesVigentes } from "@/lib/pwa/domain/rectificacion";
import { descargar, fmtFecha, fmtNum, fmtPct, hoyISO } from "@/lib/pwa/format";
import { AlertaTexto, EstadoChip, SyncChip, Tarjeta, FilaDato } from "./bits";
import { esperaRevisionJefe } from "@/lib/pwa/domain/revision";
import AsistenteIA from "./AsistenteIA";
import FirmaCanvas from "./FirmaCanvas";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Expediente, Partida, GrupoPartida, ReporteDiario, Firma } from "@/lib/pwa/types";

export function ReporteVista({ reporte }: { reporte: ReporteDiario }) {
  const { sesion, config, enLinea, bump } = useApp();
  const [proyecto, setProyecto] = useState<Expediente | null>(null);
  const [partidas, setPartidas] = useState<Partida[]>([]);
  const [grupos, setGrupos] = useState<GrupoPartida[]>([]);
  const [personalTodo, setPersonalTodo] = useState<Record<string, string>>({});
  const [version, setVersion] = useState<"cliente" | "interno">("cliente");
  const [fotos, setFotos] = useState<{ ev: ReporteDiario["evidencias"][0]; url: string }[]>([]);
  const [comentario, setComentario] = useState("");
  const [motivo, setMotivo] = useState("");
  const [todosReportes, setTodosReportes] = useState<ReporteDiario[]>([]);
  const [firmaAbierta, setFirmaAbierta] = useState(false);
  const [urlFirmaJefe, setUrlFirmaJefe] = useState<string | null>(null);
  const [urlFirmaCliente, setUrlFirmaCliente] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [es, pt, gs, per, rs] = await Promise.all([repo.getExpedientes(), repo.getPartidas(reporte.expedienteId), repo.getGrupos(reporte.expedienteId), repo.getPersonal(), repo.getReportes()]);
      setProyecto(es.find((p) => p.id === reporte.expedienteId) ?? es[0] ?? null);
      setPartidas(pt);
      setGrupos(gs);
      setPersonalTodo(Object.fromEntries(per.map((p) => [p.id, p.nombre])));
      setTodosReportes(rs);
      const fs: { ev: ReporteDiario["evidencias"][0]; url: string }[] = [];
      for (const ev of reporte.evidencias) {
        const b = await repo.getBlob(ev.archivoId);
        if (b) fs.push({ ev, url: URL.createObjectURL(b) });
      }
      setFotos(fs);
    })();
  }, [reporte]);

  const rectificar = async () => {
    if (!motivo.trim()) {
      toast.error("Escribe el motivo de la rectificación");
      return;
    }
    try {
      await repo.solicitarRectificacion(reporte, motivo.trim(), sesion);
      setMotivo("");
      setTodosReportes(await repo.getReportes());
      bump();
      toast.info("Rectificación enviada al Jefe de Obra");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo pedir la rectificación");
    }
  };

  const esValidado = reporte.estado === "validado" || reporte.estado === "rectificado";
  const anterior = todosReportes
    .filter((r) => r.expedienteId === reporte.expedienteId && r.frente === reporte.frente && r.numero === reporte.numero - 1)
    .find((r) => r.estado !== "rectificado" && !esCopiaPendiente(r));

  const tareasFrente = partidas.filter((p) => p.frente === reporte.frente);
  const gruposFrente = grupos.filter((g) => tareasFrente.some((t) => t.grupoId === g.id));
  const pesoFrente = gruposFrente.reduce((s, g) => s + (g.peso ?? 0), 0);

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
    const filas = [
      ["Reporte N.º", String(reporte.numero), "Fecha", fmtFecha(reporte.fecha), "Frente", reporte.frente].join(","),
      ["Código", "Partida", "Unidad", "Metrado total", "Ejecutado anterior", "Ejecutado hoy", "Acumulado", "% avance"].join(","),
      ...filasPartidas.map((f) =>
        [f.t.codigo, `"${f.t.nombre}"`, f.t.unidad ?? "", f.t.metradoTotal ?? 0, f.ant, f.hoy, Math.round(f.acum * 100) / 100, (f.pct * 100).toFixed(2) + "%"].join(",")
      ),
      "",
      ["Avance del frente", (reporte.avanceDia * 100).toFixed(3) + "%", "Acumulado", (reporte.avanceAcumulado * 100).toFixed(3) + "%"].join(","),
    ].join("\n");
    descargar(`reporte-${reporte.numero}-${reporte.frente}.csv`, filas);
    toast.success("CSV de avance descargado");
  };

  const compartir = async () => {
    const resumen = `Reporte N.º ${reporte.numero} (${fmtFecha(reporte.fecha)}) — ${reporte.frente === "civil" ? "Civil" : "Electromecánico"} · Avance día ${(reporte.avanceDia * 100).toFixed(2)} % · acumulado ${(reporte.avanceAcumulado * 100).toFixed(2)} %`;
    if (typeof navigator !== "undefined" && "share" in navigator) {
      try {
        await navigator.share({ title: `Reporte N.º ${reporte.numero}`, text: resumen });
        return;
      } catch {
        /* el usuario canceló */
      }
    }
    await navigator.clipboard?.writeText(resumen);
    toast.success("Resumen copiado al portapapeles");
  };

  const conformidad = async (estado: "conforme" | "observado", firma?: Firma) => {
    if (sesion.rol !== "cliente") {
      toast.error("Solo el usuario del cliente puede registrar conformidad");
      return;
    }
    const actualizada: ReporteDiario = {
      ...reporte,
      conformidadCliente: {
        estado,
        por: sesion.id,
        en: new Date().toISOString(),
        comentario,
        firmaId: firma?.imagenId ?? reporte.conformidadCliente.firmaId ?? null,
        firmaPorNombre: firma?.porNombre ?? reporte.conformidadCliente.firmaPorNombre ?? null,
        firmaHash: firma?.hash ?? reporte.conformidadCliente.firmaHash ?? null,
      },
    };
    await repo.guardarConOutbox("reportes", actualizada, sesion, `Conformidad del cliente: ${estado}${firma ? " con firma digital" : ""}`);
    bump();
    toast.success(estado === "conforme" ? "Conformidad registrada con firma" : "Reporte observado con comentario");
  };

  /* miniaturas de las firmas guardadas (blob → objectURL) */
  useEffect(() => {
    let u1: string | null = null;
    let u2: string | null = null;
    (async () => {
      if (reporte.firmaJefe?.imagenId) {
        const b = await repo.getBlob(reporte.firmaJefe.imagenId);
        if (b) {
          u1 = URL.createObjectURL(b);
          setUrlFirmaJefe(u1);
        }
      } else setUrlFirmaJefe(null);
      if (reporte.conformidadCliente.firmaId) {
        const b = await repo.getBlob(reporte.conformidadCliente.firmaId);
        if (b) {
          u2 = URL.createObjectURL(b);
          setUrlFirmaCliente(u2);
        }
      } else setUrlFirmaCliente(null);
    })();
    return () => {
      if (u1) URL.revokeObjectURL(u1);
      if (u2) URL.revokeObjectURL(u2);
    };
  }, [reporte.firmaJefe?.imagenId, reporte.conformidadCliente.firmaId]);

  return (
    <div className="space-y-4">
      {/* barra de acciones (no se imprime) */}
      <div className="no-print space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--heading-ink)]">Reporte diario de avance — N.º {reporte.numero}</h1>
          <div className="flex gap-2 items-center">
            {esperaRevisionJefe(reporte) ? <span className="rounded-full bg-warning/15 px-3 py-1 text-xs font-semibold text-foreground">Revisión del Jefe</span> : <EstadoChip estado={reporte.estado} />}
            <SyncChip syncEstado={reporte.syncEstado} />
          </div>
        </div>

        {sesion.rol === "supervisor_frente" && esperaRevisionJefe(reporte) && (
          <AlertaTexto>El Jefe de Obra tiene el reporte en revisión. Si te pide correcciones, podrás editarlo de nuevo.</AlertaTexto>
        )}
        <div className="flex flex-wrap gap-2">
          {sesion.rol !== "cliente" && <div className="flex rounded-full border border-stone-divider bg-card overflow-hidden p-1 gap-1 shadow-relate-sm" role="group" aria-label="Versión del reporte">
            <button className={`px-3 py-2 text-sm tap rounded-full ${version === "cliente" ? "bg-royal-signal text-white font-semibold" : "text-muted-foreground hover:bg-secondary"}`} onClick={() => setVersion("cliente")}>Versión Cliente</button>
            <button className={`px-3 py-2 text-sm tap rounded-full ${version === "interno" ? "bg-royal-signal text-white font-semibold" : "text-muted-foreground hover:bg-secondary"}`} onClick={() => setVersion("interno")}>Versión Interna</button>
          </div>}
          <Button variant="outline" className="tap" onClick={() => window.print()}>Imprimir / PDF</Button>
          <Button variant="outline" className="tap" onClick={csv}>CSV de avance</Button>
          <Button variant="outline" className="tap" onClick={compartir}>Compartir</Button>
        </div>

        {reporte.rectificadoDe && (
          <AlertaTexto>
            Rectificación del reporte {reporte.rectificadoDe}. Motivo: {reporte.motivoRectificacion}
          </AlertaTexto>
        )}

        {reporte.estado === "validado" && sesion.rol === "lider_proyecto" && proyecto?.liderId === sesion.id && (
          <Tarjeta className="space-y-2">
            <span className="text-sm font-semibold">Rectificación</span>
            {todosReportes.some((r) => r.rectificadoDe === reporte.id && esCopiaPendiente(r)) ? (
              <p className="text-xs text-muted-foreground">Ya hay una corrección pedida al Jefe de Obra. Este reporte sigue vigente hasta que la valides.</p>
            ) : (
              <>
                <Textarea className="min-h-16" aria-label="Motivo de la rectificación" placeholder="Motivo de la rectificación" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                <Button size="sm" variant="outline" className="tap" onClick={rectificar}>Pedir rectificación</Button>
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
                  <span className="text-xs text-muted-foreground">Comentario (opcional para conformidad; requerido para observar)</span>
                  <AsistenteIA
                    compacto
                    tarea="conformidad"
                    contexto={{ numero: reporte.numero, fecha: reporte.fecha, frente: reporte.frente, avanceDia: reporte.avanceDia }}
                    onAplicar={setComentario}
                  />
                </div>
                <Textarea className="min-h-16" placeholder="Comentario (opcional para conformidad; requerido para observar)" value={comentario} onChange={(e) => setComentario(e.target.value)} aria-label="Comentario de conformidad" />
                <div className="flex gap-2">
                  <Button size="sm" variant="success" className="tap" onClick={() => setFirmaAbierta(true)} disabled={reporte.conformidadCliente.estado === "pendiente" && enLinea === false}>✎ Firmar y dar conformidad</Button>
                  <Button size="sm" variant="outline-danger" className="tap" onClick={() => { if (!comentario.trim()) { toast.error("Describe la observación"); return; } void conformidad("observado"); }} disabled={!enLinea}>Observar</Button>
                </div>
                <FirmaCanvas
                  abierto={firmaAbierta}
                  onCerrar={() => setFirmaAbierta(false)}
                  titulo="Firma de conformidad del cliente"
                  subtitulo="Tu firma queda guardada offline junto al reporte y su código de verificación."
                  onFirmar={async (dataUrl) => {
                    const archivoId = `firma-conf-${reporte.id}`;
                    const [meta, b64] = dataUrl.split(",");
                    const mime = /:(.*?);/.exec(meta)?.[1] ?? "image/png";
                    const bin = atob(b64);
                    const arr = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
                    await repo.guardarBlob(archivoId, new Blob([arr], { type: mime }));
                    const { hashEntidad } = await import("@/lib/pwa/domain/verificacion");
                    const firma: Firma = {
                      imagenId: archivoId,
                      por: sesion.id,
                      porNombre: sesion.nombre,
                      rol: sesion.rol,
                      en: new Date().toISOString(),
                      hash: await hashEntidad("firma", [reporte.id, sesion.id, archivoId, "conformidad"]),
                    };
                    setFirmaAbierta(false);
                    await conformidad("conforme", firma);
                  }}
                />
                {!enLinea && <p className="text-xs text-muted-foreground">↻ La conformidad se registra localmente y se sincronizará al reconectar.</p>}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Pendiente de conformidad del supervisor del cliente.</p>
            )}
          </Tarjeta>
        )}
      </div>

      {/* ============ documento imprimible ============ */}
        <div className="print-area border border-stone-divider rounded-xl p-4 md:p-6 space-y-5 bg-white text-[13px] shadow-relate-sm">
        {/* encabezado */}
        <div className="flex items-start justify-between gap-3 border-b pb-3">
          <img src="/assets/logo-lce.png" alt="Logo LCE Ingeniería y Construcción S.A.C." className="logo-grayscale h-14 w-auto" />
          <div className="text-center flex-1">
            <div className="font-semibold">REPORTE DIARIO DE AVANCE DE OBRA</div>
            <div className="text-xs">{proyecto?.nombre}</div>
            <div className="text-[11px] text-muted-foreground">
              {version === "interno" ? "Versión interna (con HH y recursos)" : "Versión cliente (sin costos)"}
            </div>
          </div>
          <div className="border border-stone-divider rounded-lg px-2 py-1 text-[10px] text-center w-24">
            <div className="font-semibold">LOGO CLIENTE</div>
            <div className="text-muted-foreground">marcador</div>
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
              <th>Elaborado por</th><td>{personalTodo[reporte.autorId ?? reporte.creadoPor ?? ""] ?? reporte.autorId ?? reporte.creadoPor}</td>
            </tr>
          </tbody>
        </table>

        {/* cuadro de paralización */}
        <div>
          <div className="font-semibold mb-1">Paralización de labores</div>
          <table className="print-table w-full" aria-label="Paralizaciones del día">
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
          </table>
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
        <p className="text-[10px] text-muted-foreground">
          Los porcentajes corresponden al frente {reporte.frente === "civil" ? "civil y montaje" : "electromecánico"} medidos sobre su propio alcance; el avance total de la obra se calcula ponderado por el peso económico de cada frente (≈ 50 % + 50 %).
        </p>

        {/* tabla de partidas */}
        <div>
          <div className="font-semibold mb-1">Avance por partida (frente {reporte.frente === "civil" ? "civil y montaje" : "electromecánico"})</div>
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
                  {version === "interno" && <td className="tnum">{fmtPct((f.t.pesoEnGrupo ?? 0) * pesoFrente, 2)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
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
        {reporte.resumenEjecutivo ? (
          <div className="rounded-lg border border-stone-divider p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Resumen ejecutivo del día</div>
            <p className="mt-1">{reporte.resumenEjecutivo}</p>
          </div>
        ) : null}

        {/* pie con logos y firma */}
        <div className="border-t pt-3 flex items-end justify-between gap-3 text-[11px]">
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

void FilaDato;
