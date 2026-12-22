-- StudyFlow Supabase schema. Run once in Dashboard -> SQL Editor.
-- Row Level Security limits each user's records to that authenticated user.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Ученик' check (char_length(display_name) between 1 and 48),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.studyflow_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tasks jsonb not null default '[]'::jsonb check (jsonb_typeof(tasks) = 'array'),
  schedule_events jsonb not null default '[]'::jsonb check (jsonb_typeof(schedule_events) = 'array'),
  pdf_schedule jsonb,
  chat_history jsonb not null default '{}'::jsonb check (jsonb_typeof(chat_history) = 'object'),
  preferences jsonb not null default '{"theme":"light","accent":"terracotta","fontScale":1,"density":"comfortable","focusMinutes":25,"breakMinutes":5,"reduceMotion":false}'::jsonb check (jsonb_typeof(preferences) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.studyflow_workspaces
  add column if not exists preferences jsonb not null default '{"theme":"light","accent":"terracotta","fontScale":1,"density":"comfortable","focusMinutes":25,"breakMinutes":5,"reduceMotion":false}'::jsonb;

create table if not exists public.studyflow_ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_date date not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (user_id, usage_date)
);

alter table public.profiles enable row level security;
alter table public.studyflow_workspaces enable row level security;
alter table public.studyflow_ai_usage enable row level security;

revoke all on table public.profiles from anon, authenticated;
revoke all on table public.studyflow_workspaces from anon, authenticated;
revoke all on table public.studyflow_ai_usage from anon, authenticated;
grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update on table public.studyflow_workspaces to authenticated;

drop policy if exists "studyflow_profile_select_own" on public.profiles;
create policy "studyflow_profile_select_own" on public.profiles
for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "studyflow_profile_insert_own" on public.profiles;
create policy "studyflow_profile_insert_own" on public.profiles
for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists "studyflow_profile_update_own" on public.profiles;
create policy "studyflow_profile_update_own" on public.profiles
for update to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

drop policy if exists "studyflow_workspace_select_own" on public.studyflow_workspaces;
create policy "studyflow_workspace_select_own" on public.studyflow_workspaces
for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "studyflow_workspace_insert_own" on public.studyflow_workspaces;
create policy "studyflow_workspace_insert_own" on public.studyflow_workspaces
for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "studyflow_workspace_update_own" on public.studyflow_workspaces;
create policy "studyflow_workspace_update_own" on public.studyflow_workspaces
for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

-- The app cannot query this table directly. Only the quota RPC is executable.
revoke all on table public.studyflow_ai_usage from anon, authenticated;

create or replace function public.handle_new_studyflow_user()
returns trigger language plpgsql security definer set search_path = ''
as $profile_trigger$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(pg_catalog.left(pg_catalog.btrim(new.raw_user_meta_data ->> 'display_name'), 48), ''), 'Ученик')
  )
  on conflict (id) do nothing;
  return new;
end;
$profile_trigger$;

revoke all on function public.handle_new_studyflow_user() from public, anon, authenticated;

drop trigger if exists on_studyflow_auth_user_created on auth.users;
create trigger on_studyflow_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_studyflow_user();

-- Keep the internal event-trigger helper unavailable through the public API.
revoke all on function public.rls_auto_enable() from public, anon, authenticated;

create or replace function public.consume_studyflow_ai_quota()
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  new_count integer;
begin
  if current_user_id is null then return false; end if;
  insert into public.studyflow_ai_usage (user_id, usage_date, request_count)
  values (current_user_id, (pg_catalog.now() at time zone 'utc')::date, 1)
  on conflict (user_id, usage_date)
  do update set request_count = public.studyflow_ai_usage.request_count + 1
  where public.studyflow_ai_usage.request_count < 10
  returning request_count into new_count;
  return new_count is not null;
end;
$$;

revoke all on function public.consume_studyflow_ai_quota() from public, anon;
grant execute on function public.consume_studyflow_ai_quota() to authenticated;

-- Private friend-to-friend text messenger. Access is limited to accepted friends.
create table if not exists public.friend_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  constraint friend_messages_no_self check (sender_id <> recipient_id)
);
create index if not exists friend_messages_sender_recipient_created_idx
  on public.friend_messages (sender_id, recipient_id, created_at desc);
create index if not exists friend_messages_recipient_sender_created_idx
  on public.friend_messages (recipient_id, sender_id, created_at desc);
alter table public.friend_messages enable row level security;

drop policy if exists studyflow_friend_messages_select_friend on public.friend_messages;
create policy studyflow_friend_messages_select_friend on public.friend_messages
for select to authenticated
using (
  (select auth.uid()) in (sender_id, recipient_id)
  and exists (
    select 1 from public.friendships f
    where f.status='accepted'
      and (
        (f.requester_id=friend_messages.sender_id and f.addressee_id=friend_messages.recipient_id)
        or
        (f.requester_id=friend_messages.recipient_id and f.addressee_id=friend_messages.sender_id)
      )
  )
);
drop policy if exists studyflow_friend_messages_insert_friend on public.friend_messages;
create policy studyflow_friend_messages_insert_friend on public.friend_messages
for insert to authenticated
with check (
  sender_id=(select auth.uid()) and sender_id<>recipient_id
  and exists (
    select 1 from public.friendships f
    where f.status='accepted'
      and (
        (f.requester_id=sender_id and f.addressee_id=recipient_id)
        or
        (f.requester_id=recipient_id and f.addressee_id=sender_id)
      )
  )
);
revoke all on table public.friend_messages from public, anon;
grant select, insert on table public.friend_messages to authenticated;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='friend_messages'
  ) then
    alter publication supabase_realtime add table public.friend_messages;
  end if;
end $$;
