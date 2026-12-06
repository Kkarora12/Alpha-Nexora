-- QuantEdge paper-trading cloud sync -- run this once in the Supabase SQL editor.
--
-- One row per user holding their whole paper account as JSON, plus a version
-- counter used for safe multi-device saves (compare-and-set).

create table if not exists public.paper_accounts (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  state      jsonb       not null,
  version    integer     not null default 1 check (version >= 1),
  updated_at timestamptz not null default now()
);

-- Row-level security: users can only ever touch their own row.
alter table public.paper_accounts enable row level security;

drop policy if exists "paper_accounts_select_own" on public.paper_accounts;
create policy "paper_accounts_select_own" on public.paper_accounts
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "paper_accounts_insert_own" on public.paper_accounts;
create policy "paper_accounts_insert_own" on public.paper_accounts
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "paper_accounts_update_own" on public.paper_accounts;
create policy "paper_accounts_update_own" on public.paper_accounts
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "paper_accounts_delete_own" on public.paper_accounts;
create policy "paper_accounts_delete_own" on public.paper_accounts
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- The anonymous (signed-out) role gets nothing.
revoke all on public.paper_accounts from anon;
grant select, insert, update, delete on public.paper_accounts to authenticated;
