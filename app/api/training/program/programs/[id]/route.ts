import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import {
  deleteProgram,
  getProgram,
  listCompanyEmployees,
  listCourseParts,
  listItems,
  requireManager,
  saveProgram,
} from "@/lib/trainingProgram";

type Params = { params: { id: string } };

/** GET /api/training/program/programs/[id] カリキュラムの中身と、組み立てに使う部品(研修一覧・アプリのテスト)と社員 */
export async function GET(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    await requireManager(await resolveActor(req));
    const [program, items, employees, courses] = await Promise.all([
      getProgram(params.id),
      listItems(),
      listCompanyEmployees(),
      listCourseParts(),
    ]);
    return { program, items, employees, courses };
  });
}

/** PUT /api/training/program/programs/[id] 名前・説明・中身をまとめて保存する。body: { name?, description?, entries? } */
export async function PUT(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    await requireManager(await resolveActor(req));
    const body = (await req.json().catch(() => ({}))) as {
      name?: string;
      description?: string | null;
      entries?: Record<string, unknown>[];
    };
    await saveProgram(params.id, body);
    return { program: await getProgram(params.id) };
  });
}

/** DELETE /api/training/program/programs/[id] */
export async function DELETE(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    await requireManager(await resolveActor(req));
    await deleteProgram(params.id);
    return { ok: true };
  });
}
