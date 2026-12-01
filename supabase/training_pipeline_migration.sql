-- ============================================================
-- 研修動画の「画面を閉じても進む」自動作業と、待ち時間に入れておける項目
--
-- Supabase ダッシュボード > SQL Editor に貼り付けて実行してください。
-- 何度実行しても壊れないように書いてあります。
-- 先に training_video_migration.sql と training_curriculum_migration.sql を実行しておく必要があります。
--
-- 1. training_courses に「伝えたいこと」「用語集」「ロープレの判定観点」を足す
-- 2. training_curriculum_items に「何日目か」を足す
-- 3. 自動作業の進み具合 training_pipeline_jobs(コースに1件)
-- 4. 文字起こし待ちの音声を置く Storage バケット training-audio(非公開)
-- ============================================================

alter table public.training_courses
  add column if not exists key_message text,
  add column if not exists glossary text,
  add column if not exists roleplay_points text;

alter table public.training_curriculum_items
  add column if not exists day_label text;

create table if not exists public.training_pipeline_jobs (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.training_courses(id) on delete cascade,
  -- staging: 画面から音声を預けている途中 / queued: 待ち / running: 作業中 / ready: 完了 / failed: 止まった
  status text not null default 'staging',
  -- transcribe → package → outline → questions → done
  step text not null default 'transcribe',
  -- 音声の区切り(1分ずつ)の数と、文字にできた区切りの数
  chunk_total integer not null default 0,
  chunk_done integer not null default 0,
  -- 区切りごとの文字起こし(区切りの番号順の配列)
  transcript_parts jsonb not null default '[]'::jsonb,
  -- 知識ポイントの数の目安
  point_count integer not null default 10,
  -- AIが作ったサムネイルの文言 {headline, subline, keywords}
  thumbnail_copy jsonb,
  -- 配布を始めたときに招待する社員の id
  invitee_ids uuid[] not null default '{}',
  -- Vimeo へのアップロード先(画面を開き直したときに続きから送るため)
  upload_link text,
  error text,
  attempts integer not null default 0,
  -- 作業中の印。この時刻までは別の定期処理が同じ作業を始めない
  locked_until timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id)
);

create index if not exists idx_training_pipeline_jobs_status
  on public.training_pipeline_jobs(status);

alter table public.training_pipeline_jobs enable row level security;

drop policy if exists "admins can read training_pipeline_jobs" on public.training_pipeline_jobs;
create policy "admins can read training_pipeline_jobs"
  on public.training_pipeline_jobs for select using (public.is_admin());

-- 文字起こし待ちの音声(1分ずつの WAV)。読み書きはサーバーの service role のみ
insert into storage.buckets (id, name, public)
values ('training-audio', 'training-audio', false)
on conflict (id) do nothing;
