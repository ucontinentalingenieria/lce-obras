-- Entrega solo el archivo solicitado por nombre exacto y con una sesión vigente.
-- Las rutas de Storage jamás permiten enumerar el contenido del depósito de la demo.
begin;
create function lce_demo.descarga_autorizada(r text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare
 h jsonb:=nullif(current_setting('request.headers',true),'')::jsonb;
begin
 if r is null or h->>'x-lce-archivo' is distinct from r then return false; end if;
 if auth.uid() is not null then return lce_demo.permitir_objeto(r,false); end if;
 return exists (
   select 1 from lce_privado.adjuntos a
   join lce_demo.sesiones s on s.huella=sha256(convert_to(h->>'x-lce-sesion','UTF8')) and s.vence>now()
   join lce_demo.cuentas c on c.id=s.cuenta and c.perfil->>'activo'='true'
   left join lce_demo.registros g on g.entidad='reportes' and g.obra=a.obra and g.id=a.reporte
   where not a.campo and a.ruta=r and
    (a.autor=c.id or (g.datos is not null and lce_demo.visible(c.perfil,a.obra,'reportes',g.datos)))
 );
end $$;
revoke all on function lce_demo.descarga_autorizada(text) from public,anon,authenticated;
grant execute on function lce_demo.descarga_autorizada(text) to anon,authenticated;
alter policy lce_archivo_abrir on storage.objects
 using (bucket_id='lce-evidencias' and lce_demo.descarga_autorizada(name));
commit;
select policyname,cmd from pg_policies where schemaname='storage' and tablename='objects' and policyname='lce_archivo_abrir';
