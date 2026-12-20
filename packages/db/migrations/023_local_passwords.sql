-- Sign-in with our own passwords (no Supabase yet). Each person sets their password from a one-time
-- link: an invitation when their account is added, or a reset they ask for. Passwords are stored
-- only as scrypt hashes; links only as SHA-256 hashes of the token in the email.
alter table users add column password_hash text check (password_hash is null or password_hash like 'scrypt$%');
alter table users add column password_set_at timestamptz;
-- Each person's own authenticator secret (base32), set when they turn two-step sign-in on.
alter table users add column mfa_secret text check (mfa_secret is null or mfa_secret ~ '^[A-Z2-7]{16,64}$');

create table password_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users (id) on delete cascade,
  token_hash  text not null unique,
  purpose     text not null check (purpose in ('invite', 'reset')),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index password_tokens_user_idx on password_tokens (user_id);
