// Pruebas aisladas. PGlite en memoria simula los roles y esquemas de Supabase.
// No recibe URL, contraseña ni token. No se conecta a ningún proyecto.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

// Admite NODE_PATH para instalar el motor de prueba fuera de la aplicación.
const { PGlite } = createRequire(import.meta.url)('@electric-sql/pglite')

const id = n => '10000000-0000-4000-8000-' + String(n).padStart(12,'0')
const q = n => "'" + id(n) + "'"
const lista = (...ns) => ns.map(q).join(',')
const migracion = readFileSync(new URL('../migrations/20261215000100_lce_obras.sql', import.meta.url), 'utf8')

async function pruebas() {
  const db = await PGlite.create()
  let total = 0
  const exec = sql => db.exec(sql)
  async function valor(sql, esperado) {
    const {rows} = await db.query(sql)
    assert.equal(Object.values(rows[0])[0], esperado,sql)
    total++
  }
  async function prohibido(sql, code = '42501') {
    await assert.rejects(exec(sql), {code},sql)
    total++
  }
  const rol = n => exec("reset role; set role authenticated; set request.jwt.claim.sub='" + id(n) + "'")
  const admin = () => exec("reset role; set request.jwt.claim.sub=''")
  try {
    await exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid stable language sql as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to authenticated,anon;
      alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
      create schema storage;
      create table storage.buckets (id text primary key, public boolean);
      insert into storage.buckets values ('lce-evidencias', false);
      create table storage.objects (id uuid primary key default gen_random_uuid(),bucket_id text not null, name text not null, unique(bucket_id,name));
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated,anon;
      grant all on storage.objects to authenticated,anon;`)
    await exec(migracion)
    const control = readFileSync(new URL('../verificar.sql', import.meta.url), 'utf8')
    const inventario = await db.query(control)
    assert.deepEqual(inventario.rows[0], {
      operativas: 42, estudio: 4, con_rls: 46, acceso_anon: 0, estudio_expuesto: 0, politicas: 61,
      claves_foraneas: 115, indicadores: 11, obras: 0, perfiles: 0, participantes: 0,
      politicas_archivos: 2, deposito_privado: 1
    })
    total++
    await prohibido(migracion,'42P06')
    await exec('rollback')
    await valor("select count(*)::int from pg_tables where schemaname in ('public','investigacion') and rowsecurity",46)
    await valor('select count(*)::int from investigacion.indicadores',11)
    await valor('select count(*)::int from public.expedientes',0)
    await valor("select count(*)::int from pg_tables where schemaname in ('public','investigacion') and has_table_privilege('anon',format('%I.%I',schemaname,tablename),'SELECT,INSERT,UPDATE,DELETE')",0)
    const roles = ['lider_proyecto','jefe_obra','supervisor_frente','gerencia','cliente','administrador','lider_proyecto']
    for (const [i, r] of roles.entries()) {
      await exec(`insert into auth.users values(${q(i+1)});
        insert into public.perfiles(id,nombre,rol) values(${q(i+1)},'Prueba ${i+1}','${r}')`)
    }
    const obra = (n,l) => `insert into public.expedientes
      (id,codigo,nombre,lider_id,cliente,proceso,orden_compra,adjudicada_el,inicio_previsto,plazo_dias,ubicacion)
      values (${q(n)},'E-${n}','Obra de control',${q(l)},'Entidad','L','OC',current_date,current_date,25,'Sitio')`
    await exec('set role anon')
    await prohibido('select * from public.expedientes')
    await prohibido('select * from public.avance_cliente(' + q(10) + ')')
    await rol(1)
    await valor(obra(10,1)+' returning version_fila::int',1)
    await valor(`update public.expedientes set nombre='Cambio' where id=${q(10)} returning version_fila::int`,2)
    await prohibido(obra(20,7))
    await prohibido("update public.perfiles set rol='administrador'")
    await prohibido("update public.expedientes set estado='EN_EJECUCION'")
    await prohibido('select * from investigacion.participantes')
    await exec(`insert into public.frentes(id,expediente_id,codigo,nombre)
      values (${lista(11,10)},'civil','Civil'),(${lista(12,10)},'em','Montaje');
      insert into public.lineas_base(id,expediente_id,version,vigente,costo_directo,gastos_generales_pct,utilidad_pct)
      values(${lista(13,10)},1,true,100,15,10);
      insert into public.grupos_partida(id,expediente_id,linea_base_id,frente_id,codigo,nombre,peso)
      values(${lista(14,10,13,11)},'1','Civil',1);
      insert into public.partidas(id,expediente_id,linea_base_id,grupo_id,codigo,descripcion,unidad,metrado,peso)
      values(${lista(15,10,13,14)},'1','Bases','m',2,1);
      insert into public.presupuesto_partidas(expediente_id,linea_base_id,codigo_origen,descripcion,unidad,metrado,precio_unitario,partida_id)
      values(${lista(10,13)},'P1','Bases','m',2,50,${q(15)})`)
    await valor('select importe::int from public.presupuesto_partidas',100)
    await prohibido(`insert into public.lineas_base(expediente_id,version,vigente,costo_directo,gastos_generales_pct,utilidad_pct)
      values(${q(10)},2,true,100,15,10)`,'23505')
    await rol(7)
    await valor('select count(*)::int from public.expedientes',0)
    await exec(obra(20,7))
    await admin()
    await exec(`update public.expedientes set estado='EN_EJECUCION';
      insert into public.frentes(id,expediente_id,codigo,nombre) values(${lista(21,20)},'civil','Civil');
      insert into public.asignaciones(expediente_id,usuario_id,rol,frente_id,desde,asignado_por,motivo) values
        (${lista(10,2)},'jefe_obra',null,current_date-1,${q(1)},'Control'),
        (${lista(10,3)},'supervisor_frente',${q(11)},current_date-1,${q(1)},'Control'),
        (${lista(10,5)},'cliente',null,current_date-1,${q(1)},'Control');
      insert into public.cuadrillas(id,expediente_id,frente_id,nombre,supervisor_id)
        values(${lista(16,10,11)},'C1',${q(3)});
      insert into public.trabajadores(id,expediente_id,cuadrilla_id,codigo,nombre,categoria)
        values(${lista(17,10,16)},'T1','Operario','Oficial')`)
    const reporte = (n,frente,autor) => `insert into public.reportes(id,expediente_id,frente_id,linea_base_id,autor_id,fecha,numero)
      values(${lista(n,10,frente,13,autor)},current_date,1)`
    await prohibido(reporte(22,21,3),'23503')
    await rol(3)
    await valor('select count(*)::int from public.expedientes',1)
    await valor('select count(*)::int from public.frentes',1)
    await valor('select count(*)::int from public.presupuesto_partidas',0)
    await valor('select count(*)::int from public.partidas',1)
    await prohibido(reporte(30,12,3))
    await prohibido(reporte(30,11,2))
    await exec(reporte(30,11,3))
    await prohibido("update public.reportes set estado='validado'")
    await exec(`insert into public.reporte_avances(expediente_id,reporte_id,linea_base_id,partida_id,metrado_dia)
      values(${lista(10,30,13,15)},0.25)`)
    const ruta = id(10)+'/'+id(30)+'/prueba.jpg'
    await exec(`insert into public.evidencias(expediente_id,reporte_id,partida_id,autor_id,tomada_en,ruta_archivo)
      values(${lista(10,30,15,3)},now(),'${ruta}');
      insert into storage.objects(bucket_id,name) values('lce-evidencias','${ruta}')`)
    await prohibido(`insert into storage.objects(bucket_id,name) values('lce-evidencias','${ruta}.otro')`)
    await exec(`insert into public.tareos(id,expediente_id,frente_id,cuadrilla_id,fecha,turno,autor_id)
      values(${lista(31,10,11,16)},current_date,'dia',${q(3)})`)
    const detalle = horas => `insert into public.tareo_detalles(expediente_id,tareo_id,trabajador_id,frente_id,partida_id,categoria,estado,horas_normales)
      values(${lista(10,31,17,11,15)},'Oficial','presente',${horas})`
    await prohibido(detalle(25),'23514')
    await exec(detalle(8))
    await rol(2)
    await exec(reporte(32,12,2))
    await prohibido(obra(40,1))
    await valor('select count(*)::int from public.reportes',2)
    await valor('select count(*)::int from storage.objects',1)
    await valor('select count(*)::int from public.lineas_base',0)
    await prohibido(`insert into public.reporte_avances(expediente_id,reporte_id,linea_base_id,partida_id,metrado_dia)
      values(${lista(10,32,13,15)},1)`,'23514')
    await rol(5)
    await valor('select count(*)::int from public.reportes',0)
    await valor('select count(*)::int from public.tareos',0)
    await valor('select count(*)::int from storage.objects',0)
    await valor('select count(*)::int from public.avance_cliente('+q(10)+')',0)
    await admin()
    await exec(`update public.reportes set estado='validado', enviado_en=now(), validado_en=now(), validado_por=${q(1)}, avance_dia=0.05, avance_acumulado=0.05 where id=${q(30)}`)
    await rol(3)
    await prohibido(`insert into public.reporte_paralizaciones
      (expediente_id,reporte_id,inicio,fin,motivo) values(${lista(10,30)},now(),now()+interval '1 hour','Lluvia')`)
    await rol(5)
    await valor('select count(*)::int from public.avance_cliente('+q(10)+')',1)
    await valor('select count(*)::int from public.presupuesto_partidas',0)
    await rol(3)
    await valor('select count(*)::int from public.reportes',1)
    await valor("with x as (update public.reportes set clima='lluvia' returning id) select count(*)::int from x",0)
    await rol(4)
    await valor('select count(*)::int from public.expedientes',2)
    await valor('select count(*)::int from public.presupuesto_partidas',1)
    await prohibido(obra(40,1))
    await rol(6)
    await valor('select count(*)::int from public.expedientes',0)
    await valor('select count(*)::int from public.perfiles',7)
    await prohibido(obra(40,1))
    await valor("select count(*)::int from public.bitacora where entidad='reportes' and accion='UPDATE'",1)
    await prohibido('select * from investigacion.cuestionarios')
    await admin()
    await exec(`update public.perfiles set activo=false where id=${q(3)}`)
    await rol(3)
    await valor('select count(*)::int from public.reportes',0)
    await valor('select count(*)::int from storage.objects',0)
    await admin()
    await exec(`insert into investigacion.participantes(id,cohorte,consentimiento_en)
      values(${q(50)},'estudio',now()-interval '1 hour')`)
    const encuesta = (fase,escala,n,v='3.1') => `insert into investigacion.cuestionarios
      (participante_id,fase,instrumento,version_instrumento,respuestas)
      values(${q(50)},'${fase}','${escala}','${v}',array_fill(4::smallint,array[${n}]))`
    await prohibido(encuesta('pre','SUS',10),'23514')
    await prohibido(encuesta('post','V1',5),'23514')
    await exec(encuesta('pre','V2',15))
    await prohibido(encuesta('post','V2',15,'2.5'),'23514')
    await exec(encuesta('post','V2',15))
    await exec(encuesta('post','V1',12))
    await exec(encuesta('post','SUS',10))
    await valor('select count(*)::int from investigacion.cuestionarios',4)
    await exec('update investigacion.participantes set retiro_en=now()')
    await prohibido("update investigacion.cuestionarios set aplicado_en=now()",'23514')
    await valor(`insert into investigacion.mediciones(cohorte,fase,codigo,referencia,fecha,fuente,numerador,denominador)
      values('estudio','pre','V2.2.1','A',current_date,'documental',7,8) returning valor::float`,87.5)
    await prohibido(`insert into investigacion.mediciones(cohorte,fase,codigo,referencia,fecha,fuente,numerador,denominador)
      values('estudio','pre','V2.2.1','B',current_date,'documental',1,0)`,'23514')
    await valor(`insert into investigacion.mediciones(cohorte,fase,codigo,referencia,fecha,fuente,avance_reportado,avance_validado)
      values('estudio','post','V2.1.3','C',current_date,'sistema',30,26.5) returning valor::float`,3.5)
    await valor(`insert into investigacion.mediciones(cohorte,fase,codigo,referencia,fecha,fuente,motivo_faltante)
      values('estudio','post','V2.1.2','D',current_date,'sistema','No se registró la hora') returning valor`,null)
    console.log(total+' comprobaciones superadas. Base temporal en memoria.')
  } finally {
    await db.close()
  }
}
pruebas().catch(err=>{console.error(err.message,err.code,err.detail,err.where,err.query?.slice(0,450),err.stack?.slice(-390));process.exitCode=1})
