-- StudyFlow social layer: avatars, friend requests, and two-person shared tasks.
-- Run after schema.sql. All social data is private to the relevant account members.

alter table public.profiles
  add column if not exists avatar_path text,
  add column if not exists friend_code text;

update public.profiles
set friend_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
where friend_code is null or char_length(friend_code) <> 12;

alter table public.profiles
  alter column friend_code set default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  alter column friend_code set not null;

create unique index if not exists profiles_friend_code_uidx
  on public.profiles(friend_code);

create or replace function public.lookup_friend_by_code(input_code text)
returns table(profile_id uuid, display_name text, avatar_path text)
language sql security definer set search_path = ''
as $lookup_friend$
  select p.id, p.display_name, p.avatar_path
  from public.profiles p
  where auth.uid() is not null
    and p.friend_code = upper(pg_catalog.btrim(input_code))
    and p.id <> auth.uid()
  limit 1;
$lookup_friend$;

revoke all on function public.lookup_friend_by_code(text) from public, anon, authenticated;
grant execute on function public.lookup_friend_by_code(text) to authenticated;

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  addressee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint friendships_not_self check (requester_id <> addressee_id)
);

create unique index if not exists friendships_pair_active_uidx
  on public.friendships (
    least(requester_id, addressee_id),
    greatest(requester_id, addressee_id)
  )
  where status in ('pending', 'accepted');

alter table public.friendships enable row level security;
revoke all on table public.friendships from anon, authenticated;
grant select, insert, update, delete on table public.friendships to authenticated;

drop policy if exists studyflow_friendships_select_pair on public.friendships;
create policy studyflow_friendships_select_pair
on public.friendships for select to authenticated
using ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id);

drop policy if exists studyflow_friendships_send_request on public.friendships;
create policy studyflow_friendships_send_request
on public.friendships for insert to authenticated
with check ((select auth.uid()) = requester_id and status = 'pending' and requester_id <> addressee_id);

drop policy if exists studyflow_friendships_respond_request on public.friendships;
create policy studyflow_friendships_respond_request
on public.friendships for update to authenticated
using ((select auth.uid()) = addressee_id and status = 'pending')
with check ((select auth.uid()) = addressee_id and status in ('accepted', 'declined'));

drop policy if exists studyflow_friendships_cancel_request on public.friendships;
create policy studyflow_friendships_cancel_request
on public.friendships for delete to authenticated
using ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id);

create or replace function public.prevent_friendship_member_change()
returns trigger language plpgsql set search_path = ''
as $prevent_friend_members$
begin
  if new.requester_id <> old.requester_id or new.addressee_id <> old.addressee_id then
    raise exception 'Friend request participants cannot be changed';
  end if;
  return new;
end;
$prevent_friend_members$;

revoke all on function public.prevent_friendship_member_change() from public, anon, authenticated;

drop trigger if exists studyflow_friendship_members_immutable on public.friendships;
create trigger studyflow_friendship_members_immutable
before update on public.friendships
for each row execute function public.prevent_friendship_member_change();

drop policy if exists studyflow_profile_select_own on public.profiles;
drop policy if exists studyflow_profile_select_friends on public.profiles;
create policy studyflow_profile_select_friends
on public.profiles for select to authenticated
using (
  id = (select auth.uid())
  or exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = (select auth.uid()) and f.addressee_id = profiles.id)
        or (f.addressee_id = (select auth.uid()) and f.requester_id = profiles.id))
  )
  or exists (
    select 1 from public.friendships f
    where f.status = 'pending'
      and f.addressee_id = (select auth.uid())
      and f.requester_id = profiles.id
  )
  or exists (
    select 1 from public.friendships f
    where f.status = 'pending'
      and f.requester_id = (select auth.uid())
      and f.addressee_id = profiles.id
  )
);

create table if not exists public.shared_tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  subject text not null default '' check (char_length(subject) <= 60),
  due_date date,
  priority text not null default 'normal' check (priority in ('high', 'normal', 'low')),
  is_done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shared_tasks_not_self check (owner_id <> partner_id)
);

alter table public.shared_tasks enable row level security;
revoke all on table public.shared_tasks from anon, authenticated;
grant select, insert, update, delete on table public.shared_tasks to authenticated;

drop policy if exists studyflow_shared_tasks_select_member on public.shared_tasks;
create policy studyflow_shared_tasks_select_member on public.shared_tasks
for select to authenticated
using (
  ((select auth.uid()) = owner_id or (select auth.uid()) = partner_id)
  and exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = shared_tasks.owner_id and f.addressee_id = shared_tasks.partner_id)
        or (f.requester_id = shared_tasks.partner_id and f.addressee_id = shared_tasks.owner_id))
  )
);

drop policy if exists studyflow_shared_tasks_insert_friend on public.shared_tasks;
create policy studyflow_shared_tasks_insert_friend
on public.shared_tasks for insert to authenticated
with check (
  (select auth.uid()) = owner_id
  and exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = owner_id and f.addressee_id = partner_id)
        or (f.requester_id = partner_id and f.addressee_id = owner_id))
  )
);

drop policy if exists studyflow_shared_tasks_update_member on public.shared_tasks;
create policy studyflow_shared_tasks_update_member on public.shared_tasks
for update to authenticated
using (
  ((select auth.uid()) = owner_id or (select auth.uid()) = partner_id)
  and exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = shared_tasks.owner_id and f.addressee_id = shared_tasks.partner_id)
        or (f.requester_id = shared_tasks.partner_id and f.addressee_id = shared_tasks.owner_id))
  )
)
with check (
  ((select auth.uid()) = owner_id or (select auth.uid()) = partner_id)
  and exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = shared_tasks.owner_id and f.addressee_id = shared_tasks.partner_id)
        or (f.requester_id = shared_tasks.partner_id and f.addressee_id = shared_tasks.owner_id))
  )
);

drop policy if exists studyflow_shared_tasks_delete_owner on public.shared_tasks;
create policy studyflow_shared_tasks_delete_owner
on public.shared_tasks for delete to authenticated
using ((select auth.uid()) = owner_id);

create or replace function public.prevent_shared_task_member_change()
returns trigger language plpgsql set search_path = ''
as $prevent_shared_members$
begin
  if new.owner_id <> old.owner_id or new.partner_id <> old.partner_id then
    raise exception 'Shared task members cannot be changed after creation';
  end if;
  return new;
end;
$prevent_shared_members$;

revoke all on function public.prevent_shared_task_member_change() from public, anon, authenticated;

drop trigger if exists studyflow_shared_task_members_immutable on public.shared_tasks;
create trigger studyflow_shared_task_members_immutable
before update on public.shared_tasks
for each row execute function public.prevent_shared_task_member_change();

create index if not exists friendships_requester_id_idx on public.friendships(requester_id);
create index if not exists friendships_addressee_id_idx on public.friendships(addressee_id);
create index if not exists shared_tasks_owner_id_idx on public.shared_tasks(owner_id);
create index if not exists shared_tasks_partner_id_idx on public.shared_tasks(partner_id);

-- Enable live updates for friend requests and shared tasks.
do $realtime_publication$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='friendships'
  ) then
    alter publication supabase_realtime add table public.friendships;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='shared_tasks'
  ) then
    alter publication supabase_realtime add table public.shared_tasks;
  end if;
end;
$realtime_publication$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = 2097152,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists studyflow_avatar_read_self_and_friends on storage.objects;
create policy studyflow_avatar_read_self_and_friends
on storage.objects for select to authenticated
using (
  bucket_id = 'avatars'
  and (
    split_part(name, '/', 1) = auth.uid()::text
    or exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and (
          (f.requester_id = auth.uid() and f.addressee_id::text = split_part(name, '/', 1))
          or (f.addressee_id = auth.uid() and f.requester_id::text = split_part(name, '/', 1))
        )
    )
  )
);

drop policy if exists studyflow_avatar_insert_own_folder on storage.objects;
create policy studyflow_avatar_insert_own_folder
on storage.objects for insert to authenticated
with check (bucket_id = 'avatars' and split_part(name, '/', 1) = auth.uid()::text);

drop policy if exists studyflow_avatar_update_own_folder on storage.objects;
create policy studyflow_avatar_update_own_folder
on storage.objects for update to authenticated
using (bucket_id = 'avatars' and split_part(name, '/', 1) = auth.uid()::text)
with check (bucket_id = 'avatars' and split_part(name, '/', 1) = auth.uid()::text);

drop policy if exists studyflow_avatar_delete_own_folder on storage.objects;
create policy studyflow_avatar_delete_own_folder
on storage.objects for delete to authenticated
using (bucket_id = 'avatars' and split_part(name, '/', 1) = auth.uid()::text);
