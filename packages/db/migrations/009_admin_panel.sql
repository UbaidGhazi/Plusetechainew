-- Admin panel (docs/dashboards-plan.md, step 4).

-- MFA state per person. The dev sign-in reads it; with Supabase it mirrors the verified factor.
-- No MFA secrets are stored here.
alter table users add column mfa_enabled boolean not null default false;

-- A person who must use MFA and has none sets it up during sign-in (a short-lived setup challenge).
alter table auth_sessions drop constraint auth_sessions_kind_check;
alter table auth_sessions add constraint auth_sessions_kind_check check (kind in ('session', 'mfa_challenge', 'mfa_setup'));

-- Plans and pricing: admins add new versions; the newest version of a plan is the one new
-- subscriptions and plan changes use. Businesses keep the version they are on.
alter table plans add column created_at timestamptz not null default now();

-- Why a request was approved or rejected, shown to the admin team.
alter table change_requests add column decision_note text;
