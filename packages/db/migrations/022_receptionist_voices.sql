-- AI receptionist voices (docs/leads-revenue-agents-plan.md, part 5).
-- mode 'one': every call uses `voice`. mode 'turns': each new call uses the next voice in `rotation`
-- (next_turn says which). The first call adds a row with all four taking turns, Helena first.
create table receptionist_settings (
  business_id uuid primary key references businesses (id) on delete cascade,
  mode        text not null default 'one' check (mode in ('one', 'turns')),
  voice       text not null check (voice in ('helena', 'andromeda', 'thalia', 'athena')),
  rotation    text[] not null default '{}'
    check (rotation <@ array['helena', 'andromeda', 'thalia', 'athena']::text[]),
  next_turn   integer not null default 0 check (next_turn >= 0),
  updated_by  uuid references users (id),
  updated_at  timestamptz not null default now()
);

-- Which voice each call used, so the calls list can compare them.
alter table receptionist_calls add column voice text check (voice is null or char_length(voice) <= 20);
