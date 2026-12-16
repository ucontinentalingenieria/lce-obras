-- LCE Obras 003. Entornos aislados, registros normalizados y adjuntos privados.
-- Ejecutar después de 001 y 002. No modifica cuentas de Supabase Auth.
begin;
set local search_path=pg_catalog;
-- La instalación solo es válida para el piloto todavía vacío. No convertir datos existentes.
do $$
begin
 if exists(select 1 from public.expedientes) or exists(select 1 from public.perfiles) then
  raise exception 'Se encontraron datos de campo. Revisar la migración antes de continuar.';
 end if;
end $$;
create schema lce_campo;
revoke all on schema lce_campo from public,anon,authenticated;
create table lce_campo.cuentas (
  id text primary key, usuario text unique not null, perfil jsonb not null,
  version integer not null default 1,
  identidad uuid not null unique references auth.users(id), check(id=identidad::text)
);
create sequence lce_campo.revisiones;
create table lce_campo.registros (like lce_demo.registros including all);
create table lce_campo.operaciones (like lce_demo.operaciones including all);
alter table lce_campo.registros add foreign key(autor) references lce_campo.cuentas(id);
alter table lce_campo.operaciones add foreign key(autor) references lce_campo.cuentas(id);
alter table lce_campo.cuentas enable row level security;
alter table lce_campo.registros enable row level security;
alter table lce_campo.operaciones enable row level security;
create table lce_privado.adjuntos (
  campo boolean not null, obra text not null, reporte text not null, archivo text not null,
  autor text not null, ruta text not null unique, sha text not null check(sha ~ '^[0-9a-f]{64}$'),
  mime text not null, bytes integer not null check(bytes between 1 and 5242880),
  creado timestamptz not null default now(), primary key(campo,obra,reporte,archivo)
);
-- Versiones inmutables. La sustitución de detalles solo cambia la proyección vigente.
create table lce_privado.historial (
 campo boolean not null, entidad text not null, obra text not null, registro text not null,
 revision bigint not null, datos jsonb, autor text not null, guardado timestamptz not null default clock_timestamp(),
 primary key(campo,entidad,registro,revision)
);
alter table lce_privado.historial enable row level security;
revoke all on lce_privado.historial from public,anon,authenticated;
insert into lce_privado.historial(campo,entidad,obra,registro,revision,datos,autor)
 select false,entidad,obra,id,revision,datos,autor from lce_demo.registros;
create table lce_privado.actividad (
  campo boolean not null, autor text not null, categoria text not null, id text not null,
  datos jsonb not null, modificado timestamptz not null default clock_timestamp(),
  primary key(campo,autor,categoria,id)
);
alter table lce_privado.adjuntos enable row level security;
alter table lce_privado.actividad enable row level security;
revoke all on lce_privado.adjuntos,lce_privado.actividad from public,anon,authenticated;

-- Réplica de las 42 relaciones operativas. Las claves de práctica jamás referencian Auth.
do $$
declare t text; r record;
  tablas text[]:=array['perfiles','expedientes','configuracion_obra','frentes','asignaciones','entregables',
    'lineas_base','grupos_partida','partidas','cronograma','componentes','componente_partidas',
    'solicitudes_cambio','recursos','cuadrillas','trabajadores','tareos','tareo_detalles','reportes',
    'reporte_envios','reporte_avances','reporte_personal','reporte_recursos','reporte_paralizaciones',
    'reporte_hse','evidencias','reporte_firmas','valorizaciones','valorizacion_lineas','partes_equipo',
    'pedidos_materiales','pedido_lineas','ordenes_trabajo','no_conformidades','incidentes_hse',
    'actas','presupuesto_partidas','tarifas','operaciones_sync','conflictos','telemetria_eventos','bitacora'];
begin
  foreach t in array tablas loop
    execute format('create table lce_demo.%I (like public.%I including all)',t,t);
    execute format('alter table lce_demo.%I enable row level security',t);
    if t not in ('bitacora','operaciones_sync','telemetria_eventos') then
      execute format('create trigger sellar before insert or update on lce_demo.%I for each row execute function lce_privado.sellar()',t);
    end if;
  end loop;
  for r in select a.relname as tabla,pg_get_constraintdef(c.oid) as definicion
    from pg_constraint c join pg_class a on a.oid=c.conrelid join pg_class b on b.oid=c.confrelid
    where c.contype='f' and a.relnamespace='public'::regnamespace and b.relnamespace='public'::regnamespace
      and a.relname=any(tablas) and b.relname=any(tablas)
  loop
    execute format('alter table lce_demo.%I add %s',r.tabla,replace(r.definicion,'REFERENCES public.','REFERENCES lce_demo.'));
  end loop;
end $$;
revoke all on all tables in schema lce_demo,lce_campo from public,anon,authenticated;
revoke all on all sequences in schema lce_demo,lce_campo from public,anon,authenticated;

create function lce_privado.uid(k text) returns uuid language sql immutable strict set search_path='' as $$
 select md5('lce/3/'||k)::uuid
$$;
create function lce_privado.persona(k text) returns uuid language sql immutable strict set search_path='' as $$
 select case when k ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then k::uuid else lce_privado.uid('perfil/'||k) end
$$;
create function lce_privado.hora(d date,h text) returns timestamptz language sql immutable strict set search_path='' as $$
 select (d+nullif(h,'')::time) at time zone 'America/Lima'
$$;

create function lce_privado.perfil_sync() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 perform set_config('search_path',case when tg_table_schema='lce_campo' then 'pg_catalog,public' else 'pg_catalog,lce_demo' end,true);
 insert into perfiles(id,nombre,rol,activo,usuario) values(lce_privado.persona(new.id),coalesce(new.perfil->>'nombre',new.usuario),
   new.perfil->>'rol',(new.perfil->>'activo')::boolean,new.usuario)
 on conflict(id) do update set nombre=excluded.nombre,rol=excluded.rol,activo=excluded.activo,usuario=excluded.usuario;
 return new;
end $$;
create trigger perfil_normalizado after insert or update of perfil on lce_demo.cuentas for each row execute function lce_privado.perfil_sync();
create trigger perfil_normalizado after insert or update of perfil on lce_campo.cuentas for each row execute function lce_privado.perfil_sync();
insert into lce_demo.perfiles(id,nombre,rol,activo,usuario)
 select lce_privado.persona(id),coalesce(perfil->>'nombre',usuario),perfil->>'rol',(perfil->>'activo')::boolean,usuario from lce_demo.cuentas;

-- Cada escritura de la PWA y su transformación relacional son una sola transacción.
-- El esquema se elige exclusivamente con el origen del trigger, nunca con un campo JSON.
create function lce_privado.proyectar(campo boolean,t text,obra text,k text,d jsonb,actor text)
returns void language plpgsql set search_path=pg_catalog as $$
declare
 e uuid := lce_privado.uid('obra/'||obra);
 x uuid := lce_privado.uid(obra||'/'||t||'/'||k);
 a uuid := lce_privado.persona(actor);
 f uuid; b uuid; g uuid; z uuid; q uuid; lider uuid; sup uuid; autor uuid;
 v jsonb; j jsonb; h jsonb; item jsonb; plan jsonb; n int; estado text:=d->>'estado'; ruta text; suma text;
 fecha date := (d->>'fecha')::date; enviada timestamptz; validada timestamptz; ini timestamptz; fin timestamptz;
begin
 perform set_config('search_path',case when campo then 'pg_catalog,public' else 'pg_catalog,lce_demo' end,true);
 if t='expedientes' then
   h:=d->'adjudicacion';
   insert into expedientes(id,codigo,nombre,lider_id,estado,cliente,proceso,orden_compra,adjudicada_el,inicio_previsto,plazo_dias,garantia_meses,ubicacion,motivo_paralizacion)
   values(e,d->>'codigo',d->>'nombre',lce_privado.persona(d->>'liderId'),estado,h->>'cliente',h->>'proceso',h->>'oc',
    (h->>'fechaAdjudicacion')::date,(h->>'fechaInicioPrevista')::date,(h->>'plazoDias')::int,coalesce((h->>'garantiaMeses')::int,0),coalesce(h->>'ubicacion',''),d->>'motivoParalizacion')
   on conflict(id) do update set nombre=excluded.nombre,estado=excluded.estado,cliente=excluded.cliente,proceso=excluded.proceso,orden_compra=excluded.orden_compra,
     adjudicada_el=excluded.adjudicada_el,inicio_previsto=excluded.inicio_previsto,plazo_dias=excluded.plazo_dias,garantia_meses=excluded.garantia_meses,ubicacion=excluded.ubicacion,motivo_paralizacion=excluded.motivo_paralizacion;
   select datos into plan from lce_privado.actividad where actividad.campo=proyectar.campo and categoria='parametros' order by modificado desc limit 1;
   insert into configuracion_obra(expediente_id,jornada_horas,limite_envio,detalles,parametros,aceptada_en)
    values(e,coalesce((plan->>'jornadaNormalHoras')::numeric,8),coalesce((plan->>'horaLimiteEnvio')::time,'18:30'),coalesce(d->'detalleObra','{}'),coalesce(plan,'{}'),(d#>>'{detalleObra,aceptadaEn}')::timestamptz)
    on conflict(expediente_id) do update set detalles=excluded.detalles,aceptada_en=excluded.aceptada_en;
   insert into frentes(id,expediente_id,codigo,nombre) values
    (lce_privado.uid(obra||'/frente/civil'),e,'civil','Civil y montaje'),
    (lce_privado.uid(obra||'/frente/electromecanico'),e,'electromecanico','Electromecánico') on conflict do nothing;
   for v in select * from jsonb_array_elements(d->'entregables') loop
     insert into entregables(id,expediente_id,nombre,estado) values(lce_privado.uid(obra||'/entregable/'||(v->>'id')),e,v->>'nombre',v->>'estado')
     on conflict(id) do update set nombre=excluded.nombre,estado=excluded.estado;
   end loop;
   if campo then
     update asignaciones ag set hasta=greatest(desde,current_date)
     where expediente_id<>e and hasta is null and rol='supervisor_frente'
       and exists (select 1 from lce_campo.cuentas c where c.identidad=ag.usuario_id and c.perfil->>'expedienteId'=obra);
   end if;
   update asignaciones ag set hasta=greatest(desde,current_date) where expediente_id=e and hasta is null and rol<>'cliente'
     and not exists(select 1 from jsonb_array_elements_text(coalesce(d->'jefesObraIds','[]')||coalesce(d->'supervisoresIds','[]')) us where lce_privado.persona(us)=ag.usuario_id);
   for v in select perfil from lce_demo.cuentas where not campo
     union all select perfil from lce_campo.cuentas where campo loop
     if v->>'activo'='true' and ((v->>'rol'='jefe_obra' and d->'jefesObraIds' ? (v->>'id'))
        or (v->>'rol'='supervisor_frente' and d->'supervisoresIds' ? (v->>'id') and (not campo or v->>'expedienteId'=obra))
        or (v->>'rol'='cliente' and v->'obrasCompartidasIds' ? obra)) then
       insert into asignaciones(expediente_id,usuario_id,rol,frente_id,desde,asignado_por,motivo)
       values(e,lce_privado.persona(v->>'id'),v->>'rol',case when v->>'rol'='supervisor_frente' then lce_privado.uid(obra||'/frente/'||(v->>'frente')) end,
         current_date,a,coalesce(nullif(d#>>'{asignaciones,-1,motivo}',''),'Asignación de obra')) on conflict do nothing;
     end if;
   end loop;
   return;
 end if;
 select lider_id into lider from expedientes where id=e;
 select id into b from lineas_base where expediente_id=e and vigente;
 if t='lineasBase' then
   b:=x;
   if (d->>'vigente')::boolean then update lineas_base set vigente=false where expediente_id=e and vigente and id<>b; end if;
   insert into lineas_base(id,expediente_id,version,vigente,congelada_en,motivo_revision,costo_directo,gastos_generales_pct,utilidad_pct)
   values(b,e,(d->>'version')::int,(d->>'vigente')::boolean,(d->>'congeladaEn')::timestamptz,d->>'motivoRevision',(d->>'costoDirecto')::numeric,(d->>'gastosGeneralesPct')::numeric,(d->>'utilidadPct')::numeric)
   on conflict(id) do update set vigente=excluded.vigente,congelada_en=excluded.congelada_en,motivo_revision=excluded.motivo_revision,costo_directo=excluded.costo_directo,gastos_generales_pct=excluded.gastos_generales_pct,utilidad_pct=excluded.utilidad_pct;
   for v in select * from jsonb_array_elements(d->'grupos') loop
     insert into grupos_partida(id,expediente_id,linea_base_id,frente_id,codigo,nombre,peso)
     values(lce_privado.uid(b||'/grupo/'||(v->>'id')),e,b,lce_privado.uid(obra||'/frente/'||(v->>'frente')),v->>'codigo',v->>'nombre',(v->>'peso')::numeric)
     on conflict(id) do update set nombre=excluded.nombre,peso=excluded.peso,frente_id=excluded.frente_id;
   end loop;
   for v in select * from jsonb_array_elements(d->'partidas') loop
     z:=lce_privado.uid(b||'/partida/'||(v->>'id'));
     insert into partidas(id,expediente_id,linea_base_id,grupo_id,codigo,descripcion,unidad,metrado,peso,dia_inicio,dia_fin)
     values(z,e,b,lce_privado.uid(b||'/grupo/'||(v->>'grupoId')),v->>'codigo',v->>'descripcion',v->>'unidad',(v->>'metrado')::numeric,(v->>'peso')::numeric,(v->>'diaInicio')::int,(v->>'diaFin')::int)
     on conflict(id) do update set grupo_id=excluded.grupo_id,descripcion=excluded.descripcion,metrado=excluded.metrado,peso=excluded.peso,unidad=excluded.unidad,dia_inicio=excluded.dia_inicio,dia_fin=excluded.dia_fin;
     insert into presupuesto_partidas(id,expediente_id,linea_base_id,codigo_origen,descripcion,unidad,metrado,precio_unitario,partida_id)
     values(lce_privado.uid(z||'/presupuesto'),e,b,v->>'codigo',v->>'descripcion',v->>'unidad',(v->>'metrado')::numeric,(v->>'precioUnit')::numeric,z)
     on conflict(id) do update set descripcion=excluded.descripcion,unidad=excluded.unidad,metrado=excluded.metrado,precio_unitario=excluded.precio_unitario;
   end loop;
   for v in select * from jsonb_array_elements(d->'programado') loop
     insert into cronograma(expediente_id,linea_base_id,dia,fecha,programado_dia)
     values(e,b,(v->>'dia')::int,(v->>'fecha')::date,(v->>'programadoDia')::numeric)
     on conflict(linea_base_id,dia) do update set fecha=excluded.fecha,programado_dia=excluded.programado_dia;
   end loop;

 elsif t='componentes' then
   insert into componentes(id,expediente_id,nombre) values(x,e,d->>'nombre') on conflict(id) do update set nombre=excluded.nombre;
   delete from componente_partidas where expediente_id=e and componente_id=x;
   insert into componente_partidas(expediente_id,componente_id,partida_id)
   select e,x,lce_privado.uid(b||'/partida/'||p) from jsonb_array_elements_text(d->'partidaIds') p;
 elsif t='solicitudesCambio' then
   z:=lce_privado.uid(b||'/partida/'||(d->>'partidaId'));
   insert into solicitudes_cambio(id,expediente_id,partida_id,solicitante_id,metrado_anterior,metrado_propuesto,motivo,estado,resuelta_por,resolucion,fecha)
   values(x,e,z,lce_privado.persona(d->>'porUsuarioId'),coalesce((d->>'metradoAnterior')::numeric,(select metrado from partidas where id=z)),(d->>'metradoPropuesto')::numeric,d->>'motivo',estado,lce_privado.persona(d->>'resueltaPorId'),d->>'resolucion',fecha)
   on conflict(id) do update set estado=excluded.estado,resuelta_por=excluded.resuelta_por,resolucion=excluded.resolucion;
 elsif t='recursos' then
   insert into recursos(id,expediente_id,tipo,nombre,unidad) values(x,e,d->>'tipo',d->>'nombre',d->>'unidad')
   on conflict(id) do update set nombre=excluded.nombre,unidad=excluded.unidad;
   if d->>'precio' is not null then
    insert into tarifas(id,expediente_id,recurso_id,desde,monto) values(lce_privado.uid(x||'/tarifa'),e,x,current_date,(d->>'precio')::numeric)
    on conflict(id) do update set monto=excluded.monto;
   end if;
 elsif t='cuadrillas' then
   sup:=lce_privado.persona(nullif(d->>'supervisorId',''));
   if campo and not exists(select 1 from asignaciones where expediente_id=e and usuario_id=sup and hasta is null and
      (rol='jefe_obra' or frente_id=lce_privado.uid(obra||'/frente/'||(d->>'frente')))) then raise exception 'responsable' using errcode='23514'; end if;
   insert into cuadrillas(id,expediente_id,frente_id,nombre,supervisor_id)
    values(x,e,lce_privado.uid(obra||'/frente/'||(d->>'frente')),d->>'nombre',coalesce(sup,a))
    on conflict(id) do update set nombre=excluded.nombre,supervisor_id=excluded.supervisor_id;
 elsif t='personal' then
   insert into trabajadores(id,expediente_id,cuadrilla_id,codigo,nombre,categoria,activo)
   values(x,e,lce_privado.uid(obra||'/cuadrillas/'||(d->>'cuadrilla')),k,d->>'nombre',d->>'categoria',(d->>'activo')::boolean)
   on conflict(id) do update set nombre=excluded.nombre,categoria=excluded.categoria,activo=excluded.activo,cuadrilla_id=excluded.cuadrilla_id;
   if d->>'tarifaHH' is not null then
    insert into tarifas(id,expediente_id,trabajador_id,desde,monto) values(lce_privado.uid(x||'/tarifa'),e,x,current_date,(d->>'tarifaHH')::numeric)
    on conflict(id) do update set monto=excluded.monto;
   end if;
 elsif t='tareos' then
   q:=lce_privado.uid(obra||'/cuadrillas/'||(d->>'cuadrillaId'));
   select frente_id into f from cuadrillas where id=q;
   enviada:=case when estado<>'borrador' then coalesce((d#>>'{telemetria,enviadoEn}')::timestamptz,now()) end;
   validada:=case when estado='validado' then greatest(enviada,coalesce((d#>>'{telemetria,validadoEn}')::timestamptz,now())) end;
   insert into tareos(id,expediente_id,frente_id,cuadrilla_id,fecha,turno,autor_id,estado,fin_jornada,enviado_en,validado_en,validado_por)
    values(x,e,f,q,fecha,d->>'turno',coalesce(lce_privado.persona(d->>'autorId'),a),estado,
     least(enviada,lce_privado.hora(fecha,case when d->>'turno'='dia' then '17:30' else '07:30' end)),enviada,validada,case when validada is not null then lider end)
    on conflict(id) do update set estado=excluded.estado,enviado_en=excluded.enviado_en,validado_en=excluded.validado_en,validado_por=excluded.validado_por,fin_jornada=excluded.fin_jornada;
   delete from tareo_detalles where expediente_id=e and tareo_id=x;
   for v in select * from jsonb_array_elements(d->'registros') loop
     ini:=lce_privado.hora(fecha,v->>'entrada'); fin:=lce_privado.hora(fecha,v->>'salida');
     if fin<ini then fin:=fin+interval '1 day'; end if;
     z:=lce_privado.uid(obra||'/personal/'||(v->>'personalId'));
     insert into tareo_detalles(expediente_id,tareo_id,trabajador_id,frente_id,partida_id,categoria,estado,entrada,salida,horas_normales,horas_extra,horas_no_productivas,extra_manual,observacion)
       values(e,x,z,coalesce(lce_privado.uid(obra||'/frente/'||nullif(v->>'frenteId','')),f),
        lce_privado.uid(b||'/partida/'||nullif(v->>'partidaId','')),(select categoria from trabajadores where id=z),v->>'estado',ini,fin,
        (v->>'horasNormales')::numeric,(v->>'horasExtra')::numeric,(v->>'horasNoProductivas')::numeric,(v->>'heManual')::numeric,v->>'observacion');
   end loop;
 elsif t='reportes' then
   f:=lce_privado.uid(obra||'/frente/'||(d->>'frente'));
   autor:=coalesce(lce_privado.persona(d->>'autorId'),a);
   enviada:=case when estado in ('enviado','validado','devuelto','rectificado') then coalesce((d#>>'{telemetria,enviadoEn}')::timestamptz,(d->>'creadoEn')::timestamptz,now()) end;
   validada:=case when estado in ('validado','rectificado') then greatest(enviada,coalesce((d#>>'{telemetria,validadoEn}')::timestamptz,(d->>'actualizadoEn')::timestamptz,now())) end;
   h:=d->'conformidadCliente';
   z:=lce_privado.uid(obra||'/reportes/'||(d->>'rectificadoDe'));
   if estado='validado' and z is not null then update reportes set estado='rectificado' where id=z and estado='validado'; end if;
   b:=coalesce((select linea_base_id from reportes where id=x),b);
   insert into reportes(id,expediente_id,frente_id,linea_base_id,autor_id,fecha,numero,estado,clima,nota_clima,charla_5min,incidentes,observaciones_hse,
    avance_dia,avance_acumulado,inicio_edicion,segundos_edicion,entregado_al_jefe_en,nota_jefe,enviado_en,validado_en,validado_por,observaciones,resumen_ejecutivo,
    rectificado_de,motivo_rectificacion,conformidad,conformidad_por,conformidad_en,comentario_cliente)
   values(x,e,f,b,autor,fecha,(d->>'numero')::int,estado,d#>>'{clima,condicion}',d#>>'{clima,nota}',(d#>>'{seguridad,charla5min}')::boolean,
    (d#>>'{seguridad,incidentes}')::int,d#>>'{seguridad,observaciones}',(d->>'avanceDia')::numeric,(d->>'avanceAcumulado')::numeric,
    (d#>>'{telemetria,inicioEdicion}')::timestamptz,round((d#>>'{telemetria,segundosEdicion}')::numeric),(d#>>'{revisionJefe,en}')::timestamptz,d->>'notaJefe',
    enviada,validada,case when validada is not null then lider end,d->>'observaciones',d->>'resumenEjecutivo',z,d->>'motivoRectificacion',
    coalesce(h->>'estado','pendiente'),lce_privado.persona(h->>'por'),(h->>'en')::timestamptz,h->>'comentario')
   on conflict(id) do update set estado=excluded.estado,clima=excluded.clima,nota_clima=excluded.nota_clima,charla_5min=excluded.charla_5min,
    incidentes=excluded.incidentes,observaciones_hse=excluded.observaciones_hse,avance_dia=excluded.avance_dia,avance_acumulado=excluded.avance_acumulado,
    inicio_edicion=excluded.inicio_edicion,segundos_edicion=excluded.segundos_edicion,entregado_al_jefe_en=excluded.entregado_al_jefe_en,nota_jefe=excluded.nota_jefe,
    enviado_en=excluded.enviado_en,validado_en=excluded.validado_en,validado_por=excluded.validado_por,observaciones=excluded.observaciones,
    resumen_ejecutivo=excluded.resumen_ejecutivo,conformidad=excluded.conformidad,conformidad_por=excluded.conformidad_por,conformidad_en=excluded.conformidad_en,comentario_cliente=excluded.comentario_cliente;
   if enviada is not null then
     select coalesce(max(intento),0) into n from reporte_envios where reporte_id=x;
     if n=0 or (estado='enviado' and exists(select 1 from reporte_envios where reporte_id=x and intento=n and decision='devuelto')) then
       n:=n+1;
       insert into reporte_envios(expediente_id,reporte_id,intento,enviado_por,enviado_en,recibido_en,avance_enviado)
       values(e,x,n,coalesce(lce_privado.persona(d#>>'{firmaJefe,por}'),autor),enviada,clock_timestamp(),(d->>'avanceDia')::numeric);
     end if;
     if estado in ('devuelto','validado','rectificado') then
       update reporte_envios set decision=case when estado='devuelto' then 'devuelto' else 'validado' end,
         decidido_por=lider,decidido_en=greatest(validada,clock_timestamp()),observaciones=d->>'observaciones',
         avance_validado=case when estado<>'devuelto' then (d->>'avanceDia')::numeric end where reporte_id=x and intento=n and decision is null;
     end if;
   end if;
   delete from evidencias where expediente_id=e and reporte_id=x;
   delete from reporte_avances where expediente_id=e and reporte_id=x;
   delete from reporte_personal where expediente_id=e and reporte_id=x;
   delete from reporte_recursos where expediente_id=e and reporte_id=x;
   delete from reporte_paralizaciones where expediente_id=e and reporte_id=x;
   delete from reporte_hse where expediente_id=e and reporte_id=x;
   delete from reporte_firmas where expediente_id=e and reporte_id=x;
   for v in select * from jsonb_array_elements(d->'avances') loop
     insert into reporte_avances(expediente_id,reporte_id,linea_base_id,partida_id,metrado_dia,observacion)
     values(e,x,b,lce_privado.uid(b||'/partida/'||(v->>'partidaId')),(v->>'metradoDia')::numeric,v->>'observacion');
   end loop;
   for v in select * from jsonb_array_elements(d->'personal') loop
     insert into reporte_personal(expediente_id,reporte_id,trabajador_id,horas,rol_en_obra)
     values(e,x,lce_privado.uid(obra||'/personal/'||(v->>'personalId')),(v->>'horas')::numeric,v->>'rolEnObra');
   end loop;
   for v in select * from jsonb_array_elements(coalesce(d#>'{recursos,materiales}','[]')||coalesce(d#>'{recursos,equipos}','[]')) loop
     if coalesce(v->>'cantidad',v->>'horas')::numeric>0 then
       insert into reporte_recursos(expediente_id,reporte_id,recurso_id,cantidad)
       values(e,x,lce_privado.uid(obra||'/recursos/'||(v->>'recursoId')),coalesce(v->>'cantidad',v->>'horas')::numeric);
     end if;
   end loop;
   for v in select * from jsonb_array_elements(d->'paralizaciones') loop
     ini:=lce_privado.hora(fecha,v->>'inicio'); fin:=lce_privado.hora(fecha,v->>'fin');
     insert into reporte_paralizaciones(expediente_id,reporte_id,inicio,fin,motivo,nota)
     values(e,x,ini,case when fin<ini then fin+interval '1 day' else fin end,v->>'motivo',v->>'nota');
   end loop;
   for v in select * from jsonb_array_elements(d#>'{seguridad,checklists}') loop
     for j in select * from jsonb_array_elements(v->'items') loop
       insert into reporte_hse(expediente_id,reporte_id,tipo,codigo_item,pregunta,respuesta,nota)
       values(e,x,v->>'tipo',j->>'id',j->>'texto',j->>'respuesta',j->>'nota');
     end loop;
   end loop;

   for v in select * from jsonb_array_elements(d->'evidencias') loop
     select ad.ruta,ad.sha into ruta,suma from lce_privado.adjuntos ad where ad.campo=proyectar.campo and ad.obra=proyectar.obra and ad.archivo=v->>'archivoId' and ad.reporte=k;
     if ruta is null and not campo and v->>'archivoId' like 'blob-%' then ruta:=e||'/'||x||'/'||(v->>'archivoId')||'.jpg'; end if;
     if ruta is null and not campo then continue; end if;
     insert into evidencias(expediente_id,reporte_id,partida_id,autor_id,tomada_en,ruta_archivo,sha256,latitud,longitud,pie)
     values(e,x,lce_privado.uid(b||'/partida/'||(v->>'partidaId')),autor,(v->>'tomadaEn')::timestamptz,ruta,suma,
       case when campo then (v#>>'{gps,lat}')::numeric end,case when campo then (v#>>'{gps,lng}')::numeric end,v->>'pie');
   end loop;
   for v in select jsonb_build_object('archivo',d#>>'{firmaJefe,imagenId}','por',d#>>'{firmaJefe,por}','en',d#>>'{firmaJefe,en}','rol','jefe_obra')
      union all select jsonb_build_object('archivo',h->>'firmaId','por',h->>'por','en',h->>'en','rol','cliente') loop
     if v->>'archivo' is null then continue; end if;
     select ad.ruta,ad.sha into ruta,suma from lce_privado.adjuntos ad where ad.campo=proyectar.campo and ad.obra=proyectar.obra and ad.archivo=v->>'archivo' and ad.reporte=k;
     if ruta is null and not campo then continue; end if;
     insert into reporte_firmas(expediente_id,reporte_id,firmante_id,rol,firmado_en,ruta_archivo,sha256)
     values(e,x,lce_privado.persona(v->>'por'),v->>'rol',(v->>'en')::timestamptz,ruta,suma);
   end loop;
 elsif t='valorizaciones' then
   insert into valorizaciones(id,expediente_id,periodo,estado,presentada_en,conformidad_fecha,confirmada_por)
   values(x,e,d->>'periodo',estado,(d->>'presentadaEn')::timestamptz,(d#>>'{conformidadCliente,fecha}')::date,
     case when d#>>'{conformidadCliente,fecha}' is not null then a end)
   on conflict(id) do update set estado=excluded.estado,presentada_en=excluded.presentada_en,conformidad_fecha=excluded.conformidad_fecha,confirmada_por=excluded.confirmada_por;
   delete from valorizacion_lineas where expediente_id=e and valorizacion_id=x;
   for v in select * from jsonb_array_elements(d->'lineas') loop
    insert into valorizacion_lineas(expediente_id,valorizacion_id,partida_id,avance_acum,monto_acum)
    values(e,x,lce_privado.uid(b||'/partida/'||(v->>'partidaId')),(v->>'avanceAcum')::numeric,(v->>'montoAcum')::numeric);
   end loop;
 elsif t='equiposParte' then
   if d is null then delete from partes_equipo where expediente_id=e and id=x; return; end if;
   insert into partes_equipo(id,expediente_id,recurso_id,fecha,horometro_inicio,horometro_fin,combustible_gal,estado_operativo,operador,observacion,autor_id)
   values(x,e,lce_privado.uid(obra||'/recursos/'||(d->>'recursoId')),fecha,(d->>'horometroInicio')::numeric,(d->>'horometroFin')::numeric,(d->>'combustible')::numeric,d->>'estadoOperativo',d->>'operador',d->>'observacion',a)
   on conflict(id) do update set recurso_id=excluded.recurso_id,fecha=excluded.fecha,horometro_inicio=excluded.horometro_inicio,horometro_fin=excluded.horometro_fin,combustible_gal=excluded.combustible_gal,estado_operativo=excluded.estado_operativo,operador=excluded.operador,observacion=excluded.observacion;
 elsif t='pedidos' then
   insert into pedidos_materiales(id,expediente_id,numero,fecha,solicitante_id,destino,urgencia,nota,estado,resuelto_por_id,resolucion)
   values(x,e,(d->>'numero')::int,fecha,lce_privado.persona(d->>'solicitanteId'),d->>'destino',d->>'urgencia',d->>'nota',estado,lce_privado.persona(d->>'resueltoPorId'),d->>'resolucion')
   on conflict(id) do update set estado=excluded.estado,resuelto_por_id=excluded.resuelto_por_id,resolucion=excluded.resolucion;
   delete from pedido_lineas where expediente_id=e and pedido_id=x;
   n:=0;
   for v in select * from jsonb_array_elements(d->'lineas') loop
     n:=n+1;
     insert into pedido_lineas(expediente_id,pedido_id,renglon,recurso_id,cantidad,comentario)
     values(e,x,n,lce_privado.uid(obra||'/recursos/'||(v->>'recursoId')),(v->>'cantidad')::numeric,v->>'comentario');
   end loop;
 elsif t='ordenes' then
   insert into ordenes_trabajo(id,expediente_id,numero,fecha,hora,instruye,instruccion,afecta_plazo,afecta_costo,respuesta,estado,autor_id)
   values(x,e,(d->>'numero')::int,fecha,nullif(d->>'hora','')::time,d->>'instruye',d->>'instruccion',(d->>'afectaPlazo')::boolean,(d->>'afectaCosto')::boolean,d->>'respuesta',estado,lce_privado.persona(d->>'registradaPorId'))
   on conflict(id) do update set estado=excluded.estado,respuesta=excluded.respuesta;
 elsif t='ncs' then
   insert into no_conformidades(id,expediente_id,numero,fecha,origen,reporte_id,valorizacion_id,descripcion,gravedad,plan_accion,responsable_id,fecha_compromiso,estado,cierre_nota,autor_id)
   values(x,e,(d->>'numero')::int,fecha,d->>'origen',
     case when d->>'origen'='reporte' then (select id from reportes where id=lce_privado.uid(obra||'/reportes/'||(d->>'referenciaId'))) end,
     case when d->>'origen'='valorizacion' then (select id from valorizaciones where id=lce_privado.uid(obra||'/valorizaciones/'||(d->>'referenciaId'))) end,
     d->>'descripcion',d->>'gravedad',d->>'planAccion',lce_privado.persona(d->>'responsableId'),(d->>'fechaCompromiso')::date,estado,d->>'cierreNota',lce_privado.persona(d->>'porId'))
   on conflict(id) do update set estado=excluded.estado,cierre_nota=excluded.cierre_nota,plan_accion=excluded.plan_accion,responsable_id=excluded.responsable_id,fecha_compromiso=excluded.fecha_compromiso;
 elsif t='incidentes' then
   insert into incidentes_hse(id,expediente_id,fecha,tipo,descripcion,accion,responsable_id,severidad,estado,cierre_nota,autor_id)
   values(x,e,fecha,d->>'tipo',d->>'descripcion',d->>'accion',lce_privado.persona(nullif(d->>'responsableId','')),d->>'severidad',estado,d->>'cierreNota',lce_privado.persona(d->>'porId'))
   on conflict(id) do update set estado=excluded.estado,cierre_nota=excluded.cierre_nota,accion=excluded.accion,responsable_id=excluded.responsable_id;
 elsif t='actas' then
   insert into actas(id,expediente_id,tipo,fecha,cuerpo,referencias,autor_id,hash_sha256)
   values(x,e,d->>'tipo',fecha,d->>'cuerpo',d->>'referencias',lce_privado.persona(d->>'porId'),encode(sha256(convert_to(d->>'cuerpo','UTF8')),'hex'))
   on conflict(id) do update set cuerpo=excluded.cuerpo,referencias=excluded.referencias,hash_sha256=excluded.hash_sha256;
 else raise exception 'Entidad desconocida' using errcode='23514';
 end if;
end $$;

-- La proyección parte de una instantánea inmutable por envío y de la identidad verificada.
create table lce_demo.catalogo_inicial(id text primary key,datos jsonb not null);
alter table lce_demo.catalogo_inicial enable row level security;
revoke all on lce_demo.catalogo_inicial from public,anon,authenticated;
create function lce_privado.volcar() returns trigger language plpgsql set search_path='' as $$
declare real_app boolean:=tg_table_schema='lce_campo'; v record;
begin
 insert into lce_privado.historial(campo,entidad,obra,registro,revision,datos,autor)
  values(real_app,new.entidad,new.obra,new.id,new.revision,new.datos,new.autor);
 perform lce_privado.proyectar(real_app,new.entidad,new.obra,new.id,new.datos,new.autor);
 if not real_app and new.entidad='expedientes' and tg_op='INSERT' then
   for v in select * from lce_demo.catalogo_inicial loop
    perform lce_privado.proyectar(false,'recursos',new.obra,v.id,v.datos,new.autor);
   end loop;
 end if;
 return new;
end $$;
create trigger normalizar after insert or update on lce_demo.registros for each row execute function lce_privado.volcar();
create trigger normalizar after insert or update on lce_campo.registros for each row execute function lce_privado.volcar();

create function lce_campo.obra(codigo text) returns jsonb
language sql stable set search_path='' as $$
 select datos from lce_campo.registros where entidad='expedientes' and id=codigo
$$;
-- Mismo protocolo para ambos espacios, con relaciones y secuencias independientes.
do $$
declare fuente text;
begin
 fuente:=pg_get_functiondef('lce_demo.visible(jsonb,text,text,jsonb)'::regprocedure);
 execute replace(fuente,'lce_demo.','lce_campo.');
 fuente:=pg_get_functiondef('lce_demo.escribir(jsonb,jsonb)'::regprocedure);
 if position('''componentes'',''solicitudesCambio''' in fuente)=0 then raise exception 'Revisar la versión de la RPC 002'; end if;
 fuente:=replace(fuente,'''componentes'',''solicitudesCambio''','''componentes'',''recursos'',''solicitudesCambio''');
 execute fuente;
 execute replace(replace(fuente,'lce_demo.','lce_campo.'),'40261852','40261853');
end $$;

create function lce_privado.registrar_operacion(campo boolean,u jsonb,p jsonb,r jsonb) returns void
language plpgsql set search_path=pg_catalog as $$
declare actor uuid:=lce_privado.persona(u->>'id'); clave uuid:=lce_privado.uid((u->>'id')||'/'||(p->>'operacion'));
 codigo text; e uuid; equipo uuid:=coalesce(lce_privado.uid(p->>'dispositivo'),actor);
 hay boolean:=coalesce(r->>'error'='conflicto',false);
begin
 if r->>'revision' is null then return; end if;
 if campo then
   select obra into codigo from lce_campo.registros where entidad=p->>'entidad' and id=p->>'id';
 else
   select obra into codigo from lce_demo.registros where entidad=p->>'entidad' and id=p->>'id';
 end if;
 if codigo is null then return; end if;
 perform set_config('search_path',case when campo then 'pg_catalog,public' else 'pg_catalog,lce_demo' end,true);
 e:=lce_privado.uid('obra/'||codigo);
 insert into operaciones_sync(id,expediente_id,usuario_id,dispositivo_id,entidad,registro_id,version_base,encolada_en,estado,version_servidor)
 values(clave,e,actor,equipo,p->>'entidad',case when p->>'entidad'='expedientes' then e else lce_privado.uid(codigo||'/'||(p->>'entidad')||'/'||(p->>'id')) end,
  (p->>'base')::bigint,coalesce((p->>'fecha')::timestamptz,now()),case when hay then 'conflicto' else 'aplicada' end,(r->>'revision')::bigint)
 on conflict(id) do update set estado=excluded.estado,version_servidor=excluded.version_servidor where operaciones_sync.estado='conflicto';
 if not found then return; end if;
 if hay then
  insert into conflictos(expediente_id,operacion_id,version_local,version_remota,campos)
  values(e,clave,(p->>'base')::bigint,(r->>'revision')::bigint,array[p->>'entidad']) on conflict(operacion_id) do update set version_remota=excluded.version_remota;
 else
  update conflictos set resolucion='local',resuelto_por=actor,resuelto_en=now() where operacion_id=clave and resolucion is null;
 end if;
 insert into telemetria_eventos(id,expediente_id,operacion_id,dispositivo_id,tipo,sin_conexion,resultado,ocurrido_en)
 values(lce_privado.uid(clave||'/'||hay::text),e,clave,equipo,'sincronizacion',coalesce((p->>'sinConexion')::boolean,false),
   case when hay then 'conflicto' else 'exito' end,clock_timestamp()) on conflict do nothing;
 if not campo and not hay and not exists(select 1 from lce_demo.bitacora where registro_id=clave and actor_id=actor) then
  insert into bitacora(expediente_id,actor_id,entidad,registro_id,accion,version_fila)
  values(e,actor,p->>'entidad',clave,case when p->>'datos' is null then 'DELETE' when p->>'base'='0' then 'INSERT' else 'UPDATE' end,(r->>'revision')::bigint);
 end if;
end $$;

-- Los archivos se envían antes de confirmar el documento. Rutas aleatorias y sin reemplazos.
create function lce_privado.archivo(real_app boolean,u jsonb,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
 cod text:=p->>'obra'; rep text:=p->>'reporte'; ref text:=p->>'archivo'; actor text:=u->>'id';
 ext text; adj lce_privado.adjuntos; visible boolean; doc jsonb;
begin
 if coalesce(length(ref),0) not between 1 and 180 or coalesce(length(rep),0) not between 1 and 180 then return '{"error":"datos"}'; end if;
 if real_app then
   select datos into doc from lce_campo.registros where entidad='reportes' and obra=cod and id=rep;
   visible:=lce_campo.visible(u,cod,'reportes',coalesce(doc,p->'frenteInfo'));
 else
   select datos into doc from lce_demo.registros where entidad='reportes' and obra=cod and id=rep;
   visible:=lce_demo.visible(u,cod,'reportes',coalesce(doc,p->'frenteInfo'));
 end if;
 if visible is not true then return '{"error":"permiso"}'; end if;
 select * into adj from lce_privado.adjuntos where campo=real_app and obra=cod and reporte=rep and archivo=ref;
 if p->>'accion'='archivo' then
   if adj.ruta is null or doc is null then return '{"error":"archivo"}'; end if;
 else
   if u->>'rol' not in ('jefe_obra','supervisor_frente','cliente','lider_proyecto')
     or (real_app and u->>'rol'='cliente' and coalesce(doc->>'estado','')<>'validado') then return '{"error":"permiso"}'; end if;
   if adj.ruta is not null and adj.sha is distinct from p->>'sha' then return '{"error":"archivo"}'; end if;
   ext:=case p->>'mime' when 'image/jpeg' then '.jpg' when 'image/webp' then '.webp' when 'image/png' then '.png' end;
   if ext is null then return '{"error":"archivo"}'; end if;
   if adj.ruta is not null and adj.autor=actor and adj.creado<now()-interval '24 hours' then
     update lce_privado.adjuntos set creado=now() where ruta=adj.ruta;
   end if;
   if adj.ruta is null then
     insert into lce_privado.adjuntos(campo,obra,reporte,archivo,autor,ruta,sha,mime,bytes)
     values(real_app,cod,rep,ref,actor,lce_privado.uid('obra/'||cod)||'/'||lce_privado.uid(cod||'/reportes/'||rep)||'/'||gen_random_uuid()||ext,p->>'sha',p->>'mime',(p->>'bytes')::int)
     returning * into adj;
   end if;
 end if;
 return jsonb_build_object('ruta',adj.ruta,'sha',adj.sha,'mime',adj.mime,'existe',exists(select 1 from storage.objects where bucket_id='lce-evidencias' and name=adj.ruta));
end $$;

create function lce_demo.permitir_objeto(r text,escritura boolean) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from lce_privado.adjuntos ad where ad.ruta=r and
    ((not ad.campo and auth.uid() is null) or
     (ad.campo and auth.uid() is not null and exists(
       select 1 from lce_campo.cuentas c left join lce_campo.registros t on t.obra=ad.obra and t.id=ad.reporte and t.entidad='reportes'
       where c.identidad=auth.uid() and c.perfil->>'activo'='true'
         and case when escritura then ad.autor=c.id and lce_campo.visible(c.perfil,ad.obra,'expedientes',null)
             else lce_campo.visible(c.perfil,ad.obra,'reportes',t.datos) end
     ))) and (not escritura or ad.creado>now()-interval '24 hours'))
$$;
create policy lce_archivo_subir on storage.objects for insert to anon,authenticated
 with check (bucket_id='lce-evidencias' and lce_demo.permitir_objeto(name,true));
do $$ begin
 if to_regprocedure('storage.allow_only_operation(text)') is not null then
   execute $p$create policy lce_archivo_abrir on storage.objects for select to anon,authenticated
   using (bucket_id='lce-evidencias' and storage.allow_only_operation('storage.object.get_authenticated') and lce_demo.permitir_objeto(name,false))$p$;
 else
   execute $p$create policy lce_archivo_abrir on storage.objects for select to anon,authenticated
   using (bucket_id='lce-evidencias' and lce_demo.permitir_objeto(name,false))$p$;
 end if;
end $$;

-- Ajustes, bitácora y evaluaciones internas. No crean observaciones, consentimientos ni participantes de tesis.
create function lce_privado.extra(real_app boolean,u jsonb,p jsonb) returns jsonb
language plpgsql set search_path=pg_catalog as $$
declare
  v jsonb; usr text:=u->>'id'; tipo text; rol text:=u->>'rol'; d jsonb; salida jsonb;
begin
 if octet_length(p::text)>1500000 then return '{"error":"datos"}'; end if;
 if p->>'accion' in ('archivo','reservar') then return lce_privado.archivo(real_app,u,p); end if;
 perform set_config('search_path',case when real_app then 'pg_catalog,public' else 'pg_catalog,lce_demo' end,true);
 if p->>'accion'='resolver' then
  update conflictos set resolucion='servidor',resuelto_por=lce_privado.persona(usr),resuelto_en=now()
  where operacion_id=lce_privado.uid(usr||'/'||(p->>'operacion')) and resolucion is null;
  return '{"ok":true}';
 end if;
 for v in select * from jsonb_array_elements(p->'eventos') loop
   tipo:=v->>'categoria'; d:=v->'datos';
   if tipo not in ('bitacora','evaluacion','parametros','telemetria') or jsonb_typeof(d)<>'object'
      or coalesce(length(d->>'id'),0) not between 1 and 150 or octet_length(d::text)>30000
      then return '{"error":"datos"}'; end if;
   if tipo='parametros' then
    if rol<>'administrador' then return '{"error":"permiso"}'; end if;
    -- Los parámetros generales solo son valores iniciales. Conservar la configuración de cada obra existente.
    if (d->>'jornadaNormalHoras')::numeric not between 0.01 and 24 or nullif(d->>'horaLimiteEnvio','')::time is null
       or coalesce((d->>'diasProyeccion')::integer,0)<1 or jsonb_typeof(d->'motivosParalizacion') is distinct from 'array'
       then return '{"error":"datos"}'; end if;
   end if;
   insert into lce_privado.actividad(campo,autor,categoria,id,datos)
     values(real_app,usr,tipo,d->>'id',d||jsonb_build_object('usuarioId',usr,'rol',rol))
     on conflict(campo,autor,categoria,id) do update set datos=excluded.datos,modificado=clock_timestamp();
 end loop;
 select coalesce(jsonb_agg(x),'[]') into salida from (
  select categoria,datos,modificado from lce_privado.actividad where campo=real_app and (
    (categoria='evaluacion' and autor=usr) or (categoria='bitacora' and (autor=usr or rol='administrador'))
    or (categoria='telemetria' and (autor=usr or rol in ('administrador','gerencia'))))
    and modificado>coalesce((p->>'despues')::timestamptz,'epoch')
    order by modificado limit 100
 ) x;
 return jsonb_build_object('eventos',salida,'parametros',(select datos from lce_privado.actividad where campo=real_app and categoria='parametros' order by modificado desc limit 1));
end $$;

-- Administración de campo. Cada cuenta debe haber confirmado su correo con Supabase Auth.
create function lce_privado.alta_campo(d jsonb) returns jsonb language plpgsql set search_path='' as $$
declare i uuid; correo text:=lower(btrim(d->>'usuario')); rol text:=d->>'rol'; u jsonb;
begin
 select id into i from auth.users where lower(email)=correo and email_confirmed_at is not null;
 if i is null then return '{"error":"correo"}'; end if;
 if coalesce(length(btrim(d->>'nombre')),0) not between 1 and 100 or
   (rol='supervisor_frente' and coalesce(d->>'frente','') not in ('civil','electromecanico')) then return '{"error":"cuenta"}'; end if;
 u:=jsonb_strip_nulls(jsonb_build_object('id',i,'nombre',btrim(d->>'nombre'),'rol',rol,'usuario',correo,'activo',true,
    'frente',case when rol='supervisor_frente' then d->>'frente' end));
 insert into lce_campo.cuentas(id,usuario,perfil,identidad) values(i::text,correo,u,i);
 return jsonb_build_object('usuario',u||'{"versionCuenta":1}'::jsonb);
exception when unique_violation then return '{"error":"duplicado"}';
end $$;

create function lce_privado.activar_administrador(correo text,nombre text) returns jsonb
language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(40261854);
 if exists(select 1 from lce_campo.cuentas where perfil->>'rol'='administrador') then return '{"error":"duplicado"}'; end if;
 return lce_privado.alta_campo(jsonb_build_object('usuario',correo,'nombre',nombre,'rol','administrador'));
end $$;

create function lce_campo.api(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 c lce_campo.cuentas; u jsonb; a text:=p->>'accion'; rol text; d jsonb:=p->'datos'; r jsonb; lista jsonb; cambios jsonb;
 previo jsonb; e jsonb; t text:=p->>'entidad'; destino lce_campo.cuentas; alcance text;
begin
 if octet_length(p::text)>1500000 then return '{"error":"datos"}'; end if;
 select cc.* into c from lce_campo.cuentas cc join public.perfiles pf on pf.id=cc.identidad and pf.activo and pf.rol=cc.perfil->>'rol'
   where cc.identidad=auth.uid() and cc.perfil->>'activo'='true';
 if not found then return '{"error":"sinPerfil"}'; end if;
 u:=c.perfil||jsonb_build_object('versionCuenta',c.version); rol:=u->>'rol';
 if a='perfil' then return jsonb_build_object('usuario',u); end if;
 if a in ('alta','editar') then
   if rol<>'administrador' then return '{"error":"permiso"}'; end if;
   if a='alta' then return lce_privado.alta_campo(d); end if;
   select * into destino from lce_campo.cuentas where id=d->>'id' for update;
   if not found or destino.id=c.id or destino.version::text is distinct from d->>'versionCuenta' then return '{"error":"cambio"}'; end if;
   if jsonb_typeof(d->'activo') is distinct from 'boolean' or
    (d->>'rol'='supervisor_frente' and coalesce(d->>'frente','') not in ('civil','electromecanico')) then return '{"error":"cuenta"}'; end if;
   update public.asignaciones ag set hasta=greatest(desde,current_date) where usuario_id=destino.identidad and hasta is null and
     (ag.rol='cliente' or ag.rol<>d->>'rol' or d->>'activo'='false' or destino.perfil->>'frente' is distinct from d->>'frente');
   update lce_campo.cuentas set version=version+1, perfil=jsonb_strip_nulls(jsonb_build_object(
    'id',destino.id,'usuario',destino.usuario,'nombre',destino.perfil->>'nombre','rol',d->>'rol','activo',d->'activo',
    'obrasCompartidasIds',case when d->>'rol'='cliente' then coalesce(d->'obrasCompartidasIds','[]') end,
    'frente',case when d->>'rol'='supervisor_frente' then d->>'frente' end,
    'expedienteId',case when d->>'rol'='supervisor_frente' and d->>'frente'=destino.perfil->>'frente' and d->>'activo'='true' then destino.perfil->>'expedienteId' end))
    where id=destino.id returning * into destino;
   if d->>'rol'='cliente' and d->>'activo'='true' then
    for alcance in select * from jsonb_array_elements_text(d->'obrasCompartidasIds') loop
     insert into public.asignaciones(expediente_id,usuario_id,rol,desde,asignado_por,motivo)
       values(lce_privado.uid('obra/'||alcance),destino.identidad,'cliente',current_date,c.identidad,'Acceso del cliente');
    end loop;
   end if;
   return jsonb_build_object('usuario',destino.perfil||jsonb_build_object('versionCuenta',destino.version));
 elsif a='guardar' then
   perform pg_advisory_xact_lock(40261853);
   if exists(select 1 from lce_campo.operaciones where autor=c.id and operacion=p->>'operacion') then
    return lce_campo.escribir(u,p);
   end if;
   select datos into previo from lce_campo.registros where entidad=t and id=p->>'id';
   if previo is not null and rol='supervisor_frente' and
     lce_campo.visible(u,previo->>'expedienteId',t,previo) is not true then return '{"error":"permiso"}'; end if;
   if t='expedientes' then
    if (p->>'id') in ('exp-001','exp-002','exp-003') then return '{"error":"datos"}'; end if;
    if rol='jefe_obra' and (previo is null or
      (d-array['estado','detalleObra','entregables','actualizadoEn','actualizadoPor','syncEstado','versionLocal']) is distinct from
      (previo-array['estado','detalleObra','entregables','actualizadoEn','actualizadoPor','syncEstado','versionLocal'])
      or (previo->>'estado'<>d->>'estado' and not (previo->>'estado'='ASIGNADO' and d->>'estado'='EN_EJECUCION'))) then return '{"error":"permiso"}'; end if;
   elsif t in ('reportes','tareos') then
    if rol='cliente' and (previo is null or t<>'reportes' or previo->>'estado'<>'validado') then return '{"error":"permiso"}'; end if;
    if rol in ('jefe_obra','supervisor_frente') then
      e:=lce_campo.obra(d->>'expedienteId');
      if coalesce(e->>'estado','') not in ('ASIGNADO','EN_EJECUCION','PARALIZADO')
        or (previo is null and d->>'autorId' is distinct from c.id)
        or (previo is not null and (previo->>'autorId' is distinct from d->>'autorId' or previo->>'estado' not in ('devuelto','borrador')))
        or (t='reportes' and rol='supervisor_frente' and (d->>'autorId' is distinct from c.id or d->>'estado'='enviado'))
        or (t='tareos' and rol='supervisor_frente' and not exists(select 1 from lce_campo.registros g where g.entidad='cuadrillas' and g.obra=d->>'expedienteId' and g.id=d->>'cuadrillaId' and g.datos->>'frente'=u->>'frente'))
        then return '{"error":"permiso"}'; end if;
    end if;
    if rol='lider_proyecto' and d->>'estado' in ('devuelto','validado') and coalesce(previo->>'estado','')<>'enviado'
       and not exists(select 1 from lce_campo.operaciones where autor=c.id and operacion=p->>'operacion') then return '{"error":"permiso"}'; end if;
   end if;
   r:=lce_campo.escribir(u,p);
   if rol='cliente' and r->>'error'='conflicto' then
     r:=jsonb_set(r,'{datos}',(r->'datos')||'{"personal":[],"recursos":{"materiales":[],"equipos":[]}}'::jsonb);
   end if;
   perform lce_privado.registrar_operacion(true,u,p,r);
   return r;
 elsif a='leer' then
   select coalesce(jsonb_agg((case when rol='administrador' or cc.id=c.id then cc.perfil else
      (cc.perfil - 'obrasCompartidasIds')||jsonb_build_object('usuario','perfil-'||left(cc.id,8)) end)
        ||jsonb_build_object('versionCuenta',cc.version) order by cc.id),'[]') into lista from lce_campo.cuentas cc
    where rol='administrador' or cc.id=c.id or (rol<>'cliente' and cc.perfil->>'activo'='true' and cc.perfil->>'rol' not in ('administrador','cliente'));
   select coalesce(jsonb_agg(z order by z.revision),'[]') into cambios from (
    select g.entidad,g.id,case when rol in ('cliente','supervisor_frente','jefe_obra') and g.entidad='lineasBase' then
        (g.datos-array['costoDirecto','gastosGeneralesPct','utilidadPct'])||jsonb_build_object('partidas',
         (select jsonb_agg(v-array['precioUnit','precioRef']) from jsonb_array_elements(g.datos->'partidas') v))
       when rol in ('supervisor_frente','jefe_obra') and g.entidad='recursos' then g.datos-'precio'
       when rol in ('supervisor_frente','jefe_obra') and g.entidad='personal' then g.datos-'tarifaHH'
       when rol='cliente' and g.entidad='reportes' then g.datos||'{"personal":[],"recursos":{"materiales":[],"equipos":[]}}'::jsonb
       else g.datos end as datos, g.revision from lce_campo.registros g
     where g.revision>coalesce((p->>'desde')::bigint,0) and lce_campo.visible(u,g.obra,g.entidad,g.datos)
     and (rol<>'supervisor_frente' or g.entidad not in ('personal','tareos') or exists(
      select 1 from lce_campo.registros grupo where grupo.entidad='cuadrillas' and grupo.obra=g.obra and grupo.datos->>'frente'=u->>'frente'
        and grupo.id=coalesce(g.datos->>'cuadrilla',g.datos->>'cuadrillaId')))
     order by g.revision limit 40
   ) z;
   return jsonb_build_object('usuarios',lista,'cambios',cambios);
 elsif a in ('archivo','reservar','actividad','resolver') then return lce_privado.extra(true,u,p);
 end if;
 return '{"error":"accion"}';
exception when unique_violation then return '{"error":"duplicadoRegistro"}';
 when integrity_constraint_violation or data_exception then return '{"error":"estructura"}';
end $$;

create function public.lce_campo_api(p jsonb) returns jsonb language sql security invoker set search_path='' as $$
 select lce_campo.api(p)
$$;

create function lce_demo.ampliada(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; r jsonb;
begin
 if p->>'accion' in ('reservar','archivo','actividad','resolver','guardar') then
   select c.perfil into u from lce_demo.cuentas c join lce_demo.sesiones s on s.cuenta=c.id
   where s.huella=sha256(convert_to(p->>'token','UTF8')) and s.vence>now() and c.perfil->>'activo'='true';
   if not found then return '{"error":"sesion"}'; end if;
   if p->>'accion'<>'guardar' then return lce_privado.extra(false,u,p); end if;
 end if;
 r:=lce_demo.api(p);
 if p->>'accion'='guardar' then perform lce_privado.registrar_operacion(false,u,p,r); end if;
 return r;
exception when unique_violation then return '{"error":"duplicadoRegistro"}';
 when integrity_constraint_violation or data_exception then return '{"error":"estructura"}';
end $$;
create or replace function public.lce_demo_api(p jsonb) returns jsonb language sql security invoker set search_path='' as $$
 select lce_demo.ampliada(p)
$$;
revoke execute on all functions in schema lce_demo,lce_campo from public,anon,authenticated;
revoke execute on function public.lce_campo_api(jsonb),public.lce_demo_api(jsonb),
 lce_privado.activar_administrador(text,text),lce_privado.alta_campo(jsonb),
 lce_privado.perfil_sync(),lce_privado.volcar(),lce_privado.uid(text),lce_privado.persona(text),
 lce_privado.hora(date,text),lce_privado.proyectar(boolean,text,text,text,jsonb,text),
 lce_privado.archivo(boolean,jsonb,jsonb),lce_privado.extra(boolean,jsonb,jsonb),
 lce_privado.registrar_operacion(boolean,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant usage on schema lce_campo to authenticated;
grant usage on schema lce_demo to authenticated,anon;
grant execute on function public.lce_demo_api(jsonb),lce_demo.ampliada(jsonb) to anon;
grant execute on function public.lce_campo_api(jsonb),lce_campo.api(jsonb) to authenticated;
grant execute on function lce_demo.permitir_objeto(text,boolean) to authenticated,anon;
notify pgrst,'reload schema';






commit;
select
 (select count(*) from lce_demo.expedientes) as obras_demo,
 (select count(*) from lce_demo.reportes) as reportes_demo,
 (select count(*) from lce_demo.tareos) as tareos_demo,
 (select count(*) from public.expedientes) as obras_reales,
 (select count(*) from lce_campo.cuentas) as cuentas_reales,
 (select count(*) from investigacion.participantes) as participantes,
 count(*) as tablas_demo_rls,has_function_privilege('anon','public.lce_campo_api(jsonb)','execute') as demo_accede_a_campo
from pg_class where relnamespace='lce_demo'::regnamespace and relkind='r' and relrowsecurity;
