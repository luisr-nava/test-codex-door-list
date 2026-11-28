begin;

create function public.require_capacity_to_publish_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'published' or (tg_op = 'UPDATE' and old.status = 'published') then
    return new;
  end if;

  -- Serialize with changes to existing types. Reservation writes lock the event first.
  perform 1 from public.ticket_types
  where event_id = new.id
  order by id
  for share;

  if (select count(*) from public.registrations where event_id = new.id) >= new.max_capacity
    or not exists (
      select 1 from public.ticket_types as ticket_type
      where ticket_type.event_id = new.id
        and ticket_type.max_capacity > (
          select count(*) from public.registrations as registration
          where registration.ticket_type_id = ticket_type.id
        )
    ) then
    raise exception 'EVENT_PUBLICATION_REQUIRES_CAPACITY' using errcode = 'PT409';
  end if;

  return new;
end;
$$;

create trigger require_capacity_to_publish_event
before insert or update of status on public.events
for each row execute function public.require_capacity_to_publish_event();

revoke all on function public.require_capacity_to_publish_event() from public;

commit;
