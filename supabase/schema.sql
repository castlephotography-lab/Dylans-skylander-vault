-- Dylan's Skylander Vault: shared collection schema
-- Run this entire file in a new Supabase project's SQL Editor.

create extension if not exists pgcrypto with schema extensions;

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

create table if not exists public.vault_invites (
  id uuid primary key default extensions.gen_random_uuid(),
  token_hash text unique not null check (token_hash ~ '^[a-f0-9]{64}$'),
  role text not null check (role in ('editor', 'viewer')),
  label text not null default 'Vault member',
  active boolean not null default true,
  max_uses integer not null default 1 check (max_uses between 1 and 100),
  uses integer not null default 0 check (uses >= 0),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create or replace function public.claim_vault_invite(invite_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  invite public.vault_invites%rowtype;
  member_id uuid := auth.uid();
begin
  if member_id is null then
    raise exception 'An authenticated device session is required.';
  end if;
  if invite_token is null or invite_token !~ '^[a-fA-F0-9]{64}$' then
    raise exception 'The invite token is invalid.';
  end if;

  select * into invite
  from public.vault_invites
  where token_hash = encode(extensions.digest(lower(invite_token), 'sha256'), 'hex')
    and active = true
    and uses < max_uses
    and expires_at > now()
  for update;

  if not found then
    raise exception 'The invite is invalid, expired or already used.';
  end if;

  insert into public.vault_members (user_id, role, display_name, active)
  values (member_id, invite.role, invite.label, true)
  on conflict (user_id) do update
  set role = excluded.role,
      display_name = excluded.display_name,
      active = true;

  update public.vault_invites
  set uses = uses + 1,
      active = case when uses + 1 >= max_uses then false else active end
  where id = invite.id;

  return jsonb_build_object('role', invite.role, 'displayName', invite.label);
end;
$$;

create or replace function public.admin_create_vault_invite(
  invite_role text,
  invite_label text,
  invite_max_uses integer default 1,
  invite_expires_at timestamptz default (now() + interval '30 days')
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if invite_role not in ('editor', 'viewer') then
    raise exception 'Role must be editor or viewer.';
  end if;
  if invite_max_uses not between 1 and 100 or invite_expires_at <= now() then
    raise exception 'Invite limits are invalid.';
  end if;

  insert into public.vault_invites (token_hash, role, label, max_uses, expires_at)
  values (
    encode(extensions.digest(token, 'sha256'), 'hex'),
    invite_role,
    left(coalesce(nullif(invite_label, ''), 'Vault member'), 100),
    invite_max_uses,
    invite_expires_at
  );
  return token;
end;
$$;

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
alter table public.vault_invites enable row level security;

revoke all on table public.vault_members from anon, authenticated;
revoke all on table public.collection_statuses from anon, authenticated;
revoke all on table public.vault_invites from anon, authenticated;
grant select on table public.vault_members to authenticated;
grant select, delete on table public.collection_statuses to authenticated;
grant insert (item_id, status, updated_by) on table public.collection_statuses to authenticated;
grant update (status, updated_by) on table public.collection_statuses to authenticated;
revoke all on function public.claim_vault_invite(text) from public, anon;
grant execute on function public.claim_vault_invite(text) to authenticated;
revoke all on function public.admin_create_vault_invite(text, text, integer, timestamptz) from public, anon, authenticated;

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

-- Create Dylan's two-use editor link from SQL Editor after setup:
-- select public.admin_create_vault_invite('editor', 'Dylan', 2, now() + interval '30 days');
-- Append the returned token to the site as: /#invite=RETURNED_TOKEN
