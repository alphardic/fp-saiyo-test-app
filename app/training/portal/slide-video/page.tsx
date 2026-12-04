"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PORTAL_HOME_PATH, PORTAL_LOGIN_PATH, portalApi } from "@/lib/trainingPortalClient";
import { formatJpDate } from "@/lib/trainingProgramShared";

/**
 * スライドと文字起こしから研修動画を作る: 作りかけの一覧と、新しく作る入口。
 */

interface Item {
  id: string;
  title: string;
  page_count: number;
  course_id: string | null;
  updated_at: string;
}

export default function SlideVideoListPage() {
  const router = useRouter();
  const [items, setItems] = useState<Item[] | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await portalApi<{ videos: Item[] }>("/api/training/authoring/slide-videos");
      if (!d) return router.replace(PORTAL_LOGIN_PATH);
      setItems(d.videos);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const d = await portalApi<{ id: string }>("/api/training/authoring/slide-videos", { method: "POST", json: { title } });
      // 研修を作る画面から来たときの作り方・カリキュラムを、そのまま引き継ぐ
      const q = new URLSearchParams(window.location.search);
      const keep = ["mode", "program"].filter((k) => q.get(k)).map((k) => `${k}=${encodeURIComponent(q.get(k)!)}`).join("&");
      if (d) router.push(`/training/portal/slide-video/${d.id}${keep ? `?${keep}` : ""}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="page page-wide">
      <div className="page-header">
        <h1>スライドと文字起こしから研修動画を作る</h1>
        <p>
          セミナーのスライド(PDF)と、話した内容の文字起こしを入れると、AIがスライドごとの読み上げ原稿を作り、女性の声で読み上げる研修動画にします。できた動画は、そのままテストづくりとカリキュラムにつながります。
          <a href={PORTAL_HOME_PATH} style={{ marginLeft: 8 }}>
            ポータルのトップへ
          </a>
        </p>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card" style={{ marginBottom: 20 }}>
        <p style={{ fontWeight: 700, marginTop: 0 }}>新しく作る</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            aria-label="研修の名前(あとで変えられます)"
            type="text"
            placeholder="研修の名前(空でもOK。AIが付けます)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            style={{ flex: "1 1 280px" }}
          />
          <button className="btn btn-primary" onClick={create} disabled={busy}>
            {busy ? "作成中..." : "作り始める"}
          </button>
        </div>
        <p className="text-muted" style={{ fontSize: 13, marginBottom: 0 }}>
          用意するもの: スライドのPDF(PowerPoint は「ファイル → エクスポート → PDF」で保存)と、話した内容の文字起こし(Zoom の文字起こしをそのまま入れてOK。AIが研修用に書き換え、内容を確認してから使います)。動画の組み立ては PC の Google Chrome で行います。
        </p>
      </div>

      <h2 style={{ fontSize: 18 }}>作りかけ・作ったもの</h2>
      {items === null ? (
        <p className="text-muted">読み込み中...</p>
      ) : items.length === 0 ? (
        <p className="text-muted">まだありません。</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {items.map((v) => (
            <a
              key={v.id}
              href={`/training/portal/slide-video/${v.id}`}
              className="card"
              style={{ margin: 0, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", textDecoration: "none", color: "inherit" }}
            >
              <span>
                <b>{v.title || "(名前なし)"}</b>
                <span className="text-muted" style={{ fontSize: 13 }}>
                  {" "}
                  スライド{v.page_count}枚・{formatJpDate(v.updated_at.slice(0, 10))}
                </span>
              </span>
              <span className="text-muted" style={{ fontSize: 13 }}>{v.course_id ? "✅ 動画にしました" : "作りかけ"}</span>
            </a>
          ))}
        </div>
      )}
    </main>
  );
}
