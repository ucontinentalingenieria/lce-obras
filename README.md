# LCE Obras — PWA offline-first para el seguimiento de obras

Prototipo funcional para la tesis: **gestión del seguimiento de obras** desde el campo,
sin conexión, con una sola fuente de verdad (la partida nace en el expediente y es la
misma en el cronograma, el reporte diario, el tareo, la Curva S y la valorización).

La interfaz usa la identidad de **LCE Ingeniería y Construcción S.A.C.**, tipografía
Inter autohospedada y una navegación adaptada al perfil. El estado del registro,
la conexión y la cola local se muestran por separado. Consulta la
[guía de la demo compartida](supabase/DEMO.md) para probar dos equipos y revisar los datos en Supabase.

---

## 1. Cómo ejecutar

### Entorno de desarrollo (Next.js 16 + Bun)

Instala Node.js 22.18 o una versión posterior y Bun. Desde la raíz del proyecto,
ejecuta los mismos comandos en PowerShell, macOS o Linux.

```bash
bun install --frozen-lockfile
npm run dev        # http://127.0.0.1:3000
npm test
```

Abre la URL en el navegador. La PWA se registra sola (`public/sw.js`) y el manifiesto
está en `public/manifest.webmanifest`. Para instalarla: menú del navegador →
«Instalar aplicación» (o Añadir a inicio en iOS/Safari).

### Demostración compartida (Next.js en Node.js)

La compilación `standalone` empaqueta la aplicación y sus rutas de servidor
para clima e IA. El servidor escucha en el puerto `PORT` que proporcione el alojamiento.

```bash
bun install --frozen-lockfile
npm run build
npm start
```

Publica mediante HTTPS en un servicio que ejecute Node.js. El flujo de campo usa
IndexedDB en el navegador y una cola de sincronización con Supabase. Tras la primera
carga, el service worker respalda los recursos visitados y las semillas en caché.
Clima e IA requieren conexión.

---

## 2. Estructura

```
public/
  manifest.webmanifest      # PWA instalable
  sw.js                     # service worker (precache + SWR de semillas)
  fonts/                    # Inter 400/500/600/700 (woff2, autohospedada)
  assets/                   # logos LCE e iconos (reemplazables, ver §5)
  data/                     # SEMILLAS de demostración (JSON)
    expedientes.json        #   3 expedientes demo (EN_EJECUCION / LISTO_PARA_ASIGNAR)
    lineasBase.json         #   plan económico + pesos + programado (25 días)
    reportes.json           #   38 reportes: días 1–18 (validado ≤15, enviado 16–17, borrador 18)
    tareo.json personal.json cuadrillas.json recursos.json
    valorizaciones.json componentes.json solicitudesCambio.json
    usuarios.json bitacora.json config.json
scripts/
  generar-seed.mjs          # regenera reportes.json + config.json (serie §10 del maestro)
src/
  app/                      # layout raíz + página única (SPA) + globals.css (tokens Relate)
  lib/pwa/
    db.ts                   # IndexedDB (lce-obras v4): entidades + outbox + conflictos + telemetría + blobs
    repository.ts           # datos iniciales, reglas de negocio y sincronización
    cola.ts  nube.ts        # envíos, conflictos y lectura de Supabase
  app/api/demo/route.ts     # RPC de ambos entornos, sesión y archivos privados
    types.ts  format.ts  auth.ts  telemetry.ts
    domain/                 # funciones PURAS de negocio
      avance.ts             #   reglas 1–5: metrados y pesos
      curvaS.ts             #   Curva S sin arrastre, IDC, proyección, valor ganado
      tareo.ts              #   reglas 9–10: HH, solapamientos
      costos.ts             #   reglas 11–12: costos reales y valorización
      permisos.ts           #   §C: puedeEscribir (por asignación), rutas por rol
    verificar.ts            # panel de verificación de reglas (Configuración)
  components/app/           # 20 pantallas (login, panel, expedientes, reporte 8 pasos,
                            # validación, curva S, tareo, recursos, costos, portal cliente,
                            # bitácora, outbox, usuarios, métricas, acerca, configuración…)
```

---

## 3. Decisiones de diseño (resumen)

- **SPA con enrutado por hash** (`#/panel`, `#/reporte/nuevo`, …): un solo shell
  con recursos en caché y operaciones de campo sin conexión tras la primera carga.
- **Repositorio intercambiable**: las pantallas nunca tocan IndexedDB; usan
  `src/lib/pwa/repository.ts` y la cola de sincronización (§4).
- **Outbox con estados** `pending → synced | conflict` (etiquetas en español
  «Pendiente / Sincronizado / Conflicto»), reintentos con **espera progresiva**
  (10 s × n², tope 5 min) y resolución «Conservar la mía / la otra / Combinar por campo».
- **Curva S oficial solo con reportes `validado`**; los días sin reporte quedan
  vacíos (sin arrastre) y existe la vista rotulada «incluir pendientes».
- **La fecha de ejecución** (no la de carga) posiciona el avance en la curva.
- **Autoguardado cada 5 s** del reporte en borrador (sin outbox); aviso
  `beforeunload` con cambios sin guardar.
- **Evidencias**: la cámara genera blobs comprimidos en canvas; se guardan en el
  store local `blobs`. Se sincronizan sus referencias y descripciones.
- **Telemetría silenciosa** (§9): tiempos de edición activa, % dentro de jornada,
  desvío de validación, % partidas con evidencia, exactitud HH, cierre de tareo,
  desvío de costos y % de operaciones sin conflicto. SUS (10 ítems) y Likert por
  dimensiones, con exportación CSV (`#/acerca` y `#/indicadores`).
- **Valores [POR CONFIRMAR]** asumidos y editables en `#/config`: jornada 8 h,
  hora límite 18:30, umbral de tormenta 8 h, turnos 14x7, proyección a 5 días.

### Datos de aceptación (serie §10 del maestro)

- Avance real demo días 1–18: `0.019 … 0.011` → **acumulado ≈ 32.90 % al día 18**
  (vista «incluir pendientes»); **30.00 % oficial** al día 15 (solo validados).
- Programado al día 18: 76.12 % → la demostración muestra **atraso** (IDC ≈ 0.39–0.43).
- Expediente EXP-2026-001: costo directo **39,102.45** + GG 15 % + utilidad 10 % =
  **48,878.07** USD (sin IGV), 6 grupos y 23 partidas (Σ pesos = 1 en ambos niveles).
- EXP-2026-003 incluye un reporte **devuelto con observaciones** (prompt adicional §J).

Para regenerar la semilla de reportes:

```bash
node scripts/generar-seed.mjs   # verifica Σ pesos, aporte diario exacto y acumulados
```

---

## 4. Integración con Supabase

La [demostración en Render](https://lce-obras.onrender.com/) conserva los usuarios de ejemplo. Administración puede crear cuentas adicionales. El Líder de Proyecto crea expedientes y asigna al equipo. Al iniciar sesión, recuperar la red o pulsar **Sincronizar ahora**, la PWA envía los cambios pendientes del autor y descarga las versiones disponibles para su perfil.

El acceso abre **Demostración** por defecto. Los diez perfiles públicos solo deben utilizar datos e imágenes ficticios. En **Datos reales** se exige un correo confirmado por Supabase Auth y un perfil activo asignado por Administración. Cada expediente pertenece al entorno en que se crea. El primer administrador real queda pendiente de activación.

La API de Next.js usa `lce_demo_api` y `lce_campo_api`. La [guía técnica](supabase/DEMO.md) explica el esquema, la activación inicial y las pruebas con dos dispositivos. Los datos de demostración quedan fuera de las fichas de investigación.

---

## 5. Cómo reemplazar logos y marcas

Los archivos viven en `public/assets/`:

- `logo-lce.png` / `logo-lce-blanco.png` — logotipo corporativo (encabezado, splash,
  reportes impresos, pie). Reemplazar por el definitivo manteniendo el nombre.
- `icon-512.png` y `favicon-lce-192.png` — iconos de la PWA (y `manifest.webmanifest`).
- En el reporte impreso (`ReporteVista`) el logo del **cliente** es un marcador de
  posición: sustituir el texto «LOGO CLIENTE» por el archivo correspondiente.
- Pie de página/acerca: marca de la universidad como marcador de posición.

No hay referencias duras a colores en los componentes: los tokens están en
`src/app/globals.css` (`--primary`, `--background`, …) y las clases de estado
(`.estado-*`) centralizan la semántica visual.

---

## 6. Cómo reiniciar la copia local de la demostración

El reinicio borra los pendientes y archivos de este navegador. Los datos de Supabase se recuperan al volver a ingresar.

1. **En la app**: `#/config` → «Reiniciar datos de demostración» (borra IndexedDB y
   vuelve a sembrar desde `/data`).
2. **Manual**: DevTools → Application → IndexedDB → borrar la base `lce-obras` y
   recargar (el service worker revalida las semillas).

Para cambiar la serie de demostración, edita o re-ejecuta
`scripts/generar-seed.mjs` y reinicia los datos.

---

## 7. Credenciales de prueba (solo demo)

| Usuario | Clave | Rol |
|---|---|---|
| `admin` | `demo123` | Administrador |
| `lider1` | `demo123` | Líder de Proyecto (EXP-001, EXP-002) |
| `jefe1` | `demo123` | Jefe de Obra (EXP-001) |
| `sup1` / `sup2` | `demo123` | Supervisores de frente (civil / electromecánico) |
| `lider2` | `demo123` | Líder de Proyecto (EXP-003) |
| `jefe3` | `demo123` | Jefe de Obra disponible para asignación |
| `jefe2` | `demo123` | Jefe de Obra (EXP-003) — prueba K1 de aislamiento |
| `gerencia` | `demo123` | Gerencia (solo lectura) |
| `cliente` | `demo123` | Cliente (avance validado y conformidad) |

---

## 8. Alcance de la demostración

- Las cuentas originales admiten ingreso sin red en equipos que ya tengan la semilla. El primer acceso con cuentas nuevas requiere conexión.
- Los borradores automáticos, fotos, coordenadas, firmas gráficas, configuración, encuestas y bitácora permanecen en el dispositivo.
- La administración de prueba es pública. Las cuentas y los registros de la demo se almacenan en `lce_demo`, separados del piloto de investigación.
