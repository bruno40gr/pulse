BEGIN;

-- Events become records, and the app gets a way to schedule admin duties.
--
-- The admin tables were installed sealed: no table privileges for any client role, and the
-- gateway supports read/preview only. That is the right shape, so events copy it. What was
-- missing is a permitted entry point: write_operational_admin exists and validates 14 rules, but
-- EXECUTE had been revoked from service_role, so the application could not call it. This grants
-- exactly that, keeps anon/authenticated out, and adds the same shape for events.

CREATE TABLE IF NOT EXISTS public.operational_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision>=0),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  event_type_id text NOT NULL,
  event_type_name text NOT NULL,
  location_id text NOT NULL,
  room_id text NOT NULL,
  starts_on date NOT NULL,
  through_date date NOT NULL,
  starts_at time NOT NULL,
  duration_minutes int NOT NULL CHECK (duration_minutes BETWEEN 30 AND 960 AND duration_minutes%30=0),
  capacity int NOT NULL CHECK (capacity BETWEEN 1 AND 5000),
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled')),
  notes text NOT NULL DEFAULT '' CHECK (length(notes)<=2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  CHECK (through_date BETWEEN starts_on AND starts_on+364),
  CHECK (extract(second FROM starts_at)=0 AND extract(minute FROM starts_at)::int%30=0),
  CHECK (starts_at>='06:00'::time AND extract(epoch FROM starts_at)/60+duration_minutes<=1320)
);

CREATE TABLE IF NOT EXISTS public.operational_event_occurrences (
  tenant_id uuid NOT NULL,
  event_id uuid NOT NULL,
  date date NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled')),
  PRIMARY KEY (event_id,date),
  FOREIGN KEY (tenant_id,event_id) REFERENCES public.operational_events(tenant_id,id)
);

CREATE TABLE IF NOT EXISTS public.operational_event_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  event_id uuid NOT NULL,
  actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  auth_source text NOT NULL CHECK (auth_source IN ('supabase','legacy')),
  changed_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 2000),
  before_image jsonb,
  after_image jsonb NOT NULL,
  FOREIGN KEY (tenant_id,event_id) REFERENCES public.operational_events(tenant_id,id)
);

-- One staffing model: an event assignment is an admin assignment that names an event.
ALTER TABLE public.operational_admin_assignments ADD COLUMN IF NOT EXISTS event_id uuid;
-- A lesson may be booked over a yielding duty; a holding duty keeps its time.
ALTER TABLE public.operational_admin_assignments ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'yield';
DO $prior$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='operational_admin_assignments_priority_check') THEN
    ALTER TABLE public.operational_admin_assignments
      ADD CONSTRAINT operational_admin_assignments_priority_check CHECK (priority IN ('yield','hold'));
  END IF;
END
$prior$;
DO $fk$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='operational_admin_assignments_event_fk') THEN
    ALTER TABLE public.operational_admin_assignments
      ADD CONSTRAINT operational_admin_assignments_event_fk
      FOREIGN KEY (tenant_id,event_id) REFERENCES public.operational_events(tenant_id,id);
  END IF;
END
$fk$;

ALTER TABLE public.operational_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_event_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_event_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_events,public.operational_event_occurrences,public.operational_event_changes FROM PUBLIC,anon,authenticated,service_role;

/** Create or cancel one event, expanding it into dated occurrences and recording who and why. */
CREATE OR REPLACE FUNCTION public.write_operational_event(p_tenant uuid, p_actor uuid, p_auth_source text, p_proposal jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  action text := p_proposal->>'action';
  id uuid; revision bigint; v_name text; v_starts date; v_through date; v_at time;
  v_duration int; v_capacity int; v_reason text; event public.operational_events; dates date[];
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Events require read committed isolation'; END IF;
  -- Any active member of this school may schedule; the school decides that in Roles & permissions.
  PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source);
  IF action NOT IN ('create','cancel') THEN RAISE EXCEPTION 'Unknown event action'; END IF;
  v_reason := trim(coalesce(p_proposal->>'reason',''));
  IF length(v_reason) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Say why this event is being changed'; END IF;

  IF action='cancel' THEN
    SELECT * INTO event FROM public.operational_events WHERE tenant_id=p_tenant AND id=(p_proposal->>'id')::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable'; END IF;
    IF (p_proposal->>'revision') IS NULL OR (p_proposal->>'revision')::bigint<>event.revision THEN RAISE EXCEPTION 'Stale event revision'; END IF;
    UPDATE public.operational_events SET revision=revision+1, status='cancelled' WHERE tenant_id=p_tenant AND id=event.id RETURNING * INTO event;
    UPDATE public.operational_event_occurrences SET status='cancelled' WHERE tenant_id=p_tenant AND event_id=event.id;
  ELSE
    id := coalesce(nullif(p_proposal->>'id','')::uuid, gen_random_uuid());
    v_name := trim(coalesce(p_proposal->>'name',''));
    IF length(v_name) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Name the event'; END IF;
    v_starts := (p_proposal->>'starts_on')::date;
    v_through := coalesce(nullif(p_proposal->>'through_date','')::date, v_starts);
    v_at := (p_proposal->>'starts_at')::time;
    v_duration := (p_proposal->>'duration_minutes')::int;
    v_capacity := (p_proposal->>'capacity')::int;
    IF v_starts IS NULL OR v_through<v_starts OR v_through>v_starts+364 THEN RAISE EXCEPTION 'Choose a date range of at most a year'; END IF;
    IF NOT (v_duration BETWEEN 30 AND 960 AND v_duration%30=0) THEN RAISE EXCEPTION 'Choose a duration in 30-minute steps'; END IF;
    IF v_at<'06:00'::time OR extract(epoch FROM v_at)/60+v_duration>1320 THEN RAISE EXCEPTION 'Events must run between 06:00 and 22:00'; END IF;
    IF v_capacity IS NULL OR v_capacity<1 OR v_capacity>5000 THEN RAISE EXCEPTION 'Choose a capacity between 1 and 5000'; END IF;
    SELECT count(*) FROM public.operational_events e WHERE e.tenant_id=p_tenant AND e.starts_on=v_starts
      AND e.location_id=coalesce(p_proposal->>'location_id','') AND e.room_id=coalesce(p_proposal->>'room_id','') INTO revision;
    IF revision <> 0 THEN RAISE EXCEPTION 'That room already has an event on that day'; END IF;

    INSERT INTO public.operational_events(id,tenant_id,name,event_type_id,event_type_name,location_id,room_id,
      starts_on,through_date,starts_at,duration_minutes,capacity,notes)
    VALUES (id,p_tenant,v_name,coalesce(p_proposal->>'event_type_id',''),coalesce(p_proposal->>'event_type_name',''),
      coalesce(p_proposal->>'location_id',''),coalesce(p_proposal->>'room_id',''),v_starts,v_through,v_at,v_duration,v_capacity,
      left(coalesce(p_proposal->>'notes',''),2000))
    RETURNING * INTO event;

    SELECT array_agg(d::date ORDER BY d) INTO dates FROM generate_series(v_starts::timestamp, v_through::timestamp, interval '1 day') d;
    INSERT INTO public.operational_event_occurrences(tenant_id,event_id,date) SELECT p_tenant,id,d FROM unnest(dates) d;
  END IF;

  INSERT INTO public.operational_event_changes(tenant_id,event_id,actor_membership_id,auth_source,reason,before_image,after_image)
  VALUES (p_tenant,event.id,p_actor,p_auth_source,v_reason,CASE WHEN action='cancel' THEN to_jsonb(event) END,to_jsonb(event));
  RETURN to_jsonb(event);
END;
$$;

REVOKE ALL ON FUNCTION public.write_operational_event(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.write_operational_event(uuid,uuid,text,jsonb) TO service_role;

-- The admin writer and reader exist but were sealed from the application role. Grant exactly the
-- two the app needs, and nothing to anon or authenticated.
GRANT EXECUTE ON FUNCTION public.write_operational_admin(uuid,uuid,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.operational_admin_gateway(uuid,uuid,text,text,jsonb,text) TO service_role;

COMMIT;
