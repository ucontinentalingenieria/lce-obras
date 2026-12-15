"use client";

/*
 * 8.10 — Costos y valorización: presupuesto vs. real por partida y por grupo con
 * desvío; generación de la valorización del periodo desde el avance validado;
 * estados borrador → presentada → conformada → facturable.
 */
import { useEffect, useMemo, useState } from "react";
import { useConfirmar } from "./Confirmacion";
import { ArrowUpRight, Download, FilePlus2, Send, Receipt, Wallet, ChartNoAxesCombined, Coins } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { costoPorPartida, generarValorizacion, totalesCosto, totalValorizacion } from "@/lib/pwa/domain/costos";
import { descargar, fmtNum, fmtPct, fmtUSD, uuid } from "@/lib/pwa/format";
import { AlertaTexto, Bloque, CabeceraPantalla, Cifra, EstadoChip, FilaDato, Tarjeta, Vacio, BarraAvance } from "./bits";
import { GraficoBarrasDuales, GraficoBarrasH } from "./charts";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { puedeVerExpediente, rutaPermitida } from "@/lib/pwa/domain/permisos";
import { crearCsv } from "./datosOficina";
import type { Expediente, GrupoPartida, Partida, Recurso, ReporteDiario, Tareo, Valorizacion } from "@/lib/pwa/types";

type DatosCosto = { id: string; partidas: Partida[]; grupos: GrupoPartida[]; reportes: ReporteDiario[]; tareos: Tareo[]; recursos: Recurso[]; valorizaciones: Valorizacion[] };
const vacio: DatosCosto = { id: "", partidas: [], grupos: [], reportes: [], tareos: [], recursos: [], valorizaciones: [] };

function desvioTexto(desvio: number | null) {
  return desvio === null ? "—" : `${desvio > 0 ? "+" : ""}${fmtNum(desvio, 1)} %`;
}

export default function CostosPantalla({ expedienteId }: { expedienteId?: string } = {}) {
  const { sesion, bump, enLinea, version, hoy, expedientes } = useApp();
  const [seleccion, setSeleccion] = useState("");
  const [grupoSel, setGrupoSel] = useState("todos");
  const [datos, setDatos] = useState<DatosCosto>(vacio);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  /* Observación 10: todo el análisis es filtrable por expediente / proyecto */
  const expedientesVisibles = useMemo(
    () => expedientes.filter((e) => puedeVerExpediente(sesion, e) && e.estado !== "BORRADOR"),
    [expedientes, sesion]
  );

  const expediente = expedientesVisibles.find((exp) => exp.id === (seleccion || expedienteId)) ?? expedientesVisibles[0];
  const expSel = expediente?.id ?? "";
  const confirmar = useConfirmar();
  const puedeGestionar = sesion.rol === "lider_proyecto" && expediente?.liderId === sesion.id;

  useEffect(() => {
    if (!expSel) return;
    let vigente = true;
    void Promise.all([
      repo.getPartidas(expSel), repo.getGrupos(expSel), repo.getReportes(), repo.getTareos(), repo.getRecursos(), repo.getValorizaciones(),
    ]).then(([partidas, grupos, reportes, tareos, recursos, valorizaciones]) => {
      if (!vigente) return;
      setDatos({ id: expSel, partidas, grupos, recursos,
        reportes: reportes.filter((r) => r.expedienteId === expSel),
        tareos: tareos.filter((t) => t.expedienteId === expSel),
        valorizaciones: valorizaciones.filter((v) => v.expedienteId === expSel),
      });
      setError(null);
    }).catch(() => { if (vigente) setError("No se pudo leer los costos del expediente."); });
    return () => { vigente = false; };
  }, [expSel, version]);

  const cambiarExpediente = (id: string) => {
    setError(null);
    setSeleccion(id);
    window.location.hash = "#/costos/" + id;
    setGrupoSel("todos");
  };

  /* solo datos del expediente seleccionado */
  const { partidas: nivel2, grupos, reportes: reportesExp, tareos: tareosExp, recursos, valorizaciones } = datos.id === expSel ? datos : vacio;
  const costos = useMemo(
    () => (nivel2.length ? costoPorPartida(nivel2, reportesExp, tareosExp, recursos) : []),
    [nivel2, reportesExp, tareosExp, recursos]
  );

  const visibles = nivel2.flatMap((p, indice) => {
    const c = costos[indice];
    return c && (grupoSel === "todos" || p.grupoId === grupoSel) ? [{ p, c }] : [];
  });

  const {
    real: totalReal, presupuestado: totalPresu, ganado: totalGanado, desvio: desvioTotal, desvioPct,
  } = totalesCosto(visibles.map((x) => x.c));

  const porGrupo = grupos.flatMap((g) => {
    const partidas = visibles.filter(({ p }) => p.grupoId === g.id);
    return partidas.length ? [{ ...g, ...totalesCosto(partidas.map(({ c }) => c)), partidas: partidas.length }] : [];
  });
  const vActual = [...valorizaciones].sort((a, b) => b.periodo.localeCompare(a.periodo))[0];
  const exportar = () => {
    if (!expediente || !rutaPermitida(sesion.rol, "costos")) return;
    descargar(`costos-${expediente.codigo}.csv`, crearCsv([
      ["Expediente", "OC", "Código", "Partida", "HH", "Costo HH (USD)", "Materiales (USD)", "Equipos (USD)", "Real (USD)", "Presupuesto (USD)", "Valor ganado (USD)", "Desvío (USD)", "Desvío (%)"],
      ...visibles.map(({ p, c }) => [expediente.codigo, expediente.adjudicacion.oc, p.codigo, p.nombre, c.hh, c.costoHH, c.costoMateriales, c.costoEquipos, c.costoReal, c.presupuestado, c.ganado, c.desvio, c.desvioPct]),
    ]));
  };

  const guardar = async (valorizacion: Valorizacion, mensaje: string) => {
    if (!puedeGestionar || guardando) return;
    setGuardando(true);
    try {
      await repo.guardarValorizacion(valorizacion, sesion, mensaje);
      setDatos((actual) => actual.id === valorizacion.expedienteId ? { ...actual, valorizaciones: [...actual.valorizaciones.filter((v) => v.id !== valorizacion.id), valorizacion] } : actual);
      bump();
      toast.success(mensaje);
    } catch {
      toast.error("No se pudo guardar la valorización.");
    } finally {
      setGuardando(false);
    }
  };

  const avanzarValorizacion = async (estado: Valorizacion["estado"]) => {
    if (!vActual || guardando || !puedeGestionar) return;
    const accion = estado === "presentada" ? "Presentar valorización" : "Marcar facturable";
    if (!await confirmar({ titulo: accion, mensaje: "Se actualizará la valorización de " + vActual.periodo + " del expediente " + expediente?.codigo + ".", accion })) return;
    const nueva: Valorizacion = {
      ...vActual,
      estado,
      presentadaEn: estado === "presentada" ? new Date().toISOString() : vActual.presentadaEn,
    };
    await guardar(nueva, `Valorización ${nueva.periodo} ${estado}`);
  };

  const crearValorizacion = async () => {
    const validados = reportesExp.filter((r) => r.estado === "validado");
    const nueva = generarValorizacion(expSel, hoy.slice(0, 7), nivel2, validados);
    if (!nueva.lineas.length) { toast.error("No hay avance validado para valorizar"); return; }
    await guardar({ ...nueva, id: uuid() }, `Valorización ${nueva.periodo} generada en borrador`);
  };

  return (
    <div className="space-y-6">
      <CabeceraPantalla titulo="Costos y valorización" detalle="Compara el gasto acumulado con el avance validado y consulta el estado de la valorización." />

      {/* Observación 10: selector de expediente / proyecto */}
      <Tarjeta className="!py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-full sm:w-80">
            <Label htmlFor="cos-exp">Expediente y orden de compra</Label>
            <Select value={expSel} onValueChange={cambiarExpediente}>
              <SelectTrigger id="cos-exp" className="tap"><SelectValue placeholder="Elegir expediente" /></SelectTrigger>
              <SelectContent>
                {expedientesVisibles.map((e) => (
                  <SelectItem key={e.id} value={e.id}>{e.codigo} · {e.adjudicacion.oc}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {expediente && (
            <div className="min-w-0 flex-1 text-sm">
              <div className="font-semibold">{expediente.nombre}</div>
              <div className="text-xs text-muted-foreground">{expediente.adjudicacion.oc} · {expediente.adjudicacion.cliente}</div>
            </div>
          )}
          {expediente && <Button asChild variant="outline" size="sm"><a href={`#/expediente/${expediente.id}`}>Abrir expediente <ArrowUpRight aria-hidden="true" /></a></Button>}
        </div>
      </Tarjeta>

      {error ? <AlertaTexto>{error}</AlertaTexto> : !expediente ? <Vacio>No hay expedientes con costos disponibles.</Vacio> : datos.id !== expSel ? (
        <Vacio>Cargando costos del expediente…</Vacio>
      ) : <Tabs defaultValue="comparacion" className="gap-5" key={expSel}>
      <TabsList aria-label="Análisis del expediente" className="h-auto w-full max-w-md self-start">
        <TabsTrigger value="comparacion" className="tap">Comparación de costos</TabsTrigger>
        <TabsTrigger value="valorizacion" className="tap">Valorización</TabsTrigger>
      </TabsList>
      <TabsContent value="comparacion" className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Comparación de costos</h2>
            <p className="text-sm text-muted-foreground">Acumulado · USD sin IGV · tarifas referenciales</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="campo-form">
            <Label htmlFor="cos-grupo">Grupo de partidas</Label>
            <Select value={grupoSel} onValueChange={setGrupoSel}>
              <SelectTrigger className="tap max-w-full sm:max-w-72" id="cos-grupo"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos los grupos</SelectItem>
                {grupos.map((g) => <SelectItem key={g.id} value={g.id}>{g.codigo}. {g.nombre}</SelectItem>)}
              </SelectContent>
            </Select>
            </div>
            {visibles.length > 0 && <Button variant="outline" size="sm" onClick={exportar}><Download aria-hidden="true" /> Descargar CSV</Button>}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <Cifra icono={Wallet} etiqueta="Presupuesto directo" valor={fmtUSD(totalPresu)} />
          <Cifra icono={ChartNoAxesCombined} tono="teal" etiqueta="Valor ganado" valor={fmtUSD(totalGanado)} sub="Presupuesto × avance validado" />
          <Cifra icono={Coins} tono="violeta" etiqueta="Costo real" valor={fmtUSD(totalReal)} sub="Mano de obra, materiales y equipos" />
          <Cifra
            etiqueta="Desvío sobre valor ganado"
            valor={
              <span className={desvioTotal > 0 ? "text-destructive" : desvioTotal < 0 ? "text-success" : undefined}>
                {fmtUSD(desvioTotal)}
              </span>
            }
            sub={desvioTotal > 0 ? "Sobrecosto" : desvioTotal < 0 ? "Ahorro" : "Sin diferencia"}
          />
          <Cifra
            etiqueta="Desvío %"
            valor={
              <span className={desvioPct !== null && desvioPct > 0 ? "text-destructive" : desvioPct !== null && desvioPct < 0 ? "text-success" : undefined}>{desvioTexto(desvioPct)}</span>
            }
          />
        </div>
        {desvioPct !== null && Math.abs(desvioPct) > 5 && (
          <AlertaTexto>Desvío de costos de {fmtNum(desvioPct, 1)} % respecto al valor ganado — revisar partidas con mayor desvío.</AlertaTexto>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <Bloque titulo="Valor ganado frente a costo real" desc="Compara lo gastado con el valor del avance validado en cada grupo.">
            <Tarjeta>
              <GraficoBarrasDuales
                datos={porGrupo.map((g) => ({ etiqueta: g.codigo, a: g.ganado, b: g.real })).filter((d) => d.a > 0 || d.b > 0).sort((a, b) => (b.a + b.b) - (a.a + a.b)).slice(0, 8)}
                nombreA="Valor ganado"
                nombreB="Costo real"
                colorA="var(--chart-3)"
                colorB="var(--chart-1)"
                formato={fmtUSD}
                aria="Valor ganado frente a costo real por grupo"
              />
            </Tarjeta>
          </Bloque>
          <Bloque titulo="Partidas con mayor desvío" desc="Costo real menos valor ganado. Los importes positivos indican sobrecosto.">
            <Tarjeta>
              <GraficoBarrasH
                datos={visibles
                  .map(({ p, c }) => ({ etiqueta: `${p.codigo}. ${p.nombre}`, valor: c.desvio, color: c.desvio > 0 ? "var(--chart-5)" : "var(--chart-3)", sub: `${c.desvio > 0 ? "Sobrecosto" : "Ahorro"} · ${desvioTexto(c.desvioPct)}` }))
                  .filter((d) => Math.abs(d.valor) > 0.5)
                  .sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor))
                  .slice(0, 6)}
                formato={fmtUSD}
                aria="Desvío de costo por partida"
              />
            </Tarjeta>
          </Bloque>
        </div>

        {porGrupo.length > 0 && <Bloque titulo="Comparación por grupo">
          <Tarjeta className="overflow-x-auto !p-0">
            <table className="tabla-monocroma min-w-[550px]" aria-label="Comparación de presupuesto, valor ganado y costo real por grupo">
              <thead><tr><th scope="col">Grupo</th><th scope="col" className="text-right">Presupuesto</th><th scope="col" className="text-right">Valor ganado</th><th scope="col" className="text-right">Costo real</th><th scope="col" className="text-right">Desvío</th></tr></thead>
              <tbody>{porGrupo.map((g) => (
                <tr key={g.id}>
                  <th scope="row" className="font-medium">{g.codigo}. {g.nombre}<span className="block text-xs font-normal text-muted-foreground">{g.partidas} partidas</span></th>
                  <td className="text-right tnum">{fmtUSD(g.presupuestado)}</td><td className="text-right tnum">{fmtUSD(g.ganado)}</td><td className="text-right tnum">{fmtUSD(g.real)}</td>
                  <td className="text-right tnum">{fmtUSD(g.desvio)}<span className="block text-xs text-muted-foreground">{desvioTexto(g.desvioPct)}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </Tarjeta>
        </Bloque>}

        {visibles.length ? <Bloque titulo="Detalle por partida">
        <Tarjeta className="max-h-[32rem] overflow-auto !p-0">
          <table className="tabla-monocroma min-w-[760px]" aria-label="Costos por partida">
            <thead className="sticky top-0 bg-card">
              <tr>
                <th>Código</th><th className="text-left">Partida</th><th>HH</th><th>Costo HH</th>
                <th>Materiales</th><th>Equipos</th><th>Real</th><th>Presupuesto</th><th>Valor ganado</th><th>Desvío</th><th>Desvío %</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map(({ p, c }) => (
                <tr key={p.id}>
                  <td className="tnum">{p.codigo}</td>
                  <td className="text-left">{p.nombre}</td>
                  <td className="tnum">{fmtNum(c.hh, 1)}</td>
                  <td className="tnum">{fmtUSD(c.costoHH)}</td>
                  <td className="tnum">{fmtUSD(c.costoMateriales)}</td>
                  <td className="tnum">{fmtUSD(c.costoEquipos)}</td>
                  <td className="tnum font-semibold">{fmtUSD(c.costoReal)}</td>
                  <td className="tnum">{fmtUSD(c.presupuestado)}</td>
                  <td className="tnum">{fmtUSD(c.ganado)}</td>
                  <td className="tnum">{fmtUSD(c.desvio)}</td>
                  <td className="tnum">{desvioTexto(c.desvioPct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Tarjeta></Bloque> : <Vacio>El expediente no tiene partidas para el grupo seleccionado.</Vacio>}
      </TabsContent>

      {/* valorización */}
      <TabsContent value="valorizacion" className="min-w-0 space-y-4">
        <h2 className="text-lg font-semibold">Valorización del periodo</h2>
        {!vActual ? (
          <div className="space-y-3">
            <Vacio>Sin valorizaciones registradas.</Vacio>
            {puedeGestionar && (
              <Button className="tap" onClick={crearValorizacion} disabled={guardando}><FilePlus2 aria-hidden />
                Generar valorización del periodo
              </Button>
            )}
          </div>
        ) : (
          <>
            <Tarjeta className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="font-semibold text-sm">Periodo {vActual.periodo}</div>
                  <div className="text-xs text-muted-foreground">
                    Generada desde partidas con avance validado · {vActual.lineas.length} línea(s)
                  </div>
                </div>
                <EstadoChip estado={vActual.estado} />
              </div>
              <FilaDato etiqueta="Monto acumulado de la valorización">
                <span className="text-2xl font-semibold tracking-tight tnum text-royal-signal">{fmtUSD(totalValorizacion(vActual))}</span>
              </FilaDato>
              <FilaDato etiqueta="Conformidad del cliente">
                {vActual.conformidadCliente.fecha ? `Conforme (${vActual.conformidadCliente.por}, ${vActual.conformidadCliente.fecha})` : "Pendiente"}
              </FilaDato>
              <div className="pt-2 flex flex-wrap gap-2">
                {vActual.estado === "borrador" && puedeGestionar && (
                  <Button size="sm" className="tap" onClick={() => avanzarValorizacion("presentada")} disabled={!enLinea || guardando}><Send aria-hidden />Presentar valorización</Button>
                )}
                {vActual.estado === "conformada" && puedeGestionar && (
                  <Button size="sm" variant="success" className="tap" onClick={() => avanzarValorizacion("facturable")} disabled={guardando}><Receipt aria-hidden />Marcar facturable</Button>
                )}
              </div>
              <AlertaTexto>
                Regla 12: la valorización solo se presenta sobre partidas con avance validado y pasa a facturable únicamente con conformidad del cliente.
              </AlertaTexto>
            </Tarjeta>

            <Tarjeta className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="tabla-monocroma min-w-[560px]" aria-label="Líneas de valorización">
                <thead className="sticky top-0 bg-card">
                  <tr><th>Partida</th><th className="text-left">Descripción</th><th>Avance acum.</th><th>Monto acumulado</th><th>Avance</th></tr>
                </thead>
                <tbody>
                  {vActual.lineas.map((l) => {
                    const p = nivel2.find((x) => x.id === l.partidaId);
                    return (
                      <tr key={l.partidaId}>
                        <td className="tnum">{p?.codigo}</td>
                        <td className="text-left">{p?.nombre}</td>
                        <td className="tnum">{fmtPct(l.avanceAcum, 1)}</td>
                        <td className="tnum">{fmtUSD(l.montoAcum)}</td>
                        <td className="min-w-24"><BarraAvance frac={l.avanceAcum} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Tarjeta>
          </>
        )}
      </TabsContent>
      </Tabs>}
    </div>
  );
}
