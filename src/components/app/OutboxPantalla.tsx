"use client";

/*
 * 11 — Cola de sincronización (outbox) y resolución de conflictos.
 * Muestra conexión, pendientes, última sincronización, reintentos y el caso
 * de conflicto simulable con comparación «Versión local / Versión del servidor».
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useApp } from "./AppRoot";
import * as repo from "@/lib/pwa/repository";
import { fmtFechaHora, fmtPct } from "@/lib/pwa/format";
import { AlertaTexto, EstadoChip, SyncChip, Tarjeta, Vacio, FilaDato } from "./bits";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import type { Conflicto, OutboxOp, ReporteDiario } from "@/lib/pwa/types";

export default function OutboxPantalla() {
  const { enLinea, simOffline, setSimOffline, pendientes, sesion, bump } = useApp();
  const [ops, setOps] = useState<OutboxOp[]>([]);
  const [conflictos, setConflictos] = useState<Conflicto[]>([]);
  const [ultimaSync, setUltimaSync] = useState<string | null>(null);
  const [reportes, setReportes] = useState<ReporteDiario[]>([]);

  const cargar = async () => {
    setOps(await repo.getOutbox());
    setConflictos(await repo.getConflictos());
    setUltimaSync(await repo.getUltimaSync());
    setReportes(await repo.getReportes());
  };
  useEffect(() => {
    void (async () => {
      await cargar();
    })();
     
  }, [pendientes]);

  const sincronizarAhora = async () => {
    if (!enLinea) {
      /* Sin conexión: intento real → incrementa reintentos y reprograma con backoff. */
      const res = await repo.sincronizar(false, sesion);
      await cargar();
      bump();
      toast.warning(`Sin conexión: ${res.reprogramados} operación(es) reprogramada(s) con backoff (reintentos +1)`);
      return;
    }
    toast.info("Sincronizando…");
    const res = await repo.sincronizar(true, sesion);
    await cargar();
    bump();
    if (res.reprogramados > 0) {
      toast.warning(`${res.sincronizados} sincronizado(s), ${res.conflictos} conflicto(s) · ${res.reprogramados} en espera de backoff`);
    } else {
      toast.success(`${res.sincronizados} sincronizado(s), ${res.conflictos} conflicto(s)`);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold tracking-tight">Sincronización</h1>
        <p className="text-sm text-muted-foreground">
          Cola de operaciones ordenadas y reintentables. Las fotos se sincronizan después de los datos (prioridad menor).
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tarjeta>
          <FilaDato etiqueta="Conexión">
            {enLinea ? (
              <span className="estado estado-sincronizado">✓ En línea</span>
            ) : (
              <span className="estado estado-pendiente">○ Sin conexión</span>
            )}
          </FilaDato>
          <FilaDato etiqueta="Pendientes">{pendientes}</FilaDato>
        </Tarjeta>
        <Tarjeta>
          <FilaDato etiqueta="Conflictos">{conflictos.length}</FilaDato>
          <FilaDato etiqueta="Última sync">{ultimaSync ? fmtFechaHora(ultimaSync) : "—"}</FilaDato>
        </Tarjeta>
        <Tarjeta className="space-y-2 col-span-2">
          <div className="flex items-center gap-3">
            <Switch checked={simOffline} onCheckedChange={setSimOffline} aria-label="Simular sin conexión" id="sim-off" />
            <Label htmlFor="sim-off" className="text-sm">Simular sin conexión (enlace satelital intermitente)</Label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="tap" onClick={sincronizarAhora} disabled={!enLinea || pendientes === 0}>
              Sincronizar ahora
            </Button>
            <SimularConflicto onHecho={async () => { await cargar(); bump(); }} />
          </div>
          <p className="text-xs text-muted-foreground">
            Al reconectar, las operaciones en cola pasan de ↻ Pendiente a ✓ Sincronizado; el sistema detecta conflictos cuando dos versiones del mismo registro chocan.
          </p>
        </Tarjeta>
      </div>

      {conflictos.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">! Conflictos por resolver</h2>
          {conflictos.map((c) => (
            <ConflictoCard key={c.id} c={c} reportes={reportes} onResuelto={async () => { await cargar(); bump(); }} />
          ))}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Cola de operaciones ({ops.length})</h2>
        {ops.length === 0 ? (
          <Vacio>No hay operaciones pendientes. Todo está ✓ sincronizado.</Vacio>
        ) : (
          <div className="space-y-2">
            {ops.map((o, i) => (
              <div key={o.id} className="rounded-xl border border-border bg-card px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm">
                    <strong>#{i + 1}</strong> {o.accion} · {o.entidad} <span className="tnum text-muted-foreground">({o.entidadId})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground tnum">
                      reintentos: {o.reintentos} · encolada {fmtFechaHora(o.fechaEncolada)}
                      {o.siguienteIntento && o.reintentos > 0 ? ` · próximo intento ${fmtFechaHora(o.siguienteIntento)}` : ""}
                    </span>
                    <EstadoChip estado="pendiente" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* ---------- demo de conflicto ---------- */

function SimularConflicto({ onHecho }: { onHecho: () => void }) {
  const { sesion, enLinea } = useApp();
  const [reportes, setReportes] = useState<ReporteDiario[]>([]);

  useEffect(() => {
    repo.getReportes().then(setReportes);
  }, []);

  return (
    <Button
      size="sm"
      variant="outline"
      className="tap"
      disabled={!enLinea}
      title="Marca un reporte para chocar con una versión del servidor en la próxima sincronización"
      onClick={async () => {
        const r = reportes.find((x) => x.estado === "borrador") ?? reportes[0];
        if (!r) return;
        await repo.simularConflicto(r.id, { id: sesion.id, rol: sesion.rol });
        toast.info(`Conflicto programado en el reporte N.º ${r.numero}: pulsa «Sincronizar ahora»`);
        onHecho();
      }}
    >
      Simular conflicto
    </Button>
  );
}

function ConflictoCard({ c, reportes, onResuelto }: { c: Conflicto; reportes: ReporteDiario[]; onResuelto: () => void }) {
  const { sesion } = useApp();
  const [combinado, setCombinado] = useState<Record<string, unknown>>({});
  const local = c.local as ReporteDiario;
  const servidor = c.servidor as ReporteDiario;

  const resolver = async (modo: "mia" | "otra" | "combinado") => {
    await repo.resolverConflicto(c, modo, combinado, { id: sesion.id, rol: sesion.rol });
    toast.success(modo === "mia" ? "Se conservó tu versión" : modo === "otra" ? "Se conservó la versión del servidor" : "Versiones combinadas por campo");
    onResuelto();
  };

  return (
    <div className="space-y-3 rounded-xl border border-coral-lost/40 bg-[#fdeeec]/50 p-4 shadow-relate-sm dark:bg-[#2a1512]/60">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="font-semibold text-sm">
          Reporte N.º {local.numero} ({local.frente}) — {reportes.find((r) => r.id === c.entidadId)?.syncEstado === "conflict" ? "modificado en dos lados" : "conflicto"}
        </div>
        <SyncChip syncEstado="conflict" />
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div className="rounded-lg border border-border bg-card p-3 space-y-1">
          <div className="text-xs font-semibold uppercase text-slate-caption">Versión local (tuya)</div>
          <FilaDato etiqueta="Avance del día">{fmtPct(local.avanceDia, 3)}</FilaDato>
          <FilaDato etiqueta="Versión local">{local.versionLocal ?? 1}</FilaDato>
          <FilaDato etiqueta="Actualizado">{local.actualizadoEn ? fmtFechaHora(local.actualizadoEn) : "—"}</FilaDato>
        </div>
        <div className="rounded-lg border border-border p-3 space-y-1 bg-secondary">
          <div className="text-xs font-semibold uppercase text-slate-caption">Versión del servidor</div>
          <FilaDato etiqueta="Avance del día">{fmtPct((servidor as { avanceDia: number }).avanceDia, 3)}</FilaDato>
          <FilaDato etiqueta="Versión servidor">{servidor.versionLocal ?? 1}</FilaDato>
          <FilaDato etiqueta="Nota">{(servidor as { notaServidor?: string }).notaServidor ?? "—"}</FilaDato>
        </div>
      </div>

      <div>
        <Label className="text-xs" htmlFor="comb-avance">Combinar por campo — avance del día (fracción)</Label>
        <div className="flex gap-2 items-center">
          <input
            id="comb-avance"
            className="tap tnum rounded-xl border border-border bg-card px-3 h-10 w-40"
            value={String((combinado.avanceDia as number) ?? local.avanceDia)}
            onChange={(e) => setCombinado({ ...combinado, avanceDia: parseFloat(e.target.value) || 0 })}
          />
          <Button size="sm" variant="outline" className="tap" onClick={() => setCombinado({ ...combinado, avanceDia: (servidor as { avanceDia: number }).avanceDia })}>
            Copiar del servidor
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" className="tap" onClick={() => resolver("mia")}>Conservar la mía</Button>
        <Button size="sm" variant="outline" className="tap" onClick={() => resolver("otra")}>Conservar la otra</Button>
        <Button size="sm" variant="outline" className="tap" onClick={() => resolver("combinado")}>Combinar por campo</Button>
      </div>
    </div>
  );
}

void AlertaTexto;
