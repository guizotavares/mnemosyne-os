-- Executar em um projeto de teste APÓS setup.sql. Dados fictícios e rollback.
begin;
insert into auth.users(id,email,email_confirmed_at,is_anonymous) values
 ('10000000-0000-4000-8000-000000000001','fundacao@example.invalid',now(),false),
 ('10000000-0000-4000-8000-000000000002',null,null,true),
 ('10000000-0000-4000-8000-000000000003',null,null,true);
insert into mesa_private.memberships(user_id,role) values('10000000-0000-4000-8000-000000000001','director');
insert into public.characters(id,name) values ('20000000-0000-4000-8000-000000000001','Primeiro'),('20000000-0000-4000-8000-000000000002','Segundo');
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
do $$
begin
  if exists(select from public.characters) then raise exception 'Sessão sem vínculo leu a mesa'; end if;
  if has_function_privilege(current_user,'public.invite_command(uuid,text,uuid,text)','execute')
    or has_schema_privilege(current_user,'mesa_private','usage')
    or has_table_privilege(current_user,'public.characters','update')
    then raise exception 'Privilégios excessivos'; end if;
end $$;
reset role;
do $$
declare
  director uuid:='10000000-0000-4000-8000-000000000001';
  player uuid:='10000000-0000-4000-8000-000000000002';
  other_player uuid:='10000000-0000-4000-8000-000000000003';
  person uuid:='20000000-0000-4000-8000-000000000001';
begin
  perform public.invite_command(director,'issue',person,repeat('a',64));
  update mesa_private.invites set expires_at=now()-interval '1 minute' where digest=repeat('a',64);
  if not (public.invite_command(player,'redeem',null,repeat('a',64)) ? 'error') then raise exception 'Convite expirado'; end if;
  perform public.invite_command(director,'issue',person,repeat('b',64));
  perform public.invite_command(director,'cancel',person,null);
  if not (public.invite_command(player,'peek',null,repeat('b',64)) ? 'error') then raise exception 'Convite cancelado'; end if;
  perform public.invite_command(director,'issue',person,repeat('c',64));
  if public.invite_command(player,'peek',null,repeat('c',64))->>'name' <> 'Primeiro' then raise exception 'Prévia inválida'; end if;
  if public.invite_command(player,'redeem',null,repeat('c',64)) <> '{"ok":true}'::jsonb then raise exception 'Falha no resgate'; end if;
  if not (public.invite_command(other_player,'redeem',null,repeat('c',64)) ? 'error') then raise exception 'Reutilização'; end if;
end $$;
set local role authenticated;
do $$
begin
  if (select count(*) from public.characters) <> 2 then raise exception 'Leitura da equipe'; end if;
  perform public.rename_character('20000000-0000-4000-8000-000000000001','Primeiro editado',1);
  begin
    perform public.rename_character('20000000-0000-4000-8000-000000000001','Conflito',1);
    raise exception 'Versão obsoleta aceita';
  exception when serialization_failure then null; end;
  begin
    perform public.rename_character('20000000-0000-4000-8000-000000000002','Outro',1);
    raise exception 'Escrita alheia aceita';
  exception when insufficient_privilege then null; end;
  begin
    perform public.create_character('Sem autorização');
    raise exception 'Criação indevida';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select public.invite_command('10000000-0000-4000-8000-000000000001','disconnect','20000000-0000-4000-8000-000000000001',null);
set local role authenticated;
do $$ begin
  if public.my_access() is not null or exists(select from public.characters) then raise exception 'Revogação falhou'; end if;
end $$;
rollback;
