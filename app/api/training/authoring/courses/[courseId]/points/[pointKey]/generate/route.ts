import { NextRequest } from "next/server";
import {
  generateAndSavePointQuestions,
  handleAuthoring,
  loadCourseForActor,
  resolveActor,
} from "@/lib/trainingAuthoring";

/**
 * POST /api/training/authoring/courses/[courseId]/points/[pointKey]/generate
 * 1つの知識ポイントの問題(パターン違い)をAIに作らせる。既存の問題があれば作り直す。
 * 画面側は知識ポイントごとに順番にこのAPIを呼び、進み具合を表示する。
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { courseId: string; pointKey: string } }
) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const course = await loadCourseForActor(actor, params.courseId, { edit: true });
    const body = (await req.json().catch(() => ({}))) as { instruction?: string };
    const count = await generateAndSavePointQuestions(course, params.pointKey, body.instruction);
    return { ok: true, count };
  });
}
