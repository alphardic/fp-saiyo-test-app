-- ============================================================
-- 新人研修の管理(これまでスプレッドシート「研修計画」で管理していたもの)
--
-- Supabase ダッシュボード > SQL Editor に貼り付けて実行してください。
-- 何度実行しても壊れないように書いてあります。
--
-- training_items             研修一覧(マスタ)。大項目・中項目・小項目・教材・担当・動画
-- training_programs          研修プログラム(スケジュールの型。例: 新人研修 標準8週間)
-- training_program_entries   プログラムの中身。入社日から何日目に、何をするか
-- training_trainees          新人(どのプログラムを、いつから、誰が主に見るか)
-- training_trainee_checks    指導者のチェック(実施・ロープレの観点・総合OK・一言)
-- training_reflections       本人の振り返りログ(できたこと・ズレたこと・明日1つ直すこと)
-- training_exam_results      ロープレ検定(商談1〜3回目)の採点
-- ============================================================

create table if not exists public.training_items (
  id uuid primary key default gen_random_uuid(),
  category text,            -- 大項目(知識・スキル・実践)
  section text,             -- 中項目
  title text not null,      -- 小項目
  materials text,           -- 教材
  owner_name text,          -- 担当(社員として登録されていない人も書けるよう文字でも持つ)
  owner_employee_id uuid references public.employees(id) on delete set null,
  video_url text,
  course_id uuid references public.training_courses(id) on delete set null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.training_programs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.training_program_entries (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.training_programs(id) on delete cascade,
  -- 入社日を0日目として、何日目か(土日も数える。スプレッドシートと同じ)
  day_no integer not null default 0,
  -- 表示用の区切り(「初日」「2週目」など)
  day_label text,
  -- lecture 研修 / self_study 自習 / test 小テスト / roleplay ロープレ・自己練習
  -- exam ロープレ検定 / accompany 同行 / report レポート / task 課題
  kind text not null default 'lecture',
  title text not null,
  content text,
  check_points text,        -- 判定観点
  item_id uuid references public.training_items(id) on delete set null,
  owner_employee_id uuid references public.employees(id) on delete set null,
  video_url text,
  course_id uuid references public.training_courses(id) on delete set null,
  exam_sheet text,          -- ロープレ検定のシート(shodan1 / shodan2 / shodan3)
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.training_trainees (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.training_programs(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete cascade,
  start_date date not null,
  -- 主に見る指導者(全部の研修をチェックできる)
  trainer_employee_id uuid references public.employees(id) on delete set null,
  -- 本人用ページのリンク
  token uuid not null default gen_random_uuid(),
  status text not null default 'active',   -- active / graduated / archived
  created_by text,
  created_at timestamptz not null default now(),
  unique (token)
);

create table if not exists public.training_trainee_checks (
  id uuid primary key default gen_random_uuid(),
  trainee_id uuid not null references public.training_trainees(id) on delete cascade,
  entry_id uuid not null references public.training_program_entries(id) on delete cascade,
  done boolean not null default false,
  -- ロープレの観点 {"止まらない": true, ...}
  roleplay jsonb not null default '{}'::jsonb,
  overall_ok boolean not null default false,
  comment text,
  checked_by text,
  checked_at timestamptz not null default now(),
  unique (trainee_id, entry_id)
);

create table if not exists public.training_reflections (
  id uuid primary key default gen_random_uuid(),
  trainee_id uuid not null references public.training_trainees(id) on delete cascade,
  day_no integer not null,
  did text,
  gap text,
  fix_tomorrow text,
  updated_at timestamptz not null default now(),
  unique (trainee_id, day_no)
);

create table if not exists public.training_exam_results (
  id uuid primary key default gen_random_uuid(),
  trainee_id uuid not null references public.training_trainees(id) on delete cascade,
  sheet text not null,      -- shodan1 / shodan2 / shodan3
  -- {"1": "良い", "2": "条件付き", ...}
  grades jsonb not null default '{}'::jsonb,
  notes text,
  passed boolean not null default false,
  evaluated_by text,
  created_at timestamptz not null default now()
);

create index if not exists idx_training_program_entries_program on public.training_program_entries(program_id, day_no);
create index if not exists idx_training_trainee_checks_trainee on public.training_trainee_checks(trainee_id);
create index if not exists idx_training_reflections_trainee on public.training_reflections(trainee_id);
create index if not exists idx_training_exam_results_trainee on public.training_exam_results(trainee_id);

-- 読み書きはサーバー(API Route)経由のみ。管理者だけ直接参照できる
do $$
declare t text;
begin
  foreach t in array array['training_items','training_programs','training_program_entries','training_trainees',
                           'training_trainee_checks','training_reflections','training_exam_results'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "admins can read %s" on public.%I', t, t);
    execute format('create policy "admins can read %s" on public.%I for select using (public.is_admin())', t, t);
  end loop;
end $$;
