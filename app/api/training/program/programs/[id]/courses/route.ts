import { NextRequest } from "next/server";
import { ProgramError, addCourseToProgram, requireManager } from "@/lib/trainingProgram";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";

/**
 * POST /api/training/program/programs/[id]/courses
 * アプリのテストを、カリキュラムの指定の日に足す(研修動画から作る画面から)。body: { courseId, dayNo }(dayNo は0始まり)
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handleAuthoring(async () => {
    await requireManager(await resolveActor(req));
    const body = (await req.json().catch(() => ({}))) as { courseId?: string; dayNo?: number };
    if (!body.courseId) throw new ProgramError("テストを指定してください。", 400);
    await addCourseToProgram(params.id, body.courseId, Number(body.dayNo ?? 0));
    return { ok: true };
  });
}
