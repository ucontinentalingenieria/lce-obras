-- Entorno público de prácticas. Ninguna referencia a auth.users, public.perfiles
-- ni a los registros de investigación. Solo la RPC controlada es accesible por HTTP.
begin;
create extension if not exists pgcrypto with schema extensions;
create schema lce_demo;
revoke all on schema lce_demo from public, anon, authenticated;
create table lce_demo.cuentas (
  id text primary key,
  usuario text not null unique,
  perfil jsonb not null,
  verificador text not null,
  original boolean not null default false,
  version integer not null default 1,
  fallos integer not null default 0,
  bloqueo timestamptz
);
create table lce_demo.sesiones (
  huella bytea primary key,
  cuenta text not null references lce_demo.cuentas(id),
  vence timestamptz not null
);
create index sesiones_cuenta on lce_demo.sesiones(cuenta);
create index sesiones_vence on lce_demo.sesiones(vence);
create sequence lce_demo.revisiones;
create table lce_demo.registros (
  entidad text not null,
  id text not null,
  obra text not null,
  datos jsonb,
  revision bigint not null unique,
  autor text not null references lce_demo.cuentas(id),
  actualizado timestamptz not null default now(),
  primary key(entidad,id)
);
create index registros_obra on lce_demo.registros(obra);
create table lce_demo.operaciones (
  autor text not null references lce_demo.cuentas(id),
  operacion text not null,
  entidad text not null,
  id text not null,
  revision bigint not null,
  fecha timestamptz not null default now(),
  primary key(autor,operacion)
);
alter table lce_demo.cuentas enable row level security;
alter table lce_demo.sesiones enable row level security;
alter table lce_demo.registros enable row level security;
alter table lce_demo.operaciones enable row level security;
revoke all on all tables in schema lce_demo from public, anon, authenticated;
revoke all on all sequences in schema lce_demo from public, anon, authenticated;

-- Solo los identificadores de los diez perfiles públicos. Los nombres se leen
-- de la misma semilla local que ya usa el selector de perfiles.
insert into lce_demo.cuentas(id,usuario,perfil,original,verificador)
select id,usuario,jsonb_build_object('id',id,'usuario',usuario,'rol',rol,'activo',true)||extra,true,
       extensions.crypt('demo123',extensions.gen_salt('bf',10))
from (values
  ('u-admin','admin','administrador','{}'::jsonb),
  ('u-lider1','lider1','lider_proyecto','{}'),('u-lider2','lider2','lider_proyecto','{}'),
  ('u-020','jefe1','jefe_obra','{}'),('u-021','jefe2','jefe_obra','{}'),('u-022','jefe3','jefe_obra','{}'),
  ('u-sup1','sup1','supervisor_frente','{"frente":"civil","expedienteId":"exp-001"}'),
  ('u-sup2','sup2','supervisor_frente','{"frente":"electromecanico","expedienteId":"exp-001"}'),
  ('u-ger','gerencia','gerencia','{}'),
  ('u-cli','cliente','cliente','{"obrasCompartidasIds":["exp-001","exp-003"]}')
) s(id,usuario,rol,extra);

create function lce_demo.ficha(c lce_demo.cuentas) returns jsonb
language sql stable set search_path='' as $$
  select c.perfil || jsonb_build_object('original',c.original,'versionCuenta',c.version)
$$;

create function lce_demo.obra(codigo text) returns jsonb
language sql stable set search_path='' as $$
  select coalesce((select datos from lce_demo.registros where entidad='expedientes' and id=codigo),
    case codigo
      when 'exp-001' then '{"liderId":"u-lider1","jefeObraId":"u-020","jefesObraIds":["u-020"],"estado":"EN_EJECUCION"}'::jsonb
      when 'exp-002' then '{"liderId":"u-lider1","jefesObraIds":[],"estado":"LISTO_PARA_ASIGNAR"}'::jsonb
      when 'exp-003' then '{"liderId":"u-lider2","jefeObraId":"u-021","jefesObraIds":["u-021"],"estado":"EN_EJECUCION"}'::jsonb
    end)
$$;
create function lce_demo.visible(u jsonb, codigo text, entidad text, datos jsonb)
returns boolean language plpgsql stable set search_path='' as $$
declare e jsonb := lce_demo.obra(codigo);
begin
  if e is null then return false; end if;
  case u->>'rol'
    when 'administrador' then return entidad='expedientes';
    when 'gerencia' then return true;
    when 'lider_proyecto' then return e->>'liderId'=u->>'id';
    when 'jefe_obra' then return e->>'jefeObraId'=u->>'id' or (e->'jefesObraIds') ? (u->>'id');
    when 'supervisor_frente' then
      return u->>'expedienteId'=codigo and entidad not in ('valorizaciones','actas','ncs','ordenes','solicitudesCambio')
        and (entidad not in ('reportes','cuadrillas') or datos->>'frente'=u->>'frente');
    when 'cliente' then
      return (u->'obrasCompartidasIds') ? codigo and e->>'estado' not in ('BORRADOR','LISTO_PARA_ASIGNAR','ASIGNADO')
        and (entidad in ('expedientes','lineasBase','componentes') or (entidad='reportes' and datos->>'estado'='validado'));
    else return false;
  end case;
end
$$;

create function lce_demo.administrar(actor text, p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  d jsonb := p->'datos';
  login text := lower(btrim(d->>'usuario'));
  rol text := d->>'rol';
  nuevo boolean := p->>'accion'='alta';
  resetear boolean := p->>'accion'='restablecer';
  c lce_demo.cuentas;
  perfil_nuevo jsonb;
begin
  if coalesce(d->>'id','') !~ '^u-[a-zA-Z0-9-]{1,80}$' or d->>'id'=actor
    or coalesce(login,'') !~ '^[a-z0-9._-]{2,48}$'
    or coalesce(rol,'') not in ('administrador','lider_proyecto','jefe_obra','supervisor_frente','gerencia','cliente')
    or coalesce(length(btrim(d->>'nombre')),0) not between 1 and 100
    or jsonb_typeof(d->'activo') is distinct from 'boolean'
    or (rol='supervisor_frente' and coalesce(d->>'frente','') not in ('civil','electromecanico'))
    or (rol='cliente' and jsonb_typeof(coalesce(d->'obrasCompartidasIds','[]')) <> 'array')
    then return '{"error":"cuenta"}'; end if;
  select * into c from lce_demo.cuentas where id=d->>'id' for update;
  if nuevo and (found or exists(select 1 from lce_demo.cuentas where usuario=login)) then
    return '{"error":"duplicado"}';
  end if;
  if not nuevo and (c.id is null or c.usuario<>login or c.version::text is distinct from d->>'versionCuenta') then
    return '{"error":"cambio"}';
  end if;
  if c.original and (resetear or c.perfil->>'rol'<>rol or d->>'activo'<>'true') then
    return '{"error":"protegida"}';
  end if;
  perfil_nuevo := jsonb_strip_nulls(jsonb_build_object('id',d->>'id','usuario',login,'rol',rol,
    'activo',d->'activo','nombre',case when not coalesce(c.original,false) then btrim(d->>'nombre') end,
    'claveProvisional',nuevo or resetear or coalesce((c.perfil->>'claveProvisional')::boolean,false),
    'frente',case when rol='supervisor_frente' then d->>'frente' end,
    'expedienteId',case when rol='supervisor_frente' then c.perfil->>'expedienteId' end,
    'obrasCompartidasIds',case when rol='cliente' then coalesce(d->'obrasCompartidasIds','[]') end));
  if nuevo then
    insert into lce_demo.cuentas(id,usuario,perfil,verificador) values
      (d->>'id',login,perfil_nuevo,extensions.crypt('demo123',extensions.gen_salt('bf',10))) returning * into c;
  else
    update lce_demo.cuentas set perfil=perfil_nuevo, version=version+1,fallos=0,bloqueo=null,
      verificador=case when resetear then extensions.crypt('demo123',extensions.gen_salt('bf',10)) else verificador end
      where id=c.id returning * into c;
    delete from lce_demo.sesiones where cuenta=c.id;
  end if;
  return jsonb_build_object('usuario',lce_demo.ficha(c));
exception when unique_violation then return '{"error":"duplicado"}';
end
$$;

-- Cola de salida. Un recibo por operación permite reintentar si se pierde la respuesta.
-- Una revisión distinta evita pisar el trabajo de otro equipo.
create function lce_demo.escribir(u jsonb,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  d jsonb := nullif(p->'datos','null'::jsonb);
  tipo text := p->>'entidad';
  clave text := p->>'id';
  op text := p->>'operacion';
  actor text := u->>'id';
  rol text := u->>'rol';
  codigo text;
  obra jsonb;
  anterior lce_demo.registros;
  recibo lce_demo.operaciones;
  rev bigint;
  autorizado boolean;
begin
  if coalesce(tipo,'') not in ('expedientes','lineasBase','componentes','solicitudesCambio','reportes','tareos',
     'cuadrillas','personal','valorizaciones','equiposParte','ordenes','pedidos','ncs','incidentes','actas')
    or coalesce(length(clave),0) not between 1 and 180 or coalesce(length(op),0) not between 1 and 100
    or (d is null and tipo<>'equiposParte')
    or (d is not null and (jsonb_typeof(d)<>'object' or d->>'id' is distinct from clave or d ?| array['hash','clave','token','verificador']))
    then return '{"error":"datos"}'; end if;
  perform pg_advisory_xact_lock(40261852);
  select * into recibo from lce_demo.operaciones where autor=actor and operacion=op;
  if found then
    if recibo.entidad<>tipo or recibo.id<>clave then return '{"error":"datos"}'; end if;
    return jsonb_build_object('revision',recibo.revision);
  end if;
  select * into anterior from lce_demo.registros where entidad=tipo and id=clave;
  codigo := case
    when tipo='expedientes' then clave
    when tipo='personal' then coalesce((select r.obra from lce_demo.registros r where r.entidad='cuadrillas' and r.id=d->>'cuadrilla'),
      case when d->>'cuadrilla' in ('c-civil-1','c-eme-1') then 'exp-001' when d->>'cuadrilla'='c-eme-3' then 'exp-003' end)
    when d is null then coalesce(anterior.obra,p->>'obra')
    else d->>'expedienteId' end;
  if codigo is null or (anterior.obra is not null and anterior.obra<>codigo) then return '{"error":"obra"}'; end if;
  obra := lce_demo.obra(codigo);
  if tipo='expedientes' and obra is null then
    autorizado := rol='lider_proyecto' and d->>'liderId'=actor;
  else
    autorizado := lce_demo.visible(u,codigo,tipo,d) and case rol
      when 'lider_proyecto' then true
      when 'jefe_obra' then tipo in ('expedientes','solicitudesCambio','reportes','tareos','equiposParte','ordenes','pedidos','ncs','incidentes')
      when 'supervisor_frente' then tipo in ('reportes','tareos','equiposParte','pedidos','incidentes')
      when 'cliente' then tipo='reportes' and d#>>'{conformidadCliente,por}'=actor
          and d#>>'{conformidadCliente,estado}' in ('conforme','observado')
      else false end;
  end if;
  if autorizado is not true then return '{"error":"permiso"}'; end if;
  if coalesce(anterior.revision,0)::text is distinct from p->>'base' then
    return jsonb_build_object('error','conflicto','revision',coalesce(anterior.revision,0),'datos',anterior.datos);
  end if;
  if tipo='expedientes' then
    if jsonb_typeof(d->'adjudicacion') is distinct from 'object' or jsonb_typeof(d->'asignaciones') is distinct from 'array'
       or nullif(d->>'codigo','') is null or nullif(d->>'nombre','') is null or d->>'liderId' is distinct from coalesce(obra->>'liderId',actor)
       or jsonb_typeof(coalesce(d->'supervisoresIds','[]')) <> 'array'
       or jsonb_typeof(coalesce(d->'jefesObraIds','[]')) <> 'array'
       then return '{"error":"datos"}'; end if;
    if rol='jefe_obra' and (d->>'jefeObraId' is distinct from obra->>'jefeObraId'
       or coalesce(d->'jefesObraIds','[]')<>coalesce(obra->'jefesObraIds','[]')) then return '{"error":"permiso"}'; end if;
    if rol='lider_proyecto' and p->>'asignar'='true' then
      update lce_demo.cuentas set version=version+1, perfil=case when (d->'supervisoresIds') ? id
        then perfil||jsonb_build_object('expedienteId',codigo) else perfil-'expedienteId' end
      where perfil->>'rol'='supervisor_frente' and (
        ((d->'supervisoresIds') ? id and perfil->>'expedienteId' is distinct from codigo)
        or (perfil->>'expedienteId'=codigo and not (coalesce(d->'supervisoresIds','[]') ? id)));
    end if;
  elsif tipo='reportes' then
    if jsonb_typeof(d->'avances') is distinct from 'array' or jsonb_typeof(d->'evidencias') is distinct from 'array'
      or coalesce(d->>'frente','') not in ('civil','electromecanico') then return '{"error":"datos"}'; end if;
    if rol='cliente' and anterior.datos is not null then
      if anterior.datos->>'estado'<>'validado' or anterior.datos#>>'{conformidadCliente,estado}'<>'pendiente' then return '{"error":"permiso"}'; end if;
      d := anterior.datos || jsonb_build_object('conformidadCliente',d->'conformidadCliente');
    end if;
    if rol in ('jefe_obra','supervisor_frente') and
      (d->>'estado' in ('validado','rectificado') or anterior.datos->>'estado' in ('validado','rectificado')) then
      return '{"error":"permiso"}';
    end if;
  elsif tipo='tareos' and rol<>'lider_proyecto' and (d->>'estado'='validado' or anterior.datos->>'estado'='validado') then
    return '{"error":"permiso"}';
  elsif tipo='lineasBase' and (jsonb_typeof(d->'partidas') is distinct from 'array' or jsonb_typeof(d->'grupos') is distinct from 'array') then
    return '{"error":"datos"}';
  end if;
  rev := nextval('lce_demo.revisiones');
  if d is not null then
    d := (d - 'conflictoForzado' - 'borradorLocal') || jsonb_build_object('actualizadoPor',actor,'syncEstado','synced');
  end if;
  insert into lce_demo.registros(entidad,id,obra,datos,revision,autor) values(tipo,clave,codigo,d,rev,actor)
  on conflict(entidad,id) do update set datos=excluded.datos,revision=rev,autor=actor,actualizado=now();
  insert into lce_demo.operaciones(autor,operacion,entidad,id,revision) values(actor,op,tipo,clave,rev);
  return jsonb_build_object('revision',rev);
end
$$;

create function lce_demo.api(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  accion text := p->>'accion';
  c lce_demo.cuentas;
  token text;
  huella_actual bytea := sha256(convert_to(p->>'token','UTF8'));
  lista jsonb;
  cambios jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>1500000 then return '{"error":"datos"}'; end if;
  if accion='ingresar' then
    select * into c from lce_demo.cuentas where usuario=lower(btrim(p->>'usuario')) for update;
    if not found or c.perfil->>'activo'<>'true' or c.bloqueo>now() or coalesce(octet_length(p->>'clave'),0) not between 1 and 72 then
      return '{"error":"credenciales"}';
    end if;
    if extensions.crypt(p->>'clave',c.verificador) is distinct from c.verificador then
      if not c.original then
        update lce_demo.cuentas set fallos=(fallos+1)%6,
          bloqueo=case when fallos>=5 then now()+interval '2 minutes' end where id=c.id;
      end if;
      return '{"error":"credenciales"}';
    end if;
    if c.fallos>0 or c.bloqueo is not null then update lce_demo.cuentas set fallos=0,bloqueo=null where id=c.id; end if;
    delete from lce_demo.sesiones where vence<now();
    token := encode(extensions.gen_random_bytes(32),'hex');
    insert into lce_demo.sesiones(huella,cuenta,vence) values(sha256(convert_to(token,'UTF8')),c.id,
      now()+case when p->>'persistente'='true' then interval '30 days' else interval '12 hours' end);
    return jsonb_build_object('usuario',lce_demo.ficha(c),'token',token);
  end if;
  select a.* into c from lce_demo.sesiones s join lce_demo.cuentas a on a.id=s.cuenta
    where s.huella=huella_actual and s.vence>now() and a.perfil->>'activo'='true';
  if not found then return '{"error":"sesion"}'; end if;
  if accion='salir' then
    delete from lce_demo.sesiones where huella=huella_actual;
    return '{"ok":true}';
  elsif accion='clave' then
    if c.original then return '{"error":"protegida"}'; end if;
    if coalesce(length(btrim(p->>'clave')),0)<6 or octet_length(p->>'clave')>72 then return '{"error":"clave"}'; end if;
    update lce_demo.cuentas set verificador=extensions.crypt(p->>'clave',extensions.gen_salt('bf',10)),
       version=version+1, perfil=perfil||'{"claveProvisional":false}'::jsonb where id=c.id returning * into c;
    delete from lce_demo.sesiones where cuenta=c.id and huella<>huella_actual;
    return jsonb_build_object('usuario',lce_demo.ficha(c));
  elsif accion in ('alta','editar','restablecer') then
    if c.perfil->>'rol'<>'administrador' then return '{"error":"permiso"}'; end if;
    return lce_demo.administrar(c.id,p);
  elsif accion='guardar' then
    return lce_demo.escribir(c.perfil,p);
  elsif accion='leer' then
    select coalesce(jsonb_agg(lce_demo.ficha(a) order by a.id),'[]') into lista from lce_demo.cuentas a
      where c.perfil->>'rol' in ('administrador','lider_proyecto') or a.id=c.id
        or (c.perfil->>'rol'<>'cliente' and a.perfil->>'activo'='true' and a.perfil->>'rol' not in ('administrador','cliente'));
    select coalesce(jsonb_agg(t order by t.revision),'[]') into cambios from (
      select r.entidad,r.id,r.datos,r.revision from lce_demo.registros r
        where r.revision>coalesce((p->>'desde')::bigint,0) and lce_demo.visible(c.perfil,r.obra,r.entidad,r.datos)
        order by r.revision limit 40
      ) t;
    return jsonb_build_object('usuarios',lista,'cambios',cambios);
  end if;
  return '{"error":"accion"}';
end
$$;
revoke execute on all functions in schema lce_demo from public, anon, authenticated;
grant usage on schema lce_demo to anon;
grant execute on function lce_demo.api(jsonb) to anon;

create function public.lce_demo_api(p jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select lce_demo.api(p)
$$;
revoke all on function public.lce_demo_api(jsonb) from public, anon, authenticated;
grant execute on function public.lce_demo_api(jsonb) to anon;
notify pgrst,'reload schema';
commit;

select count(*) as cuentas_iniciales, count(distinct perfil->>'rol') as roles,
  has_table_privilege('anon','lce_demo.cuentas','select') as lectura_directa,
  has_function_privilege('anon','public.lce_demo_api(jsonb)','execute') as rpc
from lce_demo.cuentas;
