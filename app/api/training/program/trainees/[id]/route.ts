import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { deleteTrainee, getTraineeForStaff, requireManager, updateTrainee } from "@/lib/trainingProgram";

type Params = { params: { id: string } };

/** GET /api/training/program/trainees/[id] 新人1人の予定・チェック・振り返り・検定(指導者・研修責任者向け) */
export async function GET(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => getTraineeForStaff(await resolveActor(req), params.id));
}

/** PATCH /api/training/program/trainees/[id] 入社日・指導者・状態を変える。body: { startDate?, trainerId?, status? } */
export async function PATCH(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    await requireManager(await resolveActor(req));
    const body = (await req.json().catch(() => ({}))) as {
      startDate?: string;
      trainerId?: string | null;
      status?: string;
      weekendShift?: boolean;
    };
    await updateTrainee(params.id, body);
    return { ok: true };
  });
}

/** DELETE /api/training/program/trainees/[id] 新人の登録を消す(チェック・振り返りも消える) */
export async function DELETE(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    await requireManager(await resolveActor(req));
    await deleteTrainee(params.id);
    return { ok: true };
  });
}
