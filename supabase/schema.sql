-- Dylan's Skylander Vault: shared collection schema
-- Run this entire file in a new Supabase project's SQL Editor.

create table if not exists public.vault_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('editor', 'viewer')),
  display_name text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.collection_statuses (
  item_id text primary key check (item_id ~ '^[a-zA-Z0-9._:-]{1,200}$'),
  status text not null check (status in ('owned', 'wanted')),
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users(id)
);

create or replace function public.set_collection_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists collection_statuses_set_updated_at on public.collection_statuses;
create trigger collection_statuses_set_updated_at
before insert or update on public.collection_statuses
for each row execute function public.set_collection_updated_at();

alter table public.vault_members enable row level security;
alter table public.collection_statuses enable row level security;

revoke all on table public.vault_members from anon, authenticated;
revoke all on table public.collection_statuses from anon, authenticated;
grant select on table public.vault_members to authenticated;
grant select, delete on table public.collection_statuses to authenticated;
grant insert (item_id, status, updated_by) on table public.collection_statuses to authenticated;
grant update (status, updated_by) on table public.collection_statuses to authenticated;

drop policy if exists "Members can read their own access" on public.vault_members;
create policy "Members can read their own access"
on public.vault_members for select
to authenticated
using ((select auth.uid()) = user_id and active = true);

drop policy if exists "Active members can read the collection" on public.collection_statuses;
create policy "Active members can read the collection"
on public.collection_statuses for select
to authenticated
using (
  exists (
    select 1 from public.vault_members
    where vault_members.user_id = (select auth.uid())
      and vault_members.active = true
  )
);

drop policy if exists "Editors can add collection statuses" on public.collection_statuses;
create policy "Editors can add collection statuses"
on public.collection_statuses for insert
to authenticated
with check (
  updated_by = (select auth.uid())
  and exists (
    select 1 from public.vault_members
    where vault_members.user_id = (select auth.uid())
      and vault_members.role = 'editor'
      and vault_members.active = true
  )
);

drop policy if exists "Editors can update collection statuses" on public.collection_statuses;
create policy "Editors can update collection statuses"
on public.collection_statuses for update
to authenticated
using (
  exists (
    select 1 from public.vault_members
    where vault_members.user_id = (select auth.uid())
      and vault_members.role = 'editor'
      and vault_members.active = true
  )
)
with check (
  updated_by = (select auth.uid())
  and exists (
    select 1 from public.vault_members
    where vault_members.user_id = (select auth.uid())
      and vault_members.role = 'editor'
      and vault_members.active = true
  )
);

drop policy if exists "Editors can remove collection statuses" on public.collection_statuses;
create policy "Editors can remove collection statuses"
on public.collection_statuses for delete
to authenticated
using (
  exists (
    select 1 from public.vault_members
    where vault_members.user_id = (select auth.uid())
      and vault_members.role = 'editor'
      and vault_members.active = true
  )
);

alter table public.collection_statuses replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'collection_statuses'
  ) then
    alter publication supabase_realtime add table public.collection_statuses;
  end if;
end
$$;

-- After creating users in Authentication > Users, grant access with one row each:
-- insert into public.vault_members (user_id, role, display_name)
-- values ('USER_UUID_HERE', 'editor', 'Dylan');
