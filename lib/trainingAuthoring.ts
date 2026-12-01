import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/adminAuth";
import {
  AuthoringAIError,
  generateQuestionsForPoint,
  type CourseContext,
  type OutlinePoint,
  type QuestionDraft,
} from "@/lib/trainingAuthoringAI";

export const ALLOWED_EMAIL_DOMAINS = ["alpha-fp.com", "peoples-connect.com"];

export class AuthoringError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type CourseStatus = "draft" | "pending" | "rejected" | "active" | "archived";

export interface AuthoringCourse {
  id: string;
  name: string;
  description: string | null;
  target_audience: string | null;
  source_notes: string;
  outline: OutlinePoint[];
  variants_per_point: number;
  status: CourseStatus;
  author_employee_id: string | null;
  review_comment: string | null;
  submitted_at: string | null;
  decided_at: string | null;
  decided_by: string | null;
  created_at: string;
  /** 研修動画(Vimeoのプレーヤーの URL)。training_video_migration.sql の実行前は undefined */
  video_url?: string | null;
  /** アプリからアップロードした Vimeo 動画の uri("/videos/123")。training_curriculum_migration.sql の実行前は undefined */
  vimeo_uri?: string | null;
  /** 作成者が一番伝えたいこと・文字起こし用の用語集・ロープレの判定観点。training_pipeline_migration.sql の実行前は undefined */
  key_message?: string | null;
  glossary?: string | null;
  roleplay_points?: string | null;
}

export interface AuthoringQuestion extends QuestionDraft {
  id: string;
  group_key: string;
  group_label: string;
  sort_order: number;
}

const COURSE_COLUMNS =
  "id, name, description, target_audience, source_notes, outline, variants_per_point, status, author_employee_id, review_comment, submitted_at, decided_at, decided_by, created_at";

/**
 * 作問APIの操作者。
 * - 社員: 社員用ポータル(/training/portal)でログインし、Authorization ヘッダー + x-portal: 1 で識別する
 * - 管理者: 通常の管理画面ログイン(Authorization ヘッダーのみ)で識別する
 */
export type Actor =
  | { kind: "author"; employeeId: string; name: string; email: string | null }
  | { kind: "admin"; name: string };

/** テストに対する操作者の立場。owner=作成者、reviewer=確認を頼まれた人 */
export type CourseRole = "owner" | "reviewer" | "admin";

export type CourseWithRole = AuthoringCourse & { role: CourseRole };

export function isAllowedEmail(email: string): boolean {
  return ALLOWED_EMAIL_DOMAINS.some((d) => email.endsWith("@" + d));
}

export async function resolveActor(req: NextRequest): Promise<Actor> {
  if (req.headers.get("x-portal") === "1") {
    return resolvePortalUser(req);
  }

  const adminResult = await requireAdmin(req);
  if (adminResult instanceof NextResponse) {
    throw new AuthoringError("ログインが必要です。", adminResult.status);
  }
  return { kind: "admin", name: adminResult.email ?? "管理者" };
}

async function resolvePortalUser(req: NextRequest): Promise<Actor> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new AuthoringError("ログインしてください。", 401);

  const supabase = getSupabaseServerClient();
  const { data: userData, error } = await supabase.auth.getUser(token);
  const email = userData?.user?.email?.toLowerCase();
  if (error || !email) {
    throw new AuthoringError("ログインの有効期限が切れました。もう一度ログインしてください。", 401);
  }
  if (!isAllowedEmail(email)) {
    throw new AuthoringError("会社のメールアドレスでログインしてください。", 403);
  }

  const employee = await findEmployeeByEmail(email);
  if (employee) {
    return { kind: "author", employeeId: employee.id, name: employee.name, email };
  }
  const metaName = (userData.user?.user_metadata?.name as string | undefined)?.trim();
  const created = await findOrCreateEmployee(metaName || email.split("@")[0], email);
  return { kind: "author", employeeId: created.id, name: metaName || email, email };
}

export async function findEmployeeByEmail(
  email: string
): Promise<{ id: string; name: string; email: string | null } | null> {
  const supabase = getSupabaseServerClient();
  const { data } = await supabase
    .from("employees")
    .select("id, name, email")
    .ilike("email", email.replace(/[%_\\]/g, "\\$&"))
    .limit(1);
  return data?.[0] ?? null;
}

/**
 * コースを1件読み込む(権限の確認はしない。定期処理など、操作者がいない処理用)。
 * 後から足した列の SQL を実行する前でも開けるよう、失敗したら列を減らして取り直す。
 */
export async function loadCourseById(courseId: string): Promise<AuthoringCourse | null> {
  const supabase = getSupabaseServerClient();
  for (const extra of [
    ", video_url, vimeo_uri, key_message, glossary, roleplay_points",
    ", video_url, vimeo_uri",
    ", video_url",
    "",
  ]) {
    const result = await supabase
      .from("training_courses")
      .select(COURSE_COLUMNS + extra)
      .eq("id", courseId)
      .maybeSingle();
    if (!result.error) return (result.data as unknown as AuthoringCourse | null) ?? null;
  }
  return null;
}

/**
 * コースを読み込み、操作者に権限があるか確認する。
 * - 作成者: 自分が作ったコース。編集は作成中・差し戻し中のみ
 * - 確認者: 確認を頼まれたコースの閲覧。allowReviewer の操作(問題の指摘・手直し)だけ、作成中なら可
 * - 管理者: すべて閲覧可。編集は配布中以外(承認待ちの修正も可)
 */
export async function loadCourseForActor(
  actor: Actor,
  courseId: string,
  opts: { edit: boolean; allowReviewer?: boolean }
): Promise<CourseWithRole> {
  const supabase = getSupabaseServerClient();
  const c = await loadCourseById(courseId);
  if (!c) throw new AuthoringError("テストが見つかりません。", 404);
  let role: CourseRole;
  if (actor.kind === "admin") {
    role = "admin";
  } else if (c.author_employee_id === actor.employeeId) {
    role = "owner";
  } else {
    const { data: review } = await supabase
      .from("training_course_reviewers")
      .select("id")
      .eq("course_id", c.id)
      .eq("reviewer_employee_id", actor.employeeId)
      .maybeSingle();
    if (!review) throw new AuthoringError("このテストを見る権限がありません。", 403);
    role = "reviewer";
  }

  if (opts.edit) {
    if (role === "reviewer" && !opts.allowReviewer) {
      throw new AuthoringError("この操作はテストの作成者のみ行えます。", 403);
    }
    if (!editableStatuses(role).includes(c.status)) {
      throw new AuthoringError(
        c.status === "pending"
          ? "承認申請中のため編集できません。"
          : "配布中のテストは編集できません。",
        409
      );
    }
  }
  return { ...c, role };
}

export function editableStatuses(role: CourseRole): CourseStatus[] {
  return role === "admin" ? ["draft", "pending", "rejected"] : ["draft", "rejected"];
}

export async function loadQuestions(courseId: string): Promise<AuthoringQuestion[]> {
  const supabase = getSupabaseServerClient();
  const { data } = await supabase
    .from("training_questions")
    .select("id, group_key, group_label, sort_order, question, choices, answer, explanation, created_at")
    .eq("course_id", courseId)
    .eq("status", "active")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  return (data ?? []) as AuthoringQuestion[];
}

export async function loadActiveRules(): Promise<string[]> {
  const supabase = getSupabaseServerClient();
  const { data } = await supabase
    .from("training_authoring_rules")
    .select("rule")
    .eq("active", true)
    .order("created_at", { ascending: true });
  return (data ?? []).map((r) => r.rule as string);
}

/** 抽出された作問ルールを保存する。空文字なら何もしない。 */
export async function saveLesson(
  lesson: string,
  actor: Actor,
  courseId: string
): Promise<string | null> {
  if (!lesson) return null;
  const supabase = getSupabaseServerClient();
  const { data } = await supabase
    .from("training_authoring_rules")
    .insert({ rule: lesson, source: "feedback", created_by: actor.name, source_course_id: courseId })
    .select("id")
    .single();
  return (data?.id as string | undefined) ?? null;
}

export function toCourseContext(course: AuthoringCourse): CourseContext {
  return {
    name: course.name,
    description: course.description,
    targetAudience: course.target_audience,
    sourceNotes: course.source_notes,
    keyMessage: course.key_message ?? null,
  };
}

export function toDraft(q: AuthoringQuestion): QuestionDraft {
  return { question: q.question, choices: q.choices, answer: q.answer, explanation: q.explanation };
}

/** 空白・全角/半角の違いを無視して氏名を比較するための正規化 */
const normalizeName = (s: string) => s.replace(/[\s　]/g, "").toLowerCase();

/**
 * 自己登録時の既存社員との突き合わせ:
 *   1) メールアドレス完全一致 → その社員
 *   2) 氏名一致 → その社員。メール未登録なら今回の値で補完
 *   3) どちらも無ければ新規作成
 */
export async function findOrCreateEmployee(name: string, email: string): Promise<{ id: string }> {
  const supabase = getSupabaseServerClient();
  const { data: allEmployees } = await supabase.from("employees").select("id, name, email");

  const byEmail = (allEmployees ?? []).find((e) => (e.email ?? "").toLowerCase() === email);
  if (byEmail) return { id: byEmail.id };

  const nameMatches = (allEmployees ?? []).filter(
    (e) => normalizeName(e.name) === normalizeName(name)
  );
  const match = nameMatches.find((e) => !e.email) ?? nameMatches[0] ?? null;
  if (match) {
    if (!match.email) {
      await supabase.from("employees").update({ email }).eq("id", match.id);
    }
    return { id: match.id };
  }

  const { data: created, error } = await supabase
    .from("employees")
    .insert({ name, email, invited_by: "self-registration" })
    .select("id")
    .single();
  if (error || !created) {
    throw new AuthoringError("登録に失敗しました: " + (error?.message ?? ""), 500);
  }
  return created;
}

/** 作問APIの共通エラーハンドリング */
export async function handleAuthoring(fn: () => Promise<unknown>): Promise<NextResponse> {
  try {
    const result = await fn();
    return NextResponse.json(result ?? { ok: true });
  } catch (e) {
    if (e instanceof AuthoringError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    if (e instanceof AuthoringAIError) {
      return NextResponse.json({ error: e.message }, { status: 502 });
    }
    console.error("作問APIでエラーが発生しました:", e);
    const message = e instanceof Error ? e.message : "";
    return NextResponse.json(
      { error: "予期しないエラーが発生しました。" + (message ? `(${message.slice(0, 200)})` : "") },
      { status: 500 }
    );
  }
}

/**
 * 1つの知識ポイントの問題(パターン違い)をAIに作らせて保存する。既存の問題があれば置き換える。
 * 画面からの「作り直し」と、研修動画の自動作業の両方から使う。
 */
export async function generateAndSavePointQuestions(
  course: AuthoringCourse,
  pointKey: string,
  instruction?: string
): Promise<number> {
  const pointIndex = course.outline.findIndex((p) => p.key === pointKey);
  if (pointIndex < 0) throw new AuthoringError("知識ポイントが見つかりません。", 404);
  const point = course.outline[pointIndex];
  const questions = await loadQuestions(course.id);

  const drafts = await generateQuestionsForPoint({
    course: toCourseContext(course),
    rules: await loadActiveRules(),
    outline: course.outline,
    point,
    variants: course.variants_per_point,
    otherQuestions: questions
      .filter((q) => q.group_key !== point.key)
      .map((q) => ({ label: q.group_label, question: toDraft(q) })),
    instruction: instruction?.trim() || undefined,
  });

  const supabase = getSupabaseServerClient();
  const oldIds = questions.filter((q) => q.group_key === point.key).map((q) => q.id);
  const { error } = await supabase.from("training_questions").insert(
    drafts.map((d) => ({
      course_id: course.id,
      group_key: point.key,
      group_label: point.label,
      sort_order: pointIndex + 1,
      question: d.question,
      choices: d.choices,
      answer: d.answer,
      explanation: d.explanation,
    }))
  );
  if (error) throw new AuthoringError("問題の保存に失敗しました: " + error.message, 500);
  if (oldIds.length > 0) {
    await supabase.from("training_questions").delete().in("id", oldIds);
  }
  return drafts.length;
}
