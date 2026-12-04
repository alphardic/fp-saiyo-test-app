import { NextRequest } from "next/server";
import { AuthoringError, handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { generateSlideNarration } from "@/lib/trainingAuthoringAI";
import { loadSlideVideo, updateSlideVideo } from "@/lib/slideVideo";

/** 画像を付けるのは先頭から何枚まで(多すぎると AI に一度に渡せない) */
const MAX_IMAGES = 60;

/**
 * POST /api/training/authoring/slide-videos/[id]/script
 * スライド(ページごとの文字と画像)と、保存してある文字起こしから、AI がスライドごとの読み上げ原稿を作って保存する。
 * body: { pages: [{ page, text, image? }] }(image は JPEG の base64)
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const row = await loadSlideVideo(actor, params.id);
    const body = (await req.json().catch(() => ({}))) as { pages?: { page: number; text: string; image?: string }[] };
    const pages = (body.pages ?? []).slice(0, 300);
    if (pages.length === 0) throw new AuthoringError("先にスライドのPDFを選んでください。", 400);
    // 元の文字起こしがあるのに、作業者がまだ確認していない(研修用に書き換えた文章を確定していない)
    if (row.transcript_raw.trim() && row.transcript_status !== "confirmed") {
      throw new AuthoringError("先に、研修用に書き換えた文字起こしを確認して「この内容で確定する」を押してください。", 400);
    }

    const result = await generateSlideNarration({
      title: row.title,
      transcript: row.transcript,
      keyMessage: row.key_message,
      slides: pages.map((p, i) => ({
        page: p.page,
        text: String(p.text ?? "").slice(0, 3000),
        imageBase64: i < MAX_IMAGES && p.image ? p.image : undefined,
      })),
    });
    const byPage = new Map(result.slides.map((s) => [s.page, s.narration.trim()]));
    const slides = pages.map((p) => ({ page: p.page, text: String(p.text ?? ""), narration: byPage.get(p.page) ?? "" }));
    await updateSlideVideo(actor, row.id, {
      slides,
      pageCount: pages.length,
      ...(row.title.trim() ? {} : { title: result.title }),
    });
    return { slides, title: row.title.trim() || result.title };
  });
}
