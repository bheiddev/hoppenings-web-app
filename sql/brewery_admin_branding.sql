-- Per-brewery branding for the brewery staff admin portal.
-- Apply in Supabase SQL editor (or via migration) before using the staff branding UI.

create table if not exists public.brewery_admin_branding (
  brewery_id uuid primary key references public.breweries (id) on delete cascade,
  primary_color text null,
  accent_color text null,
  logo_url text null,
  logo_on_dark_url text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint brewery_admin_branding_primary_color_hex
    check (primary_color is null or primary_color ~* '^#[0-9a-f]{6}$'),
  constraint brewery_admin_branding_accent_color_hex
    check (accent_color is null or accent_color ~* '^#[0-9a-f]{6}$')
);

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

-- Reads/writes go through Next server actions with service role / staff JWT checks.
-- Optional: allow authenticated staff to read their own row via membership.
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
        and p.brewery_admin is true
        and (
          p.staff_brewery_id = target_brewery_id
          or exists (
            select 1 from public.profile_staff_breweries m
            where m.user_id = auth.uid()
              and m.brewery_id = target_brewery_id
          )
        )
    );
$$;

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

-- Optional: allow brewery staff to upload logos under brewery-admin/{brewery_id}/…
-- Server actions prefer the service role; these policies cover JWT-only local setups.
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
