"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PORTAL_HOME_PATH, PORTAL_LOGIN_PATH, portalApi } from "@/lib/trainingPortalClient";
import { formatJpDate, todayJst } from "@/lib/trainingProgramShared";

/**
 * 新人研修の管理(社員用ポータル)。これまでスプレッドシート「研修計画」で管理していたもの。
 * - 指導者: 担当している新人を開いて、チェック・一言・ロープレ検定を記録する
 * - 研修責任者(管理者): 新人の登録、研修プログラム(スケジュールの型)と研修一覧の編集
 */

interface Trainee {
  id: string;
  name: string;
  programId: string;
  programName: string;
  startDate: string;
  trainerName: string;
  status: string;
  token: string | null;
  entryCount: number;
  doneCount: number;
}

interface Program {
  id: string;
  name: string;
  description: string | null;
  entryCount: number;
  days: number;
}

interface Overview {
  name: string;
  manager: boolean;
  trainees: Trainee[];
  programs: Program[];
  employees: { id: string; name: string }[];
}

export default function ProgramHomePage() {
  const router = useRouter();
  const [data, setData] = useState<Overview | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ employeeId: "", programId: "", startDate: todayJst(), trainerId: "" });
  const [newProgram, setNewProgram] = useState({ name: "", copyFrom: "" });
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await portalApi<Overview>("/api/training/program");
      if (!d) return router.replace(PORTAL_LOGIN_PATH);
      setData(d);
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function act(fn: () => Promise<string>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ type: "success", text: await fn() });
      await load();
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function copyLink(t: Trainee) {
    if (!t.token) return;
    const url = `${window.location.origin}/training/trainee/${t.token}`;
    navigator.clipboard?.writeText(url).then(
      () => setMessage({ type: "success", text: `${t.name}さん用のページのリンクをコピーしました。LINE WORKS などで本人に送ってください。` }),
      () => window.prompt("このリンクを本人に送ってください", url)
    );
  }

  if (!data) {
    return (
      <main className="page page-wide">
        {message ? <div className="alert alert-error">{message.text}</div> : <p className="text-muted">読み込み中...</p>}
      </main>
    );
  }

  const trainees = data.trainees.filter((t) => showArchived || t.status === "active");

  return (
    <main className="page page-wide">
      <div className="page-header">
        <h1>新人研修の管理</h1>
        <p>
          新人ごとのスケジュール・指導者のチェック・本人の振り返り・ロープレ検定をまとめて管理します。
          <a href={PORTAL_HOME_PATH} style={{ marginLeft: 8 }}>
            ポータルのトップへ戻る
          </a>
        </p>
      </div>

      {message && <div className={`alert ${message.type === "error" ? "alert-error" : "alert-success"}`}>{message.text}</div>}

      <div className="section">
        <div className="section-title">
          <span className="dot" />
          <h2>{data.manager ? "新人の一覧" : "担当している新人"}</h2>
        </div>
        {trainees.length === 0 ? (
          <div className="card">
            <p className="text-muted" style={{ margin: 0 }}>
              {data.manager
                ? "まだ新人が登録されていません。下の「新人を登録する」から登録してください。"
                : "担当している新人はいません。研修責任者が、新人の指導者や研修の担当にあなたを入れると、ここに表示されます。"}
            </p>
          </div>
        ) : (
          trainees.map((t) => (
            <div key={t.id} className="card" style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <div>
                  <p style={{ fontWeight: 700, margin: 0 }}>
                    {t.name}さん{t.status !== "active" ? (t.status === "graduated" ? "(卒業)" : "(終了)") : ""}
                  </p>
                  <p className="text-muted" style={{ fontSize: 13, margin: "2px 0 0" }}>
                    {t.programName}・{formatJpDate(t.startDate)}から{t.trainerName ? `・指導者 ${t.trainerName}さん` : ""}
                    ・チェック済み {t.doneCount} / {t.entryCount}
                  </p>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <a className="btn btn-primary btn-sm" href={`/training/portal/program/trainee/${t.id}`}>
                    開いてチェックする
                  </a>
                  {t.token && (
                    <button className="btn btn-outline btn-sm" onClick={() => copyLink(t)}>
                      本人用ページのリンクをコピー
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
        {data.trainees.some((t) => t.status !== "active") && (
          <button className="btn btn-outline btn-sm" onClick={() => setShowArchived(!showArchived)}>
            {showArchived ? "研修中の人だけ表示" : "卒業・終了した人も表示"}
          </button>
        )}
      </div>

      {data.manager && (
        <>
          <div className="section">
            <div className="section-title">
              <span className="dot" />
              <h2>新人を登録する</h2>
            </div>
            <div className="card">
              {data.programs.length === 0 ? (
                <p className="text-muted" style={{ margin: 0 }}>先に下で研修プログラムを作ってください。</p>
              ) : (
                <>
                  <div className="field">
                    <label>新人</label>
                    <select value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })}>
                      <option value="">選んでください</option>
                      {data.employees.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>研修プログラム</label>
                    <select value={form.programId} onChange={(e) => setForm({ ...form, programId: e.target.value })}>
                      <option value="">選んでください</option>
                      {data.programs.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>入社日(研修の1日目)</label>
                    <input
                      type="date"
                      value={form.startDate}
                      onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                      style={{ width: "auto" }}
                    />
                  </div>
                  <div className="field">
                    <label>主に見る指導者(全部の研修をチェックできます)</label>
                    <select value={form.trainerId} onChange={(e) => setForm({ ...form, trainerId: e.target.value })}>
                      <option value="">決めない</option>
                      {data.employees.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    className="btn btn-primary"
                    disabled={busy || !form.employeeId || !form.programId || !form.startDate}
                    onClick={() =>
                      act(async () => {
                        await portalApi("/api/training/program/trainees", { method: "POST", json: form });
                        setForm({ ...form, employeeId: "" });
                        return "登録しました。「本人用ページのリンクをコピー」で、本人にリンクを送ってください。";
                      })
                    }
                  >
                    登録する
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="section">
            <div className="section-title">
              <span className="dot" />
              <h2>研修プログラム(スケジュールの型)</h2>
            </div>
            <div className="card">
              {data.programs.map((p) => (
                <div
                  key={p.id}
                  style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center", padding: "8px 0", borderBottom: "1px solid #eef2f7" }}
                >
                  <div>
                    <b>{p.name}</b>
                    <span className="text-muted" style={{ fontSize: 13 }}>
                      {" "}
                      ({p.days}日間・{p.entryCount}件)
                    </span>
                  </div>
                  <a className="btn btn-outline btn-sm" href={`/training/portal/program/edit/${p.id}`}>
                    中身を編集
                  </a>
                </div>
              ))}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                <input
                  type="text"
                  placeholder="新しいプログラム名(例: 新人研修 2027年春)"
                  value={newProgram.name}
                  onChange={(e) => setNewProgram({ ...newProgram, name: e.target.value })}
                  style={{ flex: "1 1 220px" }}
                />
                <select
                  value={newProgram.copyFrom}
                  onChange={(e) => setNewProgram({ ...newProgram, copyFrom: e.target.value })}
                  style={{ width: "auto" }}
                >
                  <option value="">空から作る</option>
                  {data.programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      「{p.name}」を写して作る
                    </option>
                  ))}
                </select>
                <button
                  className="btn btn-outline btn-sm"
                  disabled={busy || !newProgram.name.trim()}
                  onClick={() =>
                    act(async () => {
                      const res = await portalApi<{ id: string }>("/api/training/program/programs", {
                        method: "POST",
                        json: { name: newProgram.name, copyFrom: newProgram.copyFrom || undefined },
                      });
                      if (res) router.push(`/training/portal/program/edit/${res.id}`);
                      return "プログラムを作りました。";
                    })
                  }
                >
                  プログラムを作る
                </button>
              </div>
            </div>
          </div>

          <div className="section">
            <div className="section-title">
              <span className="dot" />
              <h2>研修一覧(マスタ)</h2>
            </div>
            <div className="card">
              <p className="text-muted" style={{ marginTop: 0 }}>
                研修の項目・教材・担当・動画をまとめた一覧です。プログラムを作るときに、ここから選んで入れられます。
              </p>
              <a className="btn btn-outline" href="/training/portal/program/items">
                研修一覧を開く
              </a>
            </div>
          </div>
        </>
      )}
    </main>
  );
}
