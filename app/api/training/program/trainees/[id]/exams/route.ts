import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { saveExam } from "@/lib/trainingProgram";

/**
 * POST /api/training/program/trainees/[id]/exams
 * ロープレ検定の採点を記録する(受けるたびに1件増える)。body: { sheet, grades: {項目番号: 採点}, notes }
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<typeof saveExam>[2];
    return saveExam(actor, params.id, body);
  });
}
