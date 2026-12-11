-- Band logo: a separate mark from the band picture.
alter table public.band_profiles add column if not exists logo_url text;
