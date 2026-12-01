import { NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  AuthoringError,
  handleAuthoring,
  isAllowedEmail,
  loadCourseForActor,
  loadQuestions,
  resolveActor,
} from "@/lib/trainingAuthoring";
import { loadJob, toJobView, upsertJob } from "@/lib/trainingPipeline";

type Params = { params: { courseId: string } };

/**
 * GET /api/training/authoring/courses/[courseId]/pipeline
 * 研修動画の自動作業(文字起こし〜問題作成)の進み具合と、待ち時間に入れておける項目を返す。
 * ?employees=1 なら、招待できる社員の一覧も返す。
 */
export async function GET(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const course = await loadCourseForActor(actor, params.courseId, { edit: false });
    const [job, questions] = await Promise.all([loadJob(course.id), loadQuestions(course.id)]);
    const pointDone = course.outline.filter((p) => questions.some((q) => q.group_key === p.key)).length;

    let employees: { id: string; name: string }[] | undefined;
    if (req.nextUrl.searchParams.get("employees") === "1") {
      const supabase = getSupabaseServerClient();
      const { data } = await supabase.from("employees").select("id, name, email").not("email", "is", null);
      employees = (data ?? [])
        .filter((e) => e.email && isAllowedEmail(String(e.email).toLowerCase()))
        .map((e) => ({ id: e.id as string, name: e.name as string }))
        .sort((a, b) => a.name.localeCompare(b.name, "ja"));
    }

    const supabase = getSupabaseServerClient();
    const { data: dueRow } = await supabase.from("training_courses").select("due_date").eq("id", course.id).maybeSingle();

    return {
      job: toJobView(job, course, pointDone),
      settings: {
        keyMessage: course.key_message ?? "",
        glossary: course.glossary ?? "",
        roleplayPoints: course.roleplay_points ?? "",
        dueDate: (dueRow as { due_date?: string | null } | null)?.due_date ?? "",
      },
      employees,
    };
  });
}

/**
 * PATCH /api/training/authoring/courses/[courseId]/pipeline
 * 待ち時間に入れておける項目を保存する。送られた項目だけ変える。
 * body: { keyMessage?, glossary?, roleplayPoints?, dueDate?, pointCount?, inviteeIds? }
 */
export async function PATCH(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    const actor = await resolveActor(req);
    const course = await loadCourseForActor(actor, params.courseId, { edit: false });
    if (course.role === "reviewer") throw new AuthoringError("この操作はテストの作成者のみ行えます。", 403);
    const body = (await req.json().catch(() => ({}))) as {
      keyMessage?: string;
      glossary?: string;
      roleplayPoints?: string;
      dueDate?: string | null;
      pointCount?: number;
      inviteeIds?: string[];
    };

    const update: Record<string, unknown> = {};
    if (body.keyMessage !== undefined) update.key_message = body.keyMessage.trim().slice(0, 2000) || null;
    if (body.glossary !== undefined) update.glossary = body.glossary.trim().slice(0, 2000) || null;
    if (body.roleplayPoints !== undefined) update.roleplay_points = body.roleplayPoints.trim().slice(0, 4000) || null;
    if (body.dueDate !== undefined) {
      const due = body.dueDate?.trim() || null;
      if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new AuthoringError("期限の日付が読み取れません。", 400);
      update.due_date = due;
    }
    if (Object.keys(update).length > 0) {
      const supabase = getSupabaseServerClient();
      const { error } = await supabase.from("training_courses").update(update).eq("id", course.id);
      if (error) {
        throw new AuthoringError(
          /key_message|glossary|roleplay_points/.test(error.message)
            ? "保存する準備がまだです。管理者に supabase/training_pipeline_migration.sql の実行を依頼してください。"
            : "保存に失敗しました: " + error.message,
          500
        );
      }
    }

    const jobPatch: { point_count?: number; invitee_ids?: string[] } = {};
    if (body.pointCount !== undefined) jobPatch.point_count = Math.min(40, Math.max(3, Math.round(body.pointCount)));
    if (body.inviteeIds !== undefined) {
      jobPatch.invitee_ids = Array.from(new Set(body.inviteeIds.filter((id) => typeof id === "string"))).slice(0, 500);
    }
    if (Object.keys(jobPatch).length > 0) await upsertJob(course.id, jobPatch);
    return { ok: true };
  });
}
