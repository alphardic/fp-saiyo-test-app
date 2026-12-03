import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { getTrainerToday } from "@/lib/trainingProgram";

export const dynamic = "force-dynamic";

/** GET /api/training/program/today 指導者が今日チェックする研修と、昨日からの振り返り */
export async function GET(req: NextRequest) {
  return handleAuthoring(async () => getTrainerToday(await resolveActor(req)));
}
