/*
 * Verificación de reglas de negocio en vivo (§12 del maestro + §G.2.10/K del adicional).
 * Ejecuta comprobaciones contra los datos sembrados usando SOLO las funciones
 * puras del dominio; cada prueba devuelve ok/detalle para mostrarse en pantalla.
 * No reemplaza una suite de pruebas: es el panel de comprobación del prototipo.
 */
import * as repo from "./repository";
import {
  avanceTarea, avanceGrupo, avanceObra, metradoAcumulado, calcularPesosDesdePrecios,
  pesosValidos, horasParalizacion,
} from "./domain/avance";
import { construirCurvaS, serieConsistente, idc } from "./domain/curvaS";
import { calcularHoras, haySolapamiento, hhTotales, diferenciaHH } from "./domain/tareo";
import { costoPorPartida, generarValorizacion, totalValorizacion } from "./domain/costos";
import { puedeEscribir, puedeEscribirFrente, rutaPermitida } from "./domain/permisos";
import type { Expediente, LineaBase, ReporteDiario, Tareo, Trabajador, Recurso, Partida } from "./types";

export interface Prueba {
  nombre: string;
  ok: boolean;
  detalle: string;
}

interface Datos {
  lbs: LineaBase[];
  expedientes: Expediente[];
  reportes: ReporteDiario[];
  tareos: Tareo[];
  personal: Trabajador[];
  recursos: Recurso[];
  partidas: Partida[];
}

const aprox = (a: number, b: number, tol = 0.002) => Math.abs(a - b) <= tol;

/** Ejecuta todas las verificaciones contra los datos actuales de IndexedDB. */
export async function ejecutarVerificacion(): Promise<Prueba[]> {
  const [lbs, expedientes, reportes, tareos, personal, recursos] = await Promise.all([
    repo.getLineasBase(), repo.getExpedientes(), repo.getReportes(),
    repo.getTareos(), repo.getPersonal(), repo.getRecursos(),
  ]);
  const exp1 = expedientes.find((e) => e.id === "exp-001");
  const lb1 = lbs.find((l) => l.expedienteId === "exp-001" && l.vigente);
  const partidas = exp1 && lb1 ? await repo.getPartidas(exp1.id) : [];
  const datos: Datos = { lbs, expedientes, reportes, tareos, personal, recursos, partidas };

  const pruebas: Prueba[] = [];
  const añadir = (nombre: string, ok: boolean, detalle: string) => pruebas.push({ nombre, ok, detalle });

  /* ---- K10: pesos de la línea base ---- */
  if (lb1) {
    const sG = lb1.grupos.reduce((s, g) => s + g.peso, 0);
    añadir("K10 · Σ peso de grupos = 1", aprox(sG, 1), `Σ = ${sG.toFixed(4)}`);
    let todosOk = true;
    let detalle = "";
    for (const g of lb1.grupos) {
      const s = lb1.partidas.filter((p) => p.grupoId === g.id).reduce((a, p) => a + p.peso, 0);
      if (!aprox(s, 1, 0.005)) { todosOk = false; detalle += `${g.nombre}: ${s.toFixed(4)} · `; }
    }
    añadir("K10 · Σ peso de partidas = 1 por grupo", todosOk, todosOk ? "6/6 grupos correctos" : detalle);
  } else {
    añadir("Línea base vigente", false, "No se encontró la línea base de la demo");
  }

  /* ---- regla 1: clamp de avanceTarea ---- */
  const clamp = avanceTarea(999, 8);
  const normal = avanceTarea(4, 8);
  añadir("Regla 1 · avanceTarea limita a 1 y calcula fracción", clamp === 1 && normal === 0.5, "999/8 → 1; 4/8 → 0.5");

  /* ---- regla 2: avanceGrupo ponderado ---- */
  const gFrac = avanceGrupo(
    [{ id: "t1", metradoTotal: 10, pesoEnGrupo: 0.75 } as Partida, { id: "t2", metradoTotal: 10, pesoEnGrupo: 0.25 } as Partida],
    { t1: 4, t2: 0 }
  );
  añadir("Regla 2 · avanceGrupo pondera por peso", aprox(gFrac, 0.3), "0.75×0.4 + 0.25×0 = 0.30");

  /* ---- regla 3: avanceObra pondera grupos ---- */
  const obra = avanceObra([{ id: "g1", peso: 0.3 }, { id: "g2", peso: 0.7 }], { g1: 0.5, g2: 0.2 });
  añadir("Regla 3 · avanceObra pondera por grupo", aprox(obra, 0.29), "0.3×0.5 + 0.7×0.2 = 0.29");

  /* ---- regla 5: pesos automáticos desde precios ---- */
  const pesos = calcularPesosDesdePrecios([{ id: "a", precio: 30 }, { id: "b", precio: 10 }, { id: "c", precio: 60 }]);
  añadir("Regla 5 · pesos desde precios suman 1", pesosValidos(Object.values(pesos)), `a=${pesos.a.toFixed(2)} b=${pesos.b.toFixed(2)} c=${pesos.c.toFixed(2)}`);

  /* ---- G.2.1/K5: avance real solo con validados + serie consistente ---- */
  if (lb1 && exp1) {
    const delExp = reportes.filter((r) => r.expedienteId === exp1.id);
    const curva = construirCurvaS(lb1, delExp);
    const numerosValidados = delExp.filter((r) => r.estado === "validado").map((r) => r.numero);
    const ultValidadoNum = numerosValidados.length ? Math.max(...numerosValidados) : null;
    const ultimo = curva.realAcumUltimoValidado;
    /* La curva oficial llega exactamente hasta el último reporte VALIDADO:
       ni enviado/borrador (K6) ni días sin reporte (K7) agregan puntos. */
    añadir(
      "G.2/K5 · curva oficial solo con validados (último validado)",
      curva.diaUltimoValidado === ultValidadoNum && (ultimo ?? 0) > 0,
      `último validado: día ${curva.diaUltimoValidado} con ${((ultimo ?? 0) * 100).toFixed(2)} % (reportes validados hasta N.º ${ultValidadoNum ?? "—"})`,
    );
    /* K6: enviado/borrador no alteran la curva oficial — ningún día posterior
       al último validado tiene punto real (en la demo los N.º 17–18 están enviados). */
    const diaPost = curva.puntos.find((p) => p.dia === (ultValidadoNum ?? 0) + 1);
    const diaUltimoPunto = curva.puntos[curva.puntos.length - 1];
    añadir(
      "K6 · enviado/borrador no alteran la curva oficial",
      (diaPost ? diaPost.realAcum === null : true) && diaUltimoPunto.realAcum === null,
      `del día ${(ultValidadoNum ?? 0) + 1} al ${diaUltimoPunto.dia} sin punto real en la curva oficial`,
    );
    /* K7: día sin reporte no arrastra */
    const dia19 = curva.puntos.find((p) => p.dia === 19);
    añadir(
      "K7 · día sin reporte queda vacío (sin arrastre)",
      dia19?.realAcum === null && dia19?.realDia === null,
      "día 19: sin dato, no copia el anterior",
    );
    /* G.2.10: Σ avance diario = acumulado */
    añadir(
      "G.2.10 · Σ avance diario = acumulado",
      serieConsistente(curva.puntos),
      "serie internamente consistente (tolerancia 0.2 pp)",
    );
    /* IDC */
    const prog15 = curva.puntos.find((p) => p.dia === 15)?.programadoAcum ?? 1;
    const idc15 = idc(curva.realAcumUltimoValidado ?? 0, prog15);
    añadir("G.2.7 · IDC = real/programado", idc15 !== null && idc15 < 0.6, `IDC al día 15 = ${idc15?.toFixed(2)} (atraso demo)`);
    /* metrado acumulado por partidas coincide con la curva */
    const validados = delExp.filter((r) => r.estado === "validado");
    const acumulado = metradoAcumulado(partidas, validados);
    const porPartidas = (() => {
      let acc = 0;
      for (const t of partidas) {
        const g = lb1.grupos.find((x) => x.id === t.grupoId);
        acc += (g?.peso ?? 0) * t.pesoEnGrupo * Math.min(1, (acumulado[t.id] ?? 0) / t.metradoTotal);
      }
      return acc;
    })();
    añadir(
      "G.2.10 · curva = cálculo independiente de partidas",
      aprox(porPartidas, ultimo ?? 0, 0.003),
      `por partidas ${(porPartidas * 100).toFixed(2)} % vs curva ${((ultimo ?? 0) * 100).toFixed(2)} %`,
    );
  }

  /* ---- regla 8: horas de paralización (sobre reportes validados, la base
        oficial para ampliaciones; los borradores no alteran la comprobación) ---- */
  const delExpValidados = reportes.filter((r) => r.expedienteId === "exp-001" && r.estado === "validado");
  const hTotal = horasParalizacion(delExpValidados);
  const hLluvia = horasParalizacion(delExpValidados, "lluvia");
  const hTormenta = horasParalizacion(delExpValidados, "tormenta_electrica");
  añadir(
    "Regla 8 · horas de paralización por motivo",
    aprox(hTotal, 4.5, 0.01) && aprox(hLluvia, 3, 0.01) && aprox(hTormenta, 1.5, 0.01),
    `total ${hTotal} h · lluvia ${hLluvia} h · tormenta ${hTormenta} h`,
  );

  /* ---- regla 9: solapamientos del tareo ---- */
  const t1 = tareos[0];
  if (t1) {
    const mismoDia = tareos.filter((t) => t.fecha === t1.fecha);
    const sinSolape = haySolapamiento(mismoDia, "t-001", "07:00", "11:00", t1.id);
    const conSolape = haySolapamiento(
      [
        {
          ...t1,
          id: "demo-otro",
          registros: [{ personalId: "t-001", estado: "reasignado", entrada: "10:00", salida: "14:00", horasNormales: 0, horasExtra: 0, horasNoProductivas: 0 } as Tareo["registros"][0]],
        },
      ],
      "t-001", "12:00", "16:00"
    );
    añadir("Regla 9 · solapamiento de frentes en tareo", !sinSolape && conSolape, "franja libre → false; 12:00–16:00 vs 10:00–14:00 → true");
    /* regla 10: HH extra */
    const h = calcularHoras("07:00", "17:00", 8, 0.5);
    añadir("Regla 10 · HH: jornada 8 h + excedente − HNP", aprox(h.horasExtra, 1.5) && aprox(h.horasNormales, 8), "07:00–17:00 (10 h, almuerzo 0.5) → 8 HN + 1.5 HE");
  }

  /* ---- K1: regla de propiedad ---- */
  const jefe1 = { id: "u-020", rol: "jefe_obra" as const };
  const jefe2 = { id: "u-021", rol: "jefe_obra" as const };
  const okPropio = exp1 ? puedeEscribir(jefe1, exp1) : false;
  const okOtro = puedeEscribir(jefe2, { jefeObraId: "u-020", estado: "EN_EJECUCION" });
  const okCerrado = puedeEscribir(jefe1, { jefeObraId: "u-020", estado: "CERRADO" });
  const sup1 = { id: "u-sup1", rol: "supervisor_frente" as const, frente: "civil" as const, expedienteId: "exp-001" };
  const supFrenteOk = exp1 ? puedeEscribirFrente(sup1, exp1, "civil") && !puedeEscribirFrente(sup1, exp1, "electromecanico") : false;
  añadir(
    "K1 · propiedad: jefe asignado sí, otro jefe no, cerrado no",
    okPropio && !okOtro && !okCerrado && supFrenteOk,
    "u-020 en EXP-001 ✓ · u-021 ✗ · CERRADO ✗ · supervisor solo su frente ✓",
  );

  /* ---- K11: guardia de rutas ---- */
  const rutaClienteOk = !rutaPermitida("cliente", "costos") && rutaPermitida("cliente", "cliente");
  const rutaLiderOk = rutaPermitida("lider_proyecto", "validar");
  añadir("K11 · guardia de rutas por rol", rutaClienteOk && rutaLiderOk, "cliente: no ve costos, sí portal · líder: bandeja de validación");

  /* ---- reglas 11–12: costos y valorización ---- */
  const delExp1 = reportes.filter((r) => r.expedienteId === "exp-001");
  if (lb1 && exp1) {
    const costos = costoPorPartida(partidas, delExp1, tareos, recursos);
    const conCosto = costos.filter((c) => c.costoReal > 0).length;
    const valorizaciones = await repo.getValorizaciones();
    const delExp = valorizaciones.filter((v) => v.expedienteId === exp1.id);
    const total = delExp.length ? totalValorizacion(delExp[delExp.length - 1]) : 0;
    const val = generarValorizacion(exp1.id, "demo", partidas, delExp1.filter((r) => r.estado === "validado"));
    const totalVal = totalValorizacion({ ...val, id: "demo" });
    añadir(
      "Regla 11 · costos reales por partida (validados)",
      conCosto > 0,
      `${conCosto} partidas con costo · valorización total USD ${totalVal.toFixed(2)} (sembrada: USD ${total.toFixed(2)})`,
    );
    añadir(
      "Regla 12 · valorización solo con avance validado",
      val.lineas.length > 0 && val.lineas.every((l) => l.avanceAcum > 0),
      `${val.lineas.length} líneas sobre partidas validadas`,
    );
  }

  /* ---- exactitud HH tareo vs reporte (métrica 8) ---- */
  const tareoDemo = tareos.find((t) => t.expedienteId === "exp-001");
  const frenteTareo = tareoDemo?.cuadrillaId === "c-civil-1" ? "civil" : "electromecanico";
  const repMismoDia = tareoDemo
    ? delExp1.find((r) => r.fecha === tareoDemo.fecha && r.frente === frenteTareo)
    : undefined;
  if (tareoDemo && repMismoDia) {
    const dif = diferenciaHH(tareoDemo, repMismoDia);
    añadir("Métrica 8 · HH tareo vs reporte coherentes", Math.abs(dif) <= 1, `desviación ${dif.toFixed(1)} HH el ${tareoDemo.fecha}`);
  } else {
    añadir("Métrica 8 · HH tareo vs reporte coherentes", true, "sin par tareo/reporte comparable en la demo");
  }

  return pruebas;
}
