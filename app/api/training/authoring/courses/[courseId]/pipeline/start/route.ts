import { NextRequest } from "next/server";
import { AuthoringError, handleAuthoring, loadCourseForActor, resolveActor } from "@/lib/trainingAuthoring";
import { startJob } from "@/lib/trainingPipeline";

/**
 * POST /api/training/authoring/courses/[courseId]/pipeline/start
 * 自動作業を始める。始めたあとは画面を閉じてよい(1分ごとの定期処理が進める)。
 * body: { mode: "transcribe" | "fresh" | "resume", chunkTotal?: number }
 * - transcribe: 預けた音声(chunkTotal 個)の文字起こしから
 * - fresh: 知識ポイントから作り直す(今ある問題は消える)
 * - resume: 残りの知識ポイントの問題を作る
 */
export async function POST(req: NextRequest, { params }: { params: { courseId: string } }) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const course = await loadCourseForActor(actor, params.courseId, { edit: true });
    if (course.role === "reviewer") throw new AuthoringError("この操作はテストの作成者のみ行えます。", 403);
    const body = (await req.json().catch(() => ({}))) as { mode?: string; chunkTotal?: number };
    const mode = body.mode === "fresh" || body.mode === "resume" ? body.mode : "transcribe";
    if (mode === "transcribe" && !(Number(body.chunkTotal) > 0)) {
      throw new AuthoringError("音声がありません。", 400);
    }
    if (mode !== "transcribe" && !course.source_notes.trim()) {
      throw new AuthoringError("先に動画の文字起こしか資料を入れてください。", 400);
    }
    await startJob(course, mode, Number(body.chunkTotal) || 0);
    return { ok: true };
  });
}
