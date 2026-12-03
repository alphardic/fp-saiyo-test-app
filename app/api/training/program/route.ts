import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { getWatchlist, isManager, listCompanyEmployees, listPrograms, listTraineesFor } from "@/lib/trainingProgram";

export const dynamic = "force-dynamic";

/**
 * GET /api/training/program
 * カリキュラム管理のトップ: 操作者の立場、カリキュラムの一覧(受講中の人数・中身の割合)、
 * 気にかけたい人、見られる受講者。?employees=1 なら社員の一覧も返す(割り当て画面用)。
 */
export async function GET(req: NextRequest) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const manager = await isManager(actor);
    const withEmployees = req.nextUrl.searchParams.get("employees") === "1";
    return {
      name: actor.name,
      manager,
      programs: await listPrograms(),
      watchlist: manager ? await getWatchlist(actor) : [],
      trainees: await listTraineesFor(actor, manager),
      employees: manager && withEmployees ? await listCompanyEmployees() : [],
    };
  });
}
