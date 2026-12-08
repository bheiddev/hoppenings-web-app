-- Per-brewery branding for the brewery staff admin portal.
-- Apply in Supabase SQL editor (or via migration) before using the staff branding UI.

create table if not exists public.brewery_admin_branding (
  brewery_id uuid primary key references public.breweries (id) on delete cascade,
  primary_color text null,
  secondary_color text null,
  accent_color text null,
  highlight_color text null,
  logo_url text null,
  logo_on_dark_url text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint brewery_admin_branding_primary_color_hex
    check (primary_color is null or primary_color ~* '^#[0-9a-f]{6}$'),
  constraint brewery_admin_branding_secondary_color_hex
    check (secondary_color is null or secondary_color ~* '^#[0-9a-f]{6}$'),
  constraint brewery_admin_branding_accent_color_hex
    check (accent_color is null or accent_color ~* '^#[0-9a-f]{6}$'),
  constraint brewery_admin_branding_highlight_color_hex
    check (highlight_color is null or highlight_color ~* '^#[0-9a-f]{6}$')
);

-- Idempotent upgrades for existing tables created before secondary/highlight existed.
alter table public.brewery_admin_branding
  add column if not exists secondary_color text null;
alter table public.brewery_admin_branding
  add column if not exists highlight_color text null;

alter table public.brewery_admin_branding
  drop constraint if exists brewery_admin_branding_secondary_color_hex;
alter table public.brewery_admin_branding
  add constraint brewery_admin_branding_secondary_color_hex
    check (secondary_color is null or secondary_color ~* '^#[0-9a-f]{6}$');

alter table public.brewery_admin_branding
  drop constraint if exists brewery_admin_branding_highlight_color_hex;
alter table public.brewery_admin_branding
  add constraint brewery_admin_branding_highlight_color_hex
    check (highlight_color is null or highlight_color ~* '^#[0-9a-f]{6}$');

create or replace function public.set_brewery_admin_branding_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists brewery_admin_branding_set_updated_at on public.brewery_admin_branding;
create trigger brewery_admin_branding_set_updated_at
  before update on public.brewery_admin_branding
  for each row execute function public.set_brewery_admin_branding_updated_at();

alter table public.brewery_admin_branding enable row level security;

grant select, insert, update on public.brewery_admin_branding to authenticated;
grant select, insert, update, delete on public.brewery_admin_branding to service_role;

-- Staff can manage branding for their assigned brewery (or platform admins).
-- Used by table RLS and storage policies; works with browser session JWT locally
-- without SUPABASE_SERVICE_ROLE_KEY.
create or replace function public.can_manage_brewery_admin_branding(target_brewery_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.admin is true
    )
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and coalesce(p.brewery_admin, false) is true
        and p.staff_brewery_id is not distinct from target_brewery_id
    )
    or exists (
      select 1
      from public.profiles p
      join public.profile_staff_breweries m on m.user_id = p.id
      where p.id = auth.uid()
        and coalesce(p.brewery_admin, false) is true
        and m.brewery_id = target_brewery_id
    );
$$;

grant execute on function public.can_manage_brewery_admin_branding(uuid) to authenticated;
grant execute on function public.can_manage_brewery_admin_branding(uuid) to service_role;

drop policy if exists brewery_admin_branding_select_staff on public.brewery_admin_branding;
create policy brewery_admin_branding_select_staff
  on public.brewery_admin_branding
  for select
  to authenticated
  using (public.can_manage_brewery_admin_branding(brewery_id));

drop policy if exists brewery_admin_branding_insert_staff on public.brewery_admin_branding;
create policy brewery_admin_branding_insert_staff
  on public.brewery_admin_branding
  for insert
  to authenticated
  with check (public.can_manage_brewery_admin_branding(brewery_id));

drop policy if exists brewery_admin_branding_update_staff on public.brewery_admin_branding;
create policy brewery_admin_branding_update_staff
  on public.brewery_admin_branding
  for update
  to authenticated
  using (public.can_manage_brewery_admin_branding(brewery_id))
  with check (public.can_manage_brewery_admin_branding(brewery_id));

-- Public brand-assets bucket for staff logos under brewery-admin/{brewery_id}/…
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'brand-assets',
  'brand-assets',
  true,
  2621440, -- 2.5 MB
  array['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public read brewery-admin brand assets" on storage.objects;
create policy "Public read brewery-admin brand assets"
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'brand-assets'
    and (storage.foldername(name))[1] = 'brewery-admin'
  );

drop policy if exists "Staff upload brewery-admin brand assets" on storage.objects;
create policy "Staff upload brewery-admin brand assets"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'brand-assets'
    and (storage.foldername(name))[1] = 'brewery-admin'
    and public.can_manage_brewery_admin_branding(((storage.foldername(name))[2])::uuid)
  );

drop policy if exists "Staff update brewery-admin brand assets" on storage.objects;
create policy "Staff update brewery-admin brand assets"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'brand-assets'
    and (storage.foldername(name))[1] = 'brewery-admin'
    and public.can_manage_brewery_admin_branding(((storage.foldername(name))[2])::uuid)
  )
  with check (
    bucket_id = 'brand-assets'
    and (storage.foldername(name))[1] = 'brewery-admin'
    and public.can_manage_brewery_admin_branding(((storage.foldername(name))[2])::uuid)
  );

drop policy if exists "Staff read brewery-admin brand assets" on storage.objects;
