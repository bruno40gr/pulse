-- A staff photo the school uploaded itself, instead of only the owner-confirmed portraits
-- hardcoded in lib/staff-avatars.ts. Interim shape agreed 8 December 2026: a public
-- Cloudinary URL stored on the person. Platform › ODE-83 replaces this with private
-- delivery through our own route, which is why the value lives on the row as a URL rather
-- than being baked into the avatar map.
alter table public.people add column if not exists photo_url text;

comment on column public.people.photo_url is
  'Public photo URL chosen by the school. Falls back to lib/staff-avatars.ts when empty.';
