-- Name the alert explicitly without copying node text into the audit record.
create or replace function mesa_private.log_network() returns trigger language plpgsql set search_path='' as $$
declare msg text; n uuid; src uuid;
begin
 select source into src from mesa_private.active_scene;
 if src is null then return new;end if;
 if tg_table_name='scene_states' then
  if new.field<>'trace' or old.value=new.value then return new;end if;
  msg:='Rastreio '||old.value::text||' → '||new.value::text;
 else
  n:=new.node_id;
  msg:=case when new.hacked is distinct from old.hacked or new.access_mode is distinct from old.access_mode then
    case when new.hacked then 'Hackeado' when new.access_mode='available' then 'Acessível' when new.access_mode='locked' then 'Bloqueado' else 'Acesso automático' end
   when new.status is distinct from old.status then 'Estado alterado'
   when new.marks->'alert' is distinct from old.marks->'alert' then
    case when new.marks->>'alert'='1' then 'Alerta do Black ICE ativado'
         when old.marks->>'alert'='1' then 'Alerta do Black ICE desativado' end
   when new.marks is distinct from old.marks then
    (select string_agg(case k when 'health' then 'Fôlego' else 'Marcador' end||' '||coalesce(old.marks->>k,'0')||' → '||v,', ')
     from jsonb_each_text(new.marks) f(k,v) where coalesce(old.marks->>k,'0') is distinct from v) end;
 end if;
 if msg is not null then insert into mesa_private.invasion(scene,module,node,change) values(src,new.module_id,n,msg);end if;
 return new;
end $$;
revoke all on function mesa_private.log_network() from public,anon,authenticated;
