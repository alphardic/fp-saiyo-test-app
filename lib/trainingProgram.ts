import { getSupabaseServerClient } from "@/lib/supabase/server";
import { AuthoringError, isAllowedEmail, type Actor } from "@/lib/trainingAuthoring";
import { loadVideoStatusesForEnrollments } from "@/lib/trainingVideo";
import { sendCurriculumAssignedNotification, sendTrainerAssignedNotification } from "@/lib/notify";
import {
  DEFAULT_DUE_DAYS,
  ENTRY_KINDS,
  GATES,
  KIND_GROUPS,
  ROLEPLAY_POINTS,
  addDays,
  entryDate,
  findExamSheet,
  isExamPassed,
  resolveGate,
  todayJst,
  type EntryKind,
  type EntryState,
  type Gate,
} from "@/lib/trainingProgramShared";

/**
 * カリキュラム(研修の型)と、その受講者の管理。
 * これまでの「カリキュラム(動画テストの並び)」と「新人研修プログラム」を1つにしたもの。
 * テーブル名は training_programs のまま(画面での呼び名は「カリキュラム」)。
 *
 * 権限:
 * - 研修責任者(管理画面の管理者と、管理者が「カリキュラムを作れる人」に登録した社員): 研修一覧・カリキュラム・受講者の登録と、全員のチェック
 * - 指導者: 受講者の「主に見る指導者」なら、その人の全部の研修をチェックできる。
 *           研修ごとの「担当」なら、その研修だけチェックできる
 * - 受講者本人: 本人用ページ(token)で、今日やること・チェック結果を見て、振り返りを書く
 *
 * 研修ごとの「次に進む条件」(gate): test=テスト合格 / ok=総合OK / exam=検定合格 / none=条件なし。
 * 条件のある研修が済んでいないと、それより後ろのテスト・条件付きの研修は開かない(鍵)。
 */

export class ProgramError extends AuthoringError {}

const NOT_READY =
  "カリキュラムを使う準備がまだです。管理者に supabase/training_program_migration.sql と training_curriculum_unify_migration.sql の実行を依頼してください。";

function fail(message: string, error: { message: string } | null): never {
  if (
    error &&
    /training_(items|programs|program_entries|trainees|trainee_checks|reflections|exam_results)|gate|due_days|weekend_shift/.test(
      error.message
    )
  ) {
    throw new ProgramError(NOT_READY, 500);
  }
  throw new ProgramError(message + (error ? ": " + error.message : ""), 500);
}

// ---------------------------------------------------------------- 権限

/** 管理画面の管理者か(カリキュラムを作れる人の登録・解除ができる) */
export async function isAdminActor(actor: Actor): Promise<boolean> {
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

/** 管理者が「カリキュラムを作れる人」に登録した社員か */
async function isCurriculumEditor(actor: Actor): Promise<boolean> {
  if (actor.kind !== "author") return false;
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_curriculum_editors")
    .select("employee_id")
    .eq("employee_id", actor.employeeId)
    .maybeSingle();
  return !error && !!data;
}

/**
 * 研修責任者(カリキュラムの組み立て・招待・進み具合・研修一覧を使える人)か。
 * 管理画面の管理者と、管理者が「カリキュラムを作れる人」に登録した社員(部長・課長など)。
 */
export async function isManager(actor: Actor): Promise<boolean> {
  return (await isAdminActor(actor)) || (await isCurriculumEditor(actor));
}

export async function requireManager(actor: Actor): Promise<void> {
  if (!(await isManager(actor))) {
    throw new ProgramError(
      "この操作は、カリキュラムを作れる人だけができます。管理者に「カリキュラムを作れる人」への登録を頼んでください。",
      403
    );
  }
}

// ---------------------------------------------------------------- カリキュラムを作れる人

export type EditorRole = "lead" | "member";

/**
 * 「作れる人の設定」での立場。
 * admin: 管理者(まとめ役もメンバーも指定・解除できる) / lead: まとめ役(メンバーを指定し、自分が指定した人を外せる)
 * member: メンバー(カリキュラムの作業だけ) / null: どれでもない
 */
export async function getEditorStanding(actor: Actor): Promise<"admin" | EditorRole | null> {
  if (await isAdminActor(actor)) return "admin";
  if (actor.kind !== "author") return null;
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_curriculum_editors")
    .select("role")
    .eq("employee_id", actor.employeeId)
    .maybeSingle();
  if (error || !data) return null;
  return data.role === "member" ? "member" : "lead";
}

/** 「作れる人の設定」画面を使える人(管理者とまとめ役)だけを通す */
export async function requireEditorManager(actor: Actor): Promise<"admin" | "lead"> {
  const standing = await getEditorStanding(actor);
  if (standing !== "admin" && standing !== "lead") {
    throw new ProgramError("この画面は、管理者と「まとめ役」だけが使えます。", 403);
  }
  return standing;
}

export async function listCurriculumEditors() {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_curriculum_editors")
    .select("employee_id, role, added_by, added_by_employee_id, created_at")
    .order("created_at", { ascending: true });
  if (error) fail("カリキュラムを作れる人の取得に失敗しました", error);
  const names = await employeeNames((data ?? []).map((d) => d.employee_id as string));
  return (data ?? []).map((d) => ({
    employeeId: d.employee_id as string,
    name: names[d.employee_id as string] ?? "(削除された社員)",
    role: (d.role === "member" ? "member" : "lead") as EditorRole,
    addedBy: d.added_by as string | null,
    addedByEmployeeId: (d.added_by_employee_id as string | null) ?? null,
    createdAt: d.created_at as string,
  }));
}

export async function listCurriculumEditorLog(limit = 50) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_curriculum_editor_log")
    .select("action, role, target_name, actor_name, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) fail("記録の取得に失敗しました", error);
  return (data ?? []).map((d) => ({
    action: d.action as "add" | "remove",
    role: d.role as EditorRole,
    targetName: d.target_name as string,
    actorName: d.actor_name as string,
    createdAt: d.created_at as string,
  }));
}

async function logEditorChange(
  actor: Actor,
  action: "add" | "remove",
  role: EditorRole,
  targets: { id: string; name: string }[]
): Promise<void> {
  if (!targets.length) return;
  const supabase = getSupabaseServerClient();
  const { error } = await supabase.from("training_curriculum_editor_log").insert(
    targets.map((t) => ({
      action,
      role,
      target_employee_id: t.id,
      target_name: t.name,
      actor_name: actor.name,
      actor_employee_id: actorEmployeeId(actor),
    }))
  );
  if (error) fail("記録の保存に失敗しました", error);
}

/**
 * カリキュラムを作れる人に追加する。
 * 管理者は「まとめ役」「メンバー」のどちらでも、まとめ役は「メンバー」だけを追加できる。
 * すでに登録されている人は変えない(まとめ役がメンバーに下がることはない)。
 */
export async function addCurriculumEditors(actor: Actor, employeeIds: string[], role: EditorRole): Promise<void> {
  const standing = await requireEditorManager(actor);
  if (standing !== "admin" && role !== "member") {
    throw new ProgramError("まとめ役を指定できるのは管理者だけです。", 403);
  }
  const ids = Array.from(new Set(employeeIds.map(cleanUuid).filter(Boolean))) as string[];
  if (!ids.length) throw new ProgramError("社員を選んでください。", 400);
  const supabase = getSupabaseServerClient();
  const { data: existing, error: exErr } = await supabase
    .from("training_curriculum_editors")
    .select("employee_id")
    .in("employee_id", ids);
  if (exErr) fail("登録に失敗しました", exErr);
  const already = new Set((existing ?? []).map((e) => e.employee_id as string));
  const fresh = ids.filter((id) => !already.has(id));
  if (!fresh.length) throw new ProgramError("その人はすでに登録されています。", 400);
  const names = await employeeNames(fresh);
  const valid = fresh.filter((id) => names[id]);
  if (!valid.length) throw new ProgramError("社員が見つかりません。", 404);
  const { error } = await supabase.from("training_curriculum_editors").insert(
    valid.map((id) => ({ employee_id: id, role, added_by: actor.name, added_by_employee_id: actorEmployeeId(actor) }))
  );
  if (error) fail("登録に失敗しました", error);
  await logEditorChange(actor, "add", role, valid.map((id) => ({ id, name: names[id] })));
}

/** 外す。管理者は誰でも、まとめ役は自分が指定したメンバーだけ外せる */
export async function removeCurriculumEditor(actor: Actor, employeeId: string): Promise<void> {
  const standing = await requireEditorManager(actor);
  const id = cleanUuid(employeeId);
  if (!id) throw new ProgramError("社員を指定してください。", 400);
  const supabase = getSupabaseServerClient();
  const { data: row, error: rowErr } = await supabase
    .from("training_curriculum_editors")
    .select("employee_id, role, added_by_employee_id")
    .eq("employee_id", id)
    .maybeSingle();
  if (rowErr) fail("解除に失敗しました", rowErr);
  if (!row) throw new ProgramError("その人は登録されていません。", 404);
  const role: EditorRole = row.role === "member" ? "member" : "lead";
  if (standing !== "admin") {
    const me = actorEmployeeId(actor);
    if (role !== "member" || !me || row.added_by_employee_id !== me) {
      throw new ProgramError("外せるのは、自分が指定したメンバーだけです。", 403);
    }
  }
  const { error } = await supabase.from("training_curriculum_editors").delete().eq("employee_id", id);
  if (error) fail("解除に失敗しました", error);
  const names = await employeeNames([id]);
  await logEditorChange(actor, "remove", role, [{ id, name: names[id] ?? "(削除された社員)" }]);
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

async function employeeRows(
  ids: (string | null | undefined)[]
): Promise<Record<string, { name: string; email: string | null }>> {
  const unique = Array.from(new Set(ids.filter(Boolean))) as string[];
  if (unique.length === 0) return {};
  const supabase = getSupabaseServerClient();
  const { data } = await supabase.from("employees").select("id, name, email").in("id", unique);
  return Object.fromEntries((data ?? []).map((e) => [e.id, { name: e.name as string, email: e.email as string | null }]));
}

async function employeeNames(ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const rows = await employeeRows(ids);
  return Object.fromEntries(
    Object.entries(rows as Record<string, { name: string }>).map(([id, r]) => [id, r.name])
  );
}

// ---------------------------------------------------------------- 研修一覧(部品)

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

/** 組み立て画面の部品に使う、アプリのテスト(配布中・作成中) */
export async function listCourseParts() {
  const supabase = getSupabaseServerClient();
  const withVideo = await supabase
    .from("training_courses")
    .select("id, name, status, video_url, outline")
    .in("status", ["active", "draft"])
    .order("created_at", { ascending: false });
  const { data } = withVideo.error
    ? await supabase.from("training_courses").select("id, name, status, outline").in("status", ["active", "draft"])
    : withVideo;
  return ((data ?? []) as { id: string; name: string; status: string; video_url?: string | null; outline?: unknown[] }[]).map(
    (c) => ({
      id: c.id,
      name: c.name,
      status: c.status,
      hasVideo: !!c.video_url,
      points: Array.isArray(c.outline) ? c.outline.length : 0,
    })
  );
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

// ---------------------------------------------------------------- カリキュラム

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
  gate: string | null;
  due_days: number | null;
  sort_order: number;
}

const ENTRY_COLUMNS =
  "id, program_id, day_no, day_label, kind, title, content, check_points, item_id, owner_employee_id, video_url, course_id, exam_sheet, gate, due_days, sort_order";

function sortEntries(entries: EntryRow[]): EntryRow[] {
  return [...entries].sort((a, b) => a.day_no - b.day_no || a.sort_order - b.sort_order);
}

export async function listPrograms() {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_programs")
    .select("id, name, description, created_at")
    .order("created_at", { ascending: true });
  if (error) fail("カリキュラムの取得に失敗しました", error);
  const ids = (data ?? []).map((p) => p.id);
  const [{ data: entries }, { data: trainees }] = ids.length
    ? await Promise.all([
        supabase.from("training_program_entries").select("program_id, day_no, kind, course_id").in("program_id", ids),
        supabase.from("training_trainees").select("program_id, status").in("program_id", ids),
      ])
    : [{ data: [] }, { data: [] }];
  return (data ?? []).map((p) => {
    const mine = ((entries ?? []) as { program_id: string; day_no: number; kind: string; course_id: string | null }[]).filter(
      (e) => e.program_id === p.id
    );
    const groups = Object.fromEntries(KIND_GROUPS.map((g) => [g.key, 0])) as Record<string, number>;
    for (const e of mine) {
      const g = e.course_id ? "video" : KIND_GROUPS.find((x) => x.kinds.includes(e.kind))?.key ?? "other";
      groups[g] += 1;
    }
    return {
      id: p.id as string,
      name: p.name as string,
      description: p.description as string | null,
      entryCount: mine.length,
      days: mine.length ? Math.max(...mine.map((e) => e.day_no)) + 1 : 0,
      groups,
      courseIds: mine.map((e) => e.course_id).filter(Boolean) as string[],
      activeTrainees: ((trainees ?? []) as { program_id: string; status: string }[]).filter(
        (t) => t.program_id === p.id && t.status === "active"
      ).length,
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
  if (error) fail("カリキュラムの取得に失敗しました", error);
  if (!program) throw new ProgramError("カリキュラムが見つかりません。", 404);
  const { data: entries, error: entryError } = await supabase
    .from("training_program_entries")
    .select(ENTRY_COLUMNS)
    .eq("program_id", id);
  if (entryError) fail("カリキュラムの取得に失敗しました", entryError);
  return {
    id: program.id as string,
    name: program.name as string,
    description: program.description as string | null,
    entries: sortEntries((entries ?? []) as EntryRow[]),
  };
}

export async function createProgram(name: string, description: string | null, createdBy: string): Promise<string> {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("training_programs")
    .insert({ name, description, created_by: createdBy })
    .select("id")
    .single();
  if (error || !data) fail("カリキュラムの作成に失敗しました", error);
  return data.id as string;
}

/** 名前・説明と中身をまとめて保存する。中身は送られた一覧で置き換える(id があるものは残す) */
export async function saveProgram(
  id: string,
  body: { name?: string; description?: string | null; entries?: Record<string, unknown>[] }
): Promise<void> {
  const supabase = getSupabaseServerClient();
  const update: Record<string, unknown> = {};
  if (body.name !== undefined) {
    if (!body.name.trim()) throw new ProgramError("カリキュラム名を入力してください。", 400);
    update.name = body.name.trim().slice(0, 200);
  }
  if (body.description !== undefined) update.description = cleanText(body.description);
  if (Object.keys(update).length) {
    const { error } = await supabase.from("training_programs").update(update).eq("id", id);
    if (error) fail("保存に失敗しました", error);
  }
  if (!body.entries) return;

  const kinds = ENTRY_KINDS.map((k) => k.value) as string[];
  const gates = GATES.map((g) => g.value) as string[];
  const rows = body.entries.map((e, i) => {
    const title = cleanText(e.title, 300);
    if (!title) throw new ProgramError(`${i + 1}件目: 研修の名前を入力してください。`, 400);
    const dayNo = Number(e.day_no);
    if (!Number.isInteger(dayNo) || dayNo < 0 || dayNo > 400) {
      throw new ProgramError(`「${title}」: 何日目かを1〜401で入力してください。`, 400);
    }
    const due = e.due_days === null || e.due_days === undefined || e.due_days === "" ? null : Number(e.due_days);
    if (due !== null && (!Number.isInteger(due) || due < 0 || due > 60)) {
      throw new ProgramError(`「${title}」: 期限は0〜60日で入力してください。`, 400);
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
      gate: gates.includes(String(e.gate)) ? String(e.gate) : null,
      due_days: due,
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

/** アプリのテストを1つ、カリキュラムの指定の日に足す(動画から作る画面から使う) */
export async function addCourseToProgram(programId: string, courseId: string, dayNo: number): Promise<void> {
  const supabase = getSupabaseServerClient();
  const { data: course } = await supabase.from("training_courses").select("id, name").eq("id", courseId).maybeSingle();
  if (!course) throw new ProgramError("テストが見つかりません。", 404);
  const program = await getProgram(programId);
  if (program.entries.some((e) => e.course_id === courseId)) return;
  const day = Math.min(400, Math.max(0, Math.round(dayNo)));
  const sameDay = program.entries.filter((e) => e.day_no === day);
  const { error } = await supabase.from("training_program_entries").insert({
    program_id: programId,
    day_no: day,
    day_label: sameDay[0]?.day_label ?? null,
    kind: "test",
    title: course.name,
    course_id: courseId,
    gate: "test",
    sort_order: (sameDay.at(-1)?.sort_order ?? program.entries.length) + 1,
  });
  if (error) fail("カリキュラムへの追加に失敗しました", error);
}

export async function deleteProgram(id: string): Promise<void> {
  const supabase = getSupabaseServerClient();
  const { count } = await supabase
    .from("training_trainees")
    .select("id", { count: "exact", head: true })
    .eq("program_id", id);
  if ((count ?? 0) > 0) {
    throw new ProgramError("このカリキュラムを受けている人がいるため削除できません。", 409);
  }
  const { error } = await supabase.from("training_programs").delete().eq("id", id);
  if (error) fail("削除に失敗しました", error);
}

// ---------------------------------------------------------------- 受講者

interface TraineeRow {
  id: string;
  program_id: string;
  employee_id: string;
  start_date: string;
  trainer_employee_id: string | null;
  token: string;
  status: string;
  weekend_shift: boolean;
}

const TRAINEE_COLUMNS = "id, program_id, employee_id, start_date, trainer_employee_id, token, status, weekend_shift";

async function loadTrainees(filter: { programId?: string; ids?: string[] } = {}): Promise<TraineeRow[]> {
  const supabase = getSupabaseServerClient();
  let query = supabase.from("training_trainees").select(TRAINEE_COLUMNS).order("start_date", { ascending: false });
  if (filter.programId) query = query.eq("program_id", filter.programId);
  if (filter.ids) query = query.in("id", filter.ids.length ? filter.ids : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await query;
  if (error) fail("受講者の取得に失敗しました", error);
  return (data ?? []) as TraineeRow[];
}

/** 指導者として見られる受講者(主に見る指導者・研修の担当) */
async function traineesForStaff(actor: Actor, manager: boolean): Promise<TraineeRow[]> {
  const all = await loadTrainees();
  if (manager) return all;
  const me = actorEmployeeId(actor);
  if (!me) return [];
  const supabase = getSupabaseServerClient();
  const { data: owned } = await supabase.from("training_program_entries").select("program_id").eq("owner_employee_id", me);
  const ownedPrograms = new Set((owned ?? []).map((o) => o.program_id));
  return all.filter((t) => t.trainer_employee_id === me || ownedPrograms.has(t.program_id));
}

export async function listTraineesFor(actor: Actor, manager: boolean) {
  const trainees = await traineesForStaff(actor, manager);
  const me = actorEmployeeId(actor);
  const names = await employeeNames(trainees.flatMap((t) => [t.employee_id, t.trainer_employee_id]));
  const programs = await listPrograms();
  return trainees.map((t) => ({
    id: t.id,
    name: names[t.employee_id] ?? "(削除された社員)",
    employeeId: t.employee_id,
    programId: t.program_id,
    programName: programs.find((p) => p.id === t.program_id)?.name ?? "",
    startDate: t.start_date,
    trainerId: t.trainer_employee_id,
    trainerName: t.trainer_employee_id ? names[t.trainer_employee_id] ?? "" : "",
    status: t.status,
    token: manager || t.trainer_employee_id === me ? t.token : null,
  }));
}

/** 複数の人に、同じカリキュラムを同じ開始日で割り当てる。本人と指導者にメールで知らせる */
export async function createTrainees(
  body: {
    programId?: string;
    employeeIds?: string[];
    employeeId?: string;
    startDate?: string;
    trainerId?: string | null;
    weekendShift?: boolean;
    notifyTrainee?: boolean;
    notifyTrainer?: boolean;
  },
  createdBy: string,
  origin: string
): Promise<{ ids: string[]; skipped: string[] }> {
  const programId = cleanUuid(body.programId);
  const employeeIds = Array.from(
    new Set([...(body.employeeIds ?? []), ...(body.employeeId ? [body.employeeId] : [])].map(cleanUuid).filter(Boolean))
  ) as string[];
  if (!programId) throw new ProgramError("カリキュラムを選んでください。", 400);
  if (employeeIds.length === 0) throw new ProgramError("受ける人を選んでください。", 400);
  if (!body.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(body.startDate)) {
    throw new ProgramError("開始日を入力してください。", 400);
  }
  const program = await getProgram(programId);
  const supabase = getSupabaseServerClient();

  // 同じカリキュラムを受講中の人は重ねて登録しない
  const { data: existing } = await supabase
    .from("training_trainees")
    .select("employee_id")
    .eq("program_id", programId)
    .eq("status", "active")
    .in("employee_id", employeeIds);
  const already = new Set((existing ?? []).map((e) => e.employee_id));
  const targets = employeeIds.filter((id) => !already.has(id));
  const trainerId = cleanUuid(body.trainerId);

  let rows: { id: string; employee_id: string; token: string }[] = [];
  if (targets.length) {
    const { data, error } = await supabase
      .from("training_trainees")
      .insert(
        targets.map((employeeId) => ({
          program_id: programId,
          employee_id: employeeId,
          start_date: body.startDate,
          trainer_employee_id: trainerId,
          weekend_shift: !!body.weekendShift,
          created_by: createdBy,
        }))
      )
      .select("id, employee_id, token");
    if (error) fail("割り当てに失敗しました", error);
    rows = (data ?? []) as typeof rows;
  }

  const people = await employeeRows([...targets, trainerId]);
  for (const row of rows) await ensureEnrollments(row.employee_id, program.entries, createdBy);
  if (body.notifyTrainee !== false) {
    for (const row of rows) {
      const p = people[row.employee_id];
      if (!p?.email) continue;
      await sendCurriculumAssignedNotification({
        to: p.email,
        name: p.name,
        curriculumName: program.name,
        startDate: body.startDate,
        url: `${origin}/training/trainee/${row.token}`,
        trainerName: trainerId ? people[trainerId]?.name : undefined,
      });
    }
  }
  if (body.notifyTrainer !== false && trainerId && people[trainerId]?.email && rows.length) {
    await sendTrainerAssignedNotification({
      to: people[trainerId].email!,
      trainerName: people[trainerId].name,
      traineeNames: rows.map((r) => people[r.employee_id]?.name ?? ""),
      curriculumName: program.name,
      startDate: body.startDate,
      url: `${origin}/training/portal/program/today`,
    });
  }
  const skippedNames = await employeeNames(Array.from(already));
  return { ids: rows.map((r) => r.id), skipped: Object.values(skippedNames) };
}

export async function updateTrainee(
  id: string,
  body: { startDate?: string; trainerId?: string | null; status?: string; weekendShift?: boolean }
): Promise<void> {
  const update: Record<string, unknown> = {};
  if (body.startDate !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.startDate)) throw new ProgramError("日付が読み取れません。", 400);
    update.start_date = body.startDate;
  }
  if (body.trainerId !== undefined) update.trainer_employee_id = cleanUuid(body.trainerId);
  if (body.weekendShift !== undefined) update.weekend_shift = !!body.weekendShift;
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
  if (by.id && /^[0-9a-f-]{36}$/i.test(by.id)) query = query.eq("id", by.id);
  else if (by.token && /^[0-9a-f-]{36}$/i.test(by.token)) query = query.eq("token", by.token);
  else throw new ProgramError(by.token ? "無効なリンクです。" : "受講者が見つかりません。", 404);
  const { data, error } = await query.maybeSingle();
  if (error) fail("受講者の取得に失敗しました", error);
  if (!data) throw new ProgramError(by.token ? "無効なリンクです。" : "受講者が見つかりません。", 404);
  return data as TraineeRow;
}

/** アプリのテストが付いた研修の受講枠を作る(配布中のテストだけ) */
async function ensureEnrollments(employeeId: string, entries: EntryRow[], invitedBy: string) {
  const courseIds = Array.from(new Set(entries.map((e) => e.course_id).filter(Boolean))) as string[];
  if (!courseIds.length) return;
  const supabase = getSupabaseServerClient();
  const { data: active } = await supabase.from("training_courses").select("id").in("id", courseIds).eq("status", "active");
  const ids = (active ?? []).map((c) => c.id as string);
  if (!ids.length) return;
  await supabase.from("training_enrollments").upsert(
    ids.map((courseId) => ({ course_id: courseId, employee_id: employeeId, invited_by: invitedBy })),
    { onConflict: "course_id,employee_id", ignoreDuplicates: true }
  );
}

// ---------------------------------------------------------------- 進み具合の計算

interface CheckRow {
  trainee_id: string;
  entry_id: string;
  done: boolean;
  roleplay: Record<string, boolean> | null;
  overall_ok: boolean;
  comment: string | null;
  checked_by: string | null;
  checked_at: string;
}

interface ExamRow {
  id: string;
  trainee_id: string;
  sheet: string;
  grades: Record<string, string> | null;
  notes: string | null;
  passed: boolean;
  evaluated_by: string | null;
  created_at: string;
}

interface CourseFacts {
  /** employee_id:course_id → 受講枠 */
  enrollment: Record<string, { id: string; invite_token: string }>;
  passed: Set<string>;
  videoPercent: Record<string, number>;
  activeCourses: Set<string>;
}

async function loadFacts(trainees: TraineeRow[], entriesByProgram: Record<string, EntryRow[]>) {
  const supabase = getSupabaseServerClient();
  const ids = trainees.map((t) => t.id);
  const none = ["00000000-0000-0000-0000-000000000000"];
  const [{ data: checks }, { data: exams }, { data: reflections }] = await Promise.all([
    supabase
      .from("training_trainee_checks")
      .select("trainee_id, entry_id, done, roleplay, overall_ok, comment, checked_by, checked_at")
      .in("trainee_id", ids.length ? ids : none),
    supabase
      .from("training_exam_results")
      .select("id, trainee_id, sheet, grades, notes, passed, evaluated_by, created_at")
      .in("trainee_id", ids.length ? ids : none)
      .order("created_at", { ascending: true }),
    supabase
      .from("training_reflections")
      .select("trainee_id, day_no, did, gap, fix_tomorrow, updated_at")
      .in("trainee_id", ids.length ? ids : none),
  ]);

  const courseIds = Array.from(
    new Set(Object.values(entriesByProgram).flat().map((e) => e.course_id).filter(Boolean))
  ) as string[];
  const employeeIds = Array.from(new Set(trainees.map((t) => t.employee_id)));
  const facts: CourseFacts = { enrollment: {}, passed: new Set(), videoPercent: {}, activeCourses: new Set() };
  if (courseIds.length && employeeIds.length) {
    const [{ data: enrollments }, { data: courses }] = await Promise.all([
      supabase
        .from("training_enrollments")
        .select("id, course_id, employee_id, invite_token")
        .in("course_id", courseIds)
        .in("employee_id", employeeIds),
      supabase.from("training_courses").select("id, status, video_url").in("id", courseIds),
    ]);
    const videoUrl: Record<string, string | null> = {};
    for (const c of (courses ?? []) as { id: string; status: string; video_url?: string | null }[]) {
      if (c.status === "active") facts.activeCourses.add(c.id);
      videoUrl[c.id] = c.video_url ?? null;
    }
    const enrollmentIds = (enrollments ?? []).map((e) => e.id as string);
    const [{ data: attempts }, videos] = await Promise.all([
      enrollmentIds.length
        ? supabase.from("training_attempts").select("enrollment_id, passed").in("enrollment_id", enrollmentIds).eq("status", "submitted")
        : Promise.resolve({ data: [] as { enrollment_id: string; passed: boolean | null }[] }),
      loadVideoStatusesForEnrollments(supabase, enrollmentIds),
    ]);
    const passedEnrollments = new Set((attempts ?? []).filter((a) => a.passed).map((a) => a.enrollment_id));
    for (const e of (enrollments ?? []) as { id: string; course_id: string; employee_id: string; invite_token: string }[]) {
      const key = `${e.employee_id}:${e.course_id}`;
      facts.enrollment[key] = { id: e.id, invite_token: e.invite_token };
      if (passedEnrollments.has(e.id)) facts.passed.add(key);
      const v = videos[e.id];
      if (v && v.video_url === videoUrl[e.course_id] && v.duration_sec > 0) {
        facts.videoPercent[key] = v.completed_at ? 100 : Math.min(100, Math.floor((v.watched_sec / v.duration_sec) * 100));
      }
    }
  }
  return {
    checks: (checks ?? []) as CheckRow[],
    exams: (exams ?? []) as ExamRow[],
    reflections: (reflections ?? []) as {
      trainee_id: string;
      day_no: number;
      did: string | null;
      gap: string | null;
      fix_tomorrow: string | null;
      updated_at: string;
    }[],
    courses: facts,
  };
}

type Facts = Awaited<ReturnType<typeof loadFacts>>;

export interface ComputedEntry {
  entry: EntryRow;
  date: string;
  dueDate: string;
  gate: Gate;
  state: EntryState;
  cleared: boolean;
  check: CheckRow | null;
  testPath: string | null;
  testPassed: boolean;
  videoPercent: number | null;
  /** テストが配布前で、まだ受けられない */
  testNotReady: boolean;
}

/** 1人分の、研修ごとの状態を決める */
export function computeEntries(trainee: TraineeRow, entries: EntryRow[], facts: Facts, today: string): ComputedEntry[] {
  const passedExamSheets = new Set(facts.exams.filter((x) => x.trainee_id === trainee.id && x.passed).map((x) => x.sheet));
  let blocked = false;
  return sortEntries(entries).map((entry) => {
    const date = entryDate(trainee.start_date, entry.day_no, trainee.weekend_shift);
    const dueDate = addDays(date, entry.due_days ?? DEFAULT_DUE_DAYS);
    const gate = resolveGate(entry);
    const check = facts.checks.find((c) => c.trainee_id === trainee.id && c.entry_id === entry.id) ?? null;
    const key = entry.course_id ? `${trainee.employee_id}:${entry.course_id}` : "";
    const testPassed = !!key && facts.courses.passed.has(key);
    const enrollment = key ? facts.courses.enrollment[key] : undefined;
    const testNotReady = !!entry.course_id && !facts.courses.activeCourses.has(entry.course_id);

    let cleared: boolean;
    if (gate === "test") cleared = testPassed;
    else if (gate === "ok") cleared = !!check?.overall_ok;
    else if (gate === "exam") cleared = !!check?.overall_ok || (!!entry.exam_sheet && passedExamSheets.has(entry.exam_sheet));
    else cleared = !!check?.done || !!check?.overall_ok || testPassed;

    // 配布前のテストは鍵にしない(飛ばす)
    const gating = gate !== "none" && !(gate === "test" && testNotReady);
    let state: EntryState;
    if (cleared) state = "done";
    else if (blocked && (gating || !!entry.course_id)) state = "locked";
    else if (gating && dueDate < today) state = "late";
    else if (date <= today) state = "now";
    else state = "todo";
    if (gating && !cleared) blocked = true;

    return {
      entry,
      date,
      dueDate,
      gate,
      state,
      cleared,
      check,
      testPath: enrollment ? `/training/${enrollment.invite_token}` : null,
      testPassed,
      videoPercent: key && facts.courses.videoPercent[key] !== undefined ? facts.courses.videoPercent[key] : null,
      testNotReady,
    };
  });
}

function toEntryView(c: ComputedEntry, names: Record<string, string>, canEvaluate: boolean) {
  const e = c.entry;
  return {
    id: e.id,
    dayNo: e.day_no,
    dayLabel: e.day_label,
    date: c.date,
    dueDate: c.dueDate,
    kind: e.kind,
    title: e.title,
    content: e.content,
    checkPoints: e.check_points,
    ownerName: e.owner_employee_id ? names[e.owner_employee_id] ?? "" : "",
    videoUrl: e.video_url,
    testPath: c.testNotReady ? null : c.testPath,
    testPassed: c.testPassed,
    testNotReady: c.testNotReady,
    hasTest: !!e.course_id,
    videoPercent: c.videoPercent,
    examSheet: e.exam_sheet,
    gate: c.gate,
    state: c.state,
    canEvaluate,
    check: c.check
      ? {
          done: c.check.done,
          roleplay: (c.check.roleplay ?? {}) as Record<string, boolean>,
          overallOk: c.check.overall_ok,
          comment: c.check.comment,
          checkedBy: c.check.checked_by,
          checkedAt: c.check.checked_at,
        }
      : null,
  };
}

/** 受講者1人分の全部(予定・状態・チェック・振り返り・検定) */
async function buildTraineeView(trainee: TraineeRow, canEvaluate: (entry: EntryRow) => boolean) {
  const program = await getProgram(trainee.program_id);
  await ensureEnrollments(trainee.employee_id, program.entries, "curriculum");
  const facts = await loadFacts([trainee], { [program.id]: program.entries });
  const names = await employeeNames([
    trainee.employee_id,
    trainee.trainer_employee_id,
    ...program.entries.map((e) => e.owner_employee_id),
  ]);
  const computed = computeEntries(trainee, program.entries, facts, todayJst());
  return {
    id: trainee.id,
    name: names[trainee.employee_id] ?? "",
    startDate: trainee.start_date,
    status: trainee.status,
    weekendShift: trainee.weekend_shift,
    trainerName: trainee.trainer_employee_id ? names[trainee.trainer_employee_id] ?? "" : "",
    programName: program.name,
    today: todayJst(),
    entries: computed.map((c) => toEntryView(c, names, canEvaluate(c.entry))),
    reflections: facts.reflections.map((r) => ({
      dayNo: r.day_no,
      did: r.did ?? "",
      gap: r.gap ?? "",
      fixTomorrow: r.fix_tomorrow ?? "",
      updatedAt: r.updated_at,
    })),
    exams: facts.exams.map((x) => ({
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
    throw new ProgramError("この人を見る権限がありません。", 403);
  }
  const view = await buildTraineeView(trainee, (e) => manager || isMainTrainer || (!!me && e.owner_employee_id === me));
  return {
    ...view,
    viewer: { manager, isMainTrainer },
    token: manager || isMainTrainer ? trainee.token : null,
    canEvaluateExams: manager || isMainTrainer || ownsSome,
  };
}

/** 受講者本人向け(本人用ページのリンクで開く) */
export async function getTraineeForSelf(token: string) {
  const trainee = await loadTrainee({ token });
  return buildTraineeView(trainee, () => false);
}

// ---------------------------------------------------------------- 全員の進み具合(表)

export async function getProgressBoard(actor: Actor, programId: string | null) {
  const manager = await isManager(actor);
  const programs = await listPrograms();
  const staffTrainees = (await traineesForStaff(actor, manager)).filter((t) => t.status === "active");
  const withTrainees = programs.filter((p) => staffTrainees.some((t) => t.program_id === p.id));
  const chosenId = programId ?? withTrainees[0]?.id ?? programs[0]?.id ?? null;
  if (!chosenId) return { programs: [], program: null, columns: [], rows: [], insights: null };

  const program = await getProgram(chosenId);
  const trainees = staffTrainees.filter((t) => t.program_id === chosenId);
  const facts = await loadFacts(trainees, { [program.id]: program.entries });
  const names = await employeeNames(trainees.flatMap((t) => [t.employee_id, t.trainer_employee_id]));
  const today = todayJst();

  // 列: 週ごと。検定は独立した列にする
  const maxDay = program.entries.length ? Math.max(...program.entries.map((e) => e.day_no)) : 0;
  const columns: { key: string; label: string; entryIds: string[] }[] = [];
  for (let w = 0; w <= Math.floor(maxDay / 7); w++) {
    const inWeek = program.entries.filter((e) => Math.floor(e.day_no / 7) === w);
    if (!inWeek.length) continue;
    const plain = inWeek.filter((e) => e.kind !== "exam");
    if (plain.length) columns.push({ key: `w${w}`, label: `${w + 1}週`, entryIds: plain.map((e) => e.id) });
    for (const ex of inWeek.filter((e) => e.kind === "exam")) {
      columns.push({ key: ex.id, label: ex.title.replace(/^ロープレ/, ""), entryIds: [ex.id] });
    }
  }

  const rows = trainees.map((t) => {
    const computed = computeEntries(t, program.entries, facts, today);
    const byId = Object.fromEntries(computed.map((c) => [c.entry.id, c]));
    const cells = columns.map((col) => {
      const cs = col.entryIds.map((id) => byId[id]).filter(Boolean);
      const considered = cs.filter((c) => c.gate !== "none" || c.entry.course_id);
      const target = considered.length ? considered : cs;
      let state: "done" | "now" | "late" | "todo";
      if (target.some((c) => c.state === "late")) state = "late";
      else if (target.every((c) => c.cleared || (c.gate === "none" && c.date < today))) state = "done";
      else if (cs.some((c) => c.date <= today)) state = "now";
      else state = "todo";
      return { key: col.key, state };
    });
    const late = computed.filter((c) => c.state === "late");
    const current = computed.find((c) => !c.cleared && c.gate !== "none" && c.state !== "locked");
    const lastReflection = facts.reflections
      .filter((r) => r.trainee_id === t.id)
      .reduce<string | null>((max, r) => (max && max > r.updated_at ? max : r.updated_at), null);
    const daysSinceStart = Math.floor((Date.parse(today) - Date.parse(t.start_date)) / 86400000);
    const reflectionStalled =
      daysSinceStart >= 2 && (!lastReflection || Date.parse(today) - Date.parse(lastReflection.slice(0, 10)) >= 2 * 86400000);
    let status = "";
    if (late.length) {
      const lateDays = Math.floor((Date.parse(today) - Date.parse(late[0].dueDate)) / 86400000);
      status = `${late[0].entry.title}が期限切れ(${lateDays}日)`;
    } else if (current) status = `いま: ${current.entry.title}`;
    else if (daysSinceStart < 0) status = `${t.start_date.slice(5).replace("-", "/")}から開始`;
    else status = "すべて済み";
    if (reflectionStalled && daysSinceStart >= 2) status += "・振り返りが止まっている";
    return {
      id: t.id,
      name: names[t.employee_id] ?? "",
      start: t.start_date,
      trainer: t.trainer_employee_id ? names[t.trainer_employee_id] ?? "" : "",
      cells,
      status,
      late: late.length > 0,
      reflectionStalled,
    };
  });

  // つまずき: 検定で不合格が多いもの・期限切れが多い研修
  const failsBySheet: Record<string, number> = {};
  for (const x of facts.exams) if (!x.passed) failsBySheet[x.sheet] = (failsBySheet[x.sheet] ?? 0) + 1;
  const topFail = Object.entries(failsBySheet).sort((a, b) => b[1] - a[1])[0];
  const lateByEntry: Record<string, number> = {};
  for (const t of trainees) {
    for (const c of computeEntries(t, program.entries, facts, today)) {
      if (c.state === "late") lateByEntry[c.entry.title] = (lateByEntry[c.entry.title] ?? 0) + 1;
    }
  }
  const topLate = Object.entries(lateByEntry).sort((a, b) => b[1] - a[1])[0];
  const weekAgo = addDays(today, -6);
  const reflectionsThisWeek = facts.reflections.filter((r) => r.updated_at.slice(0, 10) >= weekAgo).length;
  const expectedReflections = trainees.reduce((sum, t) => {
    const from = t.start_date > weekAgo ? t.start_date : weekAgo;
    const days = Math.floor((Date.parse(today) - Date.parse(from)) / 86400000) + 1;
    return sum + Math.max(0, Math.min(7, days));
  }, 0);

  return {
    programs: programs.map((p) => ({ id: p.id, name: p.name })),
    program: { id: program.id, name: program.name },
    columns: columns.map(({ key, label }) => ({ key, label })),
    rows,
    insights: {
      lateCount: rows.filter((r) => r.late).length,
      total: rows.length,
      topFail: topFail ? { sheet: findExamSheet(topFail[0])?.title ?? topFail[0], count: topFail[1] } : null,
      topLate: topLate ? { title: topLate[0], count: topLate[1] } : null,
      reflections: { done: reflectionsThisWeek, expected: expectedReflections },
      stalled: rows.filter((r) => r.reflectionStalled).map((r) => r.name),
    },
  };
}

/** カリキュラム一覧の「気にかけたい人」 */
export async function getWatchlist(actor: Actor) {
  const programs = await listPrograms();
  const items: { name: string; program: string; reason: string; level: "late" | "warn"; traineeId: string }[] = [];
  for (const p of programs.filter((x) => x.activeTrainees > 0)) {
    const board = await getProgressBoard(actor, p.id);
    for (const r of board.rows) {
      if (r.late) items.push({ name: r.name, program: p.name, reason: r.status, level: "late", traineeId: r.id });
      else if (r.reflectionStalled) items.push({ name: r.name, program: p.name, reason: "振り返りが2日以上止まっている", level: "warn", traineeId: r.id });
    }
  }
  return items.slice(0, 9);
}

// ---------------------------------------------------------------- 指導者の「今日」

const CHECK_KINDS = new Set(["roleplay", "exam", "accompany", "report", "lecture", "task", "self_study", "test"]);

export async function getTrainerToday(actor: Actor) {
  const manager = await isManager(actor);
  const me = actorEmployeeId(actor);
  const trainees = (await traineesForStaff(actor, manager)).filter((t) => t.status === "active");
  // 研修責任者でも、主に見る指導者・担当になっている人を優先して出す(全員分は「進み具合」で見る)
  const mine = trainees.filter(
    (t) => !manager || t.trainer_employee_id === me || !me
  );
  const programIds = Array.from(new Set(mine.map((t) => t.program_id)));
  const programs = await Promise.all(programIds.map((id) => getProgram(id)));
  const entriesByProgram = Object.fromEntries(programs.map((p) => [p.id, p.entries]));
  const facts = await loadFacts(mine, entriesByProgram);
  const names = await employeeNames(mine.map((t) => t.employee_id));
  const today = todayJst();
  const yesterday = addDays(today, -1);

  const tasks: {
    traineeId: string;
    name: string;
    entryId: string;
    title: string;
    kind: string;
    date: string;
    dayNo: number;
    late: boolean;
    lateDays: number;
    examSheet: string | null;
  }[] = [];
  for (const t of mine) {
    const isMain = t.trainer_employee_id === me || manager;
    const computed = computeEntries(t, entriesByProgram[t.program_id] ?? [], facts, today);
    for (const c of computed) {
      if (c.cleared || c.state === "locked" || c.state === "todo") continue;
      if (!isMain && c.entry.owner_employee_id !== me) continue;
      // テストは本人が受けるものなので、指導者の作業には入れない
      if (c.gate === "test" || !CHECK_KINDS.has(c.entry.kind)) continue;
      // 条件なしの研修は当日分だけ(実施のチェック)
      if (c.gate === "none" && (c.date !== today || c.check?.done)) continue;
      tasks.push({
        traineeId: t.id,
        name: names[t.employee_id] ?? "",
        entryId: c.entry.id,
        title: c.entry.title,
        kind: c.entry.kind,
        date: c.date,
        dayNo: c.entry.day_no,
        late: c.state === "late",
        lateDays: c.state === "late" ? Math.floor((Date.parse(today) - Date.parse(c.dueDate)) / 86400000) : 0,
        examSheet: c.entry.exam_sheet,
      });
    }
  }
  tasks.sort((a, b) => Number(b.late) - Number(a.late) || b.lateDays - a.lateDays || a.date.localeCompare(b.date));

  const reflections = facts.reflections
    .filter((r) => r.updated_at.slice(0, 10) >= yesterday)
    .map((r) => {
      const t = mine.find((x) => x.id === r.trainee_id)!;
      return {
        traineeId: r.trainee_id,
        name: names[t.employee_id] ?? "",
        dayNo: r.day_no,
        did: r.did ?? "",
        gap: r.gap ?? "",
        fixTomorrow: r.fix_tomorrow ?? "",
      };
    });

  return {
    name: actor.name,
    manager,
    tasks,
    reflections,
    trainees: mine.map((t) => ({ id: t.id, name: names[t.employee_id] ?? "", startDate: t.start_date })),
  };
}

// ---------------------------------------------------------------- 記録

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
  const roleplay = Object.fromEntries(ROLEPLAY_POINTS.map((p) => [p, !!body.roleplay?.[p]]));
  const { error } = await supabase.from("training_trainee_checks").upsert(
    {
      trainee_id: traineeId,
      entry_id: entryId,
      done: !!body.done || !!body.overallOk,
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
