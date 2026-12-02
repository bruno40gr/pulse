BEGIN;

-- Teacher follow-up messages are persisted as drafts. Sending stays a separate
-- permissioned action; a draft must never appear as delivered.
CREATE TABLE IF NOT EXISTS public.operational_lesson_message_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  occurrence_id uuid NOT NULL REFERENCES public.operational_calendar_occurrences(id) ON DELETE CASCADE,
  student_person_id uuid NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  channel text NOT NULL,
  body text NOT NULL,
  author_membership_id uuid REFERENCES public.tenant_memberships(id) ON DELETE SET NULL,
  author_person_id uuid REFERENCES public.people(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT operational_lesson_message_drafts_channel_check CHECK (channel IN ('sms', 'email')),
  CONSTRAINT operational_lesson_message_drafts_body_check CHECK (length(btrim(body)) BETWEEN 1 AND 12000)
);

CREATE INDEX IF NOT EXISTS operational_lesson_message_drafts_occurrence
  ON public.operational_lesson_message_drafts (tenant_id, occurrence_id, created_at);

ALTER TABLE public.operational_lesson_message_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.operational_lesson_message_drafts FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.operational_lesson_message_drafts TO service_role;

COMMIT;
