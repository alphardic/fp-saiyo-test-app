import { NextRequest } from "next/server";
import { AuthoringError, handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { rewriteTranscriptForTraining } from "@/lib/trainingAuthoringAI";
import { loadSlideVideo, updateSlideVideo } from "@/lib/slideVideo";

/**
 * POST /api/training/authoring/slide-videos/[id]/rewrite
 * 元の文字起こし(Zoom など)を、AI が研修用の文章に書き換える。結果は「確認待ち」として保存し、
 * 作業者が画面で読んで直し、「この内容で確定する」を押してから原稿づくりに使う。
 * body: { raw }(元の文字起こし。保存もする)
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const row = await loadSlideVideo(actor, params.id);
    const body = (await req.json().catch(() => ({}))) as { raw?: string };
    const raw = (body.raw ?? row.transcript_raw).trim();
    if (!raw) throw new AuthoringError("元の文字起こしを入れてください。", 400);
    if (raw.length > 200000) throw new AuthoringError("文字起こしが長すぎます(20万字まで)。2回に分けてください。", 400);

    const result = await rewriteTranscriptForTraining({ raw, title: row.title, keyMessage: row.key_message });
    await updateSlideVideo(actor, row.id, {
      transcriptRaw: raw,
      transcript: result.text.trim(),
      transcriptStatus: "draft",
      transcriptNotes: result.notes,
    });
    return { text: result.text.trim(), notes: result.notes };
  });
}
