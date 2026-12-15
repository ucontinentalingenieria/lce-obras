# LCE Obras en Supabase

La [demo compartida](https://lce-obras.onrender.com/) acepta los diez accesos de prueba y los usuarios creados en Administración. Las operaciones se guardan en PostgreSQL bajo el esquema `lce_demo`. Cualquier visitante dispone de un acceso de administrador de demostración. Usar nombres, ubicaciones, importes y claves de prueba. Reservar las mediciones de investigación y los datos de obras reales para el entorno restringido.

## Recorrido de comprobación

1. Iniciar sesión con el perfil **Administrador**. Abrir **Usuarios → Nuevo usuario**. Elegir un nombre ficticio, un identificador disponible y el rol **Líder de Proyecto**. El alta requiere conexión.
2. En otra ventana privada, ingresar con ese usuario y `demo123`. El selector rápido muestra únicamente los perfiles originales. En **Cuenta y preferencias** se puede cambiar la clave de las cuentas adicionales. Usar una contraseña exclusiva de prueba.
3. Crear una obra desde **Expedientes → Nuevo expediente**. Verificar que aparezcan el expediente y su línea base en **Sincronización**. Esperar a que la cola quede vacía. Otra sesión con la misma cuenta recupera la obra. Gerencia también puede consultarla.
4. Asignar un jefe y, si procede, supervisores. Desde una cuenta de campo asignada, activar **Simular sin conexión**, registrar un cambio y comprobar el pendiente. Al desactivar la simulación, el autor debe seguir conectado o volver a ingresar para enviarlo.
5. En el segundo equipo pulsar **Sincronizar ahora**. Un conflicto real conserva ambas versiones hasta elegir. El ejercicio de conflicto del taller solo modifica el borrador de prueba local.
6. Si una cuenta se creó antes de esta integración, el administrador puede usar **Vincular cuenta local** desde el navegador de origen. Su contraseña anterior queda fuera de la nube. Los cambios que la versión anterior ya marcó como procesados siguen en ese navegador.

## Dónde se guarda cada dato

| Lugar | Contenido |
| --- | --- |
| `lce_demo.cuentas` | Diez accesos públicos, altas, roles, alcance del cliente y asignaciones de supervisión. El servidor conserva verificadores bcrypt. |
| `lce_demo.sesiones` | Huella de sesión y vencimiento de 12 horas o 30 días si se eligió recordar el acceso. |
| `lce_demo.registros` | Última versión por entidad e identificador. Incluye obra, autor, revisión y datos JSON. Una baja de parte de equipo conserva una marca con datos nulos. |
| `lce_demo.operaciones` | Confirmaciones por autor y operación. Un reintento con el mismo identificador recupera la revisión anterior. |
| IndexedDB del navegador | Copia de trabajo, borradores automáticos, cola, conflictos, archivos, coordenadas, firmas gráficas, preferencias, bitácora, telemetría y encuestas locales. |
| Archivos incluidos con la PWA | Ejemplos iniciales. Solo se transmiten las operaciones nuevas o las ediciones expresas. |

Las entidades sincronizadas son expedientes, líneas base, componentes, solicitudes de cambio, reportes, tareos, cuadrillas, personal, valorizaciones, partes de equipos, órdenes, pedidos, no conformidades, incidentes y actas. Cada envío se confirma por separado. Se comparten las referencias de las evidencias y de las firmas. Para consultar las imágenes hay que abrir el equipo de captura.

## Comprobar el servidor

En Supabase, elegir **Table Editor → esquema lce_demo → registros**. También se puede consultar este resumen sin mostrar cuentas, claves ni contenido de los registros.

```sql
select entidad, count(*) filter (where datos is not null) as vigentes,
       max(actualizado) as ultimo_cambio
from lce_demo.registros
group by entidad order by entidad;
```

Para una instalación nueva, aplicar [la migración de demostración](migrations/20261215000200_demo_compartida.sql) una vez. El proyecto LCE Obras ya la tiene instalada. El script define tablas con RLS, revoca el acceso directo y limita las llamadas a una función de entrada. La identidad de la demo se valida en ese esquema, independiente de Supabase Auth y de las tablas del piloto.

La PWA usa `POST /api/demo` en Next.js. El servidor llama a `public.lce_demo_api` con la clave publicable del proyecto. Para probar otra instalación definir ambas variables **en el servidor** y reiniciarlo.

```dotenv
LCE_SUPABASE_URL=https://<proyecto>.supabase.co
LCE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Evitar credenciales privilegiadas, tokens privados y contraseñas de Postgres. La demo incluye la dirección y la clave publicable predeterminadas para conservar los enlaces de Render. Una ejecución local sin esas variables también escribe en la misma demo compartida.

## Pruebas aisladas

Se recomienda Node.js 24. Los siguientes comandos usan IndexedDB y PostgreSQL en memoria. Las llamadas de red se reemplazan dentro de las pruebas.

```powershell
npm.cmd install --prefix node_modules/.lce-pruebas --no-save --no-package-lock --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.3 fake-indexeddb@6.2.9
$env:NODE_PATH = (Resolve-Path 'node_modules/.lce-pruebas/node_modules').Path
node --input-type=module -e "import {pruebas} from './supabase/tests/demo.mjs'; await pruebas()"
node --no-warnings supabase/tests/pwa.mjs
npm.cmd test
```

En los equipos compartidos conviene cerrar sesión al terminar. La retirada de permisos se comprueba al conectar con el servidor. Un equipo sin conexión puede conservar una copia previa. Restablecer la copia de un equipo elimina sus borradores, archivos y operaciones pendientes. Los cambios confirmados se recuperan al iniciar sesión.
