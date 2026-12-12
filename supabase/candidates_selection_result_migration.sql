-- ============================================================
-- 候補者の選考結果(2026-12-12 田中さん 13C 14B 15A)
-- 候補者管理の一覧の「結果」で、不採用・辞退を記録する。空なら未決定。入社は今までどおり hired_employee_id で表す。
-- Supabase ダッシュボード > SQL Editor に貼り付けて実行してください。何度実行しても壊れません。
-- ============================================================

alter table public.candidates add column if not exists selection_result text;
alter table public.candidates add column if not exists selection_result_at timestamptz;
alter table public.candidates add column if not exists selection_result_by text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'candidates_selection_result_check') then
    alter table public.candidates
      add constraint candidates_selection_result_check check (selection_result is null or selection_result in ('rejected', 'declined'));
  end if;
end $$;
