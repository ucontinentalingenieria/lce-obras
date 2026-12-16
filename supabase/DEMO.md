# LCE Obras en Supabase

La [demo compartida](https://lce-obras.onrender.com/) acepta los diez accesos de prueba y los usuarios creados en Administración. Las operaciones se guardan en PostgreSQL bajo el esquema `lce_demo`. Cualquier visitante dispone de un acceso de administrador de demostración. Usar nombres, ubicaciones, importes y claves de prueba. Las mediciones de la tesis se recogen por separado con los instrumentos del estudio.

## Elegir el entorno

La [portada del jurado](https://ucontinentalingenieria.github.io/lce-obras/) abre **Demostración**. Para trabajar sin mezclar participantes de un taller, el administrador de la demo puede crear cuentas ficticias distintas. Los datos de la misma cuenta se comparten entre dispositivos. Las respuestas guardadas en un perfil público pueden ser vistas y modificadas por otra persona que utilice ese perfil.

El selector de inicio abre [Datos reales](https://lce-obras.onrender.com/?entorno=real) con otra sesión y otra base local por usuario. Las obras se crean en el entorno activo. Cerrar sesión antes de entregar el equipo a otra persona. Una cuenta creada en la demo no da acceso al entorno real.

### Activación posterior del primer administrador real

La instalación deja el entorno vacío. Esta operación queda reservada al propietario del proyecto cuando decida activarlo.

1. En el panel de Supabase, comprobar en **Authentication → Users** que la cuenta tenga un correo confirmado. La contraseña queda en Supabase Auth.
2. En el editor SQL del proyecto, sustituir los dos textos del ejemplo por el correo confirmado y el nombre del responsable. Ejecutar la sentencia una sola vez con permisos de propietario.

```sql
select lce_privado.activar_administrador('responsable@example.invalid', 'Responsable de la obra');
```

3. Entrar en **Datos reales** con esa cuenta. En **Usuarios → Nuevo usuario**, vincular los demás correos confirmados y asignar sus roles. El primer administrador solo gestiona accesos y parámetros. El **Líder de Proyecto** crea y asigna expedientes.
4. Antes de utilizar información personal, verificar permisos con identidades controladas y equipos de prueba, revocación de accesos y tratamiento de copias sin conexión. No introducir información identificable de trabajadores en las pruebas ni en las capturas del jurado.

## Recorrido de comprobación

1. Iniciar sesión con el perfil **Administrador**. Abrir **Usuarios → Nuevo usuario**. Elegir un nombre ficticio, un identificador disponible y el rol **Líder de Proyecto**. El alta requiere conexión.
2. En otra ventana privada, ingresar con ese usuario y `demo123`. El selector rápido muestra únicamente los perfiles originales. En **Cuenta y preferencias** se puede cambiar la clave de las cuentas adicionales. Usar una contraseña exclusiva de prueba.
3. Crear una obra desde **Expedientes → Nuevo expediente**. Verificar que aparezcan el expediente y su línea base en **Sincronización**. Esperar a que la cola quede vacía. Otra sesión con la misma cuenta recupera la obra. Gerencia también puede consultarla.
4. Asignar un jefe y, si procede, supervisores. En **Expediente → Asignación → Agregar a la obra**, crear la cuadrilla y su personal. Allí también se registran materiales, equipos y subcontratas. Desde una cuenta de campo asignada, activar **Simular sin conexión**, registrar un cambio y comprobar el pendiente. Al desactivar la simulación, el autor debe seguir conectado o volver a ingresar para enviarlo.
5. En el segundo equipo pulsar **Sincronizar ahora**. Un conflicto real conserva ambas versiones hasta elegir. El ejercicio de conflicto del taller solo modifica el borrador de prueba local.
6. Si una cuenta se creó antes de esta integración, el administrador puede usar **Vincular cuenta local** desde el navegador de origen. Su contraseña anterior queda fuera de la nube. Los cambios que la versión anterior ya marcó como procesados siguen en ese navegador.

## Dónde se guarda cada dato

| Lugar | Contenido |
| --- | --- |
| `lce_demo.cuentas` | Diez accesos públicos, altas, roles, alcance del cliente y asignaciones de supervisión. El servidor conserva verificadores bcrypt. |
| `lce_demo.sesiones` | Huella de sesión y vencimiento de 12 horas o 30 días si se eligió recordar el acceso. |
| `lce_demo.registros` | Última versión por entidad e identificador. Incluye obra, autor, revisión y datos JSON. Una baja de parte de equipo conserva una marca con datos nulos. |
| `lce_demo.operaciones` | Confirmaciones por autor y operación. Un reintento con el mismo identificador recupera la revisión anterior. |
| `lce_demo` | 42 tablas operativas relacionadas más los registros de sincronización, cuentas y catálogo. La carga inicial incluye tres obras, 38 reportes y 24 tareos. |
| `public` y `lce_campo` | Modelo operativo y sincronización de datos reales. Cada cuenta depende de Auth y de un perfil autorizado. |
| `lce_privado` | Historial de versiones, reservas de archivos, eventos de actividad, ajustes y evaluación interna por perfil. |
| Storage privado `lce-evidencias` | Fotos y firmas de reportes enviados. Se comprueba su huella SHA-256 al recuperar el archivo. |
| IndexedDB | Copia de trabajo, borradores automáticos, archivos en caché, cola, conflictos y preferencias del dispositivo. El envío de fotos de demostración excluye el campo de coordenadas. |
| `investigacion` | Espacio reservado. Los ejercicios y cuestionarios de la aplicación no generan participantes ni resultados de investigación. |

Las entidades sincronizadas son expedientes, líneas base, componentes, solicitudes de cambio, reportes, tareos, cuadrillas, personal, recursos, valorizaciones, partes de equipos, órdenes, pedidos, no conformidades, incidentes y actas. Cada envío se confirma por separado. La aplicación envía las imágenes PNG, JPEG o WebP de hasta 5 MB antes del reporte. Un error deja el envío pendiente para reintentar. Los gráficos de muestra incluidos de origen son ilustraciones locales. Los archivos de versiones antiguas que solo existen en un navegador requieren sincronizar el reporte desde ese dispositivo.

## Comprobar el servidor

En Supabase, elegir **Table Editor → esquema lce_demo → registros**. También se puede consultar este resumen sin mostrar cuentas, claves ni contenido de los registros.

```sql
select entidad, count(*) filter (where datos is not null) as vigentes,
       max(actualizado) as ultimo_cambio
from lce_demo.registros
group by entidad order by entidad;
```

El proyecto LCE Obras ya tiene instaladas las cuatro migraciones. Para reproducir la instalación en **otro proyecto vacío**, crear el depósito privado `lce-evidencias` y aplicar [001](migrations/20261215000100_lce_obras.sql) y [002](migrations/20261215000200_demo_compartida.sql) en ese orden. Ejecutar `node supabase/tests/semilla.cjs` desde la raíz. Aplicar el archivo generado `node_modules/.lce-pruebas/instalacion.sql`, que incluye [003](migrations/20261215000300_entornos.sql) con los ejemplos de `public/data`. Aplicar al final [004](migrations/20261215000400_descargas.sql). La instalación con ejemplos se detiene si encuentra obras o perfiles reales. Evitar ejecutar dos veces la migración 003.

La sincronización conserva la última versión del documento y sus relaciones en la misma transacción. Los reintentos usan un identificador de operación. Las tablas iniciales de ejemplo ya están cargadas en el esquema de práctica. La PWA también conserva esos ejemplos para el inicio sin conexión. Los cambios de la aplicación se guardan en el servidor. Editar tablas directamente no genera un envío para la PWA.

Next.js atiende ambos entornos en `/api/demo`. El servidor usa la clave publicable para la función de demostración. En el entorno real utiliza Supabase Auth y la función `public.lce_campo_api`, con tokens en cookies HttpOnly. Los archivos viajan por PUT y GET. Para probar otra instalación definir ambas variables **en el servidor** y reiniciarlo.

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
node supabase/tests/pruebas.mjs
node supabase/tests/entornos.mjs
node --no-warnings supabase/tests/campo.mjs
node --no-warnings supabase/tests/pwa.mjs
npm.cmd test
```

En los equipos compartidos conviene cerrar sesión al terminar. La retirada de permisos se comprueba al conectar con el servidor. Un equipo sin conexión puede conservar una copia previa. Restablecer la copia de un equipo elimina sus borradores, archivos y operaciones pendientes. Los cambios confirmados se recuperan al iniciar sesión.
