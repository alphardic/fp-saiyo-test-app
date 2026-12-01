import { NextRequest } from "next/server";
import { AuthoringError, handleAuthoring, loadCourseForActor, resolveActor } from "@/lib/trainingAuthoring";
import { MAX_AUDIO_CHUNKS, saveAudioChunk } from "@/lib/trainingPipeline";

/** 1回に受け付ける音声の上限(16kHz・モノラル・16bit の WAV で約3分) */
const MAX_WAV_BYTES = 6 * 1024 * 1024;

/**
 * POST /api/training/authoring/courses/[courseId]/pipeline/audio
 * 画面で1分ずつに分けた動画の音声(WAV)を預かる。文字起こしは定期処理が行う。
 * body: { index: number, wav: "<base64>" }
 */
export async function POST(req: NextRequest, { params }: { params: { courseId: string } }) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const course = await loadCourseForActor(actor, params.courseId, { edit: true });
    const body = (await req.json().catch(() => ({}))) as { index?: number; wav?: string };
    const index = Number(body.index);
    if (!Number.isInteger(index) || index < 0 || index >= MAX_AUDIO_CHUNKS) {
      throw new AuthoringError("音声の番号が正しくありません。", 400);
    }
    if (!body.wav) throw new AuthoringError("音声がありません。", 400);
    if (body.wav.length * 0.75 > MAX_WAV_BYTES) throw new AuthoringError("音声が長すぎます。", 400);
    await saveAudioChunk(course.id, index, body.wav);
    return { ok: true };
  });
}
