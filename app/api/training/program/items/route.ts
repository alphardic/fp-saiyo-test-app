import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { listCompanyEmployees, listItems, requireManager, saveItem } from "@/lib/trainingProgram";

/** GET /api/training/program/items 研修一覧(マスタ)と、担当に選べる社員 */
export async function GET(req: NextRequest) {
  return handleAuthoring(async () => {
    await requireManager(await resolveActor(req));
    return { items: await listItems(), employees: await listCompanyEmployees() };
  });
}

/** POST /api/training/program/items 研修を1つ足す */
export async function POST(req: NextRequest) {
  return handleAuthoring(async () => {
    await requireManager(await resolveActor(req));
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return { id: await saveItem(null, body) };
  });
}
