import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { ProgramError, createProgram, getProgram, requireManager, saveProgram } from "@/lib/trainingProgram";

/**
 * POST /api/training/program/programs
 * カリキュラムを作る。body: { name, description?, copyFrom? }(copyFrom を渡すと、そのカリキュラムの中身を写す)
 */
export async function POST(req: NextRequest) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    await requireManager(actor);
    const body = (await req.json().catch(() => ({}))) as { name?: string; description?: string; copyFrom?: string };
    const name = body.name?.trim();
    if (!name) throw new ProgramError("カリキュラム名を入力してください。", 400);
    const id = await createProgram(name.slice(0, 200), body.description?.trim() || null, actor.name);
    if (body.copyFrom) {
      const source = await getProgram(body.copyFrom);
      await saveProgram(id, {
        entries: source.entries.map(({ id: _id, program_id: _p, ...rest }) => rest as unknown as Record<string, unknown>),
      });
    }
    return { id };
  });
}
