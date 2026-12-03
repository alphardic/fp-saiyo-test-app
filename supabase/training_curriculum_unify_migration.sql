-- ============================================================
-- カリキュラムの一本化(「カリキュラム」と「新人研修プログラム」を1つにする)
--
-- Supabase ダッシュボード > SQL Editor に貼り付けて実行してください。
-- 何度実行しても壊れないように書いてあります。
-- 先に supabase/training_program_migration.sql を実行しておく必要があります。
--
-- これ以降、カリキュラムは training_programs で管理する(画面の呼び名は「カリキュラム」)。
-- 古い training_curricula 系のテーブルは使わない(データは残す)。
--
-- 1. 研修ごとの「次に進む条件」と「期限」
-- 2. 受講者ごとの「土日に入る研修を平日にずらす」
-- ============================================================

-- test: テストに合格したら / ok: 指導者が総合OKを付けたら / exam: 検定に合格したら / none: 条件なし
-- null のときは研修の種類から決める(小テスト以外のテスト→test、ロープレ→ok、検定→exam、ほか→none)
alter table public.training_program_entries
  add column if not exists gate text,
  add column if not exists due_days integer;

alter table public.training_trainees
  add column if not exists weekend_shift boolean not null default false;
