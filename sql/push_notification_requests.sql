-- Brewery staff push requests; platform admins approve and send.
create table if not exists public.push_notification_requests (
  id uuid primary key default gen_random_uuid(),
  brewery_id uuid not null references public.breweries (id) on delete cascade,
  title text not null,
  body text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'sent', 'failed')),
  requested_by uuid not null references public.profiles (id) on delete cascade,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  send_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_notification_requests_status_idx
  on public.push_notification_requests (status, created_at desc);

create index if not exists push_notification_requests_brewery_idx
  on public.push_notification_requests (brewery_id, created_at desc);

alter table public.push_notification_requests enable row level security;

-- Staff can read requests for breweries they manage; admins read all.
drop policy if exists push_notification_requests_select on public.push_notification_requests;
create policy push_notification_requests_select
  on public.push_notification_requests
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          p.admin = true
          or (
            p.brewery_admin = true
            and (
              p.staff_brewery_id = push_notification_requests.brewery_id
              or exists (
                select 1 from public.profile_staff_breweries m
                where m.user_id = p.id
                  and m.brewery_id = push_notification_requests.brewery_id
              )
            )
          )
        )
    )
  );

-- Staff insert pending requests for their breweries.
drop policy if exists push_notification_requests_insert on public.push_notification_requests;
create policy push_notification_requests_insert
  on public.push_notification_requests
  for insert
  to authenticated
  with check (
    requested_by = auth.uid()
    and status = 'pending'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.brewery_admin = true
        and (
          p.staff_brewery_id = push_notification_requests.brewery_id
          or exists (
            select 1 from public.profile_staff_breweries m
            where m.user_id = p.id
              and m.brewery_id = push_notification_requests.brewery_id
          )
        )
    )
  );

-- Only platform admins update (approve / reject / mark sent).
drop policy if exists push_notification_requests_update on public.push_notification_requests;
create policy push_notification_requests_update
  on public.push_notification_requests
  for update
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.admin = true
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.admin = true
    )
  );
