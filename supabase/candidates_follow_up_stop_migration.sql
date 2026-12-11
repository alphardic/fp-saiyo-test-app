-- ============================================================
-- 「もう催促しない」候補者の記録(2026-12-11 田中さん)
-- 候補者管理の「フォローが必要な候補者」で、もう催促しない人にチェックを付けると、その一覧に出なくなる。
-- Supabase ダッシュボード > SQL Editor に貼り付けて実行してください。何度実行しても壊れません。
-- ============================================================

alter table public.candidates add column if not exists follow_up_stopped_at timestamptz;
alter table public.candidates add column if not exists follow_up_stopped_by text;
