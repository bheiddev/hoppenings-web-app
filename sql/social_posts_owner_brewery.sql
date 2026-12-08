-- Scope brewery-staff social drafts to a brewery (hides Hoppenings city-wide drafts from staff UI).
alter table public.social_posts
  add column if not exists owner_brewery_id uuid null references public.breweries (id) on delete set null;

create index if not exists social_posts_owner_brewery_id_idx
  on public.social_posts (owner_brewery_id, created_at desc);
