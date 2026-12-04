"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import CurriculumNav from "@/components/CurriculumNav";
import { TrainingIcons, type TrainingIconKind } from "@/components/TrainingIcons";
import { PORTAL_LOGIN_PATH, portalApi, portalHeaders } from "@/lib/trainingPortalClient";

/**
 * ① 研修を作る: 手元にある材料から、作り方を選ぶ。
 * ?program=<カリキュラムのID> が付いていれば、できた研修をそのカリキュラムに入れる案内をする。
 */

interface Method {
  key: string;
  title: string;
  have: TrainingIconKind[];
  make: TrainingIconKind[];
  needs: string;
  result: string;
  href: string;
  pc?: boolean;
}

const METHODS: Method[] = [
  {
    key: "video",
    title: "動画をアップして作る",
    have: ["video"],
    make: ["video", "test"],
    needs: "撮った研修動画(mp4 など)",
    result: "AIが文字起こしをして、タイトル・説明文・サムネイル・テストまで作ります。送信が終われば画面を閉じても進みます。",
    href: "/training/portal/video-new",
  },
  {
    key: "both",
    title: "スライドと文字起こしから作る",
    have: ["slides", "transcript"],
    make: ["video", "test"],
    needs: "スライドのPDF と、Zoom などの文字起こし",
    result: "AIが文字起こしを研修用に書き換え(あなたが確認して確定)、スライドごとの読み上げ原稿を作り、女性の声で読み上げる動画にします。",
    href: "/training/portal/slide-video?mode=both",
    pc: true,
  },
  {
    key: "slides",
    title: "スライド(PPT)だけから作る",
    have: ["slides"],
    make: ["video", "test"],
    needs: "スライドのPDF(PowerPoint は「ファイル → エクスポート → PDF」で保存)",
    result: "AIがスライドの内容から読み上げ原稿を作り、女性の声で読み上げる動画にします。",
    href: "/training/portal/slide-video?mode=slides",
    pc: true,
  },
  {
    key: "transcript",
    title: "文字起こしだけから作る",
    have: ["transcript"],
    make: ["video", "test"],
    needs: "Zoom などの文字起こし(スライドは要りません)",
    result: "AIが文字起こしを研修用に書き換え(あなたが確認して確定)、スライドも作って、読み上げる動画にします。",
    href: "/training/portal/slide-video?mode=transcript",
    pc: true,
  },
  {
    key: "doc",
    title: "資料からテストだけ作る(動画なし)",
    have: ["doc"],
    make: ["test"],
    needs: "テストの元になる資料(PDF)",
    result: "AIが資料から知識ポイントと問題を作ります。動画は付きません。",
    href: "",
  },
];

function CreateInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const programId = searchParams.get("program");
  const [manager, setManager] = useState(false);
  const [programName, setProgramName] = useState<string | null>(null);
  const [testName, setTestName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await portalApi<{ manager: boolean; programs: { id: string; name: string }[] }>("/api/training/program");
      if (!d) return router.replace(PORTAL_LOGIN_PATH);
      setManager(d.manager);
      if (programId) setProgramName(d.programs.find((p) => p.id === programId)?.name ?? null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [router, programId]);

  useEffect(() => {
    load();
  }, [load]);

  const withProgram = (href: string) =>
    programId ? `${href}${href.includes("?") ? "&" : "?"}program=${encodeURIComponent(programId)}` : href;

  async function createTestOnly() {
    if (!testName.trim()) {
      setError("テスト名を入力してください。");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch("/api/training/authoring/courses", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await portalHeaders()) },
      body: JSON.stringify({ name: testName.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "作成に失敗しました。");
      return;
    }
    router.push(`/training/portal/course/${data.courseId}?step=source`);
  }

  return (
    <main className="page page-wide">
      <CurriculumNav active="create" manager={manager} />
      <h1 style={{ margin: "0 0 4px", fontSize: 28 }}>研修を作る</h1>
      <p className="text-muted" style={{ marginTop: 0 }}>
        手元にある材料に合わせて、作り方を選んでください。どの作り方でも、最後はテストまでできて、カリキュラムに入れられます。
      </p>
      {programName && (
        <div className="alert alert-info">
          できた研修は、カリキュラム「{programName}」に入れられます(研修を作る画面の「待っている間に入れておくこと」→「カリキュラム」で選べます)。
        </div>
      )}
      {error && <div className="alert alert-error">{error}</div>}

      <div className="cur-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 340px), 1fr))" }}>
        {METHODS.map((m) => (
          <article key={m.key} className="cur-card">
            <h2>{m.title}</h2>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}>
              <span className="text-muted">材料</span>
              <TrainingIcons kinds={m.have} />
              <span aria-hidden="true">→</span>
              <span className="text-muted">できるもの</span>
              <TrainingIcons kinds={m.make} />
            </div>
            <p style={{ margin: 0, fontSize: 14 }}>
              <b>用意するもの:</b> {m.needs}
            </p>
            <p className="text-muted" style={{ margin: 0, fontSize: 14 }}>
              {m.result}
            </p>
            {m.pc && <p style={{ margin: 0, fontSize: 12, color: "var(--color-warning)" }}>動画の組み立ては PC の Google Chrome で行います。</p>}
            <div style={{ marginTop: "auto" }}>
              {m.href ? (
                <a className="btn btn-primary" style={{ width: "100%", textAlign: "center" }} href={withProgram(m.href)}>
                  この作り方で始める
                </a>
              ) : (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input
                    aria-label="テスト名"
                    type="text"
                    placeholder="テスト名(例: 住宅ローン控除の基礎)"
                    value={testName}
                    onChange={(e) => setTestName(e.target.value)}
                    style={{ flex: "1 1 180px" }}
                  />
                  <button className="btn btn-primary" onClick={createTestOnly} disabled={busy}>
                    {busy ? "作成中..." : "この作り方で始める"}
                  </button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>

      <p className="text-muted" style={{ fontSize: 13, marginTop: 20 }}>
        作りかけの続きは、
        <a href="/training/portal/home">ポータルのトップの「作成したテスト」</a>
        と
        <a href="/training/portal/slide-video" style={{ marginLeft: 4 }}>
          スライド動画の一覧
        </a>
        から開けます。
      </p>
    </main>
  );
}

export default function CreatePage() {
  return (
    <Suspense fallback={<main className="page page-wide"><p className="text-muted">読み込み中...</p></main>}>
      <CreateInner />
    </Suspense>
  );
}
