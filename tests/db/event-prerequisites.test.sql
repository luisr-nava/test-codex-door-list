begin;

do $$
declare
  owner_id uuid := gen_random_uuid();
  first_event uuid;
  second_event uuid;
  ticket_type uuid;
  first_ticket text;
  second_ticket text;
  outcome jsonb;
  local_close timestamp := timestamp '2030-01-12 21:00';
  check_in_open timestamptz := timestamptz '2030-01-13 01:00Z';
  check_in_close timestamptz := timestamptz '2030-01-13 02:00Z';
  buenos_aires_cutoff timestamptz := local_close at time zone 'America/Argentina/Buenos_Aires';
  new_york_cutoff timestamptz := local_close at time zone 'America/New_York';
begin
  perform pg_temp.assert_true(buenos_aires_cutoff = timestamptz '2030-01-13 00:00Z', 'Buenos Aires local cutoff');
  perform pg_temp.assert_true(new_york_cutoff = timestamptz '2030-01-13 02:00Z', 'New York local cutoff');
  perform pg_temp.assert_true(public.registration_is_open('published', buenos_aires_cutoff,
    buenos_aires_cutoff - interval '1 microsecond'), 'public one instant before close');
  perform pg_temp.assert_true(not public.registration_is_open('published', buenos_aires_cutoff, buenos_aires_cutoff), 'closed at cutoff');
  perform pg_temp.assert_true(public.registration_is_open('published', new_york_cutoff, buenos_aires_cutoff), 'the other event remains open');
  perform pg_temp.assert_true(not public.registration_is_open('published', new_york_cutoff, new_york_cutoff), 'other cutoff is also exclusive');
  perform pg_temp.assert_true(not public.check_in_is_open(check_in_open, check_in_close, check_in_open - interval '1 microsecond'), 'before opening');
  perform pg_temp.assert_true(public.check_in_is_open(check_in_open, check_in_close, check_in_open), 'opening is inclusive');
  perform pg_temp.assert_true(not public.check_in_is_open(check_in_open, check_in_close, check_in_close), 'closing is exclusive');

  insert into auth.users (id, email) values (owner_id, owner_id || '@example.test');
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  set local role authenticated;

  insert into public.events (owner_id, title, description, starts_at, venue, max_capacity, time_zone,
    registration_closes_at, check_in_opens_at, check_in_closes_at)
  values (owner_id, 'Calendar A', 'Fixture', now() - interval '2 days', 'Fixture', 1,
    'America/Argentina/Buenos_Aires', now() + interval '1 hour', now() - interval '1 hour', now() + interval '1 hour')
  returning id into first_event;

  begin
    update public.events set status = 'published' where id = first_event;
    raise exception 'Expected publication without ticket types to fail';
  exception when sqlstate 'PT409' then
    perform pg_temp.assert_true(SQLERRM = 'EVENT_PUBLICATION_REQUIRES_CAPACITY', 'zero types rejected');
  end;
  perform pg_temp.assert_true((select status = 'draft' from public.events where id = first_event), 'failed publication preserves draft');

  insert into public.ticket_types (event_id, name, max_capacity)
  values (first_event, 'General', 1) returning id into ticket_type;

  begin
    update public.events set status = 'published', check_in_opens_at = null, check_in_closes_at = null where id = first_event;
    raise exception 'Expected publication without calendar to fail';
  exception when sqlstate 'PT409' then
    perform pg_temp.assert_true(SQLERRM = 'EVENT_CALENDAR_REQUIRED', 'publication requires a door window');
  end;
  update public.events set status = 'published' where id = first_event;
  perform pg_temp.assert_true(public.get_public_event_registration(first_event)->'event'->>'timeZone'
    = 'America/Argentina/Buenos_Aires', 'public registration carries the event zone');
  perform pg_temp.assert_true(exists (select 1 from jsonb_array_elements(public.get_public_events()) as listing(event)
    where event->>'id' = first_event::text), 'public listing uses the explicit cutoff even after the start date');

  update public.events set starts_at = starts_at - interval '1 day', time_zone = 'America/New_York'
  where id = first_event;
  perform pg_temp.assert_true((select registration_closes_at = now() + interval '1 hour' from public.events where id = first_event),
    'changing the start and zone preserves explicit cutoff');

  outcome := public.create_public_registration(first_event, ticket_type, 'First attendee', 'first@example.test');
  perform pg_temp.assert_true(outcome->>'code' = 'SUCCESS', 'first and only place is reserved');
  first_ticket := outcome->>'ticketCode';
  perform pg_temp.assert_true(public.get_public_ticket(first_ticket)->'event'->>'timeZone' = 'America/New_York', 'ticket carries the event zone');
  perform pg_temp.assert_true(public.create_public_registration(first_event, ticket_type, 'Second attendee', 'second@example.test')->>'code'
    = 'TICKET_UNAVAILABLE', 'second reservation rejected');
  perform pg_temp.assert_true(exists (select 1 from jsonb_array_elements(public.get_public_events()) as listing(event)
    where event->>'id' = first_event::text and event->>'remainingCapacity' = '0'), 'sold-out event stays visible');

  update public.events set check_in_opens_at = now() + interval '10 minutes' where id = first_event;
  perform pg_temp.assert_true(public.check_in_ticket(first_event, first_ticket)->>'code' = 'CHECK_IN_CLOSED', 'scan before opening rejected');
  update public.events set check_in_opens_at = now() - interval '2 hours', check_in_closes_at = now() - interval '1 hour' where id = first_event;
  perform pg_temp.assert_true(public.check_in_ticket(first_event, first_ticket)->>'code' = 'CHECK_IN_CLOSED', 'scan after closing rejected');
  update public.events set check_in_closes_at = now() + interval '1 hour' where id = first_event;
  perform pg_temp.assert_true(public.check_in_ticket(first_event, first_ticket)->>'code' = 'VALID', 'open window records admission');
  perform pg_temp.assert_true(public.check_in_ticket(first_event, first_ticket)->>'code' = 'USED', 'used ticket remains idempotent');

  reset role;
  second_event := pg_temp.create_event_fixture(owner_id, 'Calendar B');
  second_ticket := pg_temp.issue_fixture_ticket(second_event, 'General', 'third@example.test');
  set local role authenticated;

  update public.events set registration_closes_at = now() where id = first_event;
  perform pg_temp.assert_true(public.get_public_event_registration(first_event) is null, 'detail excludes a closed event');
  perform pg_temp.assert_true(not exists (select 1 from jsonb_array_elements(public.get_public_events()) as listing(event)
    where event->>'id' = first_event::text), 'listing excludes a closed event');
  perform pg_temp.assert_true(public.get_public_event_registration(second_event) is not null, 'another event stays open');
  perform pg_temp.assert_true(public.create_public_registration(first_event, ticket_type, 'Next attendee', 'next@example.test')->>'code'
    = 'EVENT_UNAVAILABLE', 'reservations respect the explicit cutoff');

  update public.events set status = 'draft' where id = first_event;
  begin
    update public.events set status = 'published' where id = first_event;
    raise exception 'Expected republication at zero capacity to fail';
  exception when sqlstate 'PT409' then
    perform pg_temp.assert_true(SQLERRM = 'EVENT_PUBLICATION_REQUIRES_CAPACITY', 'republication checks global capacity');
  end;

  update public.events set status = 'draft', check_in_opens_at = null, check_in_closes_at = null where id = second_event;
  perform pg_temp.assert_true(public.check_in_ticket(second_event, second_ticket)->>'code' = 'CHECK_IN_NOT_CONFIGURED', 'missing window blocks scan');
end;
$$;

rollback;
