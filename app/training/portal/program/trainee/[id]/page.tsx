"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import TraineeSchedule, { ExamPanel, type TraineeCheck, type TraineeView } from "@/components/TraineeSchedule";
import CurriculumNav from "@/components/CurriculumNav";
import { PORTAL_LOGIN_PATH, portalApi } from "@/lib/trainingPortalClient";
import { OPERATING_RULES } from "@/lib/trainingProgramShared";

/**
 * 新人1人分のチェック画面(指導者・研修責任者)。
 * 担当の研修に「実施した」「ロープレの観点」「総合OK」「一言」を付け、ロープレ検定を記録する。
 * 本人の振り返りもここで読める。
 */

interface StaffView extends TraineeView {
  status: string;
  weekendShift: boolean;
  viewer: { manager: boolean; isMainTrainer: boolean };
  token: string | null;
  canEvaluateExams: boolean;
}

export default function TraineeStaffPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [view, setView] = useState<StaffView | null>(null);
  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([]);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [edit, setEdit] = useState<{ startDate: string; trainerId: string; status: string; weekendShift: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const v = await portalApi<StaffView>(`/api/training/program/trainees/${params.id}`);
      if (!v) return router.replace(PORTAL_LOGIN_PATH);
      setView(v);
      if (v.viewer.manager) {
        const o = await portalApi<{ employees: { id: string; name: string }[] }>("/api/training/program");
        setEmployees(o?.employees ?? []);
      }
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    }
  }, [params.id, router]);

  useEffect(() => {
    load();
  }, [load]);

  // 「今日のチェック」から来たときは、その研修までスクロールする
  const [focusEntry, setFocusEntry] = useState<string | null>(null);
  useEffect(() => {
    setFocusEntry(new URLSearchParams(window.location.search).get("entry"));
  }, []);
  useEffect(() => {
    if (!view || !focusEntry) return;
    const t = window.setTimeout(() => document.getElementById(`entry-${focusEntry}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 200);
    return () => window.clearTimeout(t);
  }, [view, focusEntry]);

  async function saveCheck(entryId: string, value: Omit<TraineeCheck, "checkedBy" | "checkedAt">) {
    try {
      await portalApi(`/api/training/program/trainees/${params.id}/checks`, { method: "POST", json: { entryId, ...value } });
      setMessage({ type: "success", text: "チェックを保存しました。本人のページにも表示されます。" });
      await load();
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
      throw e;
    }
  }

  async function saveExam(sheet: string, grades: Record<string, string>, notes: string) {
    try {
      const res = await portalApi<{ passed: boolean }>(`/api/training/program/trainees/${params.id}/exams`, {
        method: "POST",
        json: { sheet, grades, notes },
      });
      setMessage({ type: "success", text: res?.passed ? "検定の結果を記録しました(合格)。" : "検定の結果を記録しました(不合格。再検定しましょう)。" });
      await load();
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
      throw e;
    }
  }

  if (!view) {
    return (
      <main className="page page-wide">
        {message ? <div className="alert alert-error">{message.text}</div> : <p className="text-muted">読み込み中...</p>}
      </main>
    );
  }

  const myEntries = view.entries.filter((e) => e.canEvaluate);

  return (
    <main className="page page-wide">
      <CurriculumNav active={view.viewer.manager ? "progress" : "today"} manager={view.viewer.manager} />
      <div className="page-header">
        <h1>{view.name}さんの研修</h1>
        <p>
          {view.programName}
          {view.trainerName ? `・指導者 ${view.trainerName}さん` : ""}
          {view.token && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ marginLeft: 8 }}
              onClick={() => {
                const url = `${window.location.origin}/training/trainee/${view.token}`;
                navigator.clipboard?.writeText(url).then(
                  () => setMessage({ type: "success", text: "本人用ページのリンクをコピーしました。LINE WORKS などで送れます。" }),
                  () => window.prompt("このリンクを本人に送ってください", url)
                );
              }}
            >
              本人用ページのリンクをコピー
            </button>
          )}
        </p>
      </div>

      {message && <div className={`alert ${message.type === "error" ? "alert-error" : "alert-success"}`}>{message.text}</div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <p style={{ fontWeight: 700, marginTop: 0, marginBottom: 4 }}>チェックのルール</p>
        <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14 }}>
          {OPERATING_RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <p className="text-muted" style={{ fontSize: 13, marginBottom: 0 }}>
          {view.viewer.manager || view.viewer.isMainTrainer
            ? "あなたは全部の研修をチェックできます。"
            : `あなたが担当の研修(${myEntries.length}件)だけチェックできます。`}
        </p>
      </div>

      <div className="section">
        <div className="section-title">
          <span className="dot" />
          <h2>スケジュールとチェック</h2>
        </div>
        <TraineeSchedule view={view} mode="staff" onSaveCheck={saveCheck} focusEntryId={focusEntry} />
      </div>

      <div className="section">
        <div className="section-title">
          <span className="dot" />
          <h2>ロープレ検定(商談1〜3回目)</h2>
        </div>
        <div className="card">
          <ExamPanel exams={view.exams} canEvaluate={view.canEvaluateExams} onSave={saveExam} />
        </div>
      </div>

      {view.viewer.manager && (
        <div className="section">
          <div className="section-title">
            <span className="dot" />
            <h2>登録内容の変更(研修責任者)</h2>
          </div>
          <div className="card">
            {!edit ? (
              <button
                className="btn btn-outline btn-sm"
                onClick={() => setEdit({ startDate: view.startDate, trainerId: "", status: view.status, weekendShift: view.weekendShift })}
              >
                開始日・指導者・状態を変える
              </button>
            ) : (
              <>
                <div className="field">
                  <label>開始日(研修の1日目)</label>
                  <input type="date" value={edit.startDate} onChange={(e) => setEdit({ ...edit, startDate: e.target.value })} style={{ width: "auto" }} />
                </div>
                <div className="field">
                  <label>主に見る指導者</label>
                  <select value={edit.trainerId} onChange={(e) => setEdit({ ...edit, trainerId: e.target.value })}>
                    <option value="">変えない</option>
                    <option value="none">外す</option>
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                  </select>
                </div>
                <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400, marginBottom: 12 }}>
                  <input
                    type="checkbox"
                    style={{ width: "auto" }}
                    checked={edit.weekendShift}
                    onChange={(e) => setEdit({ ...edit, weekendShift: e.target.checked })}
                  />
                  土日に入る研修を、次の月曜にずらす
                </label>
                <div className="field">
                  <label>状態</label>
                  <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })} style={{ width: "auto" }}>
                    <option value="active">研修中</option>
                    <option value="graduated">卒業</option>
                    <option value="archived">終了(一覧から隠す)</option>
                  </select>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={async () => {
                      try {
                        await portalApi(`/api/training/program/trainees/${params.id}`, {
                          method: "PATCH",
                          json: {
                            startDate: edit.startDate,
                            status: edit.status,
                            weekendShift: edit.weekendShift,
                            ...(edit.trainerId ? { trainerId: edit.trainerId === "none" ? null : edit.trainerId } : {}),
                          },
                        });
                        setEdit(null);
                        setMessage({ type: "success", text: "変更しました。" });
                        await load();
                      } catch (e) {
                        setMessage({ type: "error", text: (e as Error).message });
                      }
                    }}
                  >
                    保存
                  </button>
                  <button className="btn btn-outline btn-sm" onClick={() => setEdit(null)}>
                    やめる
                  </button>
                  <button
                    className="btn btn-outline btn-sm"
                    style={{ color: "var(--color-error)" }}
                    onClick={async () => {
                      if (!confirm(`${view.name}さんの登録を消します。チェック・振り返り・検定の記録も消えます。消しますか？`)) return;
                      try {
                        await portalApi(`/api/training/program/trainees/${params.id}`, { method: "DELETE" });
                        router.replace("/training/portal/program/progress");
                      } catch (e) {
                        setMessage({ type: "error", text: (e as Error).message });
                      }
                    }}
                  >
                    登録を消す
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
