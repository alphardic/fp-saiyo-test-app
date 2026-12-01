import { getSupabaseServerClient } from "@/lib/supabase/server";
import { AuthoringError, isAllowedEmail, type Actor } from "@/lib/trainingAuthoring";
import {
  ENTRY_KINDS,
  ROLEPLAY_POINTS,
  entryDate,
  findExamSheet,
  isExamPassed,
  type EntryKind,
} from "@/lib/trainingProgramShared";

/**
 * 新人研修の管理(研修一覧・研修プログラム・新人ごとのチェック・振り返り・ロープレ検定)。
 *
 * 権限:
 * - 研修責任者(管理画面の管理者として登録されている人): 研修一覧・プログラム・新人の登録と、全員のチェック
 * - 指導者: 新人の「主に見る指導者」なら、その新人の全部の研修をチェックできる。
 *           研修ごとの「担当」なら、その研修だけチェックできる
 * - 新人本人: 本人用ページ(token)で、自分の予定・チェック結果を見て、振り返りを書く
 */

export class ProgramError extends AuthoringError {}

const NOT_READY =
  "新人研修の管理を使う準備がまだです。管理者に supabase/training_program_migration.sql の実行を依頼してください。";

function fail(message: string, error: { message: string } | null): never {
  if (error && /training_(items|programs|program_entries|trainees|trainee_checks|reflections|exam_results)/.test(error.message)) {
    throw new ProgramError(NOT_READY, 500);
  }
  throw new ProgramError(message + (error ? ": " + error.message : ""), 500);
}

// ---------------------------------------------------------------- 権限

export async function isManager(actor: Actor): Promise<boolean> {
  if (actor.kind === "admin") return true;
  if (!actor.email) return false;
  const supabase = getSupabaseServerClient();
  const { data } = await supabase
    .from("admins")
    .select("user_id")
    .ilike("email", actor.email.replace(/[%_\\]/g, "\\$&"))
    .limit(1);
  return (data ?? []).length > 0;
}

export async function requireManager(actor: Actor): Promise<void> {
  if (!(await isManager(actor))) {
    throw new ProgramError("この操作は研修責任者(管理画面の管理者)のみ行えます。", 403);
  }
}

function actorEmployeeId(actor: Actor): string | null {
  return actor.kind === "author" ? actor.employeeId : null;
}

// ---------------------------------------------------------------- 社員

export async function listCompanyEmployees(): Promise<{ id: string; name: string }[]> {
  const supabase = getSupabaseServerClient();
  const { data } = await supabase.from("employees").select("id, name, email").not("email", "is", null);
  return (data ?? [])
    .filter((e) => e.email && isAllowedEmail(String(e.email).toLowerCase()))
    .map((e) => ({ id: e.id as string, name: e.name as string }))
    .sort((a, b) => a.name.localeCompare(b.name, "ja"));
}

async function employeeNames(ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean))) as string[];
  if (unique.length === 0) return {};
  const supabase = getSupabaseServerClient();
  const { data } = await supabase.from("employees").select("id, name").in("id", unique);
  return Object.fromEntries((data ?? []).map((e) => [e.id, e.name]));
}

// ---------------------------------------------------------------- 研修一覧

export interface ItemRow {
  id: string;
  category: string | null;
  section: string | null;
  title: string;
  materials: string | null;
  owner_name: string | null;
  owner_employee_id: string | null;
  video_url: string | null;
  course_id: string | null;
  sort_order: number;
}

const ITEM_COLUMNS = "id, category, section, title, materials, owner_name, owner_employee_id, video_url, course_id, sort_order";

export async function listItems(): Promise<ItemRow[]> {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.from("training_items").select(ITEM_COLUMNS).order("sort_order").order("created_at");
  if (error) fail("研修一覧の取得に失敗しました", error);
  return (data ?? []) as ItemRow[];
}

function cleanText(v: unknown, max = 2000): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
}

function cleanUuid(v: unknown): string | null {
  return typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
}

export function toItemRecord(body: Record<string, unknown>) {
  const title = cleanText(body.title, 200);
  if (!title) throw new ProgramError("研修の名前(小項目)を入力してください。", 400);
  return {
    category: cleanText(body.category, 100),
    section: cleanText(body.section, 200),
    title,
    materials: cleanText(body.materials, 1000),
    owner_name: cleanText(body.owner_name, 100),
    owner_employee_id: cleanUuid(body.owner_employee_id),
    video_url: cleanText(body.video_url, 1000),
    course_id: cleanUuid(body.course_id),
    ...(typeof body.sort_order === "number" ? { sort_order: Math.round(body.sort_order) } : {}),
  };
}

export async function saveItem(id: string | null, body: Record<string, unknown>): Promise<string> {
  const supabase = getSupabaseServerClient();
  const record = toItemRecord(body);
  if (id) {
    const { error } = await supabase
      .from("training_items")
      .update({ ...record, updated_at: new Date().toISOString() })
      .eq("id", id);
    if (error) fail("保存に失敗しました", error);
    return id;
  }
  const { data: last } = await supabase.from("training_items").select("sort_order").order("sort_order", { ascending: false }).limit(1);
  const { data, error } = await supabase
    .from("training_items")
    .insert({ sort_order: ((last?.[0]?.sort_order as number | undefined) ?? 0) + 1, ...record })
    .select("id")
    .single();
  if (error || !data) fail("追加に失敗しました", error);
  return data.id as string;
}

export async function deleteItem(id: string): Promise<void> {
  const supabase = getSupabaseServerClient();
  const { error } = await supabase.from("training_items").delete().eq("id", id);
  if (error) fail("削除に失敗しました", error);
}

// ---------------------------------------------------------------- プログラム

export interface EntryRow {
  id: string;
  program_id: string;
  day_no: number;
  day_label: string | null;
  kind: EntryKind;
  title: string;
  content: string | null;
  check_points: string | null;
  item_id: string | null;
  owner_employee_id: string | null;
  video_url: string | null;
  course_id: string | null;
  exam_sheet: string | null;
  sort_order: number;
}

const ENTRY_COLUMNS =
  "id, program_id, day_no, day_label, kind, title, content, check_points, item_id, owner_employee_id, video_url, course_id, exam_sheet, sort_order";

export async function listPrograms() {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_programs")
    .select("id, name, description, created_at")
    .order("created_at", { ascending: true });
  if (error) fail("プログラムの取得に失敗しました", error);
  const ids = (data ?? []).map((p) => p.id);
  const { data: entries } = ids.length
    ? await supabase.from("training_program_entries").select("program_id, day_no").in("program_id", ids)
    : { data: [] as { program_id: string; day_no: number }[] };
  return (data ?? []).map((p) => {
    const mine = (entries ?? []).filter((e) => e.program_id === p.id);
    return {
      id: p.id as string,
      name: p.name as string,
      description: p.description as string | null,
      entryCount: mine.length,
      days: mine.length ? Math.max(...mine.map((e) => e.day_no)) + 1 : 0,
    };
  });
}

export async function getProgram(id: string) {
  const supabase = getSupabaseServerClient();
  const { data: program, error } = await supabase
    .from("training_programs")
    .select("id, name, description")
    .eq("id", id)
    .maybeSingle();
  if (error) fail("プログラムの取得に失敗しました", error);
  if (!program) throw new ProgramError("プログラムが見つかりません。", 404);
  const { data: entries, error: entryError } = await supabase
    .from("training_program_entries")
    .select(ENTRY_COLUMNS)
    .eq("program_id", id)
    .order("day_no")
    .order("sort_order");
  if (entryError) fail("プログラムの取得に失敗しました", entryError);
  return { ...program, entries: (entries ?? []) as EntryRow[] };
}

export async function createProgram(name: string, description: string | null, createdBy: string): Promise<string> {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_programs")
    .insert({ name, description, created_by: createdBy })
    .select("id")
    .single();
  if (error || !data) fail("プログラムの作成に失敗しました", error);
  return data.id as string;
}

/** プログラムの名前・説明と中身をまとめて保存する。中身は送られた一覧で置き換える(id があるものは残す) */
export async function saveProgram(
  id: string,
  body: { name?: string; description?: string | null; entries?: Record<string, unknown>[] }
): Promise<void> {
  const supabase = getSupabaseServerClient();
  const update: Record<string, unknown> = {};
  if (body.name !== undefined) {
    if (!body.name.trim()) throw new ProgramError("プログラム名を入力してください。", 400);
    update.name = body.name.trim().slice(0, 200);
  }
  if (body.description !== undefined) update.description = cleanText(body.description);
  if (Object.keys(update).length) {
    const { error } = await supabase.from("training_programs").update(update).eq("id", id);
    if (error) fail("保存に失敗しました", error);
  }
  if (!body.entries) return;

  const kinds = ENTRY_KINDS.map((k) => k.value) as string[];
  const rows = body.entries.map((e, i) => {
    const title = cleanText(e.title, 300);
    if (!title) throw new ProgramError(`${i + 1}行目: 研修の名前を入力してください。`, 400);
    const dayNo = Number(e.day_no);
    if (!Number.isInteger(dayNo) || dayNo < 0 || dayNo > 400) {
      throw new ProgramError(`${i + 1}行目「${title}」: 何日目かを0〜400で入力してください。`, 400);
    }
    return {
      id: cleanUuid(e.id) ?? undefined,
      program_id: id,
      day_no: dayNo,
      day_label: cleanText(e.day_label, 50),
      kind: kinds.includes(String(e.kind)) ? String(e.kind) : "lecture",
      title,
      content: cleanText(e.content),
      check_points: cleanText(e.check_points),
      item_id: cleanUuid(e.item_id),
      owner_employee_id: cleanUuid(e.owner_employee_id),
      video_url: cleanText(e.video_url, 1000),
      course_id: cleanUuid(e.course_id),
      exam_sheet: findExamSheet(String(e.exam_sheet ?? ""))?.key ?? null,
      sort_order: i,
    };
  });

  const { data: existing } = await supabase.from("training_program_entries").select("id").eq("program_id", id);
  const keep = new Set(rows.map((r) => r.id).filter(Boolean));
  const removed = (existing ?? []).map((e) => e.id).filter((eid) => !keep.has(eid));
  if (removed.length) {
    const { error } = await supabase.from("training_program_entries").delete().in("id", removed);
    if (error) fail("保存に失敗しました", error);
  }
  const updates = rows.filter((r) => r.id);
  const inserts = rows.filter((r) => !r.id).map(({ id: _id, ...r }) => r);
  if (updates.length) {
    const { error } = await supabase.from("training_program_entries").upsert(updates, { onConflict: "id" });
    if (error) fail("保存に失敗しました", error);
  }
  if (inserts.length) {
    const { error } = await supabase.from("training_program_entries").insert(inserts);
    if (error) fail("保存に失敗しました", error);
  }
}

export async function deleteProgram(id: string): Promise<void> {
  const supabase = getSupabaseServerClient();
  const { count } = await supabase
    .from("training_trainees")
    .select("id", { count: "exact", head: true })
    .eq("program_id", id);
  if ((count ?? 0) > 0) {
    throw new ProgramError("このプログラムで研修中の新人がいるため削除できません。", 409);
  }
  const { error } = await supabase.from("training_programs").delete().eq("id", id);
  if (error) fail("削除に失敗しました", error);
}

// ---------------------------------------------------------------- 新人

interface TraineeRow {
  id: string;
  program_id: string;
  employee_id: string;
  start_date: string;
  trainer_employee_id: string | null;
  token: string;
  status: string;
}

const TRAINEE_COLUMNS = "id, program_id, employee_id, start_date, trainer_employee_id, token, status";

/** 操作者が見られる新人の一覧(研修責任者は全員、指導者は担当している新人) */
export async function listTraineesFor(actor: Actor, manager: boolean) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_trainees")
    .select(TRAINEE_COLUMNS)
    .order("start_date", { ascending: false });
  if (error) fail("新人の取得に失敗しました", error);
  let trainees = (data ?? []) as TraineeRow[];

  const me = actorEmployeeId(actor);
  if (!manager) {
    // 研修ごとの担当になっているプログラム
    const { data: owned } = me
      ? await supabase.from("training_program_entries").select("program_id").eq("owner_employee_id", me)
      : { data: [] as { program_id: string }[] };
    const ownedPrograms = new Set((owned ?? []).map((o) => o.program_id));
    trainees = trainees.filter((t) => t.trainer_employee_id === me || ownedPrograms.has(t.program_id));
  }

  const names = await employeeNames(trainees.flatMap((t) => [t.employee_id, t.trainer_employee_id]));
  const programs = await listPrograms();
  const ids = trainees.map((t) => t.id);
  const { data: checks } = ids.length
    ? await supabase.from("training_trainee_checks").select("trainee_id, overall_ok, done").in("trainee_id", ids)
    : { data: [] as { trainee_id: string; overall_ok: boolean; done: boolean }[] };

  return trainees.map((t) => {
    const program = programs.find((p) => p.id === t.program_id);
    const mine = (checks ?? []).filter((c) => c.trainee_id === t.id);
    return {
      id: t.id,
      name: names[t.employee_id] ?? "(削除された社員)",
      employeeId: t.employee_id,
      programId: t.program_id,
      programName: program?.name ?? "",
      startDate: t.start_date,
      trainerId: t.trainer_employee_id,
      trainerName: t.trainer_employee_id ? names[t.trainer_employee_id] ?? "" : "",
      status: t.status,
      token: manager || t.trainer_employee_id === me ? t.token : null,
      entryCount: program?.entryCount ?? 0,
      doneCount: mine.filter((c) => c.done || c.overall_ok).length,
    };
  });
}

export async function createTrainee(
  body: { programId?: string; employeeId?: string; startDate?: string; trainerId?: string | null },
  createdBy: string
): Promise<string> {
  const programId = cleanUuid(body.programId);
  const employeeId = cleanUuid(body.employeeId);
  if (!programId) throw new ProgramError("プログラムを選んでください。", 400);
  if (!employeeId) throw new ProgramError("新人を選んでください。", 400);
  if (!body.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(body.startDate)) {
    throw new ProgramError("入社日(研修の開始日)を入力してください。", 400);
  }
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_trainees")
    .insert({
      program_id: programId,
      employee_id: employeeId,
      start_date: body.startDate,
      trainer_employee_id: cleanUuid(body.trainerId),
      created_by: createdBy,
    })
    .select("id")
    .single();
  if (error || !data) fail("新人の登録に失敗しました", error);
  return data.id as string;
}

export async function updateTrainee(
  id: string,
  body: { startDate?: string; trainerId?: string | null; status?: string }
): Promise<void> {
  const update: Record<string, unknown> = {};
  if (body.startDate !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.startDate)) throw new ProgramError("日付が読み取れません。", 400);
    update.start_date = body.startDate;
  }
  if (body.trainerId !== undefined) update.trainer_employee_id = cleanUuid(body.trainerId);
  if (body.status !== undefined) {
    if (!["active", "graduated", "archived"].includes(body.status)) throw new ProgramError("状態が正しくありません。", 400);
    update.status = body.status;
  }
  if (!Object.keys(update).length) return;
  const supabase = getSupabaseServerClient();
  const { error } = await supabase.from("training_trainees").update(update).eq("id", id);
  if (error) fail("保存に失敗しました", error);
}

export async function deleteTrainee(id: string): Promise<void> {
  const supabase = getSupabaseServerClient();
  const { error } = await supabase.from("training_trainees").delete().eq("id", id);
  if (error) fail("削除に失敗しました", error);
}

async function loadTrainee(by: { id?: string; token?: string }): Promise<TraineeRow> {
  const supabase = getSupabaseServerClient();
  let query = supabase.from("training_trainees").select(TRAINEE_COLUMNS);
  if (by.id) query = query.eq("id", by.id);
  else if (by.token && /^[0-9a-f-]{36}$/i.test(by.token)) query = query.eq("token", by.token);
  else throw new ProgramError("無効なリンクです。", 404);
  const { data, error } = await query.maybeSingle();
  if (error) fail("新人の取得に失敗しました", error);
  if (!data) throw new ProgramError(by.token ? "無効なリンクです。" : "新人が見つかりません。", 404);
  return data as TraineeRow;
}

/** 新人1人分の全部(予定・チェック・振り返り・検定)。viewer によって編集できる範囲を付ける */
async function buildTraineeView(trainee: TraineeRow, canEvaluate: (entry: EntryRow) => boolean) {
  const supabase = getSupabaseServerClient();
  const program = await getProgram(trainee.program_id);
  const [{ data: checks }, { data: reflections }, { data: exams }] = await Promise.all([
    supabase
      .from("training_trainee_checks")
      .select("entry_id, done, roleplay, overall_ok, comment, checked_by, checked_at")
      .eq("trainee_id", trainee.id),
    supabase.from("training_reflections").select("day_no, did, gap, fix_tomorrow, updated_at").eq("trainee_id", trainee.id),
    supabase
      .from("training_exam_results")
      .select("id, sheet, grades, notes, passed, evaluated_by, created_at")
      .eq("trainee_id", trainee.id)
      .order("created_at", { ascending: true }),
  ]);
  const names = await employeeNames([
    trainee.employee_id,
    trainee.trainer_employee_id,
    ...program.entries.map((e) => e.owner_employee_id),
  ]);
  const courseIds = Array.from(new Set(program.entries.map((e) => e.course_id).filter(Boolean))) as string[];
  // アプリのテストが付いている研修は、本人の受講リンクを付ける
  const { data: enrollments } = courseIds.length
    ? await supabase
        .from("training_enrollments")
        .select("course_id, invite_token")
        .eq("employee_id", trainee.employee_id)
        .in("course_id", courseIds)
    : { data: [] as { course_id: string; invite_token: string }[] };

  return {
    id: trainee.id,
    name: names[trainee.employee_id] ?? "",
    startDate: trainee.start_date,
    status: trainee.status,
    trainerName: trainee.trainer_employee_id ? names[trainee.trainer_employee_id] ?? "" : "",
    programName: program.name,
    entries: program.entries.map((e) => {
      const check = (checks ?? []).find((c) => c.entry_id === e.id);
      const enrollment = (enrollments ?? []).find((x) => x.course_id === e.course_id);
      return {
        id: e.id,
        dayNo: e.day_no,
        dayLabel: e.day_label,
        date: entryDate(trainee.start_date, e.day_no),
        kind: e.kind,
        title: e.title,
        content: e.content,
        checkPoints: e.check_points,
        ownerName: e.owner_employee_id ? names[e.owner_employee_id] ?? "" : "",
        videoUrl: e.video_url,
        testPath: enrollment?.invite_token ? `/training/${enrollment.invite_token}` : null,
        examSheet: e.exam_sheet,
        canEvaluate: canEvaluate(e),
        check: check
          ? {
              done: check.done,
              roleplay: (check.roleplay ?? {}) as Record<string, boolean>,
              overallOk: check.overall_ok,
              comment: check.comment,
              checkedBy: check.checked_by,
              checkedAt: check.checked_at,
            }
          : null,
      };
    }),
    reflections: (reflections ?? []).map((r) => ({
      dayNo: r.day_no,
      did: r.did ?? "",
      gap: r.gap ?? "",
      fixTomorrow: r.fix_tomorrow ?? "",
      updatedAt: r.updated_at,
    })),
    exams: (exams ?? []).map((x) => ({
      id: x.id,
      sheet: x.sheet,
      grades: (x.grades ?? {}) as Record<string, string>,
      notes: x.notes,
      passed: x.passed,
      evaluatedBy: x.evaluated_by,
      createdAt: x.created_at,
    })),
  };
}

/** 指導者・研修責任者向け */
export async function getTraineeForStaff(actor: Actor, id: string) {
  const trainee = await loadTrainee({ id });
  const manager = await isManager(actor);
  const me = actorEmployeeId(actor);
  const isMainTrainer = !!me && trainee.trainer_employee_id === me;
  const program = await getProgram(trainee.program_id);
  const ownsSome = !!me && program.entries.some((e) => e.owner_employee_id === me);
  if (!manager && !isMainTrainer && !ownsSome) {
    throw new ProgramError("この新人を見る権限がありません。", 403);
  }
  const view = await buildTraineeView(
    trainee,
    (e) => manager || isMainTrainer || (!!me && e.owner_employee_id === me)
  );
  return {
    ...view,
    viewer: { manager, isMainTrainer },
    token: manager || isMainTrainer ? trainee.token : null,
    canEvaluateExams: manager || isMainTrainer || ownsSome,
  };
}

/** 新人本人向け(本人用ページのリンクで開く) */
export async function getTraineeForSelf(token: string) {
  const trainee = await loadTrainee({ token });
  return buildTraineeView(trainee, () => false);
}

async function assertCanEvaluate(actor: Actor, traineeId: string, entryId?: string) {
  const trainee = await loadTrainee({ id: traineeId });
  if (await isManager(actor)) return trainee;
  const me = actorEmployeeId(actor);
  if (me && trainee.trainer_employee_id === me) return trainee;
  const supabase = getSupabaseServerClient();
  let query = supabase
    .from("training_program_entries")
    .select("id")
    .eq("program_id", trainee.program_id)
    .eq("owner_employee_id", me ?? "00000000-0000-0000-0000-000000000000");
  if (entryId) query = query.eq("id", entryId);
  const { data } = await query.limit(1);
  if ((data ?? []).length === 0) throw new ProgramError("この研修をチェックする権限がありません。", 403);
  return trainee;
}

export async function saveCheck(
  actor: Actor,
  traineeId: string,
  body: { entryId?: string; done?: boolean; roleplay?: Record<string, boolean>; overallOk?: boolean; comment?: string }
): Promise<void> {
  const entryId = cleanUuid(body.entryId);
  if (!entryId) throw new ProgramError("研修を指定してください。", 400);
  const trainee = await assertCanEvaluate(actor, traineeId, entryId);
  const supabase = getSupabaseServerClient();
  const { data: entry } = await supabase
    .from("training_program_entries")
    .select("id")
    .eq("id", entryId)
    .eq("program_id", trainee.program_id)
    .maybeSingle();
  if (!entry) throw new ProgramError("研修が見つかりません。", 404);
  const roleplay = Object.fromEntries(
    ROLEPLAY_POINTS.map((p) => [p, !!body.roleplay?.[p]])
  );
  const { error } = await supabase.from("training_trainee_checks").upsert(
    {
      trainee_id: traineeId,
      entry_id: entryId,
      done: !!body.done,
      roleplay,
      overall_ok: !!body.overallOk,
      comment: cleanText(body.comment, 1000),
      checked_by: actor.name,
      checked_at: new Date().toISOString(),
    },
    { onConflict: "trainee_id,entry_id" }
  );
  if (error) fail("チェックの保存に失敗しました", error);
}

export async function saveExam(
  actor: Actor,
  traineeId: string,
  body: { sheet?: string; grades?: Record<string, string>; notes?: string }
): Promise<{ passed: boolean }> {
  const sheet = findExamSheet(body.sheet);
  if (!sheet) throw new ProgramError("検定シートを選んでください。", 400);
  await assertCanEvaluate(actor, traineeId);
  const grades = Object.fromEntries(
    sheet.items.filter((i) => typeof body.grades?.[i.no] === "string").map((i) => [i.no, String(body.grades![i.no])])
  );
  const passed = isExamPassed(sheet, grades);
  const supabase = getSupabaseServerClient();
  const { error } = await supabase.from("training_exam_results").insert({
    trainee_id: traineeId,
    sheet: sheet.key,
    grades,
    notes: cleanText(body.notes, 2000),
    passed,
    evaluated_by: actor.name,
  });
  if (error) fail("検定結果の保存に失敗しました", error);
  return { passed };
}

export async function saveReflection(
  token: string,
  body: { dayNo?: number; did?: string; gap?: string; fixTomorrow?: string }
): Promise<void> {
  const trainee = await loadTrainee({ token });
  const dayNo = Number(body.dayNo);
  if (!Number.isInteger(dayNo) || dayNo < 0 || dayNo > 400) throw new ProgramError("日が正しくありません。", 400);
  const supabase = getSupabaseServerClient();
  const { error } = await supabase.from("training_reflections").upsert(
    {
      trainee_id: trainee.id,
      day_no: dayNo,
      did: cleanText(body.did),
      gap: cleanText(body.gap),
      fix_tomorrow: cleanText(body.fixTomorrow),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "trainee_id,day_no" }
  );
  if (error) fail("振り返りの保存に失敗しました", error);
}
