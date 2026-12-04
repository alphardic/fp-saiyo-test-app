import { NextRequest } from "next/server";
import { AuthoringError, handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { finishSlideVideo } from "@/lib/slideVideo";

/**
 * POST /api/training/authoring/slide-videos/[id]/finish
 * 動画を Vimeo に送り終えたら呼ぶ。原稿をテストの資料にして、AI の自動作業(タイトル・問題づくり)を始める。
 * body: { courseId }
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handleAuthoring(async () => {
    const body = (await req.json().catch(() => ({}))) as { courseId?: string };
    if (!body.courseId) throw new AuthoringError("テストを指定してください。", 400);
    await finishSlideVideo(await resolveActor(req), params.id, body.courseId);
    return { ok: true };
  });
}
