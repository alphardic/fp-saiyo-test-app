-- ============================================================
-- カリキュラムを作れる人を2段に分ける(まとめ役 → メンバー)+ 追加・解除の記録
--
-- まとめ役(lead): 管理者が指定する。メンバーを指定・解除できる
-- メンバー(member): まとめ役(または管理者)が指定する。カリキュラムの作業はできるが、人を指定することはできない
-- これまでに登録されていた人は、すべて「まとめ役」になる。
--
-- Supabase ダッシュボード > SQL Editor に貼り付けて実行してください。何度実行しても壊れません。
-- ============================================================

alter table public.training_curriculum_editors
  add column if not exists role text not null default 'lead';
alter table public.training_curriculum_editors
  add column if not exists added_by_employee_id uuid references public.employees(id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'training_curriculum_editors_role_check') then
    alter table public.training_curriculum_editors
      add constraint training_curriculum_editors_role_check check (role in ('lead', 'member'));
  end if;
end $$;

create table if not exists public.training_curriculum_editor_log (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('add', 'remove')),
  role text not null check (role in ('lead', 'member')),
  target_employee_id uuid references public.employees(id) on delete set null,
  target_name text not null,
  actor_name text not null,
  actor_employee_id uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists training_curriculum_editor_log_created_idx
  on public.training_curriculum_editor_log (created_at desc);

alter table public.training_curriculum_editor_log enable row level security;
drop policy if exists "admins can read training_curriculum_editor_log" on public.training_curriculum_editor_log;
create policy "admins can read training_curriculum_editor_log"
  on public.training_curriculum_editor_log for select using (public.is_admin());
