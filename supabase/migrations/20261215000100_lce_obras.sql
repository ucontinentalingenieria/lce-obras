-- LCE Obras | 001. Base operativa y estudio de campo. Instalación única.
-- PostgreSQL + Supabase Auth. Sin cuentas, credenciales ni obras de ejemplo.
-- Cada relación nueva queda protegida en la misma transacción.
begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog, public;

-- Los esquemas exclusivos actúan como protección frente a una segunda ejecución.
create schema lce_privado;
create schema investigacion;
revoke all on schema lce_privado, investigacion from public, anon, authenticated;

-- Identidad provisionada tras crear la cuenta en Auth. El usuario no elige su rol.
create table public.perfiles (
  id uuid primary key references auth.users(id),
  nombre text not null check (btrim(nombre) <> ''),
  rol text not null check (rol in ('administrador','lider_proyecto','jefe_obra','supervisor_frente','gerencia','cliente')),
  activo boolean not null default true,
  usuario text unique check (usuario = lower(btrim(usuario)) and usuario <> '')
);
create table public.expedientes (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo = upper(btrim(codigo)) and codigo <> ''),
  nombre text not null check (btrim(nombre) <> ''),
  lider_id uuid not null references public.perfiles(id),
  estado text not null default 'BORRADOR' check (estado in
    ('BORRADOR','LISTO_PARA_ASIGNAR','ASIGNADO','EN_EJECUCION','PARALIZADO','POR_CIERRE','CERRADO')),
  cliente text not null check (btrim(cliente) <> ''),
  proceso text not null check (btrim(proceso) <> ''),
  orden_compra text not null check (btrim(orden_compra) <> ''),
  adjudicada_el date not null,
  inicio_previsto date not null check (inicio_previsto >= adjudicada_el),
  plazo_dias integer not null check (plazo_dias between 1 and 36525),
  garantia_meses integer not null default 0 check (garantia_meses >= 0),
  ubicacion text not null,
  motivo_paralizacion text
);
create table public.configuracion_obra (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null unique references public.expedientes(id),
  jornada_horas numeric(5,2) not null check (jornada_horas > 0 and jornada_horas <= 24),
  limite_envio time not null,
  zona_horaria text not null default 'America/Lima',
  detalles jsonb not null default '{}' check (jsonb_typeof(detalles)='object'),
  parametros jsonb not null default '{}' check (jsonb_typeof(parametros)='object'),
  aceptada_en timestamptz
);
create table public.frentes (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  codigo text not null check (btrim(codigo) <> ''),
  nombre text not null check (btrim(nombre) <> ''),
  unique(expediente_id,id), unique(expediente_id,codigo)
);
create table public.asignaciones (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  usuario_id uuid not null references public.perfiles(id),
  rol text not null check (rol in ('jefe_obra','supervisor_frente','cliente')),
  frente_id uuid,
  desde date not null, hasta date check (hasta >= desde),
  asignado_por uuid not null references public.perfiles(id),
  motivo text not null,
  check ((rol='supervisor_frente') = (frente_id is not null)),
  foreign key (expediente_id,frente_id) references public.frentes(expediente_id,id)
);
create unique index asignacion_abierta on public.asignaciones(expediente_id,usuario_id,frente_id)
  nulls not distinct where hasta is null;
create index asignacion_lectura on public.asignaciones(usuario_id,expediente_id,desde,hasta);
create table public.entregables (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  nombre text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente','en_revision','entregado')),
  ruta_archivo text check (split_part(ruta_archivo,'/',1)=expediente_id::text)
);
-- Se conserva cada revisión del presupuesto. Pesos y avances son fracciones de 0 a 1.
create table public.lineas_base (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  version integer not null check (version > 0),
  vigente boolean not null default false,
  congelada_en timestamptz, motivo_revision text,
  moneda text not null default 'USD' check (moneda ~ '^[A-Z]{3}$'),
  costo_directo numeric(18,2) not null check (costo_directo >= 0),
  gastos_generales_pct numeric(8,4) not null check (gastos_generales_pct >= 0),
  utilidad_pct numeric(8,4) not null check (utilidad_pct >= 0),
  unique(expediente_id,id), unique(expediente_id,version)
);
create unique index una_base_vigente on public.lineas_base(expediente_id) where vigente;
create table public.grupos_partida (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  linea_base_id uuid not null, frente_id uuid not null,
  codigo text not null, nombre text not null,
  peso numeric(12,10) not null check (peso between 0 and 1),
  foreign key (expediente_id,linea_base_id) references public.lineas_base(expediente_id,id),
  foreign key (expediente_id,frente_id) references public.frentes(expediente_id,id),
  unique (expediente_id,linea_base_id,id), unique(linea_base_id,codigo)
);
create table public.partidas (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  linea_base_id uuid not null, grupo_id uuid not null,
  codigo text not null check (btrim(codigo) <> ''), descripcion text not null, unidad text not null,
  metrado numeric(18,5) not null check (metrado > 0 and metrado <> 'NaN'),
  peso numeric(12,10) not null check (peso between 0 and 1),
  dia_inicio int check (dia_inicio > 0), dia_fin int check (dia_fin >= dia_inicio),
  check ((dia_inicio is null)=(dia_fin is null)),
  foreign key (expediente_id,linea_base_id,grupo_id) references public.grupos_partida(expediente_id,linea_base_id,id),
  unique(expediente_id,id), unique(linea_base_id,codigo), unique(expediente_id,linea_base_id,id)
);
create table public.cronograma (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  linea_base_id uuid not null,
  dia int not null check (dia > 0), fecha date not null,
  programado_dia numeric(12,10) not null check (programado_dia between 0 and 1),
  foreign key (expediente_id,linea_base_id) references public.lineas_base(expediente_id,id),
  unique(linea_base_id,dia), unique(linea_base_id,fecha)
);
create table public.componentes (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  nombre text not null, unique(expediente_id,id)
);
create table public.componente_partidas (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  componente_id uuid not null, partida_id uuid not null,
  foreign key (expediente_id,componente_id) references public.componentes(expediente_id,id),
  foreign key (expediente_id,partida_id) references public.partidas(expediente_id,id),
  unique(componente_id,partida_id)
);
create table public.solicitudes_cambio (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  partida_id uuid not null, solicitante_id uuid not null references public.perfiles(id),
  metrado_anterior numeric(18,5) not null check (metrado_anterior > 0),
  metrado_propuesto numeric(18,5) not null check (metrado_propuesto > 0),
  motivo text not null, estado text not null default 'pendiente' check (estado in ('pendiente','aprobada','rechazada')),
  resuelta_por uuid references public.perfiles(id), resolucion text, fecha date not null,
  check ((estado='pendiente')=(resuelta_por is null)),
  foreign key (expediente_id,partida_id) references public.partidas(expediente_id,id)
);
create table public.recursos (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  tipo text not null check (tipo in ('material','equipo','subcontrata')),
  nombre text not null, unidad text not null,
  unique(expediente_id,id)
);

-- Operación de campo. Las fechas representan jornadas de obra y los instantes
-- incluyen zona horaria. El cierre se mide desde el fin real del turno.
create table public.cuadrillas (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  frente_id uuid not null,
  nombre text not null check (btrim(nombre) <> ''),
  supervisor_id uuid not null references public.perfiles(id),
  activa boolean not null default true,
  unique (expediente_id, id),
  unique (expediente_id, frente_id, id),
  unique (expediente_id, frente_id, nombre),
  foreign key (expediente_id, frente_id) references public.frentes(expediente_id, id)
);

create table public.trabajadores (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  cuadrilla_id uuid,
  codigo text not null check (btrim(codigo) <> ''),
  nombre text not null check (btrim(nombre) <> ''),
  categoria text not null check (btrim(categoria) <> ''),
  activo boolean not null default true,
  unique (expediente_id, id),
  unique (expediente_id, codigo),
  foreign key (expediente_id, cuadrilla_id) references public.cuadrillas(expediente_id, id)
);

create table public.tareos (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  frente_id uuid not null,
  cuadrilla_id uuid not null,
  fecha date not null,
  turno text not null check (turno in ('dia','noche')),
  autor_id uuid not null references public.perfiles(id),
  estado text not null default 'borrador' check (estado in ('borrador','enviado','devuelto','validado')),
  fin_jornada timestamptz,
  enviado_en timestamptz,
  validado_en timestamptz,
  validado_por uuid references public.perfiles(id),
  observaciones text,
  unique (expediente_id, id),
  unique (expediente_id, cuadrilla_id, fecha, turno),
  foreign key (expediente_id, frente_id, cuadrilla_id)
    references public.cuadrillas(expediente_id, frente_id, id),
  check (estado = 'borrador' or enviado_en is not null),
  check ((estado = 'validado') = (validado_en is not null)),
  check ((validado_por is null) = (validado_en is null)),
  check (validado_en is null or (fin_jornada is not null and validado_en >= fin_jornada and validado_en >= enviado_en))
);

-- Se conserva la categoría de la jornada aunque cambie posteriormente el padrón.
-- En una reasignación el frente de destino puede diferir del de la cuadrilla.
create table public.tareo_detalles (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  tareo_id uuid not null,
  trabajador_id uuid not null,
  frente_id uuid not null,
  partida_id uuid,
  categoria text check (btrim(categoria) <> ''),
  estado text not null check (estado in ('presente','ausente','permiso','descanso','capacitacion','reasignado')),
  entrada timestamptz,
  salida timestamptz,
  horas_normales numeric(5,2) not null default 0 check (horas_normales between 0 and 24),
  horas_extra numeric(5,2) not null default 0 check (horas_extra between 0 and 24),
  horas_no_productivas numeric(5,2) not null default 0 check (horas_no_productivas between 0 and 24),
  extra_manual numeric(5,2) check (extra_manual between 0 and 24),
  observacion text,
  unique (expediente_id, tareo_id, trabajador_id),
  foreign key (expediente_id, tareo_id) references public.tareos(expediente_id, id),
  foreign key (expediente_id, trabajador_id) references public.trabajadores(expediente_id, id),
  foreign key (expediente_id, frente_id) references public.frentes(expediente_id, id),
  foreign key (expediente_id, partida_id) references public.partidas(expediente_id, id),
  check (salida is null or (entrada is not null and salida > entrada and salida - entrada <= interval '24 hours')),
  check (horas_normales + horas_extra + horas_no_productivas <= 24),
  check (salida is null or horas_normales + horas_extra + horas_no_productivas <=
    extract(epoch from salida - entrada) / 3600 + 0.01),
  check (estado in ('presente','reasignado') or (horas_normales = 0 and horas_extra = 0))
);

-- Una rectificación vive en otra fila. Su original sigue vigente durante la revisión.
-- Los avances se expresan en fracciones de 0 a 1, igual que en el dominio de la PWA.
create table public.reportes (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  frente_id uuid not null,
  linea_base_id uuid not null,
  autor_id uuid not null references public.perfiles(id),
  fecha date not null,
  numero integer not null check (numero > 0),
  estado text not null default 'borrador'
    check (estado in ('borrador','enviado','devuelto','validado','rectificado')),
  clima text check (clima in ('despejado','nublado','lluvia','tormenta')),
  nota_clima text,
  charla_5min boolean,
  incidentes integer check (incidentes >= 0),
  observaciones_hse text,
  avance_dia numeric(10,8) check (avance_dia between 0 and 1),
  avance_acumulado numeric(10,8) check (avance_acumulado between 0 and 1),
  inicio_edicion timestamptz,
  segundos_edicion integer check (segundos_edicion >= 0),
  entregado_al_jefe_en timestamptz,
  nota_jefe text,
  limite_envio timestamptz,
  enviado_en timestamptz,
  validado_en timestamptz,
  validado_por uuid references public.perfiles(id),
  observaciones text,
  resumen_ejecutivo text,
  rectificado_de uuid,
  motivo_rectificacion text,
  conformidad text not null default 'pendiente' check (conformidad in ('pendiente','conforme','observado')),
  conformidad_por uuid references public.perfiles(id),
  conformidad_en timestamptz,
  comentario_cliente text,
  unique (expediente_id, id),
  unique (expediente_id, frente_id, fecha, id),
  unique (expediente_id, linea_base_id, id),
  unique (rectificado_de),
  foreign key (expediente_id, frente_id) references public.frentes(expediente_id, id),
  foreign key (expediente_id, linea_base_id) references public.lineas_base(expediente_id, id),
  foreign key (expediente_id, frente_id, fecha, rectificado_de)
    references public.reportes(expediente_id, frente_id, fecha, id),
  check (rectificado_de is null or (rectificado_de <> id and coalesce(btrim(motivo_rectificacion),'') <> '')),
  check (estado not in ('enviado','validado','rectificado') or
    (enviado_en is not null and avance_dia is not null and avance_acumulado is not null)),
  check ((estado in ('validado','rectificado')) = (validado_en is not null)),
  check ((validado_por is null) = (validado_en is null)),
  check (validado_en >= enviado_en),
  check (conformidad = 'pendiente' or (conformidad_por is not null and conformidad_en is not null))
);

create unique index reportes_original_dia on public.reportes(expediente_id, frente_id, fecha)
  where rectificado_de is null;
create unique index reportes_validado_dia on public.reportes(expediente_id, frente_id, fecha)
  where estado = 'validado';

-- Una fila por intento, incluso si la validación coincide con lo enviado.
-- El instante de recepción permite diferenciar captura sin red y envío efectivo.
create table public.reporte_envios (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  reporte_id uuid not null,
  intento integer not null check (intento > 0),
  enviado_por uuid not null references public.perfiles(id),
  enviado_en timestamptz not null,
  recibido_en timestamptz not null default now(),
  avance_enviado numeric(10,8) not null check (avance_enviado between 0 and 1),
  avance_validado numeric(10,8) check (avance_validado between 0 and 1),
  decision text check (decision in ('devuelto','validado')),
  decidido_por uuid references public.perfiles(id),
  decidido_en timestamptz,
  observaciones text,
  unique (expediente_id, reporte_id, intento),
  check (decidido_en >= recibido_en),
  foreign key (expediente_id, reporte_id) references public.reportes(expediente_id, id),
  check ((decision is null) = (decidido_por is null) and (decision is null) = (decidido_en is null)),
  check ((decision is not distinct from 'validado') = (avance_validado is not null)),
  check (decision <> 'devuelto' or coalesce(btrim(observaciones),'') <> '')
);

create table public.reporte_avances (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  reporte_id uuid not null,
  linea_base_id uuid not null,
  partida_id uuid not null,
  metrado_dia numeric(18,6) not null check (metrado_dia >= 0),
  observacion text,
  unique (expediente_id, reporte_id, partida_id),
  foreign key (expediente_id, linea_base_id, reporte_id) references public.reportes(expediente_id, linea_base_id, id),
  foreign key (expediente_id, linea_base_id, partida_id) references public.partidas(expediente_id, linea_base_id, id)
);

create table public.reporte_personal (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  reporte_id uuid not null,
  trabajador_id uuid not null,
  horas numeric(5,2) not null check (horas between 0 and 24),
  rol_en_obra text,
  unique (expediente_id, reporte_id, trabajador_id),
  foreign key (expediente_id, reporte_id) references public.reportes(expediente_id, id),
  foreign key (expediente_id, trabajador_id) references public.trabajadores(expediente_id, id)
);

create table public.reporte_recursos (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  reporte_id uuid not null,
  recurso_id uuid not null,
  cantidad numeric(18,6) not null check (cantidad > 0),
  unique (expediente_id, reporte_id, recurso_id),
  foreign key (expediente_id, reporte_id) references public.reportes(expediente_id, id),
  foreign key (expediente_id, recurso_id) references public.recursos(expediente_id, id)
);

create table public.reporte_paralizaciones (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  reporte_id uuid not null,
  inicio timestamptz not null,
  fin timestamptz not null,
  motivo text not null check (btrim(motivo) <> ''),
  nota text,
  foreign key (expediente_id, reporte_id) references public.reportes(expediente_id, id),
  check (fin > inicio and fin - inicio <= interval '24 hours')
);

create table public.reporte_hse (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  reporte_id uuid not null,
  tipo text not null check (tipo in ('altura','energias','izaje','espacio','excavacion','electrico')),
  codigo_item text not null,
  pregunta text not null,
  respuesta text check (respuesta in ('ok','no','na')),
  nota text,
  unique (expediente_id, reporte_id, tipo, codigo_item),
  foreign key (expediente_id, reporte_id) references public.reportes(expediente_id, id)
);

-- Solo se almacena la ruta relativa del objeto privado, nunca un enlace público.
create table public.evidencias (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  reporte_id uuid not null,
  partida_id uuid not null,
  autor_id uuid not null references public.perfiles(id),
  tomada_en timestamptz not null,
  ruta_archivo text not null check (ruta_archivo ~ ('^' || expediente_id::text || '/' || reporte_id::text || '/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp|pdf)$')),
  sha256 text check (sha256 ~ '^[A-Fa-f0-9]{64}$'),
  latitud numeric(9,6) check (latitud between -90 and 90),
  longitud numeric(9,6) check (longitud between -180 and 180),
  pie text,
  unique (expediente_id, id),
  unique (ruta_archivo),
  foreign key (expediente_id,reporte_id,partida_id) references public.reporte_avances(expediente_id,reporte_id,partida_id),
  foreign key (expediente_id, reporte_id) references public.reportes(expediente_id, id),
  foreign key (expediente_id, partida_id) references public.partidas(expediente_id, id),
  check ((latitud is null) = (longitud is null))
);

create table public.reporte_firmas (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  reporte_id uuid not null,
  firmante_id uuid not null references public.perfiles(id),
  rol text not null check (rol in ('jefe_obra','cliente')),
  firmado_en timestamptz not null,
  ruta_archivo text not null check (ruta_archivo ~ ('^' || expediente_id::text || '/' || reporte_id::text || '/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp|pdf)$')),
  sha256 text not null check (sha256 ~ '^[A-Fa-f0-9]{64}$'),
  unique (expediente_id, reporte_id, firmante_id, firmado_en),
  foreign key (expediente_id, reporte_id) references public.reportes(expediente_id, id)
);

-- Gestión de obra. Los folios y los periodos son únicos dentro de cada expediente.
-- La hora de inicio de la tarea puede preceder a la del primer guardado en línea.
create table public.valorizaciones (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  periodo text not null check (periodo ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  estado text not null default 'borrador'
    check (estado in ('borrador', 'presentada', 'conformada', 'facturable')),
  inicio_elaboracion timestamptz,
  presentada_en timestamptz,
  conformidad_fecha date,
  confirmada_por uuid references public.perfiles(id),
  unique (expediente_id, id),
  unique (expediente_id, periodo),
  check (presentada_en >= inicio_elaboracion),
  check ((estado = 'borrador') = (presentada_en is null)),
  check ((estado in ('conformada', 'facturable')) = (conformidad_fecha is not null)),
  check ((confirmada_por is null) = (conformidad_fecha is null))
);

create table public.valorizacion_lineas (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  valorizacion_id uuid not null,
  partida_id uuid not null,
  avance_acum numeric(9,8) not null check (avance_acum between 0 and 1),
  monto_acum numeric(18,2) not null check (monto_acum >= 0 and monto_acum <> 'NaN'),
  unique (expediente_id, valorizacion_id, partida_id),
  foreign key (expediente_id, valorizacion_id) references public.valorizaciones(expediente_id, id),
  foreign key (expediente_id, partida_id) references public.partidas(expediente_id, id)
);

create table public.partes_equipo (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  recurso_id uuid not null,
  fecha date not null,
  horometro_inicio numeric(16,4) not null check (horometro_inicio >= 0),
  horometro_fin numeric(16,4) not null,
  horas_trabajo numeric(6,4) generated always as (horometro_fin - horometro_inicio) stored,
  combustible_gal numeric(12,4) not null default 0 check (combustible_gal >= 0 and combustible_gal <> 'NaN'),
  estado_operativo text not null check (estado_operativo in ('operativo', 'mantenimiento', 'averiado')),
  operador text,
  observacion text,
  autor_id uuid not null references public.perfiles(id),
  unique (expediente_id, recurso_id, fecha),
  foreign key (expediente_id, recurso_id) references public.recursos(expediente_id, id),
  check (horas_trabajo between 0 and 24)
);

create table public.pedidos_materiales (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  numero integer not null check (numero > 0),
  fecha date not null,
  solicitante_id uuid not null references public.perfiles(id),
  destino text not null check (btrim(destino) <> ''),
  urgencia text not null default 'normal' check (urgencia in ('normal', 'alta', 'critica')),
  nota text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobado', 'rechazado', 'entregado')),
  resuelto_por_id uuid references public.perfiles(id),
  resolucion text,
  unique (expediente_id, id),
  unique (expediente_id, numero),
  check ((estado = 'pendiente') = (resuelto_por_id is null)),
  check (estado <> 'rechazado' or nullif(btrim(resolucion), '') is not null)
);

create table public.pedido_lineas (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  pedido_id uuid not null,
  renglon integer not null check (renglon > 0),
  recurso_id uuid not null,
  cantidad numeric(18,4) not null check (cantidad > 0 and cantidad <> 'NaN'),
  comentario text,
  unique (expediente_id, pedido_id, renglon),
  foreign key (expediente_id, pedido_id) references public.pedidos_materiales(expediente_id, id),
  foreign key (expediente_id, recurso_id) references public.recursos(expediente_id, id)
);

create table public.ordenes_trabajo (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  numero integer not null check (numero > 0),
  fecha date not null,
  hora time,
  instruye text not null check (btrim(instruye) <> ''),
  instruccion text not null check (btrim(instruccion) <> ''),
  afecta_plazo boolean not null default false,
  afecta_costo boolean not null default false,
  respuesta text,
  estado text not null default 'registrada' check (estado in ('registrada', 'respondida', 'cerrada')),
  autor_id uuid not null references public.perfiles(id),
  unique (expediente_id, numero),
  check (estado = 'registrada' or nullif(btrim(respuesta), '') is not null)
);

-- Una observación puede clasificarse antes de enlazar su documento de origen.
create table public.no_conformidades (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  numero integer not null check (numero > 0),
  fecha date not null,
  origen text not null check (origen in ('reporte', 'valorizacion', 'libre')),
  reporte_id uuid,
  valorizacion_id uuid,
  descripcion text not null check (btrim(descripcion) <> ''),
  gravedad text not null check (gravedad in ('menor', 'mayor', 'critica')),
  plan_accion text not null check (btrim(plan_accion) <> ''),
  responsable_id uuid not null references public.perfiles(id),
  fecha_compromiso date not null check (fecha_compromiso >= fecha),
  estado text not null default 'abierta' check (estado in ('abierta', 'tratamiento', 'cerrada')),
  cierre_nota text,
  autor_id uuid not null references public.perfiles(id),
  unique (expediente_id, numero),
  foreign key (expediente_id, reporte_id) references public.reportes(expediente_id, id),
  foreign key (expediente_id, valorizacion_id) references public.valorizaciones(expediente_id, id),
  check (reporte_id is null or origen = 'reporte'),
  check (valorizacion_id is null or origen = 'valorizacion'),
  check (estado <> 'cerrada' or nullif(btrim(cierre_nota), '') is not null)
);

create table public.incidentes_hse (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  fecha date not null,
  tipo text not null check (tipo in ('casi_accidente', 'incidente', 'accidente_leve', 'accidente_inc', 'acta_observacion')),
  descripcion text not null check (btrim(descripcion) <> ''),
  accion text not null check (btrim(accion) <> ''),
  responsable_id uuid references public.perfiles(id),
  severidad text not null check (severidad in ('baja', 'media', 'alta')),
  estado text not null default 'abierto' check (estado in ('abierto', 'cerrado')),
  cierre_nota text,
  reporte_id uuid,
  autor_id uuid not null references public.perfiles(id),
  foreign key (expediente_id, reporte_id) references public.reportes(expediente_id, id),
  check (estado <> 'cerrado' or nullif(btrim(cierre_nota), '') is not null)
);

create table public.actas (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  tipo text not null check (tipo in ('inicio', 'paralizacion', 'reinicio', 'ampliacion', 'conformidad')),
  fecha date not null,
  cuerpo text not null check (btrim(cuerpo) <> ''),
  referencias text,
  autor_id uuid not null references public.perfiles(id),
  hash_sha256 text check (hash_sha256 ~ '^[a-f0-9]{64}$')
);

-- Precios y tarifas se consultan por separado para no revelarlos en campo.
create table public.presupuesto_partidas (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  linea_base_id uuid not null,
  codigo_origen text not null check (btrim(codigo_origen) <> ''),
  descripcion text not null,
  unidad text not null,
  metrado numeric(18,5) not null check (metrado > 0 and metrado <> 'NaN'),
  precio_unitario numeric(18,5) not null check (precio_unitario >= 0 and precio_unitario <> 'NaN'),
  importe numeric(20,2) generated always as (round(metrado * precio_unitario, 2)) stored,
  -- La falta de correspondencia es observable en V2.3.1.
  partida_id uuid,
  unique(linea_base_id,codigo_origen),
  foreign key (expediente_id,linea_base_id) references public.lineas_base(expediente_id,id),
  foreign key (expediente_id,linea_base_id,partida_id) references public.partidas(expediente_id,linea_base_id,id)
);
create table public.tarifas (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  trabajador_id uuid, recurso_id uuid,
  check (num_nonnulls(trabajador_id,recurso_id) = 1),
  desde date not null,
  monto numeric(16,5) not null check (monto >= 0 and monto <> 'NaN'),
  foreign key (expediente_id,trabajador_id) references public.trabajadores(expediente_id,id),
  foreign key (expediente_id,recurso_id) references public.recursos(expediente_id,id),
  unique(trabajador_id,desde), unique(recurso_id,desde)
);
-- La bandeja de salida sigue en IndexedDB. El cliente proporciona un UUID
-- estable por operación. El servicio registra cada acuse en la misma transacción.
create table public.operaciones_sync (
  id uuid primary key,
  expediente_id uuid not null references public.expedientes(id),
  usuario_id uuid not null references public.perfiles(id),
  dispositivo_id uuid not null,
  entidad text not null check (btrim(entidad) <> ''),
  registro_id uuid not null,
  version_base bigint not null check (version_base >= 0),
  encolada_en timestamptz not null,
  recibida_en timestamptz not null default clock_timestamp(),
  estado text not null check (estado in ('aplicada','conflicto','rechazada')),
  version_servidor bigint check (version_servidor >= 0),
  codigo_error text,
  check (estado <> 'aplicada' or version_servidor is not null),
  unique(expediente_id,id)
);
create table public.conflictos (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid not null references public.expedientes(id),
  operacion_id uuid not null unique,
  version_local bigint not null check(version_local >= 0),
  version_remota bigint not null check(version_remota >= 0),
  campos text[] not null,
  resolucion text check(resolucion in ('local','servidor','combinado')),
  resuelto_por uuid references public.perfiles(id), resuelto_en timestamptz,
  check (num_nonnulls(resolucion,resuelto_por,resuelto_en) in (0,3)),
  foreign key(expediente_id,operacion_id) references public.operaciones_sync(expediente_id,id)
);
create table public.telemetria_eventos (
  id uuid primary key,
  expediente_id uuid not null references public.expedientes(id),
  operacion_id uuid, dispositivo_id uuid not null,
  tipo text not null check (tipo in ('captura','sincronizacion','envio_reporte','cierre_tareo','valorizacion')),
  sin_conexion boolean not null,
  resultado text not null check (resultado in ('exito','fallo','conflicto')),
  ocurrido_en timestamptz not null,
  duracion_ms bigint check (duracion_ms >= 0),
  recibido_en timestamptz not null default clock_timestamp(),
  foreign key(expediente_id,operacion_id) references public.operaciones_sync(expediente_id,id)
);
create table public.bitacora (
  id uuid primary key default gen_random_uuid(),
  expediente_id uuid,
  actor_id uuid,
  entidad text not null,
  registro_id uuid not null,
  accion text not null check (accion in ('INSERT','UPDATE','DELETE')),
  version_fila bigint not null,
  ocurrido_en timestamptz not null default clock_timestamp()
);
create index bitacora_obra on public.bitacora(expediente_id,ocurrido_en desc);
create index bitacora_registro on public.bitacora(entidad,registro_id,ocurrido_en);
create index eventos_fecha on public.telemetria_eventos(expediente_id,ocurrido_en);
create index operaciones_fecha on public.operaciones_sync(expediente_id,recibida_en);

-- Las personas se identifican solo por un código aleatorio. La constancia
-- firmada y cualquier clave de correspondencia se custodian fuera de la base.
create table investigacion.participantes (
  id uuid primary key default gen_random_uuid(),
  cohorte text not null check (cohorte in ('piloto','estudio')),
  consentimiento_en timestamptz not null,
  retiro_en timestamptz check (retiro_en >= consentimiento_en)
);

-- Una fila por aplicación. Posiciones 1..15 para V2, 1..12 para los ítems
-- 16..27 de V1 y 1..10 para SUS. Se conserva el valor original sin recodificar.
create table investigacion.cuestionarios (
  participante_id uuid not null references investigacion.participantes(id),
  fase text not null check (fase in ('pre','post')),
  instrumento text not null check (instrumento in ('V1','V2','SUS')),
  version_instrumento text not null check (btrim(version_instrumento) <> ''),
  aplicado_en timestamptz not null default now(),
  respuestas smallint[],
  motivo_faltante text check (btrim(motivo_faltante) <> ''),
  primary key (participante_id, fase, instrumento),
  check (fase = 'post' or instrumento = 'V2'),
  check (respuestas is null or (
    array_ndims(respuestas) = 1 and array_lower(respuestas, 1) = 1
    and cardinality(respuestas) = case instrumento when 'V2' then 15 when 'V1' then 12 else 10 end
    and 1 <= all(respuestas) and 5 >= all(respuestas)
  )),
  check ((motivo_faltante is not null) =
    (respuestas is null or array_position(respuestas, null) is not null))
);

create function investigacion.verificar_aplicacion()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from investigacion.participantes
    where id = new.participante_id and consentimiento_en <= new.aplicado_en
      and retiro_en is null and new.aplicado_en <= clock_timestamp()
    for update;
  if not found then
    raise exception 'La aplicación debe contar con consentimiento vigente.' using errcode = '23514';
  end if;
  if new.instrumento = 'V2' and exists (
    select 1 from investigacion.cuestionarios
    where participante_id = new.participante_id and instrumento = 'V2'
      and fase <> new.fase and version_instrumento <> new.version_instrumento
  ) then
    raise exception 'La versión de V2 debe coincidir en preprueba y posprueba.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger verificar_aplicacion before insert or update on investigacion.cuestionarios
  for each row execute function investigacion.verificar_aplicacion();

-- Catálogo fijo del plan v3.1. Cada porcentaje conserva sus dos cantidades.
create table investigacion.indicadores (
  codigo text primary key,
  nombre text not null,
  unidad text not null check (unidad in ('min','h','%','pp')),
  base_calculo text not null
);
insert into investigacion.indicadores (codigo, nombre, unidad, base_calculo) values
  ('V2.1.1','Elaboración del reporte','min','Minutos activos por reporte'),
  ('V2.1.2','Envío dentro de jornada','%','Reportes enviados a tiempo / reportes evaluados'),
  ('V2.1.3','Desviación del avance','pp','Diferencia absoluta de los avances reportado y validado en escala 0 a 100'),
  ('V2.2.1','Exactitud de horas-hombre','%','Registros coincidentes entre tareo y reporte / registros evaluados'),
  ('V2.2.2','Cierre del tareo','h','Horas desde el fin de la jornada hasta la validación'),
  ('V2.2.3','Horas-hombre asignadas','%','HH con partida y categoría / HH totales'),
  ('V2.3.1','Correspondencia de partidas','%','Partidas con correspondencia / partidas del presupuesto'),
  ('V2.3.2','Elaboración de la valorización','h','Horas desde el inicio de elaboración hasta la presentación'),
  ('V2.3.3','Evidencia trazable','%','Partidas con avance y foto con fecha, autor y partida / partidas con avance'),
  ('V1.3.1','Capturas completadas sin conexión','%','Capturas locales completadas / capturas intentadas sin conexión'),
  ('V1.3.2','Sincronización sin conflicto','%','Operaciones sincronizadas sin conflicto / operaciones de sincronización evaluadas');

-- Una observación o lote por fuente. La referencia es un código documental
-- seudónimo estable por obra, frente y corte, también para material histórico.
create table investigacion.mediciones (
  id uuid primary key default gen_random_uuid(),
  cohorte text not null check (cohorte in ('piloto','estudio')),
  fase text not null check (fase in ('pre','post')),
  codigo text not null references investigacion.indicadores(codigo),
  referencia text not null check (btrim(referencia) <> ''),
  fecha date not null,
  fuente text not null check (fuente in ('observacion','documental','sistema')),
  expediente_id uuid references public.expedientes(id),
  duracion numeric(14,4),
  numerador numeric(16,4),
  denominador numeric(16,4),
  avance_reportado numeric(8,4),
  avance_validado numeric(8,4),
  motivo_faltante text check (btrim(motivo_faltante) <> ''),
  valor numeric generated always as (
    case when motivo_faltante is not null then null
      when codigo in ('V2.1.1','V2.2.2','V2.3.2') then duracion
      when codigo = 'V2.1.3' then abs(avance_reportado - avance_validado)
      else 100 * numerador / nullif(denominador,0) end
  ) stored,
  unique (cohorte, fase, codigo, referencia, fuente),
  check (fase = 'post' or (codigo like 'V2.%' and fuente <> 'sistema')),
  check (case
    when motivo_faltante is not null then
      num_nonnulls(duracion,numerador,denominador,avance_reportado,avance_validado) = 0
    when codigo in ('V2.1.1','V2.2.2','V2.3.2') then
      duracion is not null and duracion >= 0 and duracion <> 'NaN'::numeric
      and num_nonnulls(numerador,denominador,avance_reportado,avance_validado) = 0
    when codigo = 'V2.1.3' then
      avance_reportado is not null and avance_validado is not null
      and avance_reportado between 0 and 100 and avance_validado between 0 and 100
      and num_nonnulls(duracion,numerador,denominador) = 0
    else
      numerador is not null and denominador is not null
      and denominador > 0 and denominador <> 'NaN'::numeric and numerador between 0 and denominador
      and (codigo = 'V2.2.3' or (trunc(numerador) = numerador and trunc(denominador) = denominador))
      and num_nonnulls(duracion,avance_reportado,avance_validado) = 0
  end)
);

-- Autoría, versiones y seguridad. Las funciones con privilegios propios viven
-- fuera del esquema público y solo consultan al usuario del token de Auth.
create function lce_privado.rol_actual() returns text
  language sql stable security definer set search_path = '' as $$
  select rol from public.perfiles where id = auth.uid() and activo
$$;

create function lce_privado.rol_obra(obra uuid, frente uuid default null) returns text
  language sql stable security definer set search_path = '' as $$
  select p.rol
  from public.perfiles p join public.expedientes e on e.id = obra
  where p.id = auth.uid() and p.activo and (
    p.rol = 'gerencia' or
    (p.rol = 'lider_proyecto' and e.lider_id = p.id) or
    (p.rol in ('jefe_obra','supervisor_frente','cliente')
      and e.estado not in ('BORRADOR','LISTO_PARA_ASIGNAR')
      and (p.rol <> 'cliente' or e.estado <> 'ASIGNADO')
      and exists (
        select 1 from public.asignaciones a
        where a.expediente_id = e.id and a.usuario_id = p.id and a.rol = p.rol
          and (p.rol <> 'supervisor_frente' or frente is null or a.frente_id = frente)
          and (now() at time zone 'America/Lima')::date between a.desde and coalesce(a.hasta,'infinity'::date)
      ))
  )
$$;

create function lce_privado.puede_capturar(obra uuid, frente uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select frente is not null and lce_privado.rol_obra(obra,frente) in ('jefe_obra','supervisor_frente')
    and exists (select 1 from public.expedientes where id = obra and estado in ('ASIGNADO','EN_EJECUCION','PARALIZADO'))
$$;

create function lce_privado.sellar() returns trigger
  language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.creado_en := clock_timestamp();
    new.version_fila := 1;
  else
    if new.id <> old.id or (to_jsonb(new)->>'expediente_id') is distinct from (to_jsonb(old)->>'expediente_id') then
      raise exception 'La identidad y el expediente del registro son inmutables.' using errcode='23514';
    end if;
    new.creado_en := old.creado_en;
    new.version_fila := old.version_fila + 1;
  end if;
  new.actualizado_en := clock_timestamp();
  return new;
end;
$$;

-- Conserva la referencia aunque se retire el registro. No copia fotos, respuestas
-- ni nombres a la bitácora. Las sesiones de mantenimiento carecen de actor Auth.
create function lce_privado.auditar() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare
  fila jsonb := case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.bitacora(expediente_id, actor_id, entidad, registro_id, accion, version_fila)
  values ((case when tg_table_name='expedientes' then fila->>'id' else fila->>'expediente_id' end)::uuid,
          auth.uid(), tg_table_name, (fila->>'id')::uuid, tg_op, (fila->>'version_fila')::bigint);
  return null;
end;
$$;

create function lce_privado.comprobar_equipo() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'expedientes' then
    if not exists(select 1 from public.perfiles where id=new.lider_id and activo and rol='lider_proyecto') then
      raise exception 'Se requiere un líder de proyecto activo.' using errcode='23514';
    end if;
  elsif tg_table_name = 'asignaciones' then
    if not exists(select 1 from public.perfiles where id=new.usuario_id and activo and rol=new.rol) then
      raise exception 'El rol asignado no coincide con el perfil activo.' using errcode='23514';
    end if;
  end if;
  return new;
end;
$$;
create trigger comprobar_lider before insert or update of lider_id on public.expedientes
  for each row execute function lce_privado.comprobar_equipo();
create trigger comprobar_asignacion before insert or update of usuario_id,rol on public.asignaciones
  for each row execute function lce_privado.comprobar_equipo();

-- Toda partida con avance corresponde al frente y a la versión del reporte.
create function lce_privado.validar_frente() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.reportes r
      join public.partidas p on p.id=new.partida_id and p.linea_base_id=r.linea_base_id
      join public.grupos_partida g on g.id=p.grupo_id and g.frente_id=r.frente_id
      where r.id=new.reporte_id
  ) then
    raise exception 'La partida no pertenece a la línea base y frente del reporte.' using errcode='23514';
  end if;
  return new;
end;
$$;
create trigger validar_frente before insert or update of partida_id,reporte_id on public.reporte_avances
  for each row execute function lce_privado.validar_frente();

alter table public.perfiles enable row level security;
alter table public.expedientes enable row level security;
alter table public.configuracion_obra enable row level security;
alter table public.frentes enable row level security;
alter table public.asignaciones enable row level security;
alter table public.entregables enable row level security;
alter table public.lineas_base enable row level security;
alter table public.grupos_partida enable row level security;
alter table public.partidas enable row level security;
alter table public.cronograma enable row level security;
alter table public.componentes enable row level security;
alter table public.componente_partidas enable row level security;
alter table public.solicitudes_cambio enable row level security;
alter table public.recursos enable row level security;
alter table public.cuadrillas enable row level security;
alter table public.trabajadores enable row level security;
alter table public.tareos enable row level security;
alter table public.tareo_detalles enable row level security;
alter table public.reportes enable row level security;
alter table public.reporte_envios enable row level security;
alter table public.reporte_avances enable row level security;
alter table public.reporte_personal enable row level security;
alter table public.reporte_recursos enable row level security;
alter table public.reporte_paralizaciones enable row level security;
alter table public.reporte_hse enable row level security;
alter table public.evidencias enable row level security;
alter table public.reporte_firmas enable row level security;
alter table public.valorizaciones enable row level security;
alter table public.valorizacion_lineas enable row level security;
alter table public.partes_equipo enable row level security;
alter table public.pedidos_materiales enable row level security;
alter table public.pedido_lineas enable row level security;
alter table public.ordenes_trabajo enable row level security;
alter table public.no_conformidades enable row level security;
alter table public.incidentes_hse enable row level security;
alter table public.actas enable row level security;
alter table public.presupuesto_partidas enable row level security;
alter table public.tarifas enable row level security;
alter table public.operaciones_sync enable row level security;
alter table public.conflictos enable row level security;
alter table public.telemetria_eventos enable row level security;
alter table public.bitacora enable row level security;

-- Solo se alteran las relaciones que crea esta versión. Un nombre preexistente
-- aborta antes de alcanzar este bloque. No modifica permisos por defecto del proyecto.
do $lce$
declare
  t text;
  ref record;
  nombres text[] := array[
    'perfiles', 'expedientes', 'configuracion_obra', 'frentes', 'asignaciones',
    'entregables', 'lineas_base', 'grupos_partida', 'partidas', 'cronograma',
    'componentes', 'componente_partidas', 'solicitudes_cambio', 'recursos', 'cuadrillas',
    'trabajadores', 'tareos', 'tareo_detalles', 'reportes', 'reporte_envios',
    'reporte_avances', 'reporte_personal', 'reporte_recursos', 'reporte_paralizaciones', 'reporte_hse',
    'evidencias', 'reporte_firmas', 'valorizaciones', 'valorizacion_lineas', 'partes_equipo',
    'pedidos_materiales', 'pedido_lineas', 'ordenes_trabajo', 'no_conformidades', 'incidentes_hse',
    'actas', 'presupuesto_partidas', 'tarifas', 'operaciones_sync', 'conflictos',
    'telemetria_eventos', 'bitacora'
  ];
begin
  foreach t in array nombres loop
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated, service_role', t);
    if t not in ('bitacora','operaciones_sync','telemetria_eventos') then
      execute format('alter table public.%I add column creado_en timestamptz not null default now(),
        add column actualizado_en timestamptz not null default now(),
        add column version_fila bigint not null default 1', t);
      execute format('create trigger sellar before insert or update on public.%I for each row execute function lce_privado.sellar()',t);
      execute format('create trigger auditar after insert or update or delete on public.%I for each row execute function lce_privado.auditar()',t);
      execute format('grant insert,update on public.%I to service_role',t);
    elsif t <> 'bitacora' then
      execute format('grant insert on public.%I to service_role',t);
    end if;
  end loop;
  -- Índices para referencias sin índice prefijo. Se excluyen los índices parciales.
  for ref in
    select c.conrelid::regclass as relacion, c.conname,
      (select string_agg(quote_ident(a.attname),', ' order by k.n)
       from unnest(c.conkey) with ordinality k(num,n)
       join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.num) as columnas
    from pg_constraint c join pg_class r on r.oid=c.conrelid
    where c.contype='f' and ((r.relnamespace='public'::regnamespace and r.relname=any(nombres))
          or r.relnamespace='investigacion'::regnamespace)
      and not exists (
        select 1 from pg_index i where i.indrelid=c.conrelid and i.indpred is null
        and i.indkey[0:cardinality(c.conkey)-1] @> c.conkey
      )
  loop
    execute format('create index on %s (%s)',ref.relacion,ref.columnas);
  end loop;
end;
$lce$;

-- El acceso a datos de estudio se reserva al equipo autorizado de investigación.
-- Ningún perfil de demostración o usuario de la API hereda acceso a respuestas.
alter table investigacion.participantes enable row level security;
alter table investigacion.cuestionarios enable row level security;
alter table investigacion.mediciones enable row level security;
alter table investigacion.indicadores enable row level security;
revoke all on all tables in schema investigacion from public, anon, authenticated, service_role;
revoke all on all functions in schema investigacion from public, anon, authenticated, service_role;
revoke all on schema investigacion from service_role;
revoke all on all functions in schema lce_privado from public, anon, authenticated, service_role;
grant usage on schema lce_privado to authenticated;
grant execute on function lce_privado.rol_actual(), lce_privado.rol_obra(uuid,uuid),
  lce_privado.puede_capturar(uuid,uuid) to authenticated;

-- Lecturas del piloto. Los clientes reciben una proyección limitada de reportes,
-- sin observaciones internas, nómina, precios, GPS ni firmas.
create policy perfiles_lectura on public.perfiles for select to authenticated
  using ((select lce_privado.rol_actual())='administrador' or (id=(select auth.uid()) and activo));
create policy expedientes_lectura on public.expedientes for select to authenticated
  using ((lider_id=(select auth.uid()) and (select lce_privado.rol_actual())='lider_proyecto')
          or lce_privado.rol_obra(id) is not null);
create policy asignaciones_lectura on public.asignaciones for select to authenticated
  using (lce_privado.rol_obra(expediente_id)='lider_proyecto' or
    (usuario_id=(select auth.uid()) and lce_privado.rol_obra(expediente_id,frente_id) is not null));
create policy bitacora_lectura on public.bitacora for select to authenticated
  using ((select lce_privado.rol_actual())='administrador' or lce_privado.rol_obra(expediente_id)='lider_proyecto');
create policy sincronizacion_propia on public.operaciones_sync for select to authenticated
  using (usuario_id=(select auth.uid()) and lce_privado.rol_obra(expediente_id) is not null);
create policy conflictos_propios on public.conflictos for select to authenticated
  using (exists (select 1 from public.operaciones_sync s where s.id=operacion_id));
create policy telemetria_gestion on public.telemetria_eventos for select to authenticated
  using ((select lce_privado.rol_actual())='administrador' or lce_privado.rol_obra(expediente_id) in ('gerencia','lider_proyecto'));

create policy frentes_lectura on public.frentes for select to authenticated
  using (lce_privado.rol_obra(expediente_id,id) is not null);
create policy partidas_lectura on public.partidas for select to authenticated
  using (exists(select 1 from public.grupos_partida g where g.id=grupo_id));
create policy trabajadores_lectura on public.trabajadores for select to authenticated
  using (lce_privado.rol_obra(expediente_id) in ('jefe_obra','lider_proyecto','gerencia')
    or exists(select 1 from public.cuadrillas c where c.id=cuadrilla_id));
create policy tareo_detalles_lectura on public.tareo_detalles for select to authenticated
  using (exists(select 1 from public.tareos t where t.id=tareo_id));
create policy pedidos_lectura on public.pedidos_materiales for select to authenticated
  using (lce_privado.rol_obra(expediente_id) in ('jefe_obra','lider_proyecto')
    or (solicitante_id=(select auth.uid()) and lce_privado.rol_obra(expediente_id)='supervisor_frente'));
create policy pedido_lineas_lectura on public.pedido_lineas for select to authenticated
  using (exists(select 1 from public.pedidos_materiales p where p.id=pedido_id));

do $lectura$
declare t text;
begin
  foreach t in array array['lineas_base','presupuesto_partidas','tarifas','valorizaciones','valorizacion_lineas'] loop
    execute format('create policy costos on public.%I for select to authenticated
      using (lce_privado.rol_obra(expediente_id) in (''lider_proyecto'',''gerencia''))',t);
  end loop;
  foreach t in array array['configuracion_obra','entregables','componentes','componente_partidas',
                            'solicitudes_cambio','ordenes_trabajo','no_conformidades','actas'] loop
    execute format('create policy equipo on public.%I for select to authenticated
      using (lce_privado.rol_obra(expediente_id) in (''lider_proyecto'',''jefe_obra'',''gerencia''))',t);
  end loop;
  foreach t in array array['recursos','cronograma'] loop
    execute format('create policy equipo on public.%I for select to authenticated
      using (lce_privado.rol_obra(expediente_id) in (''lider_proyecto'',''jefe_obra'',''gerencia'',''supervisor_frente''))',t);
  end loop;
  foreach t in array array['cuadrillas','grupos_partida','reportes','tareos'] loop
    execute format('create policy por_frente on public.%I for select to authenticated
      using (lce_privado.rol_obra(expediente_id,frente_id) in (''lider_proyecto'',''jefe_obra'',''gerencia'',''supervisor_frente''))',t);
  end loop;
  foreach t in array array['reporte_envios','reporte_avances','reporte_personal','reporte_recursos',
                            'reporte_paralizaciones','reporte_hse','evidencias','reporte_firmas'] loop
    execute format('create policy por_reporte on public.%I for select to authenticated
      using (exists(select 1 from public.reportes r where r.id=reporte_id))',t);
  end loop;
  foreach t in array array['partes_equipo','incidentes_hse'] loop
    execute format('create policy equipo on public.%I for select to authenticated
      using (lce_privado.rol_obra(expediente_id) in (''lider_proyecto'',''jefe_obra'')
        or (autor_id=(select auth.uid()) and lce_privado.rol_obra(expediente_id)=''supervisor_frente''))',t);
  end loop;
end;
$lectura$;

create function lce_privado.avance_cliente(obra uuid)
returns table(reporte_id uuid, fecha date, frente_id uuid, avance_dia numeric, avance_acumulado numeric, validado_en timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.fecha, r.frente_id, r.avance_dia, r.avance_acumulado, r.validado_en
    from public.reportes r where r.expediente_id=obra and r.estado='validado'
      and lce_privado.rol_obra(obra)='cliente'
    order by r.fecha, r.frente_id
$$;
create function public.avance_cliente(obra uuid)
returns table(reporte_id uuid, fecha date, frente_id uuid, avance_dia numeric, avance_acumulado numeric, validado_en timestamptz)
language sql stable security invoker set search_path = '' as $$
  select * from lce_privado.avance_cliente(obra)
$$;
revoke all on function lce_privado.avance_cliente(uuid), public.avance_cliente(uuid) from public, anon, service_role;
grant execute on function lce_privado.avance_cliente(uuid), public.avance_cliente(uuid) to authenticated;

-- Altas directas limitadas a borradores. Las asignaciones, aprobaciones,
-- envíos, firmas y cierres se reservan al flujo transaccional del servidor.
grant insert(id,codigo,nombre,lider_id,estado,cliente,proceso,orden_compra,
  adjudicada_el,inicio_previsto,plazo_dias,garantia_meses,ubicacion) on public.expedientes to authenticated;
create policy alta_lider on public.expedientes for insert to authenticated
  with check ((select lce_privado.rol_actual())='lider_proyecto'
              and lider_id=(select auth.uid()) and estado='BORRADOR');
grant update(nombre,cliente,proceso,orden_compra,adjudicada_el,inicio_previsto,
  plazo_dias,garantia_meses,ubicacion) on public.expedientes to authenticated;
create policy editar_borrador on public.expedientes for update to authenticated
  using (estado='BORRADOR' and lce_privado.rol_obra(id)='lider_proyecto')
  with check (estado='BORRADOR' and lider_id=(select auth.uid()));

do $plan$
declare t text;
begin
  foreach t in array array['frentes','lineas_base','grupos_partida','partidas','presupuesto_partidas','cronograma'] loop
    execute format('grant insert on public.%I to authenticated',t);
    execute format('create policy plan_inicial on public.%I for insert to authenticated
      with check (exists(select 1 from public.expedientes e where e.id=expediente_id
        and e.lider_id=(select auth.uid()) and e.estado=''BORRADOR'')
        and (select lce_privado.rol_actual())=''lider_proyecto'')',t);
  end loop;
end;
$plan$;

grant insert(id,expediente_id,frente_id,linea_base_id,autor_id,fecha,numero,clima,nota_clima,
  charla_5min,incidentes,observaciones_hse,inicio_edicion,segundos_edicion,resumen_ejecutivo),
  update(clima,nota_clima,charla_5min,incidentes,observaciones_hse,segundos_edicion,resumen_ejecutivo)
  on public.reportes to authenticated;
create policy captura on public.reportes for insert to authenticated
  with check (estado='borrador' and autor_id=(select auth.uid()) and lce_privado.puede_capturar(expediente_id,frente_id));
create policy editar_propio on public.reportes for update to authenticated
  using (estado='borrador' and entregado_al_jefe_en is null and autor_id=(select auth.uid())
         and lce_privado.puede_capturar(expediente_id,frente_id))
  with check (estado='borrador' and autor_id=(select auth.uid()) and lce_privado.puede_capturar(expediente_id,frente_id));
grant insert(id,expediente_id,frente_id,cuadrilla_id,fecha,turno,autor_id,fin_jornada,observaciones),
  update(fin_jornada,observaciones) on public.tareos to authenticated;
create policy captura on public.tareos for insert to authenticated
  with check (estado='borrador' and autor_id=(select auth.uid()) and lce_privado.puede_capturar(expediente_id,frente_id));
create policy editar_propio on public.tareos for update to authenticated
  using (estado='borrador' and autor_id=(select auth.uid()) and lce_privado.puede_capturar(expediente_id,frente_id))
  with check (estado='borrador' and autor_id=(select auth.uid()) and lce_privado.puede_capturar(expediente_id,frente_id));

-- Los hijos heredan los permisos de la cabecera. Bloquear la cabecera durante
-- la comprobación impide adjuntar un detalle a un borrador ya entregado.
create function lce_privado.borrador_propio(obra uuid, documento uuid, es_tareo boolean) returns boolean
  language plpgsql volatile security definer set search_path = '' as $$
begin
  if es_tareo then
    perform 1 from public.tareos t where t.id=documento and t.expediente_id=obra
      and t.estado='borrador' and t.autor_id=auth.uid() and lce_privado.puede_capturar(obra,t.frente_id) for share;
  else
    perform 1 from public.reportes r where r.id=documento and r.expediente_id=obra
      and r.estado='borrador' and r.autor_id=auth.uid() and r.entregado_al_jefe_en is null
      and lce_privado.puede_capturar(obra,r.frente_id) for share;
  end if;
  return found;
end;
$$;
revoke all on function lce_privado.borrador_propio(uuid,uuid,boolean) from public, anon, service_role;
grant execute on function lce_privado.borrador_propio(uuid,uuid,boolean) to authenticated;

do $detalles$
declare t text;
begin
  foreach t in array array['reporte_avances','reporte_recursos','reporte_paralizaciones','reporte_hse'] loop
    execute format('grant insert on public.%I to authenticated',t);
    execute format('create policy detalle_propio on public.%I for insert to authenticated
      with check (lce_privado.borrador_propio(expediente_id,reporte_id,false))',t);
  end loop;
end;
$detalles$;
grant insert on public.reporte_personal, public.tareo_detalles, public.evidencias to authenticated;
create policy alta_personal on public.reporte_personal for insert to authenticated
  with check (lce_privado.borrador_propio(expediente_id,reporte_id,false)
    and exists(select 1 from public.trabajadores t where t.id=trabajador_id and t.activo));
create policy alta_detalle on public.tareo_detalles for insert to authenticated
  with check (lce_privado.borrador_propio(expediente_id,tareo_id,true)
    and exists(select 1 from public.trabajadores t where t.id=trabajador_id and t.activo)
    and lce_privado.puede_capturar(expediente_id,frente_id)
    and (partida_id is null or exists(select 1 from public.partidas p join public.grupos_partida g on g.id=p.grupo_id
                                     where p.id=partida_id and g.frente_id=tareo_detalles.frente_id)));
create policy alta_foto on public.evidencias for insert to authenticated
  with check (autor_id=(select auth.uid()) and lce_privado.borrador_propio(expediente_id,reporte_id,false));

-- El depósito lce-evidencias debe ser privado. Crear con el panel de Storage.
-- No se escriben las tablas administradas de Storage ni se permiten reemplazos.
create policy lce_lectura_evidencias on storage.objects for select to authenticated
  using (bucket_id='lce-evidencias' and exists
    (select 1 from public.evidencias e where e.ruta_archivo=objects.name));
create policy lce_subida_evidencias on storage.objects for insert to authenticated
  with check (bucket_id='lce-evidencias' and exists
    (select 1 from public.evidencias e where e.ruta_archivo=objects.name and e.autor_id=(select auth.uid())
       and lce_privado.borrador_propio(e.expediente_id,e.reporte_id,false)));

commit;
