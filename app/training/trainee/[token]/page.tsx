"use client";

import { useCallback, useEffect, useState } from "react";
import TraineeSchedule, { ExamPanel, type TraineeReflection, type TraineeView } from "@/components/TraineeSchedule";
import { FIRST_YEAR_ROADMAP, GRADUATION_REQUIREMENTS, OPERATING_RULES } from "@/lib/trainingProgramShared";

/**
 * 新人本人用のページ(研修責任者・指導者から届いたリンクで開く。ログイン不要)。
 * 自分の研修スケジュール、指導者のチェックと一言、ロープレ検定の結果を見て、日ごとに振り返りを書く。
 */
export default function TraineePage({ params }: { params: { token: string } }) {
  const [view, setView] = useState<TraineeView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/training/trainee/${params.token}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error ?? "読み込みに失敗しました。");
      return;
    }
    setView(data);
  }, [params.token]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveReflection(r: TraineeReflection) {
    const res = await fetch(`/api/training/trainee/${params.token}/reflections`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(r),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(data.error ?? "保存に失敗しました。");
      throw new Error(data.error);
    }
    setSaved("振り返りを保存しました。指導者も見られます。");
    await load();
  }

  if (error) {
    return (
      <main className="page page-narrow">
        <div className="alert alert-error">{error}</div>
      </main>
    );
  }
  if (!view) {
    return (
      <main className="page page-narrow">
        <p className="text-muted">読み込み中...</p>
      </main>
    );
  }

  const total = view.entries.length;
  const ok = view.entries.filter((e) => e.check?.overallOk || e.check?.done).length;

  return (
    <main className="page page-wide">
      <div className="page-header">
        <h1>{view.name}さんの研修</h1>
        <p>
          {view.programName}
          {view.trainerName ? `・指導者 ${view.trainerName}さん` : ""}
        </p>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <p style={{ fontWeight: 700, marginTop: 0 }}>進み具合: {ok} / {total}</p>
        <div style={{ height: 8, background: "#e5e7eb", borderRadius: 4, overflow: "hidden", marginBottom: 12 }}>
          <div style={{ width: `${total ? Math.round((ok / total) * 100) : 0}%`, height: "100%", background: "var(--color-success, #1a7f37)" }} />
        </div>
        <p style={{ fontWeight: 700, marginBottom: 4 }}>研修のルール</p>
        <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14 }}>
          {OPERATING_RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <a className="btn btn-primary btn-sm" href="#today" style={{ marginTop: 12 }}>
          今日の予定へ
        </a>
      </div>

      {saved && <div className="alert alert-success">{saved}</div>}

      <div className="section">
        <div className="section-title">
          <span className="dot" />
          <h2>スケジュールと振り返り</h2>
        </div>
        <TraineeSchedule view={view} mode="self" onSaveReflection={saveReflection} />
      </div>

      <div className="section">
        <div className="section-title">
          <span className="dot" />
          <h2>ロープレ検定の結果</h2>
        </div>
        <div className="card">
          <ExamPanel exams={view.exams} canEvaluate={false} />
        </div>
      </div>

      <div className="section">
        <div className="section-title">
          <span className="dot" />
          <h2>1年目の全体像と卒業要件</h2>
        </div>
        <div className="card">
          <ul style={{ marginTop: 0, paddingLeft: 20 }}>
            {FIRST_YEAR_ROADMAP.map((r) => (
              <li key={r.period} style={{ marginBottom: 4 }}>
                <b>{r.period}</b>: {r.text}
              </li>
            ))}
          </ul>
          <p style={{ fontWeight: 700, marginBottom: 4 }}>卒業要件</p>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {GRADUATION_REQUIREMENTS.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      </div>
    </main>
  );
}
