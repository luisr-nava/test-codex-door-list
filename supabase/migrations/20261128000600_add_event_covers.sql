begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-covers', 'event-covers', false, 5000000, array['image/jpeg', 'image/png', 'image/webp']);

-- Keep the token record after deletion so a delayed upload can still be found.
create table public.event_cover_objects (
  token text primary key check (token ~ '^[0-9a-f]{64}$'),
  event_id uuid not null,
  status text not null check (status in ('candidate', 'active', 'retired')),
  expires_at timestamptz not null,
  next_cleanup_at timestamptz
);

create index event_cover_objects_pending_idx on public.event_cover_objects (event_id)
where status = 'candidate';

create table public.event_covers (
  event_id uuid primary key references public.events (id) on delete cascade,
  revision text not null,
  cover_token text unique references public.event_cover_objects (token),
  content_type text,
  byte_size integer,
  alt_text text,
  check (
    (cover_token is null and content_type is null and byte_size is null and alt_text is null)
    or (cover_token is not null and content_type is not null
      and content_type in ('image/jpeg', 'image/png', 'image/webp')
      and byte_size is not null and byte_size between 1 and 5000000)
  )
);

alter table public.event_cover_objects enable row level security;
alter table public.event_covers enable row level security;
revoke all on public.event_cover_objects, public.event_covers from public, anon, authenticated, service_role;

create function public.event_cover_state_json(p_revision text, p_token text, p_alt_text text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'revision', coalesce(p_revision, '0'),
    'cover', case when p_token is not null then jsonb_build_object('altText', p_alt_text) end
  );
$$;

create function public.get_event_cover_state(p_event_id uuid, p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.event_cover_state_json(cover.revision, cover.cover_token, cover.alt_text)
  from public.events as event
  left join public.event_covers as cover on cover.event_id = event.id
  where event.id = p_event_id and event.owner_id = p_user_id;
$$;

create function public.register_event_cover_candidate(
  p_event_id uuid, p_user_id uuid, p_revision text, p_token text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_revision text;
begin
  perform 1 from public.events where id = p_event_id and owner_id = p_user_id for update;
  if not found then return 404; end if;

  select revision into current_revision from public.event_covers where event_id = p_event_id;
  if coalesce(current_revision, '0') is distinct from p_revision then return 412; end if;

  insert into public.event_cover_objects (token, event_id, status, expires_at)
  values (p_token, p_event_id, 'candidate', clock_timestamp() + interval '2 minutes');
  return 200;
end;
$$;

create function public.mutate_event_cover(
  p_event_id uuid,
  p_user_id uuid,
  p_revision text,
  p_operation text,
  p_alt_text text default null,
  p_token text default null,
  p_content_type text default null,
  p_byte_size integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cover public.event_covers%rowtype;
  new_revision text;
begin
  perform 1 from public.events where id = p_event_id and owner_id = p_user_id for update;
  if not found then return jsonb_build_object('status', 404); end if;

  select * into cover from public.event_covers where event_id = p_event_id;
  -- An acknowledged replay must not retire a candidate that already became current.
  if p_operation = 'activate' and cover.cover_token = p_token then
    return jsonb_build_object('status', 200, 'state',
      public.event_cover_state_json(cover.revision, cover.cover_token, cover.alt_text));
  end if;

  if coalesce(cover.revision, '0') is distinct from p_revision then
    return jsonb_build_object('status', 412);
  end if;

  new_revision := gen_random_uuid()::text;
  if p_operation = 'activate' then
    update public.event_cover_objects
    set status = 'active'
    where token = p_token and event_id = p_event_id and status = 'candidate'
      and expires_at > clock_timestamp();
    if not found then return jsonb_build_object('status', 503); end if;
  elsif p_operation = 'edit' then
    if cover.cover_token is null then return jsonb_build_object('status', 409); end if;
    p_token := cover.cover_token;
    p_content_type := cover.content_type;
    p_byte_size := cover.byte_size;
    if cover.alt_text is not distinct from p_alt_text then new_revision := cover.revision; end if;
  elsif p_operation = 'remove' then
    if cover.cover_token is null then
      return jsonb_build_object('status', 200, 'state',
        public.event_cover_state_json(cover.revision, null, null));
    end if;
    p_token := null;
    p_content_type := null;
    p_byte_size := null;
    p_alt_text := null;
  else
    raise exception 'Invalid cover operation';
  end if;

  insert into public.event_covers (event_id, revision, cover_token, content_type, byte_size, alt_text)
  values (p_event_id, new_revision, p_token, p_content_type, p_byte_size, p_alt_text)
  on conflict (event_id) do update set
    revision = excluded.revision, cover_token = excluded.cover_token,
    content_type = excluded.content_type, byte_size = excluded.byte_size, alt_text = excluded.alt_text;

  if cover.cover_token is distinct from p_token then
    update public.event_cover_objects
    set status = 'retired', next_cleanup_at = clock_timestamp()
    where token = cover.cover_token;
  end if;
  return jsonb_build_object('status', 200, 'state',
    public.event_cover_state_json(new_revision, p_token, p_alt_text));
end;
$$;

create function public.retire_deleted_event_cover()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.event_cover_objects
  set status = 'retired', next_cleanup_at = clock_timestamp()
  where event_id = old.id and status = 'candidate';

  update public.event_cover_objects
  set status = 'retired', next_cleanup_at = clock_timestamp()
  where token = (select cover_token from public.event_covers where event_id = old.id);

  return old;
end;
$$;

create trigger retire_deleted_event_cover
before delete on public.events
for each row execute function public.retire_deleted_event_cover();

create function public.claim_event_cover_cleanup(p_limit integer default 20)
returns table (token text, "leaseUntil" timestamptz)
language sql
volatile
security definer
set search_path = ''
as $$
  with candidates as materialized (
    select object.token
    from public.event_cover_objects as object
    where (
      (object.status = 'candidate' and object.expires_at <= statement_timestamp())
      or (object.status = 'retired' and (
        object.next_cleanup_at <= statement_timestamp()
        or (object.next_cleanup_at is null and exists (
          select 1 from storage.objects as stored
          where stored.bucket_id = 'event-covers' and stored.name = object.token
        ))
      ))
    )
    and not exists (select 1 from public.event_covers as cover where cover.cover_token = object.token)
    order by coalesce(object.next_cleanup_at, object.expires_at), object.token
    limit least(greatest(p_limit, 1), 100)
    for update of object skip locked
  )
  update public.event_cover_objects as object
  set status = 'retired', next_cleanup_at = statement_timestamp() + interval '1 minute'
  from candidates
  where object.token = candidates.token
  returning object.token, object.next_cleanup_at;
$$;

create function public.complete_event_cover_cleanup(p_tokens text[], p_leases timestamptz[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.event_cover_objects as object
  set next_cleanup_at = null
  from unnest(p_tokens, p_leases) as claim(token, lease_until)
  where object.token = claim.token and object.status = 'retired'
    and object.next_cleanup_at = claim.lease_until;
$$;

create function public.discard_event_cover_candidate(p_event_id uuid, p_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.event_cover_objects
  set status = 'retired', next_cleanup_at = clock_timestamp()
  where event_id = p_event_id and token = p_token and status = 'candidate';
$$;

revoke all on function
  public.event_cover_state_json(text, text, text),
  public.get_event_cover_state(uuid, uuid),
  public.register_event_cover_candidate(uuid, uuid, text, text),
  public.mutate_event_cover(uuid, uuid, text, text, text, text, text, integer),
  public.retire_deleted_event_cover(),
  public.claim_event_cover_cleanup(integer),
  public.complete_event_cover_cleanup(text[], timestamptz[]),
  public.discard_event_cover_candidate(uuid, text)
from public, anon, authenticated;

grant execute on function
  public.get_event_cover_state(uuid, uuid),
  public.register_event_cover_candidate(uuid, uuid, text, text),
  public.mutate_event_cover(uuid, uuid, text, text, text, text, text, integer),
  public.claim_event_cover_cleanup(integer),
  public.complete_event_cover_cleanup(text[], timestamptz[]),
  public.discard_event_cover_candidate(uuid, text)
to service_role;

create function public.public_event_cover_json(p_token text, p_alt_text text, p_title text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p_token is not null then
    jsonb_build_object('token', p_token, 'altText', coalesce(p_alt_text, p_title))
  end;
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
        'cover', public.public_event_cover_json(cover.cover_token, cover.alt_text, event.title),
        'availableTicketTypes', availability.available_ticket_types,
        'remainingCapacity', availability.remaining_capacity
      )
      order by event.starts_at
    ),
    '[]'::jsonb
  )
  from public.events as event
  left join public.event_covers as cover on cover.event_id = event.id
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
      'venue', event.venue,
      'cover', public.public_event_cover_json(cover.cover_token, cover.alt_text, event.title)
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
  left join public.event_covers as cover on cover.event_id = event.id
  where event.id = p_event_id
    and public.registration_is_open(event.status, event.registration_closes_at, statement_timestamp());

  return result;
end;
$$;

-- Both public views use registration_is_open, including when capacity is exhausted.
create function public.get_public_event_cover(p_token text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select cover.content_type
  from public.event_covers as cover
  join public.events as event on event.id = cover.event_id
  where cover.cover_token = p_token
    and public.registration_is_open(event.status, event.registration_closes_at, statement_timestamp());
$$;

revoke all on function public.public_event_cover_json(text, text, text),
  public.get_public_event_cover(text) from public, anon, authenticated;
grant execute on function public.get_public_event_cover(text) to service_role;

commit;
