-- Sign-in sessions and MFA challenges (plan Section 5). Passwords and MFA secrets stay with the
-- auth provider (Supabase in staging and live); this table only says who is signed in.
-- The browser holds a random token in an HTTP-only cookie; only its SHA-256 hash is stored here,
-- so a copy of the database cannot be used to sign in.
create table auth_sessions (
  token_hash     text primary key,
  kind           text not null check (kind in ('session', 'mfa_challenge')),
  user_id        uuid not null references users (id) on delete cascade,
  csrf_token     text,                         -- sessions only; sent back in X-CSRF-Token on writes
  provider_state jsonb not null default '{}',  -- what the auth provider needs to finish MFA
  attempts       smallint not null default 0,  -- wrong MFA codes on this challenge
  created_at     timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  expires_at     timestamptz not null
);
create index auth_sessions_user_idx on auth_sessions (user_id);
create index auth_sessions_expires_idx on auth_sessions (expires_at);
