-- Wout iPhone widget: paste into Supabase Dashboard → SQL Editor → New query → Run. Safe to re-run.
-- One row per person who turned their widget on. The app writes a small summary after each save;
-- the widget reads that summary with the row's private link. It never touches user_state.

create table if not exists public.wout_widgets (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- 244 random bits, always made here: people can't choose or change it.
  token   text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  look    text not null default 'next glacier auto' check (length(look) <= 80),
  summary jsonb not null check (jsonb_typeof(summary) = 'object' and octet_length(summary::text) <= 20000)
);

alter table public.wout_widgets enable row level security;

drop policy if exists "own widget" on public.wout_widgets;
create policy "own widget" on public.wout_widgets
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.wout_widgets from public, anon, authenticated;
grant select, delete on public.wout_widgets to authenticated;
grant insert (user_id, look, summary) on public.wout_widgets to authenticated;
grant update (look, summary) on public.wout_widgets to authenticated;

-- What the widget calls (no sign-in): only the exact link returns anything, and only that summary.
create or replace function public.wout_widget(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('look', w.look, 'summary', w.summary)
    from public.wout_widgets w
   where w.token = p_token;
$$;

revoke all on function public.wout_widget(text) from public;
grant execute on function public.wout_widget(text) to anon, authenticated;

-- Let the API see the new table and function right away.
notify pgrst, 'reload schema';
