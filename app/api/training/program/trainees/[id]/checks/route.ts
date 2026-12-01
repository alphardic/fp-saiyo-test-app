import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { saveCheck } from "@/lib/trainingProgram";

/**
 * POST /api/training/program/trainees/[id]/checks
 * 指導者のチェックを保存する。body: { entryId, done, roleplay: {観点: bool}, overallOk, comment }
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<typeof saveCheck>[2];
    await saveCheck(actor, params.id, body);
    return { ok: true };
  });
}
