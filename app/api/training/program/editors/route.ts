import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import {
  addCurriculumEditors,
  getEditorStanding,
  listCompanyEmployees,
  listCurriculumEditorLog,
  listCurriculumEditors,
  removeCurriculumEditor,
  requireEditorManager,
  type EditorRole,
} from "@/lib/trainingProgram";

/**
 * 「作れる人の設定」(カリキュラムを作れる人)。2段: 管理者が「まとめ役」を、まとめ役が「メンバー」を指定する。
 * GET ?check=1: この画面を使えるかだけ返す(メニューの表示用)
 * GET: 一覧・選べる社員・記録 / POST: { employeeIds, role } を追加 / DELETE ?employeeId= で外す
 */
async function view(req: NextRequest) {
  const actor = await resolveActor(req);
  const standing = await requireEditorManager(actor);
  return {
    standing,
    me: actor.kind === "author" ? actor.employeeId : null,
    editors: await listCurriculumEditors(),
    log: await listCurriculumEditorLog(),
  };
}

export async function GET(req: NextRequest) {
  return handleAuthoring(async () => {
    if (req.nextUrl.searchParams.get("check") === "1") {
      const standing = await getEditorStanding(await resolveActor(req));
      return { canManage: standing === "admin" || standing === "lead" };
    }
    return { ...(await view(req)), employees: await listCompanyEmployees() };
  });
}

export async function POST(req: NextRequest) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const body = (await req.json().catch(() => ({}))) as { employeeIds?: string[]; role?: string };
    const role: EditorRole = body.role === "lead" ? "lead" : "member";
    await addCurriculumEditors(actor, body.employeeIds ?? [], role);
    return view(req);
  });
}

export async function DELETE(req: NextRequest) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    await removeCurriculumEditor(actor, req.nextUrl.searchParams.get("employeeId") ?? "");
    return view(req);
  });
}
