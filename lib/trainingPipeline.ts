import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  AuthoringError,
  generateAndSavePointQuestions,
  loadActiveRules,
  loadCourseById,
  loadQuestions,
  toCourseContext,
  type AuthoringCourse,
} from "@/lib/trainingAuthoring";
import { generateVideoPackage, proposeOutline } from "@/lib/trainingAuthoringAI";
import { transcribeWavBase64 } from "@/lib/transcribeAudio";
import { updateVideoText } from "@/lib/vimeoApi";
import { sendVideoPipelineNotification } from "@/lib/notify";

/**
 * 研修動画の「画面を閉じても進む」自動作業。
 *
 * 画面は、動画を Vimeo に送るのと並行して、動画の音声を1分ずつの WAV にして
 * Storage(training-audio)に預ける。預け終わったら作業を「待ち」にし、画面を閉じてよい。
 * 以降は Cloudflare の定期処理(1分ごと)が runPipelineTick を呼び、
 *   文字起こし → タイトル・説明文 → 知識ポイント → 問題
 * の順に少しずつ進める。終わったら作成者にメールで知らせる。
 *
 * 1回の定期処理で使う時間には上限を設け、作業中の印(locked_until)で同じ作業の二重実行を防ぐ。
 * 途中で落ちても、印の期限が切れれば次の定期処理が続きから再開する。
 */

export const AUDIO_BUCKET = "training-audio";
export type PipelineStatus = "staging" | "queued" | "running" | "ready" | "failed";
export type PipelineStep = "transcribe" | "package" | "outline" | "questions" | "done";

export interface PipelineJob {
  id: string;
  course_id: string;
  status: PipelineStatus;
  step: PipelineStep;
  chunk_total: number;
  chunk_done: number;
  transcript_parts: (string | null)[];
  point_count: number;
  thumbnail_copy: { headline: string; subline: string; keywords: string[] } | null;
  invitee_ids: string[];
  upload_link: string | null;
  error: string | null;
  attempts: number;
  locked_until: string | null;
  notified_at: string | null;
  updated_at: string;
}

/** 失敗したら何回までやり直すか */
const MAX_ATTEMPTS = 4;
/** 作業中の印の長さ。1回の定期処理の上限より長くする */
const LOCK_MS = 6 * 60 * 1000;
/** 文字起こしで同時に送る区切りの数 */
const TRANSCRIBE_PARALLEL = 3;
const TRANSCRIPT_HEADING = "## 動画の文字起こし";
/** 音声の区切り1つの長さ(秒)。画面側の区切りと同じ */
export const AUDIO_CHUNK_SEC = 60;
/** 音声の区切りの数の上限(3時間) */
export const MAX_AUDIO_CHUNKS = 180;

export class PipelineError extends AuthoringError {}

const NOT_READY =
  "自動作業の準備がまだです。管理者に supabase/training_pipeline_migration.sql の実行を依頼してください。";

function isMissingTable(message: string) {
  return message.includes("training_pipeline_jobs") || message.includes("does not exist");
}

export async function loadJob(courseId: string): Promise<PipelineJob | null> {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_pipeline_jobs")
    .select("*")
    .eq("course_id", courseId)
    .maybeSingle();
  if (error) return null;
  return (data as PipelineJob | null) ?? null;
}

async function updateJob(id: string, patch: Partial<PipelineJob>): Promise<void> {
  const supabase = getSupabaseServerClient();
  const { error } = await supabase
    .from("training_pipeline_jobs")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new PipelineError("作業の記録に失敗しました: " + error.message, 500);
}

/** コースの作業を用意する(無ければ作る)。設定(知識ポイントの数・招待する人)だけ変えるときにも使う */
export async function upsertJob(
  courseId: string,
  patch: Partial<Pick<PipelineJob, "point_count" | "invitee_ids" | "upload_link">>
): Promise<PipelineJob> {
  const supabase = getSupabaseServerClient();
  const existing = await loadJob(courseId);
  if (existing) {
    if (Object.keys(patch).length > 0) await updateJob(existing.id, patch);
    return { ...existing, ...patch };
  }
  const { data, error } = await supabase
    .from("training_pipeline_jobs")
    .insert({ course_id: courseId, ...patch })
    .select("*")
    .single();
  if (error || !data) {
    throw new PipelineError(error && isMissingTable(error.message) ? NOT_READY : "作業の作成に失敗しました: " + error?.message, 500);
  }
  return data as PipelineJob;
}

function decodeBase64(b64: string): Uint8Array {
  return Uint8Array.from(Buffer.from(b64, "base64"));
}

/** 画面から届いた音声の区切り(WAV)を預かる */
export async function saveAudioChunk(courseId: string, index: number, wavBase64: string): Promise<void> {
  const supabase = getSupabaseServerClient();
  const bytes = decodeBase64(wavBase64);
  const { error } = await supabase.storage
    .from(AUDIO_BUCKET)
    .upload(`${courseId}/${index}.wav`, bytes, { contentType: "audio/wav", upsert: true });
  if (error) {
    throw new PipelineError(
      error.message.includes("not found") ? NOT_READY : "音声の保存に失敗しました: " + error.message,
      500
    );
  }
}

async function removeAudio(courseId: string, total: number) {
  if (total <= 0) return;
  const supabase = getSupabaseServerClient();
  const paths = Array.from({ length: total }, (_, i) => `${courseId}/${i}.wav`);
  for (let i = 0; i < paths.length; i += 100) {
    await supabase.storage.from(AUDIO_BUCKET).remove(paths.slice(i, i + 100));
  }
}

/**
 * 作業を始める(待ちにする)。
 * - transcribe: 預けた音声(chunkTotal 個)の文字起こしから
 * - fresh: 知識ポイントから作り直す(今ある問題は消す)
 * - resume: タイトル・説明文が無ければ作り、残りの知識ポイントの問題を作る
 */
export async function startJob(
  course: AuthoringCourse,
  mode: "transcribe" | "fresh" | "resume",
  chunkTotal = 0
): Promise<PipelineJob> {
  const job = await upsertJob(course.id, {});
  if (job.status === "running" && job.locked_until && new Date(job.locked_until).getTime() > Date.now()) {
    throw new PipelineError("いま作業中です。終わるまでお待ちください。", 409);
  }
  const supabase = getSupabaseServerClient();
  if (mode === "fresh") {
    await supabase.from("training_questions").delete().eq("course_id", course.id);
    await supabase.from("training_courses").update({ outline: [] }).eq("id", course.id);
  }
  const step: PipelineStep = mode === "transcribe" ? "transcribe" : mode === "fresh" ? "outline" : "package";
  const patch: Partial<PipelineJob> = {
    status: "queued",
    step,
    error: null,
    attempts: 0,
    locked_until: null,
    notified_at: null,
  };
  if (mode === "transcribe") {
    patch.chunk_total = Math.min(MAX_AUDIO_CHUNKS, Math.max(0, Math.floor(chunkTotal)));
    patch.chunk_done = 0;
    patch.transcript_parts = [];
  }
  await updateJob(job.id, patch);
  return { ...job, ...patch } as PipelineJob;
}

/** 止まった作業を、止まったところからやり直す */
export async function retryJob(courseId: string): Promise<void> {
  const job = await loadJob(courseId);
  if (!job) throw new PipelineError("作業が見つかりません。", 404);
  await updateJob(job.id, { status: "queued", error: null, attempts: 0, locked_until: null, notified_at: null });
}

/** 文字起こしを資料ノートに入れる。前の文字起こしがあれば差し替える */
export function mergeTranscript(notes: string, transcript: string): string {
  const start = notes.indexOf(TRANSCRIPT_HEADING);
  let rest = notes;
  if (start >= 0) {
    const after = notes.indexOf("\n## ", start + TRANSCRIPT_HEADING.length);
    rest = (notes.slice(0, start) + (after >= 0 ? notes.slice(after + 1) : "")).trim();
  }
  return [rest.trim(), `${TRANSCRIPT_HEADING}\n\n${transcript}`].filter(Boolean).join("\n\n");
}

// ---------------------------------------------------------------- 作業の1単位

async function transcribeSome(job: PipelineJob, course: AuthoringCourse, deadline: number): Promise<PipelineJob> {
  const supabase = getSupabaseServerClient();
  const parts = Array.from({ length: job.chunk_total }, (_, i) => job.transcript_parts[i] ?? null);
  const todo = parts.map((p, i) => (p === null ? i : -1)).filter((i) => i >= 0);

  for (let k = 0; k < todo.length && Date.now() < deadline; k += TRANSCRIBE_PARALLEL) {
    const batch = todo.slice(k, k + TRANSCRIBE_PARALLEL);
    await Promise.all(
      batch.map(async (index) => {
        const { data, error } = await supabase.storage.from(AUDIO_BUCKET).download(`${course.id}/${index}.wav`);
        if (error || !data) {
          throw new PipelineError(
            `音声(${index + 1}分目)が見つかりません。画面から動画ファイルを選び直してください。`,
            500
          );
        }
        const b64 = Buffer.from(await data.arrayBuffer()).toString("base64");
        parts[index] = await transcribeWavBase64(b64, course.glossary);
      })
    );
    const done = parts.filter((p) => p !== null).length;
    await updateJob(job.id, { transcript_parts: parts, chunk_done: done });
    job = { ...job, transcript_parts: parts, chunk_done: done };
  }

  if (parts.some((p) => p === null)) return job;

  const transcript = parts
    .map((t, i) => (t && t.trim() ? `[${i * (AUDIO_CHUNK_SEC / 60)}分〜] ${t.trim()}` : ""))
    .filter(Boolean)
    .join("\n");
  // PDF などが同時に入ることがあるので、書く直前に読み直す
  const fresh = (await loadCourseById(course.id)) ?? course;
  if (!transcript && !fresh.source_notes.trim()) {
    throw new PipelineError("音声から言葉を聞き取れませんでした。資料のPDFか原稿を足してください。", 400);
  }
  if (transcript) {
    const { error } = await supabase
      .from("training_courses")
      .update({ source_notes: mergeTranscript(fresh.source_notes, transcript) })
      .eq("id", course.id);
    if (error) throw new PipelineError("文字起こしの保存に失敗しました: " + error.message, 500);
  }
  await removeAudio(course.id, job.chunk_total);
  await updateJob(job.id, { step: "package" });
  return { ...job, step: "package" };
}

async function makePackage(job: PipelineJob, course: AuthoringCourse): Promise<PipelineJob> {
  if (!course.source_notes.trim()) {
    throw new PipelineError("AIに渡す動画の内容がありません。資料のPDFか原稿を足してください。", 400);
  }
  // 手で書いた説明文があれば、そのまま使う(作り直しは画面の「AIで作り直す」から)
  if (!course.description?.trim()) {
    const pkg = await generateVideoPackage({
      fileName: course.name,
      sourceNotes: course.source_notes,
      currentTitle: course.name,
      keyMessage: course.key_message,
    });
    const supabase = getSupabaseServerClient();
    const { error } = await supabase
      .from("training_courses")
      .update({ name: pkg.title, description: pkg.description, target_audience: pkg.targetAudience })
      .eq("id", course.id);
    if (error) throw new PipelineError("タイトルの保存に失敗しました: " + error.message, 500);
    if (course.vimeo_uri) {
      // Vimeo への反映に失敗しても、テストづくりは止めない(画面の「Vimeo に反映」でやり直せる)
      await updateVideoText(course.vimeo_uri, pkg.title, pkg.description).catch((e) =>
        console.error("Vimeo へのタイトル反映に失敗しました:", e)
      );
    }
    await updateJob(job.id, { thumbnail_copy: pkg.thumbnail, step: "outline" });
    return { ...job, thumbnail_copy: pkg.thumbnail, step: "outline" };
  }
  await updateJob(job.id, { step: "outline" });
  return { ...job, step: "outline" };
}

async function makeOutline(job: PipelineJob, course: AuthoringCourse): Promise<PipelineJob> {
  if (course.outline.length === 0) {
    const points = await proposeOutline({
      course: toCourseContext(course),
      rules: await loadActiveRules(),
      pointCount: Math.min(40, Math.max(3, job.point_count || 10)),
    });
    const outline = points.map((p) => ({
      key: "p" + crypto.randomUUID().slice(0, 8),
      label: p.label.trim(),
      summary: p.summary.trim(),
    }));
    const supabase = getSupabaseServerClient();
    const { error } = await supabase.from("training_courses").update({ outline }).eq("id", course.id);
    if (error) throw new PipelineError("知識ポイントの保存に失敗しました: " + error.message, 500);
  }
  await updateJob(job.id, { step: "questions" });
  return { ...job, step: "questions" };
}

/** 問題がまだの知識ポイントを1つ作る。全部済んでいれば「完了」にする */
async function makeOneQuestionSet(job: PipelineJob, course: AuthoringCourse): Promise<PipelineJob> {
  const questions = await loadQuestions(course.id);
  const next = course.outline.find((p) => !questions.some((q) => q.group_key === p.key));
  if (next) {
    await generateAndSavePointQuestions(course, next.key);
    await updateJob(job.id, { attempts: 0, error: null });
    return { ...job, attempts: 0, error: null };
  }
  await updateJob(job.id, { step: "done", status: "ready", locked_until: null });
  return { ...job, step: "done", status: "ready" };
}

async function notify(job: PipelineJob, origin: string, failed?: string) {
  const supabase = getSupabaseServerClient();
  const course = await loadCourseById(job.course_id);
  if (!course?.author_employee_id) return;
  const { data: author } = await supabase
    .from("employees")
    .select("name, email")
    .eq("id", course.author_employee_id)
    .maybeSingle();
  if (author?.email) {
    await sendVideoPipelineNotification({
      to: author.email,
      authorName: author.name ?? "",
      courseName: course.name,
      url: `${origin}/training/portal/video-new?courseId=${course.id}`,
      failed,
    });
  }
  await updateJob(job.id, { notified_at: new Date().toISOString() });
}

/** 作業中の印を付けられたら true(ほかの定期処理が作業中なら false) */
async function claim(job: PipelineJob): Promise<boolean> {
  const supabase = getSupabaseServerClient();
  const now = new Date().toISOString();
  const { data } = await supabase
    .from("training_pipeline_jobs")
    .update({ status: "running", locked_until: new Date(Date.now() + LOCK_MS).toISOString(), updated_at: now })
    .eq("id", job.id)
    .in("status", ["queued", "running"])
    .or(`locked_until.is.null,locked_until.lt.${now}`)
    .select("id");
  return (data ?? []).length > 0;
}

async function processJob(job: PipelineJob, deadline: number, origin: string): Promise<string> {
  try {
    while (Date.now() < deadline && job.status !== "ready") {
      const course = await loadCourseById(job.course_id);
      if (!course) {
        await updateJob(job.id, { status: "failed", error: "テストが削除されました。", locked_until: null });
        return "course deleted";
      }
      if (course.status === "active") {
        // 先に配布が始まった(手で仕上げた)ら、それ以上は作らない
        await updateJob(job.id, { status: "ready", step: "done", locked_until: null });
        return "already published";
      }
      if (job.step === "transcribe") job = await transcribeSome(job, course, deadline);
      else if (job.step === "package") job = await makePackage(job, course);
      else if (job.step === "outline") job = await makeOutline(job, course);
      else job = await makeOneQuestionSet(job, course);
    }
    if (job.status === "ready") {
      await notify(job, origin);
      return "ready";
    }
    await updateJob(job.id, { locked_until: null });
    return `paused at ${job.step}`;
  } catch (e) {
    const message = e instanceof Error ? e.message : "不明なエラー";
    console.error(`研修動画の自動作業に失敗しました(${job.course_id}):`, e);
    const attempts = job.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await updateJob(job.id, { status: "failed", error: message, attempts, locked_until: null });
      await notify({ ...job, status: "failed" }, origin, message);
      return `failed: ${message}`;
    }
    // 少し間をあけてから、次の定期処理でやり直す
    await updateJob(job.id, {
      status: "queued",
      error: message,
      attempts,
      locked_until: new Date(Date.now() + attempts * 60 * 1000).toISOString(),
    });
    return `retry later: ${message}`;
  }
}

/**
 * 定期処理の1回分。待ち・作業中の作業を見つけ、時間の上限まで進める。
 * @param budgetMs この回で使ってよい時間
 */
export async function runPipelineTick(origin: string, budgetMs = 4 * 60 * 1000): Promise<string[]> {
  const deadline = Date.now() + budgetMs;
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_pipeline_jobs")
    .select("*")
    .in("status", ["queued", "running"])
    .order("updated_at", { ascending: true })
    .limit(5);
  if (error) {
    if (isMissingTable(error.message)) return ["pipeline table not ready"];
    throw new Error(error.message);
  }
  const done: string[] = [];
  for (const job of (data ?? []) as PipelineJob[]) {
    if (Date.now() >= deadline) break;
    if (!(await claim(job))) continue;
    done.push(`${job.course_id}: ${await processJob({ ...job, status: "running" }, deadline, origin)}`);
  }
  return done;
}

/** 画面に返す作業の状況 */
export function toJobView(job: PipelineJob | null, course: AuthoringCourse, questionPointCount: number) {
  if (!job) return null;
  return {
    status: job.status,
    step: job.step,
    chunkTotal: job.chunk_total,
    chunkDone: job.chunk_done,
    pointTotal: course.outline.length,
    pointDone: questionPointCount,
    pointCount: job.point_count,
    thumbnailCopy: job.thumbnail_copy,
    inviteeIds: job.invitee_ids ?? [],
    uploadLink: job.upload_link,
    error: job.error,
    attempts: job.attempts,
    updatedAt: job.updated_at,
  };
}
