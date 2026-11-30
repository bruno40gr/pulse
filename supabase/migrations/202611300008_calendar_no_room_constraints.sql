BEGIN;

-- Allow a series with no room assigned. Keeps the 200 character cap and every
-- other room rule. The calendar shows these as Unassigned.
ALTER TABLE public.operational_calendar_segments DROP CONSTRAINT operational_calendar_segments_room_check;
ALTER TABLE public.operational_calendar_segments ADD CONSTRAINT operational_calendar_segments_room_check CHECK (length(TRIM(BOTH FROM room)) <= 200);

ALTER TABLE public.operational_calendar_occurrences DROP CONSTRAINT operational_calendar_occurrences_room_check;
ALTER TABLE public.operational_calendar_occurrences ADD CONSTRAINT operational_calendar_occurrences_room_check CHECK (length(TRIM(BOTH FROM room)) <= 200);

COMMIT;
