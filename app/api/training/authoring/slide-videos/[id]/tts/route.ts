import { NextRequest } from "next/server";
import { AuthoringError, handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { loadSlideVideo, synthesizeNarration } from "@/lib/slideVideo";

/**
 * POST /api/training/authoring/slide-videos/[id]/tts
 * 1枚分の原稿を読み上げる。body: { text }
 * 返り値: { audio: [MP3 の base64, ...] }(文ごと。画面でつなげて使う)
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handleAuthoring(async () => {
    const row = await loadSlideVideo(await resolveActor(req), params.id);
    const body = (await req.json().catch(() => ({}))) as { text?: string };
    const text = (body.text ?? "").trim();
    if (!text) return { audio: [] };
    if (text.length > 3000) throw new AuthoringError("1枚の原稿は3000字までです。", 400);
    return { audio: await synthesizeNarration(text, row.voice, row.speaking_rate) };
  });
}
