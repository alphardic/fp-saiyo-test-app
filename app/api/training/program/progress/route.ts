import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { getProgressBoard } from "@/lib/trainingProgram";

export const dynamic = "force-dynamic";

/** GET /api/training/program/progress?program=<id> 全員の進み具合(人 × 週・検定) */
export async function GET(req: NextRequest) {
  return handleAuthoring(async () =>
    getProgressBoard(await resolveActor(req), req.nextUrl.searchParams.get("program"))
  );
}
