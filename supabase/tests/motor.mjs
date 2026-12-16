import {readFileSync} from 'node:fs';
import './semilla.cjs';
export async function instalar(db){
const sql=(s)=>db.exec(s);
const archivo=n=>readFileSync(n,'utf8');
await sql(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth; create schema extensions;
 create table auth.users(id uuid primary key, email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,anon;
 create schema storage; create table storage.buckets(id text primary key,public boolean);
 insert into storage.buckets values ('lce-evidencias',false);
 create table storage.objects(id uuid default gen_random_uuid() primary key,bucket_id text,name text,unique(bucket_id,name));
 alter table storage.objects enable row level security;
 grant usage on schema storage to anon,authenticated; grant all on storage.objects to anon,authenticated;
 create function storage.allow_only_operation(text) returns boolean language sql as $$select true$$;`);
for (const s of ['100_lce_obras','200_demo_compartida'])await sql(archivo('supabase/migrations/20261215000'+s+'.sql'));
await sql(archivo('node_modules/.lce-pruebas/instalacion.sql'));
await sql(archivo('supabase/migrations/20261215000400_descargas.sql'));
}
