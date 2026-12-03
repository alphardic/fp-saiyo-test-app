"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import CurriculumNav from "@/components/CurriculumNav";
import { PORTAL_HOME_PATH, PORTAL_LOGIN_PATH, portalApi } from "@/lib/trainingPortalClient";
import { KIND_GROUPS } from "@/lib/trainingProgramShared";

/**
 * カリキュラムの一覧(研修責任者)。
 * カリキュラム = 研修一覧と動画テストを日ごとに並べたセット。人に割り当てると、本人にリンクが1つ届く。
 * 研修責任者でない人(指導者)は「今日のチェック」へ移る。
 */

interface Program {
  id: string;
  name: string;
  description: string | null;
  entryCount: number;
  days: number;
  groups: Record<string, number>;
  activeTrainees: number;
}

interface Watch {
  name: string;
  program: string;
  reason: string;
  level: "late" | "warn";
  traineeId: string;
}

interface Overview {
  manager: boolean;
  programs: Program[];
  watchlist: Watch[];
}

export default function CurriculumListPage() {
  const router = useRouter();
  const [data, setData] = useState<Overview | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: "", copyFrom: "" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await portalApi<Overview>("/api/training/program");
      if (!d) return router.replace(PORTAL_LOGIN_PATH);
      if (!d.manager) return router.replace("/training/portal/program/today");
      setData(d);
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function create() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await portalApi<{ id: string }>("/api/training/program/programs", {
        method: "POST",
        json: { name: form.name, copyFrom: form.copyFrom || undefined },
      });
      if (res) router.push(`/training/portal/program/edit/${res.id}`);
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <main className="page page-wide">
        {message ? <div className="alert alert-error">{message.text}</div> : <p className="text-muted">読み込み中...</p>}
      </main>
    );
  }

  return (
    <main className="page page-wide">
      <CurriculumNav active="list" manager />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap", marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: "0 0 4px", fontSize: 28 }}>カリキュラム</h1>
          <p className="text-muted" style={{ margin: 0 }}>
            研修一覧と動画テストを、日ごとに並べたセットです。人に割り当てると、本人にリンクが1つ届きます。
            <a href={PORTAL_HOME_PATH} style={{ marginLeft: 8 }}>
              ポータルのトップへ
            </a>
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(!creating)}>
          + 新しく作る
        </button>
      </div>

      {message && <div className={`alert ${message.type === "error" ? "alert-error" : "alert-success"}`}>{message.text}</div>}

      {creating && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div className="field" style={{ flex: "1 1 260px", marginBottom: 0 }}>
              <label htmlFor="cur-name">カリキュラム名</label>
              <input
                id="cur-name"
                type="text"
                placeholder="例: 保険の基礎(全社員)"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="field" style={{ flex: "1 1 220px", marginBottom: 0 }}>
              <label htmlFor="cur-copy">もとにするもの</label>
              <select id="cur-copy" value={form.copyFrom} onChange={(e) => setForm({ ...form, copyFrom: e.target.value })}>
                <option value="">空から作る</option>
                {data.programs.map((p) => (
                  <option key={p.id} value={p.id}>
                    「{p.name}」を写して作る
                  </option>
                ))}
              </select>
            </div>
            <button className="btn btn-primary" onClick={create} disabled={busy || !form.name.trim()}>
              {busy ? "作成中..." : "作って組み立てる"}
            </button>
          </div>
        </div>
      )}

      {data.programs.length === 0 ? (
        <div className="card">
          <p className="text-muted" style={{ margin: 0 }}>まだカリキュラムがありません。「+ 新しく作る」から作ってください。</p>
        </div>
      ) : (
        <div className="cur-grid">
          {data.programs.map((p) => (
            <article key={p.id} className="cur-card">
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                <h2>{p.name}</h2>
                {p.activeTrainees > 0 ? (
                  <span className="cur-badge" style={{ background: "var(--color-success-bg)", color: "var(--color-success)" }}>
                    受講中 {p.activeTrainees}人
                  </span>
                ) : (
                  <span className="cur-badge" style={{ background: "#f4f6f9", color: "var(--color-text-muted)" }}>
                    受講者なし
                  </span>
                )}
              </div>
              {p.description && <p className="text-muted" style={{ margin: 0, fontSize: 14 }}>{p.description}</p>}
              <div className="cur-bar" aria-hidden="true">
                {KIND_GROUPS.filter((g) => p.groups[g.key] > 0).map((g) => (
                  <div key={g.key} style={{ flexGrow: p.groups[g.key], background: g.color }} />
                ))}
              </div>
              <p className="text-muted" style={{ margin: 0, fontSize: 13 }}>
                {p.entryCount === 0
                  ? "まだ中身がありません"
                  : `${p.days}日・${p.entryCount}件(` +
                    KIND_GROUPS.filter((g) => p.groups[g.key] > 0)
                      .map((g) => `${g.label} ${p.groups[g.key]}`)
                      .join(" / ") +
                    ")"}
              </p>
              <div style={{ borderTop: "1px solid var(--color-border)", paddingTop: 12, display: "flex", gap: 8, flexWrap: "wrap", marginTop: "auto" }}>
                <a className="btn btn-outline btn-sm" style={{ flex: 1 }} href={`/training/portal/program/edit/${p.id}`}>
                  中身を編集
                </a>
                <a
                  className="btn btn-sm"
                  style={{ flex: 1, background: "var(--color-gold)", color: "var(--color-navy)", fontWeight: 700 }}
                  href={`/training/portal/program/assign?program=${p.id}`}
                >
                  人に割り当てる
                </a>
              </div>
              {p.activeTrainees > 0 && (
                <a href={`/training/portal/program/progress?program=${p.id}`} style={{ fontSize: 13 }}>
                  進み具合を見る
                </a>
              )}
            </article>
          ))}
        </div>
      )}

      <div className="cur-legend" style={{ marginTop: 14 }}>
        {KIND_GROUPS.map((g) => (
          <span key={g.key}>
            <i style={{ background: g.color }} />
            {g.label}
          </span>
        ))}
      </div>

      <section className="card" style={{ marginTop: 24 }}>
        <h2 style={{ margin: "0 0 12px", fontSize: 17 }}>気にかけたい人</h2>
        {data.watchlist.length === 0 ? (
          <p className="text-muted" style={{ margin: 0 }}>期限切れの人や、振り返りが止まっている人はいません。</p>
        ) : (
          <div className="cur-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 260px), 1fr))", gap: 10 }}>
            {data.watchlist.map((w) => (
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
        )}
      </section>
    </main>
  );
}
