import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { isManager, listCompanyEmployees, listPrograms, listTraineesFor } from "@/lib/trainingProgram";

export const dynamic = "force-dynamic";

/**
 * GET /api/training/program
 * 新人研修の管理のトップ: 操作者の立場、見られる新人、(研修責任者なら)プログラムと社員の一覧。
 */
export async function GET(req: NextRequest) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const manager = await isManager(actor);
    const trainees = await listTraineesFor(actor, manager);
    return {
      name: actor.name,
      manager,
      trainees,
      programs: manager ? await listPrograms() : [],
      employees: manager ? await listCompanyEmployees() : [],
    };
  });
}
