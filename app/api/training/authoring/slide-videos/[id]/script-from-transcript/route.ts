import { NextRequest } from "next/server";
import { AuthoringError, handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { generateSlidesFromTranscript } from "@/lib/trainingAuthoringAI";
import { loadSlideVideo, updateSlideVideo } from "@/lib/slideVideo";

/**
 * POST /api/training/authoring/slide-videos/[id]/script-from-transcript
 * スライドが無いとき: 確定した文字起こしから、AI がスライド(見出し・箇条書き)と読み上げ原稿を作って保存する。
 * スライドの文字は「1行目が見出し、2行目から『・』の箇条書き」の形で slides[].text に入れる(画面がこの形で描く)。
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const row = await loadSlideVideo(actor, params.id);
    if (!row.transcript.trim()) throw new AuthoringError("先に文字起こしを入れて、確定してください。", 400);
    if (row.transcript_raw.trim() && row.transcript_status !== "confirmed") {
      throw new AuthoringError("先に、研修用に書き換えた文字起こしを確認して「この内容で確定する」を押してください。", 400);
    }
    const result = await generateSlidesFromTranscript({
      transcript: row.transcript,
      title: row.title,
      keyMessage: row.key_message,
    });
    const slides = result.slides.slice(0, 40).map((s, i) => ({
      page: i + 1,
      text: [s.title.trim(), ...s.bullets.slice(0, 5).map((b) => `・${b.trim().replace(/^[・\-•]\s*/, "")}`)].join("\n"),
      narration: s.narration.trim(),
    }));
    await updateSlideVideo(actor, row.id, {
      slides,
      pageCount: slides.length,
      pdfPath: null,
      ...(row.title.trim() ? {} : { title: result.title }),
    });
    return { slides, title: row.title.trim() || result.title };
  });
}
