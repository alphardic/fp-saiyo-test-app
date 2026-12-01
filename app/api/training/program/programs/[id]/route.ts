import { NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import {
  deleteProgram,
  getProgram,
  listCompanyEmployees,
  listItems,
  requireManager,
  saveProgram,
} from "@/lib/trainingProgram";

type Params = { params: { id: string } };

/** GET /api/training/program/programs/[id] プログラムの中身と、編集に使う一覧(研修一覧・社員・テスト) */
export async function GET(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    await requireManager(await resolveActor(req));
    const supabase = getSupabaseServerClient();
    const [program, items, employees, { data: courses }] = await Promise.all([
      getProgram(params.id),
      listItems(),
      listCompanyEmployees(),
      supabase.from("training_courses").select("id, name, status").in("status", ["active", "draft"]).order("name"),
    ]);
    return { program, items, employees, courses: courses ?? [] };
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
