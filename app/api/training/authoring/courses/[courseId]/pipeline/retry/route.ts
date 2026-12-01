import { NextRequest } from "next/server";
import { AuthoringError, handleAuthoring, loadCourseForActor, resolveActor } from "@/lib/trainingAuthoring";
import { retryJob } from "@/lib/trainingPipeline";

/**
 * POST /api/training/authoring/courses/[courseId]/pipeline/retry
 * 止まった自動作業を、止まったところからやり直す。
 */
export async function POST(req: NextRequest, { params }: { params: { courseId: string } }) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const course = await loadCourseForActor(actor, params.courseId, { edit: true });
    if (course.role === "reviewer") throw new AuthoringError("この操作はテストの作成者のみ行えます。", 403);
    await retryJob(course.id);
    return { ok: true };
  });
}
