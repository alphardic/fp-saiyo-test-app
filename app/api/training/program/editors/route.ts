import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import {
  ProgramError,
  addCurriculumEditors,
  isAdminActor,
  listCompanyEmployees,
  listCurriculumEditors,
  removeCurriculumEditor,
} from "@/lib/trainingProgram";

/**
 * カリキュラムを作れる人(部長・課長など)。登録・解除は管理画面の管理者だけ。
 * GET: 一覧と、選べる社員 / POST: { employeeIds } を登録 / DELETE ?employeeId= で解除
 */
async function requireAdmin(req: NextRequest) {
  const actor = await resolveActor(req);
  if (!(await isAdminActor(actor))) {
    throw new ProgramError("カリキュラムを作れる人の登録は、管理者だけができます。", 403);
  }
  return actor;
}

export async function GET(req: NextRequest) {
  return handleAuthoring(async () => {
    await requireAdmin(req);
    return { editors: await listCurriculumEditors(), employees: await listCompanyEmployees() };
  });
}

export async function POST(req: NextRequest) {
  return handleAuthoring(async () => {
    const actor = await requireAdmin(req);
    const body = (await req.json().catch(() => ({}))) as { employeeIds?: string[] };
    await addCurriculumEditors(body.employeeIds ?? [], actor.name);
    return { editors: await listCurriculumEditors() };
  });
}

export async function DELETE(req: NextRequest) {
  return handleAuthoring(async () => {
    await requireAdmin(req);
    await removeCurriculumEditor(req.nextUrl.searchParams.get("employeeId") ?? "");
    return { editors: await listCurriculumEditors() };
  });
}
