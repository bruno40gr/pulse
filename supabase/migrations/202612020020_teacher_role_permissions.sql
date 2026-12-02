BEGIN;

-- Teacher-facing capabilities are separate from finance, family management and
-- scheduling administration. Existing Owner/Admin roles keep full access.
INSERT INTO public.permissions (key, description)
VALUES
  ('student_context.read', 'View the basic student and account context needed for a lesson.'),
  ('billing.read', 'View invoices, balances, payment methods and payment history.'),
  ('subscriptions.read', 'View subscriptions, plans, pricing and renewal details.'),
  ('scheduling.manage', 'Manage availability, rescheduling and scheduling exceptions.'),
  ('families.manage', 'Manage family links, account holders and contact details.')
ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;

-- Teacher is a normal staff role, not a finance or school-administration role.
INSERT INTO public.roles (tenant_id, key, name, description, is_system)
SELECT tenant.id, 'teacher', 'Teacher', 'Teach lessons, take attendance, write student notes and communicate with permitted families.', false
FROM public.tenants AS tenant
ON CONFLICT (tenant_id, key) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  is_system = false;

-- Owner and Admin keep full access to newly introduced capabilities.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT role.id, permission.id
FROM public.roles AS role
CROSS JOIN public.permissions AS permission
WHERE role.key IN ('owner', 'admin')
  AND permission.key IN ('student_context.read', 'billing.read', 'subscriptions.read', 'scheduling.manage', 'families.manage')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Teacher can read their own staff/calendar context, use notes, and communicate.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT role.id, permission.id
FROM public.roles AS role
CROSS JOIN public.permissions AS permission
WHERE role.key = 'teacher'
  AND permission.key IN (
    'staff.read',
    'student_context.read',
    'notes.read',
    'notes.manage',
    'communications.read',
    'communications.send'
  )
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMIT;
