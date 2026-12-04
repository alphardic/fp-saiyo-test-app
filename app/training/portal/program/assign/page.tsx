"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import CurriculumNav from "@/components/CurriculumNav";
import { PORTAL_LOGIN_PATH, portalApi } from "@/lib/trainingPortalClient";
import { GATES, entryDate, formatJpDate, resolveGate, todayJst } from "@/lib/trainingProgramShared";

/**
 * カリキュラムを人に割り当てる(研修責任者)。
 * カリキュラム・受ける人・開始日・指導者を選ぶと、日付が自動で入った予定がその場で出る。
 * 割り当てると、本人に本人用ページのリンクがメールで届く(1人1つ)。
 */

interface Program {
  id: string;
  name: string;
  activeTrainees: number;
}

interface Entry {
  id: string;
  day_no: number;
  kind: string;
  title: string;
  course_id: string | null;
  gate: string | null;
  due_days: number | null;
}

function AssignInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [programs, setPrograms] = useState<Program[]>([]);
  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([]);
  const [programId, setProgramId] = useState(searchParams.get("program") ?? "");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [startDate, setStartDate] = useState(todayJst());
  const [trainerId, setTrainerId] = useState("");
  const [weekendShift, setWeekendShift] = useState(false);
  const [notifyTrainee, setNotifyTrainee] = useState(true);
  const [notifyTrainer, setNotifyTrainer] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await portalApi<{ manager: boolean; programs: Program[]; employees: { id: string; name: string }[] }>(
        "/api/training/program?employees=1"
      );
      if (!d) return router.replace(PORTAL_LOGIN_PATH);
      if (!d.manager) return router.replace("/training/portal/program/today");
      setPrograms(d.programs);
      setEmployees(d.employees);
      setProgramId((prev) => prev || d.programs[0]?.id || "");
      setLoaded(true);
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!programId) return;
    portalApi<{ program: { entries: Entry[] } }>(`/api/training/program/programs/${programId}`)
      .then((d) => setEntries(d?.program.entries ?? []))
      .catch((e) => setMessage({ type: "error", text: (e as Error).message }));
  }, [programId]);

  const preview = useMemo(
    () =>
      [...entries]
        .sort((a, b) => a.day_no - b.day_no)
        .map((e) => ({ ...e, date: entryDate(startDate, e.day_no, weekendShift), gate: resolveGate(e) })),
    [entries, startDate, weekendShift]
  );
  const shown = preview.filter((e) => e.gate !== "none" || e.course_id).slice(0, 8);
  const last = preview.at(-1);
  const weekendCount = entries.filter((e) => {
    const d = new Date(entryDate(startDate, e.day_no) + "T00:00:00Z").getUTCDay();
    return d === 0 || d === 6;
  }).length;
  const name = (id: string) => employees.find((e) => e.id === id)?.name ?? "";
  const candidates = employees.filter((e) => !picked.includes(e.id) && (!query.trim() || e.name.includes(query.trim()))).slice(0, 8);

  async function assign() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await portalApi<{ ids: string[]; skipped: string[] }>("/api/training/program/trainees", {
        method: "POST",
        json: { programId, employeeIds: picked, startDate, trainerId: trainerId || null, weekendShift, notifyTrainee, notifyTrainer },
      });
      const n = res?.ids.length ?? 0;
      setMessage({
        type: "success",
        text:
          `${n}人に割り当てました。` +
          (notifyTrainee && n ? "本人にリンクをメールで送りました。" : "") +
          (res?.skipped.length ? `(${res.skipped.join("・")}さんは、すでに受講中のため飛ばしました)` : ""),
      });
      setPicked([]);
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) {
    return (
      <main className="page page-wide">
        {message ? <div className="alert alert-error">{message.text}</div> : <p className="text-muted">読み込み中...</p>}
      </main>
    );
  }

  return (
    <main className="page page-wide">
      <CurriculumNav active="invite" manager />
      <h1 style={{ margin: "0 0 16px", fontSize: 28 }}>人に割り当てる</h1>
      {message && <div className={`alert ${message.type === "error" ? "alert-error" : "alert-success"}`}>{message.text}</div>}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>
        <section className="card" style={{ flex: "1 1 360px", margin: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="a-program">1. カリキュラム</label>
            <select id="a-program" value={programId} onChange={(e) => setProgramId(e.target.value)}>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="a-search">2. 受ける人(複数選べます)</label>
            {picked.length > 0 && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "4px 0 8px" }}>
                {picked.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setPicked(picked.filter((x) => x !== id))}
                    aria-label={`${name(id)}を外す`}
                  >
                    {name(id)} ×
                  </button>
                ))}
              </div>
            )}
            <input id="a-search" type="text" placeholder="名前でさがして追加" value={query} onChange={(e) => setQuery(e.target.value)} />
            <div style={{ display: "flex", flexDirection: "column", border: "1px solid var(--color-border)", borderRadius: 8, marginTop: 6, maxHeight: 220, overflowY: "auto" }}>
              {candidates.length === 0 ? (
                <span className="text-muted" style={{ padding: 10, fontSize: 13 }}>該当する社員がいません</span>
              ) : (
                candidates.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => {
                      setPicked([...picked, e.id]);
                      setQuery("");
                    }}
                    style={{ textAlign: "left", background: "none", border: 0, borderBottom: "1px solid var(--color-border)", padding: "10px 12px", font: "inherit", cursor: "pointer" }}
                  >
                    + {e.name}
                  </button>
                ))
              )}
            </div>
          </div>

          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <div className="field" style={{ margin: 0, flex: "1 1 160px" }}>
              <label htmlFor="a-start">3. 開始日(入社日)</label>
              <input id="a-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="field" style={{ margin: 0, flex: "1 1 160px" }}>
              <label htmlFor="a-trainer">4. 主に見る指導者</label>
              <select id="a-trainer" value={trainerId} onChange={(e) => setTrainerId(e.target.value)}>
                <option value="">決めない</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>5. 届け方など</div>
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
              <input type="checkbox" style={{ width: "auto" }} checked={notifyTrainee} onChange={(e) => setNotifyTrainee(e.target.checked)} />
              本人にリンクをメールで送る
            </label>
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
              <input
                type="checkbox"
                style={{ width: "auto" }}
                checked={notifyTrainer}
                disabled={!trainerId}
                onChange={(e) => setNotifyTrainer(e.target.checked)}
              />
              指導者にも知らせる
            </label>
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
              <input type="checkbox" style={{ width: "auto" }} checked={weekendShift} onChange={(e) => setWeekendShift(e.target.checked)} />
              土日に入る研修を、次の月曜にずらす{weekendCount ? `(${weekendCount}件が土日)` : ""}
            </label>
          </div>

          <button className="btn btn-primary" onClick={assign} disabled={busy || !programId || picked.length === 0 || !startDate}>
            {busy ? "割り当てています..." : picked.length ? `${picked.length}人に割り当てる` : "受ける人を選んでください"}
          </button>
          <p className="text-muted" style={{ margin: 0, fontSize: 13 }}>
            本人に届くリンクは1人1つ。動画テストもロープレも、そこからすべて受けられます。メールが届かないときは、「進み具合」から本人のページを開いてリンクをコピーできます。
          </p>
        </section>

        <section className="card" style={{ flex: "1 1 440px", margin: 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>
              {picked.length ? `${name(picked[0])}さん` : "受ける人"}の予定(自動で入ります)
            </h2>
            {last && <span className="text-muted" style={{ fontSize: 13 }}>最後の研修 {formatJpDate(last.date)}</span>}
          </div>
          {preview.length === 0 ? (
            <p className="text-muted">このカリキュラムには、まだ中身がありません。</p>
          ) : (
            <ol style={{ listStyle: "none", padding: 0, margin: "12px 0 0" }}>
              {shown.map((e) => (
                <li
                  key={e.id}
                  style={{ display: "grid", gridTemplateColumns: "104px minmax(0, 1fr)", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--color-border)" }}
                >
                  <b style={{ whiteSpace: "nowrap" }}>{formatJpDate(e.date)}</b>
                  <div>
                    <div style={{ fontWeight: 700, color: e.kind === "exam" ? "var(--color-error)" : e.course_id ? "var(--color-navy-light)" : undefined }}>
                      {e.title}
                    </div>
                    <div className="text-muted" style={{ fontSize: 13 }}>
                      {GATES.find((g) => g.value === e.gate)?.short || "条件なし"}
                    </div>
                  </div>
                </li>
              ))}
              {preview.length > shown.length && (
                <li className="text-muted" style={{ padding: "10px 0" }}>
                  ほか {preview.length - shown.length}件(座学・自習など、条件のない研修を含む)
                </li>
              )}
            </ol>
          )}
        </section>
      </div>
    </main>
  );
}

export default function AssignPage() {
  return (
    <Suspense fallback={<main className="page page-wide"><p className="text-muted">読み込み中...</p></main>}>
      <AssignInner />
    </Suspense>
  );
}
