-- ============================================================
-- カリキュラムを作れる人(管理者でなくても、カリキュラムの組み立て・招待・進み具合を使える社員)
--
-- Supabase ダッシュボード > SQL Editor に貼り付けて実行してください。
-- 何度実行しても壊れないように書いてあります。
-- 登録・解除は、社員用ポータルの「② カリキュラムを組む」画面で管理者が行う。
-- ============================================================

create table if not exists public.training_curriculum_editors (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  added_by text,
  created_at timestamptz not null default now()
);

alter table public.training_curriculum_editors enable row level security;
drop policy if exists "admins can read training_curriculum_editors" on public.training_curriculum_editors;
create policy "admins can read training_curriculum_editors"
  on public.training_curriculum_editors for select using (public.is_admin());
