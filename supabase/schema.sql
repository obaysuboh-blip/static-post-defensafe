-- Post Command schema. Run once in the Supabase SQL editor of a NEW project (not the CRM project).

create table if not exists clients (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);
create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null,
  email text,
  phone text,
  gov text,
  role text not null check (role in ('admin','supervisor','client','guard','inspector','entry')),
  alias text,
  client_id uuid references clients on delete set null,
  guard_id uuid,
  created_at timestamptz not null default now()
);
create table if not exists posts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  client_id uuid references clients on delete set null,
  gov text,
  lat double precision,
  lng double precision,
  shifts jsonb not null default '[]',
  supervisor_id uuid references profiles on delete set null,
  contract_end date,
  note text,
  created_at timestamptz not null default now()
);
create table if not exists guards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  post_id uuid not null references posts on delete cascade,
  shift int not null default 0,
  trained boolean not null default false,
  licensed boolean not null default false,
  photo text,
  phone2 text, area text, start_date date, status text not null default 'active', trained_on date, licensed_on date, skills text,
  em_name text, em_rel text, em_phone text,
  created_at timestamptz not null default now()
);
-- for a database made before these columns existed:
alter table guards add column if not exists phone2 text; alter table guards add column if not exists area text; alter table guards add column if not exists start_date date; alter table guards add column if not exists status text not null default 'active'; alter table guards add column if not exists trained_on date; alter table guards add column if not exists licensed_on date; alter table guards add column if not exists skills text; alter table guards add column if not exists em_name text; alter table guards add column if not exists em_rel text; alter table guards add column if not exists em_phone text;
alter table profiles drop constraint if exists profiles_guard_fk;
alter table profiles add constraint profiles_guard_fk foreign key (guard_id) references guards(id) on delete set null;
create table if not exists inspections (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts on delete cascade,
  ts timestamptz not null default now(),
  items jsonb,
  score int not null check (score between 0 and 100),
  note text,
  photo text,
  by_user uuid references profiles on delete set null
);
create table if not exists checkins (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts on delete cascade,
  guard_id uuid references guards on delete set null,
  shift int,
  ts timestamptz not null default now(),
  lat double precision,
  lng double precision,
  ok boolean not null default false,
  by_user uuid references profiles on delete set null
);
create table if not exists incidents (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts on delete cascade,
  ts timestamptz not null default now(),
  type text not null,
  sev text not null check (sev in ('low','med','high')),
  text text not null,
  status text not null default 'open' check (status in ('open','closed')),
  by_user uuid references profiles on delete set null
);
create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts on delete cascade,
  guard_id uuid references guards on delete set null,
  ts timestamptz not null default now(),
  kind text not null check (kind in ('praise','observation','concern')),
  text text not null,
  vis text not null default 'all' check (vis in ('all','mgmt')),
  by_user uuid references profiles on delete set null
);
create table if not exists missions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts on delete cascade,
  inspector_id uuid not null references profiles on delete cascade,
  reason text not null,
  note text,
  status text not null default 'open' check (status in ('open','done')),
  due date,
  ts timestamptz not null default now(),
  done_ts timestamptz
);
create table if not exists audits (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts on delete cascade,
  mission_id uuid references missions on delete set null,
  inspector_id uuid not null references profiles on delete cascade,
  ts timestamptz not null default now(),
  items jsonb,
  score int not null check (score between 0 and 100),
  fairness text not null default 'mixed' check (fairness in ('fair','mixed','unfair')),
  verdict text check (verdict in ('confirmed','partial','denied')),
  headcount int,
  note text,
  photo text
);
create table if not exists verifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'incident',
  ref_id uuid,
  post_id uuid not null references posts on delete cascade,
  inspector_id uuid not null references profiles on delete cascade,
  ts timestamptz not null default now(),
  verdict text not null check (verdict in ('confirmed','partial','denied')),
  note text,
  photo text
);
create index if not exists notes_post on notes(post_id, ts desc);
create index if not exists miss_insp on missions(inspector_id, status);
create index if not exists audit_post on audits(post_id, ts desc);
create index if not exists posts_sup on posts(supervisor_id);
create index if not exists posts_client on posts(client_id);
create index if not exists guards_post on guards(post_id);
create index if not exists insp_post on inspections(post_id, ts desc);
create index if not exists chk_post on checkins(post_id, ts desc);
create index if not exists inc_post on incidents(post_id, ts desc);

-- helpers (security definer so policies never recurse)
create or replace function app_role() returns text language sql stable security definer set search_path = public as
$$ select role from profiles where id = auth.uid() $$;
create or replace function app_client() returns uuid language sql stable security definer set search_path = public as
$$ select client_id from profiles where id = auth.uid() $$;
create or replace function app_guard_post() returns uuid language sql stable security definer set search_path = public as
$$ select g.post_id from profiles p join guards g on g.id = p.guard_id where p.id = auth.uid() $$;
create or replace function can_see_post(pid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select case app_role()
     when 'admin' then true
     when 'supervisor' then exists (select 1 from posts where id = pid and supervisor_id = auth.uid())
     when 'client' then exists (select 1 from posts where id = pid and client_id = app_client())
     when 'guard' then pid is not distinct from app_guard_post()
     when 'inspector' then true
     else false end $$;

alter table profiles enable row level security;
alter table clients enable row level security;
alter table posts enable row level security;
alter table guards enable row level security;
alter table inspections enable row level security;
alter table checkins enable row level security;
alter table incidents enable row level security;
alter table notes enable row level security;
alter table missions enable row level security;
alter table audits enable row level security;
alter table verifications enable row level security;

drop policy if exists p_self on profiles; drop policy if exists p_admin on profiles; drop policy if exists p_sups on profiles;
create policy p_self on profiles for select to authenticated using (id = auth.uid());
create policy p_sups on profiles for select to authenticated using (role = 'supervisor' and app_role() in ('admin','supervisor'));
create policy p_admin on profiles for all to authenticated using (app_role() = 'admin') with check (app_role() = 'admin');

drop policy if exists c_read on clients; drop policy if exists c_admin on clients;
create policy c_read on clients for select to authenticated using (app_role() = 'admin' or exists (select 1 from posts p where p.client_id = clients.id and can_see_post(p.id)));
create policy c_admin on clients for all to authenticated using (app_role() = 'admin') with check (app_role() = 'admin');

drop policy if exists posts_read on posts; drop policy if exists posts_admin on posts;
create policy posts_read on posts for select to authenticated using (can_see_post(id));
create policy posts_admin on posts for all to authenticated using (app_role() = 'admin') with check (app_role() = 'admin');

drop policy if exists g_read on guards; drop policy if exists g_admin on guards;
create policy g_read on guards for select to authenticated using (app_role() <> 'client' and can_see_post(post_id));
create policy g_admin on guards for all to authenticated using (app_role() = 'admin') with check (app_role() = 'admin');

drop policy if exists i_read on inspections; drop policy if exists i_add on inspections;
create policy i_read on inspections for select to authenticated using (app_role() <> 'inspector' and can_see_post(post_id));
create policy i_add on inspections for insert to authenticated with check (app_role() in ('admin','supervisor') and can_see_post(post_id));

drop policy if exists k_read on checkins; drop policy if exists k_add on checkins;
create policy k_read on checkins for select to authenticated using (can_see_post(post_id));
create policy k_add on checkins for insert to authenticated with check (app_role() in ('admin','supervisor','guard') and can_see_post(post_id));

drop policy if exists n_read on incidents; drop policy if exists n_add on incidents; drop policy if exists n_upd on incidents;
create policy n_read on incidents for select to authenticated using (can_see_post(post_id));
create policy n_add on incidents for insert to authenticated with check (can_see_post(post_id));
create policy n_upd on incidents for update to authenticated using (app_role() in ('admin','supervisor') and can_see_post(post_id)) with check (app_role() in ('admin','supervisor') and can_see_post(post_id));

-- Field notes. 'mgmt' notes are for management only. A supervisor can never read them, and covert inspectors only read their own.
drop policy if exists nt_read on notes; drop policy if exists nt_add on notes; drop policy if exists nt_admin on notes;
create policy nt_admin on notes for all to authenticated using (app_role() = 'admin') with check (app_role() = 'admin');
create policy nt_read on notes for select to authenticated using (
  (app_role() = 'supervisor' and vis = 'all' and can_see_post(post_id)) or (app_role() in ('inspector','guard') and by_user = auth.uid()));
create policy nt_add on notes for insert to authenticated with check (
  (app_role() = 'supervisor' and vis = 'all' and can_see_post(post_id) and by_user = auth.uid()) or
  (app_role() = 'guard' and kind = 'concern' and vis = 'mgmt' and can_see_post(post_id) and by_user = auth.uid()) or
  (app_role() = 'inspector' and vis = 'mgmt' and by_user = auth.uid()));

-- Covert team: only management reads everything. An inspector reads and files only their own.
drop policy if exists ms_admin on missions; drop policy if exists ms_own on missions; drop policy if exists ms_upd on missions;
create policy ms_admin on missions for all to authenticated using (app_role() = 'admin') with check (app_role() = 'admin');
create policy ms_own on missions for select to authenticated using (app_role() = 'inspector' and inspector_id = auth.uid());
create policy ms_upd on missions for update to authenticated using (app_role() = 'inspector' and inspector_id = auth.uid()) with check (app_role() = 'inspector' and inspector_id = auth.uid());
drop policy if exists au_admin on audits; drop policy if exists au_own on audits; drop policy if exists au_add on audits;
create policy au_admin on audits for all to authenticated using (app_role() = 'admin') with check (app_role() = 'admin');
create policy au_own on audits for select to authenticated using (app_role() = 'inspector' and inspector_id = auth.uid());
create policy au_add on audits for insert to authenticated with check (app_role() = 'inspector' and inspector_id = auth.uid());

drop policy if exists vf_admin on verifications; drop policy if exists vf_own on verifications; drop policy if exists vf_add on verifications;
create policy vf_admin on verifications for all to authenticated using (app_role() = 'admin') with check (app_role() = 'admin');
create policy vf_own on verifications for select to authenticated using (app_role() = 'inspector' and inspector_id = auth.uid());
create policy vf_add on verifications for insert to authenticated with check (app_role() = 'inspector' and inspector_id = auth.uid());

-- Data entry unit: can read and add or edit guards, posts and clients, and nothing else.
drop policy if exists g_entry on guards; drop policy if exists g_entry_r on guards; drop policy if exists g_entry_i on guards; drop policy if exists g_entry_u on guards; drop policy if exists posts_entry_r on posts; drop policy if exists posts_entry_i on posts; drop policy if exists posts_entry_u on posts; drop policy if exists c_entry_r on clients; drop policy if exists c_entry_i on clients;
create policy g_entry_r on guards for select to authenticated using (app_role() = 'entry');
create policy g_entry_i on guards for insert to authenticated with check (app_role() = 'entry');
create policy g_entry_u on guards for update to authenticated using (app_role() = 'entry') with check (app_role() = 'entry');
create policy posts_entry_r on posts for select to authenticated using (app_role() = 'entry');
create policy posts_entry_i on posts for insert to authenticated with check (app_role() = 'entry');
create policy posts_entry_u on posts for update to authenticated using (app_role() = 'entry') with check (app_role() = 'entry');
create policy c_entry_r on clients for select to authenticated using (app_role() = 'entry');
create policy c_entry_i on clients for insert to authenticated with check (app_role() = 'entry');

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- FIRST ADMIN: create your user in Authentication > Users (Add user, tick auto-confirm), then run this with your email:
-- insert into profiles (id, name, email, role) select id, 'Your name', email, 'admin' from auth.users where email = 'YOU@EXAMPLE.COM';


-- Guard salaries: only admin and data entry can read or write. Supervisors, clients, guards and inspectors get nothing.
create table if not exists guard_pay (
  guard_id uuid primary key references guards(id) on delete cascade,
  salary numeric,
  currency text not null default 'USD'
);
alter table guard_pay enable row level security;
drop policy if exists gp_pay on guard_pay;
create policy gp_pay on guard_pay for all to authenticated
  using (app_role() in ('admin','entry')) with check (app_role() in ('admin','entry'));


-- =====================================================================
-- SECURITY HARDENING (safe to run more than once)
-- =====================================================================

-- 1. Check-in proof: GPS, accuracy, distance and a selfie are stored with every check-in.
alter table checkins add column if not exists acc real;
alter table checkins add column if not exists dist real;
alter table checkins add column if not exists photo text;
alter table inspections add column if not exists has_photo boolean generated always as (photo is not null) stored;

-- 2. Guards can only read their OWN row. Supervisors read guards on their posts. Clients and inspectors read none
--    (inspectors get names only, through the guard_lite view below). Admin and data entry have their own policies.
drop policy if exists g_read on guards;
create policy g_read on guards for select to authenticated using (
  (app_role() = 'supervisor' and can_see_post(post_id)) or
  (app_role() = 'guard' and id = (select guard_id from profiles where id = auth.uid())));
create or replace view guard_lite as
  select id, name, post_id, shift, photo, trained, licensed, status from guards where app_role() = 'inspector';
revoke all on guard_lite from anon; grant select on guard_lite to authenticated;

-- 3. Inspection notes and scores are for management, supervisors and the client. Never guards or covert inspectors.
drop policy if exists i_read on inspections;
create policy i_read on inspections for select to authenticated using (app_role() in ('admin','supervisor','client') and can_see_post(post_id));

-- 4. A guard only sees their own check-ins (not a colleague's selfie or location).
drop policy if exists k_read on checkins;
create policy k_read on checkins for select to authenticated using (can_see_post(post_id) and (app_role() <> 'guard' or by_user = auth.uid()));

-- 5. Server stamps. Whatever the browser sends, author and time are set by the database, so nobody can post as someone else
--    or back-date a record. (Admin keeps the right to set a time when importing.)
create or replace function stamp_row() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.by_user := auth.uid();
  if app_role() is distinct from 'admin' then new.ts := now(); end if;
  return new;
end $$;
drop trigger if exists t_stamp_inc on incidents; create trigger t_stamp_inc before insert on incidents for each row execute function stamp_row();
drop trigger if exists t_stamp_insp on inspections; create trigger t_stamp_insp before insert on inspections for each row execute function stamp_row();
drop trigger if exists t_stamp_notes on notes; create trigger t_stamp_notes before insert on notes for each row execute function stamp_row();

create or replace function stamp_ts() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if app_role() is distinct from 'admin' then new.ts := now(); end if;
  return new;
end $$;
drop trigger if exists t_stamp_aud on audits; create trigger t_stamp_aud before insert on audits for each row execute function stamp_ts();
drop trigger if exists t_stamp_ver on verifications; create trigger t_stamp_ver before insert on verifications for each row execute function stamp_ts();
drop trigger if exists t_stamp_mis on missions; create trigger t_stamp_mis before insert on missions for each row execute function stamp_ts();

-- 6. Check-ins are judged by the server: identity, time, distance and the on-time flag cannot be faked by the phone.
create or replace function checkin_judge() returns trigger language plpgsql security definer set search_path = public as $$
declare r text := app_role(); p posts%rowtype; d double precision;
begin
  new.by_user := auth.uid();
  if r is distinct from 'admin' then new.ts := now(); end if;
  if r = 'guard' then
    select guard_id into new.guard_id from profiles where id = auth.uid();
    if new.guard_id is null then raise exception 'This account is not linked to a guard'; end if;
    if new.lat is null or new.lng is null then raise exception 'Location is required'; end if;
    if new.photo is null then raise exception 'A selfie is required'; end if;
    if exists (select 1 from checkins c where c.guard_id = new.guard_id and c.shift is not distinct from new.shift and c.ts > now() - interval '4 hours') then
      raise exception 'Already checked in for this shift';
    end if;
  end if;
  select * into p from posts where id = new.post_id;
  if p.lat is not null and new.lat is not null and new.lng is not null then
    d := 6371000 * 2 * asin(sqrt(power(sin(radians(new.lat - p.lat) / 2), 2) + cos(radians(p.lat)) * cos(radians(new.lat)) * power(sin(radians(new.lng - p.lng) / 2), 2)));
    new.dist := d;
    new.ok := d <= 150 and coalesce(new.acc, 0) <= 200;
  else
    new.dist := null; new.ok := false;
  end if;
  return new;
end $$;
drop trigger if exists t_checkin on checkins; create trigger t_checkin before insert on checkins for each row execute function checkin_judge();

-- 7. Updates can only change the status, nothing else (a supervisor cannot rewrite an incident, an inspector cannot move a mission).
create or replace function inc_status_only() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if app_role() is distinct from 'admin' then
    new.id := old.id; new.post_id := old.post_id; new.ts := old.ts; new.type := old.type; new.sev := old.sev; new.text := old.text; new.by_user := old.by_user;
  end if;
  return new;
end $$;
drop trigger if exists t_inc_upd on incidents; create trigger t_inc_upd before update on incidents for each row execute function inc_status_only();
create or replace function mis_status_only() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if app_role() is distinct from 'admin' then
    new.id := old.id; new.post_id := old.post_id; new.inspector_id := old.inspector_id; new.reason := old.reason; new.note := old.note; new.due := old.due; new.ts := old.ts;
  end if;
  return new;
end $$;
drop trigger if exists t_mis_upd on missions; create trigger t_mis_upd before update on missions for each row execute function mis_status_only();

-- 8. Size and format limits, so a bad client cannot fill the database or smuggle in odd data.
do $$ begin
  alter table guards drop constraint if exists guards_photo_chk; alter table guards add constraint guards_photo_chk check (photo is null or (length(photo) < 250000 and photo ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'));
  alter table checkins drop constraint if exists checkins_photo_chk; alter table checkins add constraint checkins_photo_chk check (photo is null or (length(photo) < 400000 and photo ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'));
  alter table inspections drop constraint if exists insp_photo_chk; alter table inspections add constraint insp_photo_chk check (photo is null or (length(photo) < 800000 and photo ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'));
  alter table audits drop constraint if exists aud_photo_chk; alter table audits add constraint aud_photo_chk check (photo is null or (length(photo) < 800000 and photo ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'));
  alter table verifications drop constraint if exists ver_photo_chk; alter table verifications add constraint ver_photo_chk check (photo is null or (length(photo) < 800000 and photo ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'));
  alter table notes drop constraint if exists notes_len_chk; alter table notes add constraint notes_len_chk check (length(text) <= 4000);
  alter table incidents drop constraint if exists inc_len_chk; alter table incidents add constraint inc_len_chk check (length(text) <= 4000 and length(type) <= 60);
  alter table missions drop constraint if exists mis_reason_chk; alter table missions add constraint mis_reason_chk check (reason in ('incident','complaint','bias','random'));
  alter table guards drop constraint if exists guards_status_chk; alter table guards add constraint guards_status_chk check (status in ('active','leave','suspended','left'));
  alter table guards drop constraint if exists guards_len_chk; alter table guards add constraint guards_len_chk check (length(name) <= 200 and length(coalesce(skills,'')) <= 500);
  alter table posts drop constraint if exists posts_geo_chk; alter table posts add constraint posts_geo_chk check ((lat is null and lng is null) or (lat between 32 and 37.5 and lng between 35.5 and 42.5));
end $$;

-- 9. Salary changes and account changes are written to a log that only admin can read.
create table if not exists audit_log (
  id bigint generated always as identity primary key,
  ts timestamptz not null default now(),
  actor uuid,
  action text not null,
  target text,
  detail jsonb
);
alter table audit_log enable row level security;
drop policy if exists al_admin on audit_log;
create policy al_admin on audit_log for select to authenticated using (app_role() = 'admin');
create or replace function log_pay() returns trigger language plpgsql security definer set search_path = public as $$
declare gid uuid := case when tg_op = 'DELETE' then old.guard_id else new.guard_id end;
        was numeric := case when tg_op = 'INSERT' then null else old.salary end;
        now_ numeric := case when tg_op = 'DELETE' then null else new.salary end;
        cur text := case when tg_op = 'DELETE' then old.currency else new.currency end;
begin
  insert into audit_log(actor, action, target, detail) values (auth.uid(), 'salary_' || lower(tg_op), gid::text, jsonb_build_object('old', was, 'new', now_, 'currency', cur));
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists t_pay_log on guard_pay; create trigger t_pay_log after insert or update or delete on guard_pay for each row execute function log_pay();
create or replace function log_role() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.role is distinct from old.role then
    insert into audit_log(actor, action, target, detail) values (auth.uid(), 'role_change', new.id::text, jsonb_build_object('old', old.role, 'new', new.role));
  end if;
  return new;
end $$;
drop trigger if exists t_role_log on profiles; create trigger t_role_log after update on profiles for each row execute function log_role();

-- 10. Nobody outside the signed-in app can run the helper functions.
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on audit_log from authenticated;   -- the log is written only by triggers and the server
grant select on guard_lite to authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on function app_role(), app_client(), app_guard_post(), can_see_post(uuid) to authenticated;
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

