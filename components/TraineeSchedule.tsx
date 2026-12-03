"use client";

import { useMemo, useState } from "react";
import {
  EXAM_GRADES,
  EXAM_SHEETS,
  ROLEPLAY_POINTS,
  findExamSheet,
  formatJpDate,
  kindLabel,
  todayJst,
} from "@/lib/trainingProgramShared";

/**
 * 新人1人分の研修スケジュール(日ごと)。
 * - staff: 指導者が、担当の研修に「実施」「ロープレの観点」「総合OK」「一言」を付ける
 * - self:  新人本人が、指導者のチェックを見て、日ごとに振り返りを書く
 */

export interface TraineeCheck {
  done: boolean;
  roleplay: Record<string, boolean>;
  overallOk: boolean;
  comment: string | null;
  checkedBy: string | null;
  checkedAt: string | null;
}

export interface TraineeEntry {
  id: string;
  dayNo: number;
  dayLabel: string | null;
  date: string;
  kind: string;
  title: string;
  content: string | null;
  checkPoints: string | null;
  ownerName: string;
  videoUrl: string | null;
  testPath: string | null;
  examSheet: string | null;
  canEvaluate: boolean;
  check: TraineeCheck | null;
}

export interface TraineeReflection {
  dayNo: number;
  did: string;
  gap: string;
  fixTomorrow: string;
}

export interface TraineeExam {
  id: string;
  sheet: string;
  grades: Record<string, string>;
  notes: string | null;
  passed: boolean;
  evaluatedBy: string | null;
  createdAt: string;
}

export interface TraineeView {
  id: string;
  name: string;
  startDate: string;
  trainerName: string;
  programName: string;
  entries: TraineeEntry[];
  reflections: TraineeReflection[];
  exams: TraineeExam[];
}

const ROLEPLAY_KINDS = new Set(["roleplay", "exam"]);

function CheckBadge({ check }: { check: TraineeCheck | null }) {
  if (!check) return <span className="text-muted" style={{ fontSize: 12 }}>未チェック</span>;
  if (check.overallOk) return <span style={{ fontSize: 12, color: "var(--color-success, #1a7f37)", fontWeight: 700 }}>✅ 総合OK</span>;
  if (check.done) return <span style={{ fontSize: 12, color: "#b26a00", fontWeight: 700 }}>🟡 実施済み</span>;
  return <span className="text-muted" style={{ fontSize: 12 }}>未チェック</span>;
}

function CheckEditor({
  entry,
  onSave,
}: {
  entry: TraineeEntry;
  onSave: (entryId: string, value: Omit<TraineeCheck, "checkedBy" | "checkedAt">) => Promise<void>;
}) {
  const [done, setDone] = useState(entry.check?.done ?? false);
  const [roleplay, setRoleplay] = useState<Record<string, boolean>>(entry.check?.roleplay ?? {});
  const [overallOk, setOverallOk] = useState(entry.check?.overallOk ?? false);
  const [comment, setComment] = useState(entry.check?.comment ?? "");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const touch = () => setDirty(true);
  const showRoleplay = ROLEPLAY_KINDS.has(entry.kind);

  return (
    <div style={{ marginTop: 8, padding: 10, background: "#f8fafc", borderRadius: 8 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 400 }}>
          <input type="checkbox" style={{ width: "auto" }} checked={done} onChange={(e) => { setDone(e.target.checked); touch(); }} />
          実施した
        </label>
        {showRoleplay &&
          ROLEPLAY_POINTS.map((p) => (
            <label key={p} style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 400 }}>
              <input
                type="checkbox"
                style={{ width: "auto" }}
                checked={!!roleplay[p]}
                onChange={(e) => { setRoleplay({ ...roleplay, [p]: e.target.checked }); touch(); }}
              />
              {p}
            </label>
          ))}
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 700 }}>
          <input
            type="checkbox"
            style={{ width: "auto" }}
            checked={overallOk}
            onChange={(e) => { setOverallOk(e.target.checked); if (e.target.checked) setDone(true); touch(); }}
          />
          総合OK(次の工程へ)
        </label>
      </div>
      <input
        type="text"
        placeholder="指導者の一言(フィードバックは1日1点だけ)"
        value={comment}
        onChange={(e) => { setComment(e.target.value); touch(); }}
        style={{ marginTop: 8 }}
      />
      <button
        className="btn btn-primary btn-sm"
        style={{ marginTop: 8 }}
        disabled={saving || !dirty}
        onClick={async () => {
          setSaving(true);
          try {
            await onSave(entry.id, { done, roleplay, overallOk, comment });
            setDirty(false);
          } finally {
            setSaving(false);
          }
        }}
      >
        {saving ? "保存中..." : dirty ? "チェックを保存" : "保存済み"}
      </button>
      {entry.check?.checkedBy && !dirty && (
        <span className="text-muted" style={{ fontSize: 12, marginLeft: 8 }}>
          {entry.check.checkedBy}さんが記録
        </span>
      )}
    </div>
  );
}

function CheckReadOnly({ entry }: { entry: TraineeEntry }) {
  const c = entry.check;
  if (!c) return null;
  const points = ROLEPLAY_KINDS.has(entry.kind) ? ROLEPLAY_POINTS.filter((p) => c.roleplay[p]) : [];
  return (
    <div style={{ marginTop: 6, fontSize: 13 }}>
      {points.length > 0 && <div className="text-muted">できていたこと: {points.join("・")}</div>}
      {c.comment && (
        <div style={{ marginTop: 4, padding: "6px 10px", background: "#fff8e1", borderRadius: 6 }}>
          💬 {c.checkedBy ? `${c.checkedBy}さん: ` : ""}
          {c.comment}
        </div>
      )}
    </div>
  );
}

function ReflectionEditor({
  dayNo,
  initial,
  onSave,
}: {
  dayNo: number;
  initial: TraineeReflection | undefined;
  onSave: (r: TraineeReflection) => Promise<void>;
}) {
  const [did, setDid] = useState(initial?.did ?? "");
  const [gap, setGap] = useState(initial?.gap ?? "");
  const [fix, setFix] = useState(initial?.fixTomorrow ?? "");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  return (
    <div style={{ marginTop: 10, padding: 10, border: "1px dashed #cbd5e1", borderRadius: 8 }}>
      <p style={{ fontWeight: 700, margin: "0 0 6px" }}>📓 この日の振り返り</p>
      <div className="field">
        <label>今日できたこと</label>
        <input type="text" value={did} onChange={(e) => { setDid(e.target.value); setDirty(true); }} />
      </div>
      <div className="field">
        <label>ズレたこと</label>
        <input type="text" value={gap} onChange={(e) => { setGap(e.target.value); setDirty(true); }} />
      </div>
      <div className="field">
        <label>明日1つ直すこと</label>
        <input type="text" value={fix} onChange={(e) => { setFix(e.target.value); setDirty(true); }} />
      </div>
      <button
        className="btn btn-primary btn-sm"
        disabled={saving || !dirty}
        onClick={async () => {
          setSaving(true);
          try {
            await onSave({ dayNo, did, gap, fixTomorrow: fix });
            setDirty(false);
          } finally {
            setSaving(false);
          }
        }}
      >
        {saving ? "保存中..." : dirty ? "振り返りを保存" : initial ? "保存済み" : "振り返りを保存"}
      </button>
    </div>
  );
}

function ReflectionReadOnly({ r }: { r: TraineeReflection | undefined }) {
  if (!r || (!r.did && !r.gap && !r.fixTomorrow)) {
    return <p className="text-muted" style={{ fontSize: 12, margin: "8px 0 0" }}>📓 本人の振り返り: まだありません</p>;
  }
  return (
    <div style={{ marginTop: 8, fontSize: 13, padding: 8, background: "#f1f5f9", borderRadius: 6 }}>
      <div>📓 <b>本人の振り返り</b></div>
      {r.did && <div>できたこと: {r.did}</div>}
      {r.gap && <div>ズレたこと: {r.gap}</div>}
      {r.fixTomorrow && <div>明日直すこと: {r.fixTomorrow}</div>}
    </div>
  );
}

export function ExamPanel({
  exams,
  canEvaluate,
  onSave,
}: {
  exams: TraineeExam[];
  canEvaluate: boolean;
  onSave?: (sheet: string, grades: Record<string, string>, notes: string) => Promise<void>;
}) {
  const [sheetKey, setSheetKey] = useState("");
  const [grades, setGrades] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const sheet = findExamSheet(sheetKey);

  return (
    <div>
      {exams.length === 0 ? (
        <p className="text-muted" style={{ marginTop: 0 }}>まだ検定の記録はありません。</p>
      ) : (
        <ul style={{ paddingLeft: 18, marginTop: 0 }}>
          {exams.map((x) => {
            const s = findExamSheet(x.sheet);
            const weak = s ? s.items.filter((i) => x.grades[i.no] && !["良い", "条件付き"].includes(x.grades[i.no])) : [];
            return (
              <li key={x.id} style={{ marginBottom: 8 }}>
                <b>{s?.title ?? x.sheet}</b> {x.passed ? "✅ 合格" : "❌ 不合格"}
                <span className="text-muted" style={{ fontSize: 12 }}>
                  {" "}
                  ({x.createdAt.slice(0, 10)}{x.evaluatedBy ? `・${x.evaluatedBy}さん` : ""})
                </span>
                {weak.length > 0 && (
                  <div style={{ fontSize: 13 }}>
                    もう一歩: {weak.map((i) => `${i.text}(${x.grades[i.no]})`).join("、")}
                  </div>
                )}
                {x.notes && <div style={{ fontSize: 13 }}>特記事項: {x.notes}</div>}
              </li>
            );
          })}
        </ul>
      )}

      {canEvaluate && onSave && (
        <div style={{ marginTop: 8 }}>
          <select value={sheetKey} onChange={(e) => { setSheetKey(e.target.value); setGrades({}); }} style={{ width: "auto" }}>
            <option value="">検定を記録する(シートを選ぶ)</option>
            {EXAM_SHEETS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.title}
              </option>
            ))}
          </select>
          {sheet && (
            <div style={{ marginTop: 8 }}>
              {sheet.items.map((item) => (
                <div key={item.no} style={{ padding: "6px 0", borderBottom: "1px solid #eef2f7" }}>
                  {item.gate && <p className="text-muted" style={{ fontSize: 12, margin: "4px 0" }}>― {item.gate} ―</p>}
                  <div style={{ fontSize: 13 }}>
                    <span className="text-muted">{item.area}</span> {item.text}
                  </div>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                    {EXAM_GRADES.map((g) => (
                      <button
                        key={g}
                        type="button"
                        className={`btn btn-sm ${grades[item.no] === g ? "btn-primary" : "btn-outline"}`}
                        onClick={() => setGrades({ ...grades, [item.no]: g })}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="field" style={{ marginTop: 8 }}>
                <label>特記事項</label>
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <p className="text-muted" style={{ fontSize: 12 }}>
                全部の項目が「良い」か「条件付き」なら合格として記録します。
              </p>
              <button
                className="btn btn-primary btn-sm"
                disabled={saving || sheet.items.some((i) => !grades[i.no])}
                onClick={async () => {
                  setSaving(true);
                  try {
                    await onSave(sheet.key, grades, notes);
                    setSheetKey("");
                    setGrades({});
                    setNotes("");
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                {saving ? "保存中..." : sheet.items.some((i) => !grades[i.no]) ? "全部の項目を採点してください" : "検定の結果を記録"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function TraineeSchedule({
  view,
  mode,
  onSaveCheck,
  onSaveReflection,
  focusEntryId,
}: {
  view: TraineeView;
  mode: "staff" | "self";
  focusEntryId?: string | null;
  onSaveCheck?: (entryId: string, value: Omit<TraineeCheck, "checkedBy" | "checkedAt">) => Promise<void>;
  onSaveReflection?: (r: TraineeReflection) => Promise<void>;
}) {
  const today = todayJst();
  const days = useMemo(() => {
    const map = new Map<number, TraineeEntry[]>();
    for (const e of view.entries) map.set(e.dayNo, [...(map.get(e.dayNo) ?? []), e]);
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [view.entries]);
  const todayDay = days.find(([, es]) => es[0].date === today)?.[0] ?? null;
  const [showPast, setShowPast] = useState(false);
  const pastCount = days.filter(([, es]) => es[0].date < today).length;
  const visible = showPast
    ? days
    : days.filter(
        ([, es]) =>
          es[0].date >= today ||
          es.some((e) => e.id === focusEntryId || (e.canEvaluate && !e.check?.overallOk && !e.check?.done))
      );

  return (
    <div>
      {pastCount > 0 && (
        <button className="btn btn-outline btn-sm" style={{ marginBottom: 12 }} onClick={() => setShowPast(!showPast)}>
          {showPast ? "▲ 過ぎた日を隠す" : `▼ 過ぎた日もすべて表示(${pastCount}日)`}
        </button>
      )}
      {visible.length === 0 && <p className="text-muted">予定はすべて終わりました。</p>}
      {visible.map(([dayNo, entries]) => {
        const date = entries[0].date;
        const isToday = dayNo === todayDay;
        const reflection = view.reflections.find((r) => r.dayNo === dayNo);
        return (
          <div
            key={dayNo}
            id={isToday ? "today" : undefined}
            className="card"
            style={{ marginBottom: 12, borderLeft: isToday ? "5px solid #e53935" : undefined, opacity: date < today && !isToday ? 0.85 : 1 }}
          >
            <p style={{ fontWeight: 700, margin: "0 0 8px" }}>
              {isToday && <span style={{ color: "#e53935" }}>今日 </span>}
              {formatJpDate(date)}
              <span className="text-muted" style={{ fontWeight: 400, fontSize: 13 }}>
                {" "}
                {dayNo + 1}日目{entries[0].dayLabel ? `・${entries[0].dayLabel}` : ""}
              </span>
            </p>
            {entries.map((e) => (
              <div key={e.id} id={`entry-${e.id}`} style={{ padding: "8px 0", borderTop: "1px solid #eef2f7", scrollMarginTop: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <div>
                    <span className="text-muted" style={{ fontSize: 12 }}>{kindLabel(e.kind, !!e.testPath)}</span>
                    {e.ownerName && <span className="text-muted" style={{ fontSize: 12 }}> ・担当 {e.ownerName}さん</span>}
                    <div style={{ fontWeight: 600 }}>{e.title}</div>
                  </div>
                  <CheckBadge check={e.check} />
                </div>
                {e.content && <div style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>{e.content}</div>}
                {e.checkPoints && (
                  <div style={{ fontSize: 13, marginTop: 4 }}>
                    <span className="text-muted">判定観点:</span> {e.checkPoints}
                  </div>
                )}
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
                  {e.videoUrl && (
                    <a className="btn btn-outline btn-sm" href={e.videoUrl} target="_blank" rel="noreferrer">
                      ▶ 動画・資料
                    </a>
                  )}
                  {e.testPath && (
                    <a className="btn btn-outline btn-sm" href={e.testPath} target="_blank" rel="noreferrer">
                      📝 テストを受ける
                    </a>
                  )}
                  {e.examSheet && (
                    <span className="text-muted" style={{ fontSize: 12, alignSelf: "center" }}>
                      検定シート: {findExamSheet(e.examSheet)?.title}
                    </span>
                  )}
                </div>
                {mode === "staff" && e.canEvaluate && onSaveCheck ? (
                  <CheckEditor entry={e} onSave={onSaveCheck} />
                ) : (
                  <CheckReadOnly entry={e} />
                )}
              </div>
            ))}
            {mode === "self" && onSaveReflection && date <= today && (
              <ReflectionEditor dayNo={dayNo} initial={reflection} onSave={onSaveReflection} />
            )}
            {mode === "staff" && date <= today && <ReflectionReadOnly r={reflection} />}
          </div>
        );
      })}
    </div>
  );
}
