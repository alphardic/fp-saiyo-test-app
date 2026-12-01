import { NextRequest } from "next/server";
import { handleAuthoring } from "@/lib/trainingAuthoring";
import { saveReflection } from "@/lib/trainingProgram";

/**
 * POST /api/training/trainee/[token]/reflections
 * 新人本人の振り返りを保存する(その日の分を上書き)。body: { dayNo, did, gap, fixTomorrow }
 */
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  return handleAuthoring(async () => {
    const body = (await req.json().catch(() => ({}))) as Parameters<typeof saveReflection>[1];
    await saveReflection(params.token, body);
    return { ok: true };
  });
}
