import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { deleteItem, requireManager, saveItem } from "@/lib/trainingProgram";

type Params = { params: { id: string } };

/** PATCH /api/training/program/items/[id] 研修一覧の1行を直す */
export async function PATCH(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    await requireManager(await resolveActor(req));
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return { id: await saveItem(params.id, body) };
  });
}

/** DELETE /api/training/program/items/[id] */
export async function DELETE(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    await requireManager(await resolveActor(req));
    await deleteItem(params.id);
    return { ok: true };
  });
}
