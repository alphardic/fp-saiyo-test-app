-- ============================================================
-- スライド(PDF)と文字起こしから研修動画を作る
--
-- Supabase ダッシュボード > SQL Editor に貼り付けて実行してください。
-- 何度実行しても壊れないように書いてあります。
--
-- training_slide_videos  作りかけの動画(スライドごとの読み上げ原稿)
-- Storage training-slides スライドのPDF(非公開。画面からは期限付きのURLで読み書きする)
-- ============================================================

create table if not exists public.training_slide_videos (
  id uuid primary key default gen_random_uuid(),
  author_employee_id uuid references public.employees(id) on delete set null,
  title text not null default '',
  -- 話した内容の文字起こし(貼り付け)
  transcript text not null default '',
  key_message text,
  -- Storage training-slides の中の PDF の場所と、ページ数
  pdf_path text,
  page_count integer not null default 0,
  -- [{ "page": 1, "text": "スライドの文字", "narration": "読み上げ原稿" }, ...]
  slides jsonb not null default '[]'::jsonb,
  voice text not null default 'ja-JP-Chirp3-HD-Kore',
  speaking_rate numeric not null default 1.0,
  -- 動画にしてアップロードしたあとのテスト
  course_id uuid references public.training_courses(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_training_slide_videos_author on public.training_slide_videos(author_employee_id);

alter table public.training_slide_videos enable row level security;
drop policy if exists "admins can read training_slide_videos" on public.training_slide_videos;
create policy "admins can read training_slide_videos"
  on public.training_slide_videos for select using (public.is_admin());

insert into storage.buckets (id, name, public)
values ('training-slides', 'training-slides', false)
on conflict (id) do nothing;

-- ------------------------------------------------------------
-- Zoom などの文字起こしを、AIが研修用の文章に書き換え、作業者が確認して確定する
-- transcript には「研修用に書き換えた(確定した)文章」、transcript_raw には元の文字起こしを入れる
-- transcript_status: none(まだ)/ draft(書き換え済み・確認待ち)/ confirmed(作業者が確定)
-- transcript_notes: AIからの確認事項 ["聞き取れなかった言葉…", ...]
-- ------------------------------------------------------------
alter table public.training_slide_videos
  add column if not exists transcript_raw text not null default '',
  add column if not exists transcript_status text not null default 'none',
  add column if not exists transcript_notes jsonb not null default '[]'::jsonb;
