"use client";

/*
 * H8/Cliente — Portal del cliente (solo lectura): expedientes compartidos,
 * reportes validados, Curva S y conformidad por reporte.
 */
import { useEffect, useState } from "react";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { filtroExpedientesPorRol } from "@/lib/pwa/domain/permisos";
import { construirCurvaS } from "@/lib/pwa/domain/curvaS";
import { fmtPct, fmtFecha, fmtNum } from "@/lib/pwa/format";
import { Cifra, Bloque, BarraAvance, CabeceraPantalla, CurvaSGrafico, EstadoChip, Tarjeta, Vacio } from "./bits";
import { Button } from "@/components/ui/button";
import { GraficoDonut } from "./charts";
import type { Expediente, LineaBase, ReporteDiario } from "@/lib/pwa/types";

export default function PortalCliente() {
  const { sesion, hoy, version } = useApp();
  const [expedientes, setExpedientes] = useState<Expediente[]>([]);
  const [sel, setSel] = useState("");
  const [reportes, setReportes] = useState<ReporteDiario[]>([]);
  const [lb, setLb] = useState<LineaBase | null>(null);

  useEffect(() => {
    let vigente = true;
    (async () => {
      const es = await repo.getExpedientes();
      if (!vigente) return;
      const visibles = filtroExpedientesPorRol(sesion, es);
      setExpedientes(visibles);
      setSel((actual) => visibles.some((e) => e.id === actual) ? actual : visibles[0]?.id ?? "");
    })();
    return () => { vigente = false; };
  }, [sesion, version]);

  useEffect(() => {
    if (!sel) return;
    let vigente = true;
    (async () => {
      const [lbV, rs] = await Promise.all([repo.getLineaBaseVigente(sel), repo.getReportes()]);
      if (!vigente) return;
      setLb(lbV ?? null);
      setReportes(rs.filter((r) => r.expedienteId === sel && r.estado === "validado"));
    })();
    return () => { vigente = false; };
  }, [sel, version]);

  const validados = reportes.filter((r) => r.expedienteId === sel).sort((a, b) => b.numero - a.numero);
  const curva = lb?.expedienteId === sel ? construirCurvaS(lb, validados) : null;
  const exp = expedientes.find((e) => e.id === sel);

  /* gráficos del portal */
  const donutConformidad = (["conforme", "observado", "pendiente"] as const).map((e) => ({
    etiqueta: e === "conforme" ? "Conforme" : e === "observado" ? "Observado" : "Pendiente",
    valor: validados.filter((r) => r.conformidadCliente.estado === e).length,
    color: e === "conforme" ? "#16ca2e" : e === "observado" ? "#f26052" : "#94a3b8",
  }));
  const frentes = ["civil", "electromecanico"] as const;

  return (
    <div className="space-y-6">
      <CabeceraPantalla titulo={exp?.nombre ?? "Mis obras"}
        detalle={exp ? `${exp.codigo} · ${exp.adjudicacion.oc}` : "Aquí verás las obras compartidas con tu cuenta."}
        accion={exp && <Button asChild variant="outline"><a href={`#/curva-s/${exp.id}`}>Abrir Curva S</a></Button>}
      />

      {expedientes.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {expedientes.map((e) => (
            <button key={e.id} onClick={() => setSel(e.id)} className={`estado ${sel === e.id ? "estado-validado" : ""}`}>
              {e.codigo}
            </button>
          ))}
        </div>
      )}

      {curva && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Cifra etiqueta="Reportes validados" valor={validados.length} />
          <Cifra etiqueta="Avance validado" valor={fmtPct(curva.realAcumUltimoValidado ?? 0)} />
          <Cifra etiqueta="IDC" valor={curva.idcActual?.toFixed(2) ?? "—"} sub={curva.etiqueta} />
          <Cifra etiqueta="Conformidades" valor={`${validados.filter((r) => r.conformidadCliente.estado === "conforme").length}/${validados.length}`} />
        </div>
      )}

      {curva && (
        <div className="grid lg:grid-cols-3 gap-4">
          <Bloque titulo="Curva S — programado vs. real" desc="Pasa el cursor o toca un día para ver el detalle" className="lg:col-span-2">
            <Tarjeta>
              <CurvaSGrafico puntos={curva.puntos} alto={220} compacto />
            </Tarjeta>
          </Bloque>
          <Bloque titulo="Conformidad de reportes" desc="Sobre reportes validados">
            <Tarjeta>
              <GraficoDonut datos={donutConformidad} centroTitulo="Validados" />
            </Tarjeta>
          </Bloque>
        </div>
      )}

      {curva && (
        <Tarjeta className="space-y-4">
          <div className="font-semibold text-sm">Avance validado por frente</div>
          {frentes.map((f) => {
            const ult = validados.filter((r) => r.frente === f).sort((a, b) => b.numero - a.numero)[0];
            return (
              <div key={f}>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-muted-foreground">{f === "civil" ? "Civil y montaje" : "Electromecánico"}</span>
                  <span className="tnum font-semibold">{ult ? fmtPct(ult.avanceAcumulado) : "0.0 %"}</span>
                </div>
                <BarraAvance frac={ult?.avanceAcumulado ?? 0} />
              </div>
            );
          })}
        </Tarjeta>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Reportes validados</h2>
        {validados.length === 0 ? (
          <Vacio>Aún no hay reportes validados.</Vacio>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {validados.slice(0, 12).map((r) => (
              <Tarjeta key={r.id}>
                <a href={`#/reporte/${r.id}`} className="block space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-sm">N.º {r.numero} · {fmtFecha(r.fecha)}</span>
                    <EstadoChip estado={r.conformidadCliente.estado} />
                  </div>
                  <div className="text-xs text-muted-foreground tnum">
                    {r.frente === "civil" ? "Civil y montaje" : "Electromecánico"} · avance día {fmtPct(r.avanceDia, 2)} · acumulado {fmtPct(r.avanceAcumulado, 2)}
                  </div>
                  <div className="text-xs text-muted-foreground">{r.evidencias.length} evidencia(s) fotográfica(s)</div>
                </a>
              </Tarjeta>
            ))}
          </div>
        )}
      </section>

      {exp && (
        <section className="space-y-2">
          <h2 className="text-base font-semibold">Entregables de liberación</h2>
          {exp.entregables.map((e) => (
            <Tarjeta key={e.id}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm">{e.nombre}</span>
                <EstadoChip estado={e.estado === "entregado" ? "validado" : e.estado === "en_revision" ? "enviado" : "borrador"} />
              </div>
            </Tarjeta>
          ))}
        </section>
      )}

      <p className="text-xs text-muted-foreground tnum">Consulta generada {fmtFecha(hoy)} · Datos de demostración</p>
    </div>
  );
}
