import { getSupabaseServerClient } from "@/lib/supabase/server";
import { AuthoringError, loadCourseById, type Actor } from "@/lib/trainingAuthoring";
import { startJob } from "@/lib/trainingPipeline";

/**
 * スライド(PDF)と文字起こしから研修動画を作る(作りかけの管理と、読み上げ)。
 *
 * 流れ: PDF を Storage(training-slides)に置く → 画面でページの画像と文字を取り出し、AIがスライドごとの原稿を作る
 * → 画面で原稿を手直し → 読み上げ(Google Text-to-Speech)→ 画面(PC の Chrome)で動画に組み立てる
 * → いつもの「動画から作る」と同じく Vimeo に送り、原稿を資料にして AI がタイトル・テストを作る。
 *
 * 読み上げの鍵は Cloudflare の Secret `GOOGLE_TTS_API_KEY`。
 */

export const SLIDE_BUCKET = "training-slides";
export const DEFAULT_VOICE = "ja-JP-Chirp3-HD-Kore";
/** 選べる声(どれも女性の声) */
export const VOICES = ["ja-JP-Chirp3-HD-Kore", "ja-JP-Chirp3-HD-Aoede", "ja-JP-Chirp3-HD-Leda"];

export class SlideVideoError extends AuthoringError {}

const NOT_READY =
  "スライドから動画を作る準備がまだです。管理者に supabase/training_slide_video_migration.sql の実行を依頼してください。";

export interface SlideRow {
  page: number;
  text: string;
  narration: string;
}

export interface SlideVideoRow {
  id: string;
  author_employee_id: string | null;
  title: string;
  /** 研修用に書き換えた(作業者が確定した)文章。原稿づくりに使う */
  transcript: string;
  /** 元の文字起こし(Zoom など) */
  transcript_raw: string;
  /** none: まだ / draft: 書き換え済み・確認待ち / confirmed: 作業者が確定 */
  transcript_status: "none" | "draft" | "confirmed";
  /** AIからの確認事項 */
  transcript_notes: string[];
  key_message: string | null;
  pdf_path: string | null;
  page_count: number;
  slides: SlideRow[];
  voice: string;
  speaking_rate: number;
  course_id: string | null;
  created_at: string;
  updated_at: string;
}

const COLUMNS =
  "id, author_employee_id, title, transcript, transcript_raw, transcript_status, transcript_notes, key_message, pdf_path, page_count, slides, voice, speaking_rate, course_id, created_at, updated_at";

function requireAuthor(actor: Actor): string {
  if (actor.kind !== "author") throw new SlideVideoError("社員用ページからログインしてください。", 400);
  return actor.employeeId;
}

export async function listMySlideVideos(actor: Actor) {
  const me = requireAuthor(actor);
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_slide_videos")
    .select("id, title, page_count, course_id, updated_at")
    .eq("author_employee_id", me)
    .order("updated_at", { ascending: false });
  if (error) throw new SlideVideoError(error.message.includes("training_slide_videos") ? NOT_READY : error.message, 500);
  return data ?? [];
}

export async function createSlideVideo(actor: Actor, title: string): Promise<string> {
  const me = requireAuthor(actor);
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_slide_videos")
    .insert({ author_employee_id: me, title: title.trim().slice(0, 200) })
    .select("id")
    .single();
  if (error || !data) {
    throw new SlideVideoError(error?.message.includes("training_slide_videos") ? NOT_READY : "作成に失敗しました。", 500);
  }
  return data.id as string;
}

export async function loadSlideVideo(actor: Actor, id: string): Promise<SlideVideoRow> {
  const me = requireAuthor(actor);
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new SlideVideoError("見つかりません。", 404);
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.from("training_slide_videos").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new SlideVideoError(error.message, 500);
  if (!data) throw new SlideVideoError("見つかりません。", 404);
  const row = data as SlideVideoRow;
  if (row.author_employee_id !== me) throw new SlideVideoError("この動画を開く権限がありません。", 403);
  return { ...row, speaking_rate: Number(row.speaking_rate) || 1 };
}

export async function updateSlideVideo(
  actor: Actor,
  id: string,
  body: {
    title?: string;
    transcript?: string;
    transcriptRaw?: string;
    transcriptStatus?: "none" | "draft" | "confirmed";
    transcriptNotes?: string[];
    keyMessage?: string | null;
    slides?: SlideRow[];
    pageCount?: number;
    pdfPath?: string | null;
    voice?: string;
    speakingRate?: number;
  }
): Promise<void> {
  const row = await loadSlideVideo(actor, id);
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.title !== undefined) update.title = body.title.trim().slice(0, 200);
  if (body.transcript !== undefined) update.transcript = body.transcript.slice(0, 200000);
  if (body.transcriptRaw !== undefined) update.transcript_raw = body.transcriptRaw.slice(0, 400000);
  if (body.transcriptStatus !== undefined) {
    update.transcript_status = ["none", "draft", "confirmed"].includes(body.transcriptStatus) ? body.transcriptStatus : "none";
  }
  if (body.transcriptNotes !== undefined) update.transcript_notes = body.transcriptNotes.slice(0, 50).map((n) => String(n).slice(0, 500));
  if (body.keyMessage !== undefined) update.key_message = body.keyMessage?.trim().slice(0, 2000) || null;
  if (body.pageCount !== undefined) update.page_count = Math.max(0, Math.min(300, Math.round(body.pageCount)));
  if (body.pdfPath !== undefined) {
    if (body.pdfPath && !body.pdfPath.startsWith(`${row.id}/`)) throw new SlideVideoError("PDFの場所が正しくありません。", 400);
    update.pdf_path = body.pdfPath;
  }
  if (body.voice !== undefined) update.voice = VOICES.includes(body.voice) ? body.voice : DEFAULT_VOICE;
  if (body.speakingRate !== undefined) update.speaking_rate = Math.min(1.3, Math.max(0.8, Number(body.speakingRate) || 1));
  if (body.slides !== undefined) {
    update.slides = body.slides.slice(0, 300).map((s, i) => ({
      page: Number.isInteger(s.page) ? s.page : i + 1,
      text: String(s.text ?? "").slice(0, 4000),
      narration: String(s.narration ?? "").slice(0, 3000),
    }));
  }
  const supabase = getSupabaseServerClient();
  const { error } = await supabase.from("training_slide_videos").update(update).eq("id", row.id);
  if (error) throw new SlideVideoError("保存に失敗しました: " + error.message, 500);
}

export async function deleteSlideVideo(actor: Actor, id: string): Promise<void> {
  const row = await loadSlideVideo(actor, id);
  const supabase = getSupabaseServerClient();
  if (row.pdf_path) await supabase.storage.from(SLIDE_BUCKET).remove([row.pdf_path]);
  await supabase.from("training_slide_videos").delete().eq("id", row.id);
}

/** PDF を画面から直接 Storage に送るための、期限付きのアップロード先 */
export async function pdfUploadUrl(actor: Actor, id: string) {
  const row = await loadSlideVideo(actor, id);
  const path = `${row.id}/slides-${Date.now()}.pdf`;
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.storage.from(SLIDE_BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new SlideVideoError("PDFの保存先を用意できませんでした: " + (error?.message ?? ""), 500);
  return { path, token: data.token, signedUrl: data.signedUrl };
}

/** 保存してある PDF を読むための、期限付きの URL(1時間) */
export async function pdfDownloadUrl(row: SlideVideoRow): Promise<string | null> {
  if (!row.pdf_path) return null;
  const supabase = getSupabaseServerClient();
  const { data } = await supabase.storage.from(SLIDE_BUCKET).createSignedUrl(row.pdf_path, 3600);
  return data?.signedUrl ?? null;
}

// ---------------------------------------------------------------- 読み上げ

/** 読み上げで読み間違えやすいものを直す(前回の研修動画で使った直し方) */
export function prepareForSpeech(text: string): string {
  return text
    .replace(/[一-龥々ァ-ヶー]+《([^》]+)》/g, "$1") // 漢字《よみ》→ よみ
    .replace(/〜|~/g, "から")
    .replace(/S&P500/g, "エスアンドピー500")
    .replace(/NISA/g, "ニーサ")
    .replace(/iDeCo/gi, "イデコ")
    .replace(/[→⇒]/g, "、")
    .replace(/\s+/g, " ")
    .trim();
}

/** 長い文は TTS が受け付けないので、文(。?!)ごと、長ければ読点で分ける */
export function splitForSpeech(text: string, limit = 55): string[] {
  const sentences = text.split(/(?<=[。？！?!])/).map((s) => s.trim()).filter(Boolean);
  const out: string[] = [];
  for (const s of sentences) {
    if (s.length <= limit) {
      out.push(s);
      continue;
    }
    let rest = s;
    while (rest.length > limit) {
      const cut = rest.lastIndexOf("、", limit);
      const at = cut > 10 ? cut + 1 : limit; // 読点が無ければ、そのまま区切る
      out.push(rest.slice(0, at));
      rest = rest.slice(at);
    }
    if (rest) out.push(rest);
  }
  return out;
}

async function synthesizeOne(text: string, voice: string, rate: number): Promise<string> {
  const key = process.env.GOOGLE_TTS_API_KEY;
  if (!key) {
    throw new SlideVideoError(
      "読み上げの準備がまだです。Cloudflare の Secret に GOOGLE_TTS_API_KEY を登録してください。",
      500
    );
  }
  const res = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: "ja-JP", name: voice },
      audioConfig: { audioEncoding: "MP3", speakingRate: rate, sampleRateHertz: 24000 },
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { audioContent?: string; error?: { message?: string } };
  if (!res.ok || !data.audioContent) {
    const detail = data.error?.message ?? res.statusText;
    if (res.status === 403 || res.status === 401) {
      throw new SlideVideoError(`読み上げの鍵が使えません(${res.status})。GOOGLE_TTS_API_KEY と、Text-to-Speech API が有効かを確認してください: ${detail}`, 500);
    }
    throw new SlideVideoError(`読み上げに失敗しました(${res.status}): ${detail}`, 502);
  }
  return data.audioContent;
}

/** 1枚分の原稿を読み上げ、文ごとの MP3(base64)を順番どおりに返す */
export async function synthesizeNarration(text: string, voice: string, rate: number): Promise<string[]> {
  const pieces = splitForSpeech(prepareForSpeech(text));
  if (pieces.length === 0) return [];
  if (pieces.length > 120) throw new SlideVideoError("1枚の原稿が長すぎます。2枚に分けてください。", 400);
  const v = VOICES.includes(voice) ? voice : DEFAULT_VOICE;
  const r = Math.min(1.3, Math.max(0.8, rate || 1));
  const out: string[] = new Array(pieces.length);
  let next = 0;
  const worker = async () => {
    while (next < pieces.length) {
      const i = next++;
      out[i] = await synthesizeOne(pieces[i], v, r);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, pieces.length) }, worker));
  return out;
}

// ---------------------------------------------------------------- 仕上げ

/**
 * 動画を Vimeo に送り終えたあと: 原稿と文字起こしをテストの資料にし、AI の自動作業(タイトル → 知識ポイント → 問題)を始める。
 * 動画の音声は原稿そのものなので、文字起こしは飛ばす。
 */
export async function finishSlideVideo(actor: Actor, id: string, courseId: string): Promise<void> {
  const row = await loadSlideVideo(actor, id);
  const course = await loadCourseById(courseId);
  if (!course || course.author_employee_id !== row.author_employee_id) {
    throw new SlideVideoError("テストが見つかりません。", 404);
  }
  const narration = row.slides
    .filter((s) => s.narration.trim())
    .map((s) => `[スライド${s.page}] ${s.narration.trim()}`)
    .join("\n");
  const slideText = row.slides
    .filter((s) => s.text.trim())
    .map((s) => `[スライド${s.page}] ${s.text.trim().replace(/\s+/g, " ")}`)
    .join("\n");
  const notes = [
    `## 動画の読み上げ原稿\n\n${narration}`,
    slideText ? `## スライドの文字\n\n${slideText}` : "",
    row.transcript.trim() ? `## 話した内容の文字起こし(参考)\n\n${row.transcript.trim().slice(0, 30000)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const supabase = getSupabaseServerClient();
  const { error } = await supabase
    .from("training_courses")
    .update({ source_notes: notes, ...(row.key_message ? { key_message: row.key_message } : {}) })
    .eq("id", courseId);
  if (error) throw new SlideVideoError("資料の保存に失敗しました: " + error.message, 500);
  await supabase.from("training_slide_videos").update({ course_id: courseId, updated_at: new Date().toISOString() }).eq("id", row.id);

  const fresh = await loadCourseById(courseId);
  if (fresh) await startJob(fresh, "resume");
}
