"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import CurriculumNav from "@/components/CurriculumNav";
import CurriculumEditorsPanel from "@/components/CurriculumEditorsPanel";
import { PORTAL_HOME_PATH, PORTAL_LOGIN_PATH, portalApi } from "@/lib/trainingPortalClient";
import { KIND_GROUPS } from "@/lib/trainingProgramShared";
import { TrainingIcon, type TrainingIconKind } from "@/components/TrainingIcons";

/** 中身の種類ごとのアイコン */
const GROUP_ICON: Record<string, TrainingIconKind> = {
  video: "video",
  lecture: "doc",
  roleplay: "roleplay",
  exam: "exam",
  other: "doc",
};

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
  admin?: boolean;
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
          <h1 style={{ margin: "0 0 4px", fontSize: 28 }}>カリキュラムを組む</h1>
          <p className="text-muted" style={{ margin: 0 }}>
            研修一覧と動画テストを、日ごとに並べたセットです。人に割り当てると、本人にリンクが1つ届きます。
            <a href={PORTAL_HOME_PATH} style={{ marginLeft: 8 }}>
              ポータルのトップへ
            </a>
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(!creating)}>
          + 新しいカリキュラムを作る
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
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                {p.entryCount === 0 ? (
                  <span className="text-muted" style={{ fontSize: 13 }}>まだ中身がありません。②で組み立てます。</span>
                ) : (
                  <>
                    <span className="text-muted" style={{ fontSize: 13 }}>{p.days}日・{p.entryCount}件:</span>
                    {KIND_GROUPS.filter((g) => p.groups[g.key] > 0).map((g) => (
                      <span
                        key={g.key}
                        style={{ display: "inline-flex", gap: 4, alignItems: "center", fontSize: 13, padding: "2px 8px 2px 2px", borderRadius: 99, background: "#f4f6f9" }}
                      >
                        <TrainingIcon kind={GROUP_ICON[g.key]} label={g.label} />
                        {g.label} {p.groups[g.key]}
                      </span>
                    ))}
                  </>
                )}
              </div>
              <div className="cur-steps" style={{ marginTop: "auto" }}>
                <a href={`/training/portal/create?program=${p.id}`} title="このカリキュラムに入れる研修(動画・テスト)を作る">
                  <span>①</span>研修を作る
                </a>
                <a href={`/training/portal/program/edit/${p.id}`} title="研修を日ごとに並べ、次に進む条件を決める">
                  <span>②</span>カリキュラムを組む
                </a>
                <a href={`/training/portal/program/assign?program=${p.id}`} title="受ける人と開始日を決めて、リンクを送る">
                  <span>③</span>招待する
                </a>
                <a href={`/training/portal/program/progress?program=${p.id}`} title="受けている人の進み具合を見る">
                  <span>④</span>進み具合を確認する
                </a>
              </div>
            </article>
          ))}
        </div>
      )}

      <p className="text-muted" style={{ fontSize: 13, marginTop: 16 }}>
        カードの ①〜④ を順番に進めます。遅れている人や振り返りが止まっている人は「④ 進み具合を確認する」に出ます。
      </p>
      {data.admin && <CurriculumEditorsPanel />}
    </main>
  );
}
