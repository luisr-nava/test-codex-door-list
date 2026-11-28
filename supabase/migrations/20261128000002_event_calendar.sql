begin;

alter table public.events
  add column time_zone text,
  add column registration_closes_at timestamptz,
  add column check_in_opens_at timestamptz,
  add column check_in_closes_at timestamptz;

-- Materialize the previous public cutoff once. Door hours have no historical source.
update public.events
set time_zone = 'America/Argentina/Buenos_Aires',
    registration_closes_at = (((starts_at at time zone 'America/Argentina/Buenos_Aires')::date + 1)::timestamp
      at time zone 'America/Argentina/Buenos_Aires');

alter table public.events
  alter column time_zone set not null,
  add constraint events_registration_close_is_finite
    check (registration_closes_at is null or isfinite(registration_closes_at)),
  add constraint events_check_in_window_is_valid
    check (
      (check_in_opens_at is null and check_in_closes_at is null)
      or (check_in_opens_at is not null and check_in_closes_at is not null
        and isfinite(check_in_opens_at) and isfinite(check_in_closes_at)
        and check_in_opens_at < check_in_closes_at)
    );

create function public.validate_event_calendar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.time_zone)
    or (new.time_zone <> 'UTC' and new.time_zone !~ '^[A-Za-z][A-Za-z0-9_.+-]*(/[A-Za-z0-9_.+-]+)+$')
    or new.time_zone ~ '^(posix|right)/' then
    raise exception 'EVENT_TIME_ZONE_INVALID' using errcode = '22023';
  end if;

  if new.status = 'published' then
    if new.registration_closes_at is null
      or ((tg_op = 'INSERT' or old.status is distinct from 'published' or old.check_in_opens_at is not null)
        and (new.check_in_opens_at is null or new.check_in_closes_at is null)) then
      raise exception 'EVENT_CALENDAR_REQUIRED' using errcode = 'PT409';
    end if;
  end if;

  return new;
end;
$$;

create trigger validate_event_calendar
before insert or update of status, time_zone, registration_closes_at, check_in_opens_at, check_in_closes_at
on public.events for each row execute function public.validate_event_calendar();

revoke all on function public.validate_event_calendar() from public;

create function public.registration_is_open(
  p_event_status public.event_status,
  p_registration_closes_at timestamptz,
  p_at timestamptz
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_event_status = 'published'
    and coalesce(p_at < p_registration_closes_at, false);
$$;

create function public.check_in_is_open(p_opens_at timestamptz, p_closes_at timestamptz, p_at timestamptz)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_at >= p_opens_at and p_at < p_closes_at, false);
$$;

create or replace function public.get_public_events()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', event.id,
        'title', event.title,
        'description', event.description,
        'startsAt', event.starts_at,
        'timeZone', event.time_zone,
        'venue', event.venue,
        'availableTicketTypes', availability.available_ticket_types,
        'remainingCapacity', availability.remaining_capacity
      )
      order by event.starts_at
    ),
    '[]'::jsonb
  )
  from public.events as event
  cross join lateral (
    select
      count(*) filter (
        where ticket_type.max_capacity - (
          select count(*)
          from public.registrations as registration
          where registration.ticket_type_id = ticket_type.id
        ) > 0
      )::integer as available_ticket_types,
      coalesce(sum(greatest(
        ticket_type.max_capacity - (
          select count(*)
          from public.registrations as registration
          where registration.ticket_type_id = ticket_type.id
        ),
        0
      )), 0)::integer as remaining_capacity
    from public.ticket_types as ticket_type
    where ticket_type.event_id = event.id
  ) as availability
  where public.registration_is_open(event.status, event.registration_closes_at, statement_timestamp());
$$;

create or replace function public.get_public_event_registration(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  select jsonb_build_object(
    'event', jsonb_build_object(
      'id', event.id,
      'title', event.title,
      'description', event.description,
      'startsAt', event.starts_at,
      'timeZone', event.time_zone,
      'venue', event.venue
    ),
    'ticketTypes', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', ticket_type.id,
            'name', ticket_type.name,
            'remainingCapacity', greatest(
              ticket_type.max_capacity - (
                select count(*)
                from public.registrations as registration
                where registration.ticket_type_id = ticket_type.id
              ),
              0
            )
          )
          order by ticket_type.created_at
        )
        from public.ticket_types as ticket_type
        where ticket_type.event_id = event.id
      ),
      '[]'::jsonb
    )
  ) into result
  from public.events as event
  where event.id = p_event_id
    and public.registration_is_open(event.status, event.registration_closes_at, statement_timestamp());

  return result;
end;
$$;

create or replace function public.create_public_registration(
  p_event_id uuid,
  p_ticket_type_id uuid,
  p_name text,
  p_email text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  normalized_name text := btrim(coalesce(p_name, ''));
  normalized_email text := lower(btrim(coalesce(p_email, '')));
  event_status public.event_status;
  registration_closes_at timestamptz;
  event_capacity integer;
  ticket_capacity integer;
  registration_count integer;
  registration_id uuid;
  issued_ticket_code text;
begin
  if char_length(normalized_name) not between 1 and 160 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  end if;

  if char_length(normalized_email) not between 3 and 320
    or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  end if;

  select status, event.registration_closes_at, event.max_capacity
  into event_status, registration_closes_at, event_capacity
  from public.events as event
  where event.id = p_event_id
  for no key update;

  if not found or not public.registration_is_open(event_status, registration_closes_at, clock_timestamp()) then
    return jsonb_build_object('ok', false, 'code', 'EVENT_UNAVAILABLE');
  end if;

  if exists (
    select 1 from public.registrations
    where event_id = p_event_id and email = normalized_email
  ) then
    return jsonb_build_object('ok', false, 'code', 'DUPLICATE_EMAIL');
  end if;

  select max_capacity into ticket_capacity
  from public.ticket_types
  where id = p_ticket_type_id and event_id = p_event_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'TICKET_UNAVAILABLE');
  end if;

  select count(*) into registration_count
  from public.registrations
  where ticket_type_id = p_ticket_type_id;

  if registration_count >= ticket_capacity then
    return jsonb_build_object('ok', false, 'code', 'TICKET_UNAVAILABLE');
  end if;

  -- Recheck the clock after the ticket type lock as well.
  if not public.registration_is_open(event_status, registration_closes_at, clock_timestamp()) then
    return jsonb_build_object('ok', false, 'code', 'EVENT_UNAVAILABLE');
  end if;

  if (select count(*) from public.registrations where event_id = p_event_id) >= event_capacity then
    return jsonb_build_object('ok', false, 'code', 'TICKET_UNAVAILABLE');
  end if;

  insert into public.registrations (event_id, ticket_type_id, attendee_name, email)
  values (p_event_id, p_ticket_type_id, normalized_name, normalized_email)
  returning id into registration_id;

  loop
    issued_ticket_code := replace(gen_random_uuid()::text, '-', '')
      || replace(gen_random_uuid()::text, '-', '');
    begin
      insert into public.tickets (registration_id, code)
      values (registration_id, issued_ticket_code);
      exit;
    exception when unique_violation then null;
    end;
  end loop;

  return jsonb_build_object('ok', true, 'code', 'SUCCESS', 'ticketCode', issued_ticket_code);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'DUPLICATE_EMAIL');
end;
$$;

create or replace function public.get_public_ticket(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if p_code !~ '^[0-9a-f]{64}$' then return null; end if;

  select jsonb_build_object(
    'code', ticket.code,
    'status', ticket.status,
    'createdAt', ticket.created_at,
    'attendee', jsonb_build_object('name', registration.attendee_name, 'email', registration.email),
    'event', jsonb_build_object('title', event.title, 'startsAt', event.starts_at,
      'timeZone', event.time_zone, 'venue', event.venue),
    'ticketType', jsonb_build_object('name', ticket_type.name)
  ) into result
  from public.tickets as ticket
  join public.registrations as registration on registration.id = ticket.registration_id
  join public.events as event on event.id = registration.event_id
  join public.ticket_types as ticket_type on ticket_type.id = registration.ticket_type_id
  where ticket.code = p_code;

  return result;
end;
$$;

create or replace function public.check_in_ticket(p_event_id uuid, p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  matching_ticket record;
  opens_at timestamptz;
  closes_at timestamptz;
  checked_at timestamptz;
begin
  if (select auth.uid()) is null then
    return jsonb_build_object('code', 'UNAUTHORIZED');
  end if;

  select event.check_in_opens_at, event.check_in_closes_at
  into opens_at, closes_at
  from public.events as event
  where event.id = p_event_id and event.owner_id = (select auth.uid())
  for share;

  if not found then
    return jsonb_build_object('code', 'EVENT_NOT_FOUND');
  end if;

  if p_code !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;

  select ticket.id, ticket.status, registration.attendee_name,
    ticket_type.name as ticket_type_name
  into matching_ticket
  from public.tickets as ticket
  join public.registrations as registration on registration.id = ticket.registration_id
  join public.ticket_types as ticket_type on ticket_type.id = registration.ticket_type_id
  where ticket.code = p_code and registration.event_id = p_event_id
  for update of ticket;

  if not found or matching_ticket.status = 'revoke' then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;

  if matching_ticket.status = 'used' then
    return jsonb_build_object('code', 'USED',
      'attendeeName', matching_ticket.attendee_name,
      'ticketTypeName', matching_ticket.ticket_type_name);
  end if;

  if opens_at is null or closes_at is null then
    return jsonb_build_object('code', 'CHECK_IN_NOT_CONFIGURED');
  end if;

  checked_at := clock_timestamp();
  if not public.check_in_is_open(opens_at, closes_at, checked_at) then
    return jsonb_build_object('code', 'CHECK_IN_CLOSED');
  end if;

  update public.tickets
  set status = 'used', checked_in_at = checked_at
  where id = matching_ticket.id;

  return jsonb_build_object('code', 'VALID',
    'attendeeName', matching_ticket.attendee_name,
    'ticketTypeName', matching_ticket.ticket_type_name);
end;
$$;

drop function public.registration_is_open(public.event_status, timestamptz);

commit;
