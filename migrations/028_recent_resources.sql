-- Retain a single prior number under the existing sheet_fields RLS policy.
-- Never retain free text, portraits or the full contents of a card.
alter table public.sheet_fields
  add column if not exists previous_amount integer,
  add column if not exists amount_changed_at timestamptz;

create or replace function mesa_private.track_resource()
returns trigger language plpgsql set search_path='' as $$
declare prior int; current_amount int;
begin
  new.previous_amount := null;
  new.amount_changed_at := null;
  if new.field = 'shield' then
    prior := coalesce((old.value->>'loss')::int,0);
    current_amount := coalesce((new.value->>'loss')::int,0);
  elsif new.field in ('breath','adrenaline','instability','hero','evolution','ego','bullets','speed','vehicleSpeed') then
    if jsonb_typeof(new.value) is distinct from 'number' then return new; end if;
    current_amount := new.value::text::int;
    if jsonb_typeof(old.value)='number' then
      prior := old.value::text::int;
    elsif new.field='vehicleSpeed' then
      select value::text::int into prior from public.sheet_fields
        where character_id=new.character_id and field='speed';
      prior := coalesce(prior,0);
    else
      prior := case when new.field in ('adrenaline','hero','ego','bullets') then 1 else 0 end;
    end if;
  else
    return new;
  end if;
  if prior is distinct from current_amount then
    new.previous_amount := prior;
    new.amount_changed_at := clock_timestamp();
  elsif tg_op='UPDATE' then
    new.previous_amount := old.previous_amount;
    new.amount_changed_at := old.amount_changed_at;
  end if;
  return new;
end $$;
revoke all on function mesa_private.track_resource() from public,anon,authenticated;
drop trigger if exists record_resource_change on public.sheet_fields;
create trigger record_resource_change before insert or update of value
  on public.sheet_fields for each row execute function mesa_private.track_resource();
