import { NextRequest } from "next/server";
import { handleAuthoring } from "@/lib/trainingAuthoring";
import { getTraineeForSelf } from "@/lib/trainingProgram";

export const dynamic = "force-dynamic";

/** GET /api/training/trainee/[token] 新人本人用: 自分の予定・指導者のチェック・振り返り・検定結果 */
export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  return handleAuthoring(async () => getTraineeForSelf(params.token));
}
