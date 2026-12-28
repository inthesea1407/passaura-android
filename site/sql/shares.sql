-- PassAura share links — Supabase side.
-- Project: oduuhfeqcthfkebyuyyi (the same one the site already calls; the site's CSP already allows it).
-- Run this whole file in the SQL Editor. It creates the table, two functions, and a cleanup job.
--
-- What is stored: an opaque ciphertext, its expiry, a random id, and when it was opened.
-- What is NOT stored: the key, any plaintext, any user id, any IP address.
-- Rate limiting uses a daily-rotating hash of the IP, never the address itself.
--
-- Requires pgcrypto (digest, gen_random_bytes) — present on Supabase by default.

create extension if not exists pgcrypto with schema extensions;

-- ------------------------------------------------------------------ table
create table if not exists public.shares (
  id          text        primary key,
  ct          bytea       not null,
  exp         timestamptz not null,
  opened_at   timestamptz,
  created_at  timestamptz not null default now(),
  constraint shares_id_len   check (length(id) between 8 and 64),
  constraint shares_ct_len   check (octet_length(ct) between 13 and 8192),
  constraint shares_exp_span check (exp > created_at and exp <= created_at + interval '24 hours')
);

comment on table public.shares is
  'PassAura share links: ciphertext only. The key travels in the URL fragment and never reaches this server.';

alter table public.shares enable row level security;
revoke all on table public.shares from anon, authenticated;
-- No policies on purpose: the table is reachable only through the two functions below.

-- ------------------------------------------------------------------ rate limit (no IP stored)
create table if not exists public.share_rate (
  bucket        text        primary key,
  window_start  timestamptz not null,
  n             int         not null
);
alter table public.share_rate enable row level security;
revoke all on table public.share_rate from anon, authenticated;

create table if not exists public.share_config (
  id     int  primary key,
  secret text not null
);
insert into public.share_config (id, secret)
values (1, encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (id) do nothing;
alter table public.share_config enable row level security;
revoke all on table public.share_config from anon, authenticated;

-- ------------------------------------------------------------------ create
create or replace function public.share_create(p_id text, p_ct text, p_exp_ms bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_bytes  bytea;
  v_exp    timestamptz;
  v_secret text;
  v_ip     text;
  v_bucket text;
  v_n      int;
  v_limit  constant int := 20;   -- creates per IP per hour
begin
  if p_id is null or length(p_id) < 8 or length(p_id) > 64 or p_id !~ '^[A-Za-z0-9._-]+$' then
    return jsonb_build_object('status', 'bad-id');
  end if;

  if p_ct is null or p_ct = '' then
    return jsonb_build_object('status', 'bad-ct');
  end if;
  begin
    v_bytes := decode(p_ct, 'base64');
  exception when others then
    return jsonb_build_object('status', 'bad-ct');
  end;
  if octet_length(v_bytes) < 13 or octet_length(v_bytes) > 8192 then
    return jsonb_build_object('status', 'ct-too-large');
  end if;

  if p_exp_ms is null then
    return jsonb_build_object('status', 'exp-out-of-range');
  end if;
  v_exp := to_timestamp(p_exp_ms / 1000.0);
  if v_exp <= now() or v_exp > now() + interval '24 hours' then
    return jsonb_build_object('status', 'exp-out-of-range');
  end if;

  -- rate limit: hash(ip + daily secret), so the address itself is never written down
  select secret into v_secret from public.share_config where id = 1;
  v_ip := coalesce(
    nullif(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1), ''),
    'unknown'
  );
  v_bucket := encode(extensions.digest(v_ip || coalesce(v_secret, '') || to_char(now(), 'YYYY-MM-DD'), 'sha256'), 'hex');

  insert into public.share_rate (bucket, window_start, n)
  values (v_bucket, date_trunc('hour', now()), 1)
  on conflict (bucket) do update
    set n = case when public.share_rate.window_start = date_trunc('hour', now())
                 then public.share_rate.n + 1 else 1 end,
        window_start = date_trunc('hour', now())
  returning n into v_n;

  if v_n > v_limit then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  insert into public.shares (id, ct, exp) values (p_id, v_bytes, v_exp)
  on conflict (id) do nothing;

  return jsonb_build_object('status', 'ok', 'id', p_id, 'exp', (extract(epoch from v_exp) * 1000)::bigint);
end;
$$;

revoke all on function public.share_create(text, text, bigint) from public;
grant execute on function public.share_create(text, text, bigint) to anon;

-- ------------------------------------------------------------------ open (atomic, once)
create or replace function public.share_open(p_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ct  bytea;
  v_exp timestamptz;
  v_row record;
begin
  if p_id is null then
    return jsonb_build_object('status', 'missing');
  end if;

  -- One statement does the burn: the row is only returned if it was unopened and unexpired.
  update public.shares
     set opened_at = now()
   where id = p_id
     and opened_at is null
     and exp > now()
  returning ct, exp into v_ct, v_exp;

  if v_ct is not null then
    return jsonb_build_object(
      'status', 'ok',
      'ct', encode(v_ct, 'base64'),
      'exp', (extract(epoch from v_exp) * 1000)::bigint
    );
  end if;

  -- Nothing was burned: explain why (a plain read, no ciphertext leaves).
  select exp, opened_at into v_row from public.shares where id = p_id;
  if not found then
    return jsonb_build_object('status', 'missing');
  end if;
  if v_row.exp <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  return jsonb_build_object('status', 'opened');
end;
$$;

revoke all on function public.share_open(text) from public;
grant execute on function public.share_open(text) to anon;

-- ------------------------------------------------------------------ cleanup
create or replace function public.share_purge()
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  delete from public.shares where exp < now() - interval '1 day';
  delete from public.share_rate where window_start < now() - interval '1 day';
$$;

revoke all on function public.share_purge() from public;

-- Every 30 minutes when pg_cron is available (a day is kept after expiry so "expired" still says expired).
do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('passaura_shares_cleanup');
    exception when others then null;
    end;
    perform cron.schedule(
      'passaura_shares_cleanup',
      '*/30 * * * *',
      $cron$select public.share_purge();$cron$
    );
  end if;
end
$do$;

-- ------------------------------------------------------------------ checks (read only)
-- select count(*) from public.shares;
-- select id, octet_length(ct) as bytes, exp, opened_at from public.shares order by created_at desc limit 5;
