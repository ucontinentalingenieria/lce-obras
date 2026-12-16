// El script se genera para la instalación del ejemplo con archivos públicos, sin credenciales.
const fs=require('node:fs');
const leer=t=>JSON.parse(fs.readFileSync('public/data/'+t+'.json','utf8'));
const filas=[];
const obras=leer('expedientes');
const grupos=leer('cuadrillas');
for(const t of ['expedientes','lineasBase','componentes','cuadrillas','personal','recursos','solicitudesCambio','tareo','reportes','valorizaciones','equiposParte','pedidos','ordenes','ncs','incidentes','actas']){
  for(const d of leer(t)){
    if(t==='personal'&&leer('tareo').some(z=>z.expedienteId==='exp-003'&&z.registros.some(r=>r.personalId===d.id))){
      filas.push([t,'exp-003',d.id,{...d,cuadrilla:'c-eme-3'},'u-lider2']);
    }
    const destino= t==='recursos' ? obras.map(o=>o.id) : [t==='expedientes'?d.id:t==='personal'?grupos.find(g=>g.id===d.cuadrilla)?.expedienteId:d.expedienteId];
    for(const obra of destino){
      if(!obra)throw Error(t+' '+d.id);
      filas.push([t==='tareo'?'tareos':t,obra,d.id,d,obras.find(o=>o.id===obra).liderId]);
    }
  }
}
let sql="begin;\n";
sql+="do $$ declare v jsonb; begin for v in select * from jsonb_array_elements($datos$[\n"+filas.map(f=>JSON.stringify(f)).join(",\n")+"\n]$datos$::jsonb) loop\n";
sql+="perform lce_privado.proyectar(false,v->>0,v->>1,v->>2,v->3,v->>4);\nend loop; end $$;\n";
sql+="insert into lce_demo.catalogo_inicial(id,datos) select r->>'id',r from jsonb_array_elements($datos$"+JSON.stringify(leer('recursos'))+"$datos$::jsonb) r;\n";
sql+=`do $$ declare v record; begin
 for v in select * from lce_demo.registros order by array_position(array['expedientes','lineasBase','componentes','cuadrillas','personal','recursos','solicitudesCambio','tareos','reportes','valorizaciones','equiposParte','pedidos','ordenes','ncs','incidentes','actas'],entidad),revision loop
   perform lce_privado.proyectar(false,v.entidad,v.obra,v.id,v.datos,v.autor);
 end loop;
 if exists(select 1 from public.expedientes) or exists(select 1 from public.perfiles)
    or (select count(*) from lce_demo.registros)<>(select count(*) from lce_privado.historial where campo=false)
    then raise exception 'Revertir carga. No se verificó el aislamiento o la copia de la demo.'; end if;
end $$;
commit;
`;
fs.mkdirSync('node_modules/.lce-pruebas',{recursive:true});
const esquema=fs.readFileSync('supabase/migrations/20261215000300_entornos.sql','utf8').replace(/\r/g,'');
if(!esquema.includes('\ncommit;\n'))throw Error('Falta transacción');
fs.writeFileSync('node_modules/.lce-pruebas/instalacion.sql',esquema.replace('\ncommit;\n',()=>sql.slice('begin;'.length)));
fs.writeFileSync('node_modules/.lce-pruebas/datos.sql',sql);
