"use client";

import { useCallback, useEffect, useState } from "react";
import TraineeSchedule, { ExamPanel, type TraineeEntry, type TraineeReflection, type TraineeView } from "@/components/TraineeSchedule";
import { FIRST_YEAR_ROADMAP, GRADUATION_REQUIREMENTS, OPERATING_RULES, formatJpDate, kindLabel } from "@/lib/trainingProgramShared";

/**
 * 受講者本人のページ(割り当てのときに届いたリンクで開く。ログイン不要)。
 * 「今日」: 今日やること(期限を過ぎたもの・前の研修が済むと開くもの)と、指導者の一言
 * 「予定」: 日ごとの全部の予定 / 「振り返り」: 毎日の振り返り / 「検定の結果」
 */

interface Entry extends TraineeEntry {
  dueDate: string;
  state: "done" | "now" | "late" | "locked" | "todo";
  gate: string;
  hasTest: boolean;
  testPassed: boolean;
  testNotReady: boolean;
  videoPercent: number | null;
}

interface View extends Omit<TraineeView, "entries"> {
  today: string;
  entries: Entry[];
}

type Tab = "today" | "schedule" | "reflection" | "exams";

export default function TraineePage({ params }: { params: { token: string } }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("today");
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/training/trainee/${params.token}`, { cache: "no-store" });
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
      setSaved(null);
      setError(data.error ?? "保存に失敗しました。");
      throw new Error(data.error);
    }
    setSaved("振り返りを保存しました。指導者も見られます。");
    await load();
  }

  if (error && !view) {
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

  const today = view.today;
  const started = view.entries.some((e) => e.date <= today);
  // 今日やること: 今日の研修と、前の日から残っているもの(期限切れ・取り組み中)
  const todays = view.entries.filter(
    (e) => e.date === today || (e.date < today && (e.state === "late" || e.state === "now") && e.gate !== "none")
  );
  const lockedNext = view.entries.find((e) => e.state === "locked");
  const remaining = todays.filter((e) => e.state !== "done").length;
  const total = view.entries.length;
  const doneCount = view.entries.filter((e) => e.state === "done").length;
  const lastComment = [...view.entries]
    .filter((e) => e.check?.comment)
    .sort((a, b) => (b.check?.checkedAt ?? "").localeCompare(a.check?.checkedAt ?? ""))[0];
  const todayDayNo =
    view.entries.find((e) => e.date === today)?.dayNo ??
    [...view.entries].filter((e) => e.date <= today).at(-1)?.dayNo ??
    null;
  const nextDay = view.entries.find((e) => e.date > today);

  return (
    <main className="page page-wide" style={{ paddingBottom: 0 }}>
      <div className="cur-phone">
        <div style={{ background: "var(--color-navy)", color: "#fff", borderRadius: 16, padding: 20, marginBottom: 14 }}>
          <div style={{ fontSize: 13, color: "var(--color-gold-light)" }}>
            {view.programName}
            {view.trainerName ? `・指導者 ${view.trainerName}さん` : ""}
          </div>
          <div style={{ fontSize: 22, fontWeight: 900, marginTop: 2 }}>
            {!started
              ? `${view.name}さん、研修は${formatJpDate(view.entries[0]?.date ?? view.startDate)}から`
              : remaining
                ? `${view.name}さん、今日は${remaining}つ`
                : `${view.name}さん、今日の分は済みました`}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12 }}>
            <div style={{ flexGrow: 1, height: 8, background: "var(--color-navy-light)", borderRadius: 4, overflow: "hidden" }}>
              <div style={{ width: `${total ? Math.round((doneCount / total) * 100) : 0}%`, height: "100%", background: "var(--color-gold-light)" }} />
            </div>
            <span style={{ fontSize: 13, whiteSpace: "nowrap" }}>
              {doneCount} / {total}
            </span>
          </div>
        </div>

        {saved && <div className="alert alert-success">{saved}</div>}
        {error && <div className="alert alert-error">{error}</div>}

        {tab === "today" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 16 }}>
            {todays.length > 0 && <div style={{ fontSize: 14, fontWeight: 700 }}>{formatJpDate(today)}</div>}
            {todays.length === 0 && (
              <div className="cur-task">
                {started ? "今日の予定はありません。" : "研修が始まると、ここに毎日やることが出ます。"}
                {nextDay && (
                  <span className="text-muted" style={{ fontSize: 13 }}>
                    次は {formatJpDate(nextDay.date)}「{nextDay.title}」
                  </span>
                )}
              </div>
            )}
            {todays.map((e, i) => (
              <TodayCard key={e.id} entry={e} n={i + 1} />
            ))}
            {lockedNext && !todays.some((e) => e.id === lockedNext.id) && (
              <TodayCard entry={lockedNext} n={todays.length + 1} />
            )}
            {lastComment?.check?.comment && (
              <div style={{ background: "#fff8e1", borderRadius: 12, padding: 12, fontSize: 14 }}>
                <b>
                  {lastComment.check.checkedBy ? `${lastComment.check.checkedBy}さんより` : "指導者より"}(
                  {lastComment.title})
                </b>
                <br />
                {lastComment.check.comment}
              </div>
            )}
            {started && (
              <button type="button" className="btn btn-outline" onClick={() => setTab("reflection")}>
                今日の振り返りを書く
              </button>
            )}
            <details className="card" style={{ margin: 0 }}>
              <summary style={{ cursor: "pointer", fontWeight: 700 }}>研修のルール</summary>
              <ul style={{ margin: "8px 0 0", paddingLeft: 20, fontSize: 14 }}>
                {OPERATING_RULES.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </details>
          </div>
        )}

        {tab === "schedule" && (
          <div style={{ marginBottom: 16 }}>
            <TraineeSchedule view={{ ...view, entries: view.entries }} mode="self" />
          </div>
        )}

        {tab === "reflection" && (
          <div style={{ marginBottom: 16 }}>
            {todayDayNo === null ? (
              <p className="text-muted">研修が始まると、毎日の振り返りを書けます。</p>
            ) : (
              <ReflectionForm
                key={todayDayNo}
                dayNo={todayDayNo}
                date={today}
                initial={view.reflections.find((r) => r.dayNo === todayDayNo)}
                onSave={saveReflection}
              />
            )}
            <h2 style={{ fontSize: 16, margin: "20px 0 8px" }}>これまでの振り返り</h2>
            {view.reflections.length === 0 && <p className="text-muted">まだありません。</p>}
            {[...view.reflections]
              .sort((a, b) => b.dayNo - a.dayNo)
              .map((r) => (
                <div key={r.dayNo} className="cur-task" style={{ marginBottom: 8, fontSize: 14 }}>
                  <b>{r.dayNo + 1}日目</b>
                  {r.did && <span>できたこと: {r.did}</span>}
                  {r.gap && <span>ズレたこと: {r.gap}</span>}
                  {r.fixTomorrow && <span>明日直すこと: {r.fixTomorrow}</span>}
                </div>
              ))}
          </div>
        )}

        {tab === "exams" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 16 }}>
            <div className="card" style={{ margin: 0 }}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}>ロープレ検定の結果</h2>
              <ExamPanel exams={view.exams} canEvaluate={false} />
            </div>
            <div className="card" style={{ margin: 0 }}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}>1年目の全体像</h2>
              <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14 }}>
                {FIRST_YEAR_ROADMAP.map((r) => (
                  <li key={r.period} style={{ marginBottom: 4 }}>
                    <b>{r.period}</b>: {r.text}
                  </li>
                ))}
              </ul>
              <p style={{ fontWeight: 700, marginBottom: 4 }}>卒業要件</p>
              <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14 }}>
                {GRADUATION_REQUIREMENTS.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <nav className="cur-tabs" aria-label="表示の切り替え">
          {(
            [
              ["today", "今日"],
              ["schedule", "予定"],
              ["reflection", "振り返り"],
              ["exams", "検定の結果"],
            ] as [Tab, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={tab === k ? "active" : undefined}
              onClick={() => {
                setTab(k);
                setSaved(null);
                window.scrollTo(0, 0);
              }}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>
    </main>
  );
}

function TodayCard({ entry: e, n }: { entry: Entry; n: number }) {
  const lockIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
  const isCurrent = e.state === "now" || e.state === "late";
  return (
    <div className={`cur-task${e.state === "late" ? " late" : isCurrent ? " current" : ""}`} style={{ opacity: e.state === "locked" ? 0.75 : 1 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <div
          className="cur-step"
          style={
            e.state === "done"
              ? { background: "var(--color-success)", color: "#fff" }
              : e.state === "locked"
                ? { background: "#eef1f5", color: "var(--color-text-muted)" }
                : { background: "var(--color-gold)", color: "var(--color-navy)" }
          }
        >
          {e.state === "done" ? "✓" : e.state === "locked" ? lockIcon : n}
        </div>
        <div style={{ minWidth: 0, flexGrow: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{e.title}</div>
          <div style={{ fontSize: 13, color: e.state === "late" ? "var(--color-error)" : e.state === "done" ? "var(--color-success)" : "var(--color-text-muted)" }}>
            {e.state === "done"
              ? "済み"
              : e.state === "locked"
                ? "前の研修が済むと開きます"
                : e.state === "late"
                  ? `期限は${formatJpDate(e.dueDate)}でした`
                  : `${kindLabel(e.kind, e.hasTest)}${e.gate !== "none" ? `・期限 ${formatJpDate(e.dueDate)}` : ""}`}
          </div>
        </div>
      </div>
      {e.checkPoints && e.state !== "done" && e.state !== "locked" && (
        <div style={{ fontSize: 13 }}>
          <span className="text-muted">見られるところ: </span>
          {e.checkPoints}
        </div>
      )}
      {e.hasTest && e.state !== "done" && e.state !== "locked" && (
        <>
          {e.videoPercent !== null && e.videoPercent < 100 && (
            <div style={{ height: 6, background: "#eef1f5", borderRadius: 3, overflow: "hidden" }}>
              <div style={{ width: `${e.videoPercent}%`, height: "100%", background: "var(--color-navy-light)" }} />
            </div>
          )}
          {e.testPath ? (
            <a className="btn btn-primary" href={e.testPath} style={{ textAlign: "center" }}>
              {e.videoPercent !== null && e.videoPercent > 0 && e.videoPercent < 100
                ? `動画の続きを見る(${e.videoPercent}%)`
                : e.videoPercent === 100
                  ? "テストを受ける"
                  : "動画を見てテストを受ける"}
            </a>
          ) : (
            <span className="text-muted" style={{ fontSize: 13 }}>テストは準備中です</span>
          )}
        </>
      )}
      {!e.hasTest && e.videoUrl && e.state !== "locked" && (
        <a className="btn btn-outline btn-sm" href={e.videoUrl} target="_blank" rel="noreferrer" style={{ textAlign: "center" }}>
          動画・資料を開く
        </a>
      )}
      {e.state !== "done" && e.state !== "locked" && !e.hasTest && e.gate !== "none" && (
        <span className="text-muted" style={{ fontSize: 12 }}>
          {e.gate === "exam" ? "指導者の検定で合格すると済みになります" : "指導者が「総合OK」を付けると済みになります"}
        </span>
      )}
    </div>
  );
}

function ReflectionForm({
  dayNo,
  date,
  initial,
  onSave,
}: {
  dayNo: number;
  date: string;
  initial: TraineeReflection | undefined;
  onSave: (r: TraineeReflection) => Promise<void>;
}) {
  const [did, setDid] = useState(initial?.did ?? "");
  const [gap, setGap] = useState(initial?.gap ?? "");
  const [fix, setFix] = useState(initial?.fixTomorrow ?? "");
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="card"
      style={{ margin: 0 }}
      onSubmit={async (ev) => {
        ev.preventDefault();
        setSaving(true);
        try {
          await onSave({ dayNo, did, gap, fixTomorrow: fix });
        } catch {
          // メッセージは呼び出し側で出す
        } finally {
          setSaving(false);
        }
      }}
    >
      <h2 style={{ fontSize: 16, marginTop: 0 }}>
        {formatJpDate(date)}({dayNo + 1}日目)の振り返り
      </h2>
      <div className="field">
        <label htmlFor="r-did">今日できたこと</label>
        <textarea id="r-did" rows={2} value={did} onChange={(e) => setDid(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="r-gap">ズレたこと</label>
        <textarea id="r-gap" rows={2} value={gap} onChange={(e) => setGap(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="r-fix">明日1つ直すこと</label>
        <textarea id="r-fix" rows={2} value={fix} onChange={(e) => setFix(e.target.value)} />
      </div>
      <button className="btn btn-primary" type="submit" disabled={saving || (!did.trim() && !gap.trim() && !fix.trim())}>
        {saving ? "保存中..." : "振り返りを保存"}
      </button>
    </form>
  );
}
