import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { createTrainees, requireManager } from "@/lib/trainingProgram";

/**
 * POST /api/training/program/trainees
 * カリキュラムを人に割り当てる(複数人まとめて)。本人と指導者にメールでリンクを送る。
 * body: { programId, employeeIds[], startDate, trainerId?, weekendShift?, notifyTrainee?, notifyTrainer? }
 */
export async function POST(req: NextRequest) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    await requireManager(actor);
    const body = (await req.json().catch(() => ({}))) as Parameters<typeof createTrainees>[0];
    return createTrainees(body, actor.name, req.nextUrl.origin);
  });
}
