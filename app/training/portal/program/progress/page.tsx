"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import CurriculumNav from "@/components/CurriculumNav";
import { PORTAL_LOGIN_PATH, portalApi } from "@/lib/trainingPortalClient";
import { formatJpDate } from "@/lib/trainingProgramShared";

/**
 * 全員の進み具合(研修責任者・指導者)。スプレッドシートと同じ「人 × 週・検定」の表で、色は自動で付く。
 * マスや名前を押すと、その人のチェック画面が開く。
 */

interface Board {
  programs: { id: string; name: string }[];
  program: { id: string; name: string } | null;
  columns: { key: string; label: string }[];
  rows: {
    id: string;
    name: string;
    start: string;
    trainer: string;
    cells: { key: string; state: "done" | "now" | "late" | "todo" }[];
    status: string;
    late: boolean;
    reflectionStalled: boolean;
  }[];
  insights: {
    lateCount: number;
    total: number;
    topFail: { sheet: string; count: number } | null;
    topLate: { title: string; count: number } | null;
    reflections: { done: number; expected: number };
    stalled: string[];
  } | null;
}

const LABEL: Record<string, string> = { done: "✓", now: "今", late: "遅れ", todo: "" };
const STATE_TEXT: Record<string, string> = { done: "済み", now: "取り組み中", late: "期限切れ", todo: "まだ" };

function ProgressInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [board, setBoard] = useState<Board | null>(null);
  const [manager, setManager] = useState(false);
  const [watchlist, setWatchlist] = useState<{ name: string; program: string; reason: string; level: "late" | "warn"; traineeId: string }[]>([]);
  const [programId, setProgramId] = useState(searchParams.get("program") ?? "");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (id: string) => {
      try {
        const [b, o] = await Promise.all([
          portalApi<Board>(`/api/training/program/progress${id ? `?program=${id}` : ""}`),
          portalApi<{ manager: boolean; watchlist: { name: string; program: string; reason: string; level: "late" | "warn"; traineeId: string }[] }>(
            "/api/training/program"
          ),
        ]);
        if (!b || !o) return router.replace(PORTAL_LOGIN_PATH);
        setBoard(b);
        setManager(o.manager);
        setWatchlist(o.watchlist ?? []);
        if (b.program) setProgramId(b.program.id);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [router]
  );

  useEffect(() => {
    load(programId);
    // 最初の1回だけ。切り替えは select から呼ぶ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  if (!board) {
    return (
      <main className="page page-wide">
        {error ? <div className="alert alert-error">{error}</div> : <p className="text-muted">読み込み中...</p>}
      </main>
    );
  }

  const ins = board.insights;
  const title = !board.program
    ? "カリキュラムがまだありません"
    : board.rows.length === 0
      ? `「${board.program.name}」を受けている人はいません`
      : ins && ins.lateCount > 0
        ? `「${board.program.name}」は、${ins.total}人中${ins.lateCount}人が遅れています`
        : `「${board.program.name}」は、${board.rows.length}人とも予定どおりです`;

  return (
    <main className="page page-wide" style={{ maxWidth: 1320 }}>
      <CurriculumNav active="progress" manager={manager} />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap", marginBottom: 16 }}>
        <div>
          <h1 style={{ margin: "0 0 4px", fontSize: 26 }}>{title}</h1>
          <p className="text-muted" style={{ margin: 0 }}>名前やマスを押すと、その人の研修とチェックが開きます。</p>
        </div>
        {board.programs.length > 1 && (
          <select
            aria-label="カリキュラム"
            value={programId}
            onChange={(e) => {
              setProgramId(e.target.value);
              setBoard(null);
              load(e.target.value);
              router.replace(`/training/portal/program/progress?program=${e.target.value}`);
            }}
            style={{ width: "auto" }}
          >
            {board.programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {watchlist.length > 0 && (
        <section className="card" style={{ marginBottom: 16 }}>
          <h2 style={{ margin: "0 0 10px", fontSize: 17 }}>気にかけたい人(すべてのカリキュラム)</h2>
          <div className="cur-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 260px), 1fr))", gap: 10 }}>
            {watchlist.map((w) => (
              <a
                key={w.traineeId + w.reason}
                href={`/training/portal/program/trainee/${w.traineeId}`}
                style={{
                  display: "block",
                  textDecoration: "none",
                  color: "inherit",
                  borderRadius: 10,
                  padding: 12,
                  background: w.level === "late" ? "var(--color-error-bg)" : "var(--color-warning-bg)",
                  fontSize: 14,
                }}
              >
                <b>{w.name}さん</b> {w.program}
                <br />
                <span style={{ color: w.level === "late" ? "var(--color-error)" : "var(--color-warning)" }}>{w.reason}</span>
              </a>
            ))}
          </div>
        </section>
      )}

      {board.rows.length > 0 && (
        <>
          <div className="card" style={{ overflowX: "auto", padding: 8 }}>
            <table className="cur-board" style={{ minWidth: 160 + board.columns.length * 56 + 200 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: "left", padding: 8 }}>受講者</th>
                  {board.columns.map((c) => (
                    <th key={c.key}>{c.label}</th>
                  ))}
                  <th style={{ textAlign: "left", padding: 8 }}>いま</th>
                </tr>
              </thead>
              <tbody>
                {board.rows.map((r) => (
                  <tr key={r.id}>
                    <td style={{ padding: 8, whiteSpace: "nowrap" }}>
                      <a href={`/training/portal/program/trainee/${r.id}`} style={{ fontWeight: 700, fontSize: 15 }}>
                        {r.name}
                      </a>
                      <br />
                      <span className="text-muted">
                        {formatJpDate(r.start)}〜{r.trainer ? `・${r.trainer}` : ""}
                      </span>
                    </td>
                    {r.cells.map((cell, i) => (
                      <td key={cell.key} style={{ padding: 0 }}>
                        <a
                          href={`/training/portal/program/trainee/${r.id}`}
                          className={`cur-cell ${cell.state}`}
                          aria-label={`${r.name} ${board.columns[i]?.label} ${STATE_TEXT[cell.state]}`}
                        >
                          {LABEL[cell.state]}
                        </a>
                      </td>
                    ))}
                    <td style={{ padding: 8, minWidth: 180, color: r.late ? "var(--color-error)" : undefined }}>{r.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="cur-legend" style={{ marginTop: 10 }}>
            <span><i style={{ background: "var(--color-success)" }} />済み(合格・総合OK)</span>
            <span><i style={{ background: "var(--color-warning-bg)", border: "2px solid var(--color-gold)" }} />取り組み中</span>
            <span><i style={{ background: "var(--color-error)" }} />期限を過ぎた</span>
            <span><i style={{ background: "#eef1f5" }} />まだ</span>
          </div>

          {ins && (
            <div className="cur-grid" style={{ marginTop: 20, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))" }}>
              <div className="card" style={{ margin: 0 }}>
                <div className="text-muted" style={{ fontSize: 13 }}>つまずきが多いところ</div>
                {ins.topFail ? (
                  <>
                    <div style={{ fontSize: 18, fontWeight: 900, marginTop: 4 }}>{ins.topFail.sheet}</div>
                    <div className="text-muted" style={{ fontSize: 13 }}>不合格 {ins.topFail.count}回</div>
                  </>
                ) : ins.topLate ? (
                  <>
                    <div style={{ fontSize: 18, fontWeight: 900, marginTop: 4 }}>{ins.topLate.title}</div>
                    <div className="text-muted" style={{ fontSize: 13 }}>期限切れ {ins.topLate.count}人</div>
                  </>
                ) : (
                  <div style={{ fontSize: 16, marginTop: 4 }}>今のところありません</div>
                )}
              </div>
              <div className="card" style={{ margin: 0 }}>
                <div className="text-muted" style={{ fontSize: 13 }}>期限切れの人</div>
                <div style={{ fontSize: 18, fontWeight: 900, marginTop: 4 }}>
                  {ins.lateCount} / {ins.total}人
                </div>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  {board.rows.filter((r) => r.late).map((r) => r.name).join("・") || "いません"}
                </div>
              </div>
              <div className="card" style={{ margin: 0 }}>
                <div className="text-muted" style={{ fontSize: 13 }}>振り返りの提出(この7日)</div>
                <div style={{ fontSize: 18, fontWeight: 900, marginTop: 4 }}>
                  {ins.reflections.done} / {ins.reflections.expected}日
                </div>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  {ins.stalled.length ? `${ins.stalled.join("・")}さんが2日以上止まっています` : "止まっている人はいません"}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {manager && board.program && (
        <p style={{ marginTop: 20 }}>
          <a className="btn btn-outline btn-sm" href={`/training/portal/program/assign?program=${board.program.id}`}>
            このカリキュラムを人に割り当てる
          </a>
        </p>
      )}
    </main>
  );
}

export default function ProgressPage() {
  return (
    <Suspense fallback={<main className="page page-wide"><p className="text-muted">読み込み中...</p></main>}>
      <ProgressInner />
    </Suspense>
  );
}
