import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { createTrainee, requireManager } from "@/lib/trainingProgram";

/** POST /api/training/program/trainees 新人を登録する。body: { programId, employeeId, startDate, trainerId? } */
export async function POST(req: NextRequest) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    await requireManager(actor);
    const body = (await req.json().catch(() => ({}))) as {
      programId?: string;
      employeeId?: string;
      startDate?: string;
      trainerId?: string | null;
    };
    return { id: await createTrainee(body, actor.name) };
  });
}
