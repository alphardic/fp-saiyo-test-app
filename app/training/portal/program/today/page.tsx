"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import CurriculumNav from "@/components/CurriculumNav";
import { PORTAL_LOGIN_PATH, portalApi } from "@/lib/trainingPortalClient";
import { ROLEPLAY_POINTS, findExamSheet, formatJpDate, kindLabel } from "@/lib/trainingProgramShared";

/**
 * 指導者の「今日」。今日チェックする研修(遅れている人が一番上)と、昨日からの本人の振り返り。
 * スマホで見る前提の縦1列。押すと、その人のチェック画面のその研修へ移る。
 */

interface Task {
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
}

interface Today {
  name: string;
  manager: boolean;
  tasks: Task[];
  reflections: { traineeId: string; name: string; dayNo: number; did: string; gap: string; fixTomorrow: string }[];
  trainees: { id: string; name: string; startDate: string }[];
}

export default function TrainerTodayPage() {
  const router = useRouter();
  const [data, setData] = useState<Today | null>(null);
  const [tab, setTab] = useState<"today" | "people" | "reflections">("today");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await portalApi<Today>("/api/training/program/today");
      if (!d) return router.replace(PORTAL_LOGIN_PATH);
      setData(d);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  if (!data) {
    return (
      <main className="page page-wide">
        {error ? <div className="alert alert-error">{error}</div> : <p className="text-muted">読み込み中...</p>}
      </main>
    );
  }

  const open = (t: { traineeId: string; entryId?: string }) =>
    `/training/portal/program/trainee/${t.traineeId}${t.entryId ? `?entry=${t.entryId}` : ""}`;

  return (
    <main className="page page-wide" style={{ paddingBottom: 0 }}>
      <CurriculumNav active="today" manager={data.manager} />
      <div className="cur-phone">
        <div style={{ background: "var(--color-navy)", color: "#fff", borderRadius: 16, padding: 20, marginBottom: 14 }}>
          <div style={{ fontSize: 13, color: "var(--color-gold-light)" }}>{data.name}さんの担当</div>
          <div style={{ fontSize: 22, fontWeight: 900, marginTop: 2 }}>
            {data.tasks.length ? `今日チェックするのは${data.tasks.length}件` : "今日チェックするものはありません"}
          </div>
        </div>

        {tab === "today" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 16 }}>
            {data.trainees.length === 0 && (
              <div className="card" style={{ margin: 0 }}>
                <p className="text-muted" style={{ margin: 0 }}>
                  担当している人はいません。研修責任者が、あなたを「主に見る指導者」や研修の「チェックする人」にすると、ここに出ます。
                </p>
              </div>
            )}
            {data.tasks.map((t) => (
              <div key={t.traineeId + t.entryId} className={`cur-task${t.late ? " late" : ""}`}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                  <b style={{ fontSize: 16 }}>{t.name}さん</b>
                  {t.late ? (
                    <span className="cur-badge" style={{ background: "var(--color-error-bg)", color: "var(--color-error)" }}>
                      {t.lateDays}日遅れ
                    </span>
                  ) : (
                    <span className="text-muted" style={{ fontSize: 12 }}>
                      {formatJpDate(t.date)}・{t.dayNo + 1}日目
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 14 }}>
                  <span className="text-muted" style={{ fontSize: 12 }}>{kindLabel(t.kind)} </span>
                  {t.title}
                  {t.examSheet ? `(${findExamSheet(t.examSheet)?.title})` : ""}
                </div>
                {t.kind === "roleplay" && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 12 }}>
                    {ROLEPLAY_POINTS.map((p) => (
                      <span key={p} style={{ border: "1px solid var(--color-border)", padding: "3px 8px", borderRadius: 8 }}>
                        {p}
                      </span>
                    ))}
                  </div>
                )}
                <a className={`btn ${t.late ? "btn-primary" : "btn-outline"}`} href={open(t)} style={{ textAlign: "center" }}>
                  {t.kind === "exam" ? "採点する" : t.kind === "roleplay" ? "チェックと一言を入れる" : "実施をチェックする"}
                </a>
              </div>
            ))}
            {data.reflections.length > 0 && (
              <div style={{ background: "#f1f5f9", borderRadius: 12, padding: 12, fontSize: 14 }}>
                <b>昨日からの振り返り</b>
                {data.reflections.slice(0, 3).map((r) => (
                  <div key={r.traineeId + r.dayNo} style={{ marginTop: 6 }}>
                    {r.name}さん: {r.did || r.gap || r.fixTomorrow}
                    {r.fixTomorrow && r.did ? ` / 明日直すこと: ${r.fixTomorrow}` : ""}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "people" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
            {data.trainees.length === 0 && <p className="text-muted">担当している人はいません。</p>}
            {data.trainees.map((t) => (
              <a key={t.id} className="cur-task" href={open({ traineeId: t.id })} style={{ textDecoration: "none", color: "inherit" }}>
                <b>{t.name}さん</b>
                <span className="text-muted" style={{ fontSize: 13 }}>{formatJpDate(t.startDate)}から</span>
              </a>
            ))}
          </div>
        )}

        {tab === "reflections" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
            {data.reflections.length === 0 && <p className="text-muted">昨日から今日の振り返りはまだありません。</p>}
            {data.reflections.map((r) => (
              <a key={r.traineeId + r.dayNo} className="cur-task" href={open({ traineeId: r.traineeId })} style={{ textDecoration: "none", color: "inherit", fontSize: 14 }}>
                <b>
                  {r.name}さん・{r.dayNo + 1}日目
                </b>
                {r.did && <span>できたこと: {r.did}</span>}
                {r.gap && <span>ズレたこと: {r.gap}</span>}
                {r.fixTomorrow && <span>明日直すこと: {r.fixTomorrow}</span>}
              </a>
            ))}
          </div>
        )}

        <nav className="cur-tabs" aria-label="表示の切り替え">
          <button type="button" className={tab === "today" ? "active" : undefined} onClick={() => setTab("today")}>
            今日
          </button>
          <button type="button" className={tab === "people" ? "active" : undefined} onClick={() => setTab("people")}>
            担当の人
          </button>
          <button type="button" className={tab === "reflections" ? "active" : undefined} onClick={() => setTab("reflections")}>
            振り返り
          </button>
        </nav>
      </div>
    </main>
  );
}
