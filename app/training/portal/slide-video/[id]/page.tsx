"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PORTAL_LOGIN_PATH, portalApi } from "@/lib/trainingPortalClient";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { tusUpload } from "@/lib/tusUpload";
import {
  canRenderVideo,
  canvasToJpegBase64,
  estimateSeconds,
  openPdf,
  pageText,
  playSpeech,
  drawTextSlide,
  pdfSlides,
  renderPage,
  renderSlideVideo,
  textSlides,
  type PdfDoc,
  type RenderProgress,
} from "@/lib/slideVideoRender";

/**
 * スライド(PDF)と文字起こしから研修動画を作る。
 * 1. 材料(PDF・文字起こし・伝えたいこと)→ AIがスライドごとの読み上げ原稿を作る
 * 2. 原稿を手直し(1枚ずつ試聴できる)
 * 3. 動画にする(PC の Chrome の中で組み立てる)→ Vimeo に送り、AIがタイトル・テストを作る
 */

interface Slide {
  page: number;
  text: string;
  narration: string;
}

interface Video {
  id: string;
  title: string;
  transcript: string;
  transcript_raw: string;
  transcript_status: "none" | "draft" | "confirmed";
  transcript_notes: string[];
  key_message: string | null;
  pdf_path: string | null;
  page_count: number;
  slides: Slide[];
  voice: string;
  speaking_rate: number;
  course_id: string | null;
}

const VOICE_LABEL: Record<string, string> = {
  "ja-JP-Chirp3-HD-Kore": "女性(落ち着いた声・前回の研修動画と同じ)",
  "ja-JP-Chirp3-HD-Aoede": "女性(明るい声)",
  "ja-JP-Chirp3-HD-Leda": "女性(やわらかい声)",
};

const MAX_PDF_BYTES = 50 * 1024 * 1024;

async function keepScreenOn(): Promise<() => void> {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> } };
    const lock = await nav.wakeLock?.request("screen");
    return () => {
      lock?.release().catch(() => undefined);
    };
  } catch {
    return () => undefined;
  }
}

/** 字幕ファイル(SRT・VTT)の時刻や番号を除いて、文字だけにする */
function cleanTranscript(text: string): string {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && l !== "WEBVTT" && !l.includes("-->") && !/^\d+$/.test(l))
    .join("\n");
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m ? `${m}分${s}秒` : `${s}秒`;
}

export default function SlideVideoEditorPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [video, setVideo] = useState<Video | null>(null);
  const [voices, setVoices] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  /** 研修用に書き換えた(作業者が確定する)文章 */
  const [transcript, setTranscript] = useState("");
  /** 元の文字起こし(Zoom など) */
  const [transcriptRaw, setTranscriptRaw] = useState("");
  const [transcriptStatus, setTranscriptStatus] = useState<"none" | "draft" | "confirmed">("none");
  const [transcriptNotes, setTranscriptNotes] = useState<string[]>([]);
  const [compare, setCompare] = useState(false);
  const [keyMessage, setKeyMessage] = useState("");
  const [slides, setSlides] = useState<Slide[]>([]);
  const [voice, setVoice] = useState("");
  const [rate, setRate] = useState(1);
  const [dirty, setDirty] = useState(false);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  /** 作り方(研修を作る画面から): both / slides / transcript */
  const [mode, setMode] = useState<string | null>(null);
  /** 入れる予定のカリキュラム(研修を作る画面から) */
  const [programId, setProgramId] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setMode(q.get("mode"));
    setProgramId(q.get("program"));
  }, []);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const [progress, setProgress] = useState<RenderProgress | null>(null);
  const [result, setResult] = useState<{ url: string; blob: Blob; ext: string; durationSec: number } | null>(null);
  const [uploadRatio, setUploadRatio] = useState<number | null>(null);
  const [pdfProgress, setPdfProgress] = useState<string | null>(null);

  const api = useCallback(
    async <T,>(path: string, init: { method?: string; json?: unknown } = {}) => {
      const d = await portalApi<T>(path, init);
      if (d === null) {
        router.replace(PORTAL_LOGIN_PATH);
        throw new Error("ログインが必要です。");
      }
      return d;
    },
    [router]
  );

  const loadThumbs = useCallback(async (d: PdfDoc) => {
    for (let p = 1; p <= d.numPages; p++) {
      const c = await renderPage(d, p, 360);
      const url = c.toDataURL("image/jpeg", 0.75);
      setThumbs((prev) => ({ ...prev, [p]: url }));
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const d = await api<{ video: Video; pdfUrl: string | null; voices: string[] }>(`/api/training/authoring/slide-videos/${params.id}`);
      setVideo(d.video);
      setVoices(d.voices);
      setTitle(d.video.title);
      setTranscript(d.video.transcript);
      setTranscriptRaw(d.video.transcript_raw ?? "");
      // 書き換え機能より前に貼った文字起こしは、そのまま確定済みとして扱う
      setTranscriptStatus(d.video.transcript_status ?? (d.video.transcript ? "confirmed" : "none"));
      setTranscriptNotes(d.video.transcript_notes ?? []);
      setKeyMessage(d.video.key_message ?? "");
      setSlides(d.video.slides);
      setVoice(d.video.voice);
      setRate(Number(d.video.speaking_rate) || 1);
      setDirty(false);
      if (d.pdfUrl) {
        const pdf = await openPdf(d.pdfUrl);
        setDoc(pdf);
        loadThumbs(pdf);
      }
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    }
  }, [api, params.id, loadThumbs]);

  useEffect(() => {
    load();
  }, [load]);

  // 文字から描くスライドは、文字を直すたびに見本の絵を描き直す
  useEffect(() => {
    if (doc || !video || video.pdf_path || slides.length === 0) return;
    const t = window.setTimeout(() => {
      const next: Record<number, string> = {};
      for (const s of slides) {
        next[s.page] = drawTextSlide(s.text, 480, { cover: s.page === 1, pageNo: s.page, total: slides.length }).toDataURL("image/jpeg", 0.8);
      }
      setThumbs(next);
    }, 300);
    return () => window.clearTimeout(t);
  }, [doc, video, slides]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty || busy === "render" || busy === "upload") e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setMessage(null);
    const release = ["render", "upload", "script", "rewrite"].includes(key) ? await keepScreenOn() : () => undefined;
    try {
      await fn();
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message || "うまくいきませんでした。" });
    } finally {
      release();
      setBusy(null);
    }
  }

  async function save() {
    await api(`/api/training/authoring/slide-videos/${params.id}`, {
      method: "PATCH",
      json: { title, transcript, transcriptRaw, transcriptStatus, keyMessage, slides, voice, speakingRate: rate },
    });
    setDirty(false);
  }

  // ---- 1. 材料
  async function choosePdf(file: File) {
    if (file.size > MAX_PDF_BYTES) {
      setMessage({ type: "error", text: "PDFは50MBまでです。PowerPoint で「ファイル → エクスポート → PDF」の「最小サイズ」を選んで保存し直してください。" });
      return;
    }
    await run("pdf", async () => {
      setPdfProgress("PDFを開いています…");
      const pdf = await openPdf(await file.arrayBuffer());
      setPdfProgress("PDFを保存しています…");
      const up = await api<{ path: string; token: string }>(`/api/training/authoring/slide-videos/${params.id}/upload-url`, { method: "POST" });
      const { error } = await supabaseBrowser.storage.from("training-slides").uploadToSignedUrl(up.path, up.token, file, {
        contentType: "application/pdf",
      });
      if (error) throw new Error("PDFの保存に失敗しました: " + error.message);
      // ページの文字を取り出しておく(原稿はまだ無い)
      const next: Slide[] = [];
      for (let p = 1; p <= pdf.numPages; p++) {
        const old = slides.find((s) => s.page === p);
        next.push({ page: p, text: await pageText(pdf, p), narration: old?.narration ?? "" });
      }
      await api(`/api/training/authoring/slide-videos/${params.id}`, {
        method: "PATCH",
        json: { pdfPath: up.path, pageCount: pdf.numPages, slides: next },
      });
      setSlides(next);
      setDoc(pdf);
      setThumbs({});
      loadThumbs(pdf);
      setMessage({ type: "success", text: `「${file.name}」を読み込みました(${pdf.numPages}枚)。` });
    });
    setPdfProgress(null);
  }

  async function chooseTranscriptFile(file: File) {
    const text = cleanTranscript(await file.text());
    setTranscriptRaw((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
    setDirty(true);
  }

  /** Zoom などの文字起こしを、AIが研修用の文章に書き換える(確認待ちになる) */
  async function rewriteTranscript() {
    if (transcriptStatus !== "none" && !confirm("今の「研修用の文章」は、AIが書き換え直したものに置き換わります(手で直したところも消えます)。書き換え直しますか？")) return;
    await run("rewrite", async () => {
      await save();
      setPdfProgress("AIが文字起こしを研修用に書き換えています(1時間の会議で1〜3分)…");
      const d = await api<{ text: string; notes: string[] }>(`/api/training/authoring/slide-videos/${params.id}/rewrite`, {
        method: "POST",
        json: { raw: transcriptRaw },
      });
      setTranscript(d.text);
      setTranscriptNotes(d.notes);
      setTranscriptStatus("draft");
      setCompare(true);
      setDirty(false);
      setMessage({ type: "info", text: "書き換えました。内容を読んで、必要なら直してから「この内容で確定する」を押してください。" });
      window.setTimeout(() => document.getElementById("sv-rewritten")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
    });
    setPdfProgress(null);
  }

  async function confirmTranscript(useRaw = false) {
    await run("confirm", async () => {
      const text = useRaw ? transcriptRaw.trim() : transcript.trim();
      if (!text) throw new Error("文章が空です。");
      await api(`/api/training/authoring/slide-videos/${params.id}`, {
        method: "PATCH",
        json: { transcript: text, transcriptRaw, transcriptStatus: "confirmed", ...(useRaw ? { transcriptNotes: [] } : {}) },
      });
      setTranscript(text);
      setTranscriptStatus("confirmed");
      if (useRaw) setTranscriptNotes([]);
      setMessage({ type: "success", text: "文字起こしを確定しました。この文章をもとに原稿を作ります。" });
    });
  }

  async function makeScript() {
    if (!doc) return;
    if (slides.some((s) => s.narration.trim()) && !confirm("今の原稿は、AIが作り直したものに置き換わります。作り直しますか？")) return;
    await run("script", async () => {
      await save();
      const pages: { page: number; text: string; image?: string }[] = [];
      for (let p = 1; p <= doc.numPages; p++) {
        setPdfProgress(`スライドを読み取っています ${p} / ${doc.numPages}`);
        const c = await renderPage(doc, p, 1024);
        pages.push({ page: p, text: await pageText(doc, p), image: p <= 60 ? canvasToJpegBase64(c, 0.7) : undefined });
      }
      setPdfProgress(`AIが原稿を書いています(${doc.numPages}枚で1〜3分)…`);
      const d = await api<{ slides: Slide[]; title: string }>(`/api/training/authoring/slide-videos/${params.id}/script`, {
        method: "POST",
        json: { pages },
      });
      setSlides(d.slides);
      if (!title.trim()) setTitle(d.title);
      setDirty(false);
      setMessage({ type: "success", text: "原稿ができました。下の「2. 原稿を手直しする」で確かめてください。" });
      document.getElementById("step-2")?.scrollIntoView({ behavior: "smooth" });
    });
    setPdfProgress(null);
  }

  /** PDF が無いとき: 確定した文字起こしから、AIがスライド(見出し・箇条書き)と原稿を作る */
  async function makeSlidesFromTranscript() {
    if (slides.some((s) => s.narration.trim()) && !confirm("今のスライドと原稿は、AIが作り直したものに置き換わります。作り直しますか？")) return;
    await run("script", async () => {
      await save();
      setPdfProgress("AIがスライドと原稿を作っています(1〜3分)…");
      const d = await api<{ slides: Slide[]; title: string }>(`/api/training/authoring/slide-videos/${params.id}/script-from-transcript`, {
        method: "POST",
      });
      setVideo((v) => (v ? { ...v, pdf_path: null } : v));
      setSlides(d.slides);
      if (!title.trim()) setTitle(d.title);
      setDirty(false);
      setMessage({ type: "success", text: `スライド${d.slides.length}枚と原稿ができました。下の「2. 原稿を手直しする」で、スライドの文字と原稿を確かめてください。` });
      document.getElementById("step-2")?.scrollIntoView({ behavior: "smooth" });
    });
    setPdfProgress(null);
  }

  // ---- 2. 原稿
  async function preview(page: number) {
    stopRef.current?.();
    if (playing === page) {
      setPlaying(null);
      return;
    }
    const s = slides.find((x) => x.page === page);
    if (!s?.narration.trim()) return;
    setPlaying(page);
    try {
      if (dirty) await save();
      const d = await api<{ audio: string[] }>(`/api/training/authoring/slide-videos/${params.id}/tts`, {
        method: "POST",
        json: { text: s.narration },
      });
      stopRef.current = playSpeech(d.audio, () => setPlaying(null));
    } catch (e) {
      setPlaying(null);
      setMessage({ type: "error", text: (e as Error).message });
    }
  }

  // ---- 3. 動画
  async function render() {
    if (!doc && !generated) return;
    await run("render", async () => {
      await save();
      if (result) URL.revokeObjectURL(result.url);
      setResult(null);
      const out = await renderSlideVideo({
        source: doc ? pdfSlides(doc) : textSlides(slides),
        slides: slides.map((s) => ({ pageNo: s.page, narration: s.narration })),
        synthesize: async (text) => {
          let lastError: unknown = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              const d = await api<{ audio: string[] }>(`/api/training/authoring/slide-videos/${params.id}/tts`, {
                method: "POST",
                json: { text },
              });
              return d.audio;
            } catch (e) {
              lastError = e;
              await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
            }
          }
          throw lastError;
        },
        onProgress: setProgress,
      });
      setResult({ url: URL.createObjectURL(out.blob), blob: out.blob, ext: out.ext, durationSec: out.durationSec });
      setMessage({ type: "success", text: `動画ができました(${formatDuration(out.durationSec)})。下で再生して確かめてください。` });
    });
    setProgress(null);
  }

  async function sendToTraining() {
    if (!result || !video) return;
    await run("upload", async () => {
      const name = `${(title || "研修動画").replace(/[\\/:*?"<>|]/g, "")}.${result.ext}`;
      const created = await api<{ courseId: string; uploadLink: string }>("/api/training/authoring/video-uploads", {
        method: "POST",
        json: { fileName: name, size: result.blob.size },
      });
      setUploadRatio(0);
      await tusUpload(result.blob, created.uploadLink, setUploadRatio);
      await api(`/api/training/authoring/slide-videos/${params.id}/finish`, { method: "POST", json: { courseId: created.courseId } });
      setUploadRatio(null);
      router.push(`/training/portal/video-new?courseId=${created.courseId}${programId ? `&program=${programId}` : ""}`);
    });
    setUploadRatio(null);
  }

  if (!video) {
    return (
      <main className="page page-wide">
        {message ? <div className="alert alert-error">{message.text}</div> : <p className="text-muted">読み込み中...</p>}
      </main>
    );
  }

  const disabled = busy !== null;
  const totalSec = slides.reduce((sum, s) => sum + estimateSeconds(s.narration, rate), 0);
  const hasScript = slides.some((s) => s.narration.trim());
  /** 元の文字起こしがあるのに、作業者がまだ確定していない */
  const waitingConfirm = !!transcriptRaw.trim() && transcriptStatus !== "confirmed";
  /** PDF を使わず、AIが文字から作ったスライド */
  const generated = !doc && !video.pdf_path && slides.length > 0;
  const renderable = canRenderVideo();

  return (
    <main className="page page-wide">
      <div className="page-header">
        <h1>スライドと文字起こしから研修動画を作る</h1>
        <p>
          <a href="/training/portal/slide-video">← 一覧へ</a>
          {video.course_id && (
            <a href={`/training/portal/video-new?courseId=${video.course_id}`} style={{ marginLeft: 12 }}>
              この動画で作ったテストを開く
            </a>
          )}
        </p>
      </div>

      {message && (
        <div className={`alert ${message.type === "error" ? "alert-error" : message.type === "success" ? "alert-success" : "alert-info"}`}>
          {message.text}
        </div>
      )}

      {/* 1. 材料 */}
      <section className="section" id="step-1">
        <div className="section-title">
          <span className="dot" />
          <h2>1. 材料を入れて、AIに原稿を作ってもらう</h2>
        </div>
        <div className="card">
          <div className="alert alert-info" style={{ fontSize: 14 }}>
            {mode === "transcript"
              ? "文字起こしだけで作れます。PDFは選ばずに、下の「話した内容の文字起こし」に入れて、書き換え → 確定 → 「AIにスライドと原稿を作ってもらう」の順に進めてください。"
              : mode === "slides"
                ? "スライドだけで作れます。PDFを選んで「AIに原稿を作ってもらう」を押してください(文字起こしは空のままで大丈夫です)。"
                : "スライドのPDFと文字起こしを入れて、文字起こしを確定してから「AIに原稿を作ってもらう」を押してください。PDFが無いときは、AIがスライドも作ります。"}
          </div>
          <div className="field">
            <label htmlFor="sv-title">研修の名前(空ならAIが付けます)</label>
            <input
              id="sv-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setDirty(true);
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="sv-pdf">スライドのPDF(50MBまで){doc ? ` ✅ ${doc.numPages}枚` : ""}</label>
            <input
              id="sv-pdf"
              type="file"
              accept="application/pdf"
              disabled={disabled}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) choosePdf(f);
                e.target.value = "";
              }}
            />
            <p className="text-muted" style={{ fontSize: 12, margin: "4px 0 0" }}>
              PowerPoint の場合: 「ファイル」→「エクスポート」→「PDF/XPS の作成」で保存したものを選びます。
            </p>
          </div>
          <div className="field">
            <label htmlFor="sv-raw">話した内容の文字起こし(Zoom の文字起こしをそのまま入れて大丈夫です。{transcriptRaw.length.toLocaleString()}字)</label>
            <textarea
              id="sv-raw"
              rows={6}
              placeholder="Zoom の文字起こし(.vtt)や、会議の録音を文字にしたものを貼り付けます。無くても、スライドだけで原稿を作れます。"
              value={transcriptRaw}
              onChange={(e) => {
                setTranscriptRaw(e.target.value);
                setDirty(true);
              }}
            />
            <label style={{ fontSize: 13, fontWeight: 400, marginTop: 6, display: "block" }}>
              ファイルから読み込む(Zoom の .vtt / .txt / 字幕の .srt):{" "}
              <input
                type="file"
                accept=".txt,.srt,.vtt,text/plain"
                style={{ width: "auto" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) chooseTranscriptFile(f);
                  e.target.value = "";
                }}
              />
            </label>
            {transcriptRaw.trim() && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={rewriteTranscript} disabled={disabled}>
                  {busy === "rewrite" ? "AIが書き換えています..." : transcriptStatus === "none" ? "AIで研修用に書き換える" : "AIで書き換え直す"}
                </button>
                {transcriptStatus === "none" && (
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => confirmTranscript(true)} disabled={disabled}>
                    書き換えずに、そのまま使う
                  </button>
                )}
              </div>
            )}
          </div>

          {transcriptStatus !== "none" && (
            <div
              id="sv-rewritten"
              style={{
                border: `2px solid ${transcriptStatus === "confirmed" ? "var(--color-success)" : "var(--color-gold)"}`,
                borderRadius: 12,
                padding: 14,
                marginBottom: 16,
                scrollMarginTop: 16,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <b>研修用に書き換えた文章({transcript.length.toLocaleString()}字)</b>
                <span
                  className="cur-badge"
                  style={
                    transcriptStatus === "confirmed"
                      ? { background: "var(--color-success-bg)", color: "var(--color-success)" }
                      : { background: "var(--color-warning-bg)", color: "var(--color-warning)" }
                  }
                >
                  {transcriptStatus === "confirmed" ? "✅ 確定済み" : "確認待ち"}
                </span>
              </div>
              {transcriptStatus === "draft" && (
                <p className="text-muted" style={{ fontSize: 13, margin: "6px 0" }}>
                  AIが書き換えた文章です。内容が合っているか読んで、違うところは直接直してから「この内容で確定する」を押してください。確定した文章をもとに、動画の原稿を作ります。
                </p>
              )}
              {transcriptNotes.length > 0 && (
                <div className="alert alert-info" style={{ margin: "8px 0", fontSize: 14 }}>
                  <b>AIからの確認事項</b>
                  <ul style={{ margin: "4px 0 0", paddingLeft: 20 }}>
                    {transcriptNotes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                </div>
              )}
              <label style={{ fontSize: 13, fontWeight: 400, display: "flex", gap: 6, alignItems: "center", margin: "6px 0" }}>
                <input type="checkbox" style={{ width: "auto" }} checked={compare} onChange={(e) => setCompare(e.target.checked)} />
                元の文字起こしと見比べる
              </label>
              <div style={{ display: "grid", gridTemplateColumns: compare ? "repeat(auto-fit, minmax(min(100%, 320px), 1fr))" : "1fr", gap: 10 }}>
                {compare && (
                  <div>
                    <div className="text-muted" style={{ fontSize: 12, marginBottom: 4 }}>元の文字起こし(読むだけ)</div>
                    <textarea aria-label="元の文字起こし" rows={16} value={transcriptRaw} readOnly style={{ background: "#f8fafc" }} />
                  </div>
                )}
                <div>
                  {compare && <div className="text-muted" style={{ fontSize: 12, marginBottom: 4 }}>研修用の文章(直せます)</div>}
                  <textarea
                    id="sv-transcript"
                    aria-label="研修用に書き換えた文章"
                    rows={16}
                    value={transcript}
                    onChange={(e) => {
                      setTranscript(e.target.value);
                      if (transcriptStatus === "confirmed") setTranscriptStatus("draft");
                      setDirty(true);
                    }}
                  />
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
                {transcriptStatus === "draft" ? (
                  <button type="button" className="btn btn-primary" onClick={() => confirmTranscript(false)} disabled={disabled || !transcript.trim()}>
                    {busy === "confirm" ? "確定しています..." : "この内容で確定する"}
                  </button>
                ) : (
                  <span style={{ fontSize: 13, color: "var(--color-success)" }}>✅ 確定済みです。文章を直すと「確認待ち」に戻ります。</span>
                )}
              </div>
            </div>
          )}

          <div className="field">
            <label htmlFor="sv-key">この研修で一番伝えたいこと(任意)</label>
            <input
              id="sv-key"
              type="text"
              value={keyMessage}
              onChange={(e) => {
                setKeyMessage(e.target.value);
                setDirty(true);
              }}
            />
          </div>
          {pdfProgress && <div className="alert alert-info">{pdfProgress}(画面は開いたままにしてください)</div>}
          {doc ? (
            <button className="btn btn-primary" onClick={makeScript} disabled={disabled || waitingConfirm}>
              {busy === "script" ? "AIが原稿を作っています..." : hasScript ? "AIに原稿を作り直してもらう" : "AIに原稿を作ってもらう"}
            </button>
          ) : (
            <button
              className="btn btn-primary"
              onClick={makeSlidesFromTranscript}
              disabled={disabled || waitingConfirm || !transcript.trim() || transcriptStatus !== "confirmed"}
            >
              {busy === "script" ? "AIがスライドと原稿を作っています..." : generated ? "AIにスライドと原稿を作り直してもらう" : "AIにスライドと原稿を作ってもらう"}
            </button>
          )}
          {!doc && !transcriptRaw.trim() ? (
            <span className="text-muted" style={{ fontSize: 13, marginLeft: 8 }}>スライドのPDFか、文字起こしを入れてください。</span>
          ) : waitingConfirm ? (
            <span style={{ fontSize: 13, marginLeft: 8, color: "var(--color-warning)" }}>
              先に文字起こしを{transcriptStatus === "none" ? "書き換えるか「そのまま使う」を押して" : "確認して「この内容で確定する」を押して"}ください。
            </span>
          ) : null}
        </div>
      </section>

      {/* 2. 原稿 */}
      <section className="section" id="step-2">
        <div className="section-title">
          <span className="dot" />
          <h2>2. 原稿を手直しする</h2>
        </div>
        <div
          className="card"
          style={{ position: "sticky", top: 8, zIndex: 5, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}
        >
          <label style={{ fontSize: 14, fontWeight: 400 }}>
            声:{" "}
            <select
              value={voice}
              onChange={(e) => {
                setVoice(e.target.value);
                setDirty(true);
              }}
              style={{ width: "auto" }}
            >
              {voices.map((v) => (
                <option key={v} value={v}>
                  {VOICE_LABEL[v] ?? v}
                </option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: 14, fontWeight: 400 }}>
            速さ:{" "}
            <select
              value={rate}
              onChange={(e) => {
                setRate(Number(e.target.value));
                setDirty(true);
              }}
              style={{ width: "auto" }}
            >
              {[0.9, 1, 1.1, 1.2].map((r) => (
                <option key={r} value={r}>
                  {r === 1 ? "ふつう(1倍)" : `${r}倍`}
                </option>
              ))}
            </select>
          </label>
          <span className="text-muted" style={{ fontSize: 13 }}>
            動画の長さの目安: {formatDuration(totalSec)}(見る人は1.5倍・2倍でも見られます)
          </span>
          <button
            className="btn btn-primary btn-sm"
            style={{ marginLeft: "auto" }}
            disabled={disabled || !dirty}
            onClick={() => run("save", async () => {
              await save();
              setMessage({ type: "success", text: "保存しました。" });
            })}
          >
            {dirty ? "原稿を保存" : "保存済み"}
          </button>
        </div>

        {slides.length === 0 ? (
          <div className="card">
            <p className="text-muted" style={{ margin: 0 }}>PDFを選ぶか、文字起こしからAIにスライドを作ってもらうと、ここにスライドが並びます。</p>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {slides.map((s, i) => (
              <div key={s.page} className="card" style={{ margin: 0, display: "flex", gap: 14, flexWrap: "wrap" }}>
                <div style={{ flex: "0 0 240px", maxWidth: "100%" }}>
                  {thumbs[s.page] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumbs[s.page]} alt={`スライド${s.page}`} style={{ width: "100%", borderRadius: 6, border: "1px solid var(--color-border)" }} />
                  ) : (
                    <div style={{ aspectRatio: "16 / 9", background: "#eef1f5", borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13 }} className="text-muted">
                      スライド{s.page}
                    </div>
                  )}
                  <div className="text-muted" style={{ fontSize: 12, marginTop: 4 }}>
                    スライド{s.page}・約{formatDuration(estimateSeconds(s.narration, rate))}
                  </div>
                </div>
                <div style={{ flex: "1 1 320px", minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  {generated && (
                    <>
                      <label htmlFor={`t-${s.page}`} style={{ fontSize: 13, fontWeight: 700 }}>
                        スライドの文字(1行目が見出し、2行目から「・」で箇条書き)
                      </label>
                      <textarea
                        id={`t-${s.page}`}
                        rows={4}
                        value={s.text}
                        onChange={(e) => {
                          const next = [...slides];
                          next[i] = { ...s, text: e.target.value };
                          setSlides(next);
                          setDirty(true);
                        }}
                      />
                    </>
                  )}
                  <label htmlFor={`n-${s.page}`} style={{ fontSize: 13, fontWeight: 700 }}>
                    読み上げ原稿({s.narration.length}字)
                  </label>
                  <textarea
                    id={`n-${s.page}`}
                    rows={5}
                    value={s.narration}
                    placeholder="空にすると、このスライドは声なしで3秒だけ映ります。"
                    onChange={(e) => {
                      const next = [...slides];
                      next[i] = { ...s, narration: e.target.value };
                      setSlides(next);
                      setDirty(true);
                    }}
                  />
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => preview(s.page)} disabled={!s.narration.trim() || busy === "render"}>
                      {playing === s.page ? "■ 止める" : "▶ 試聴する"}
                    </button>
                    <span className="text-muted" style={{ fontSize: 12, alignSelf: "center" }}>
                      読み方がおかしい言葉は、ひらがなで書き直すと直ります(例: 団信 → だんしん)。
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. 動画 */}
      <section className="section" id="step-3">
        <div className="section-title">
          <span className="dot" />
          <h2>3. 動画にして、研修にする</h2>
        </div>
        <div className="card">
          {!renderable ? (
            <div className="alert alert-info" style={{ margin: 0 }}>
              動画の組み立ては、PC の Google Chrome で行います。PC で同じページを開いてください(原稿の手直しは、この画面でもできます)。
            </div>
          ) : (
            <>
              <p className="text-muted" style={{ marginTop: 0, fontSize: 14 }}>
                原稿を読み上げ、スライドと合わせて動画にします。30分の動画で5〜10分ほどかかります。終わるまで、この画面を開いたままにしてください。
              </p>
              {progress && (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ height: 8, background: "#e5e7eb", borderRadius: 4, overflow: "hidden" }}>
                    <div
                      style={{
                        width: `${Math.round(((progress.slide - (progress.stage === "finish" ? 0 : 1)) / progress.total) * 100)}%`,
                        height: "100%",
                        background: "var(--color-primary, #1d4ed8)",
                      }}
                    />
                  </div>
                  <p className="text-muted" style={{ fontSize: 13, marginTop: 6 }}>
                    {progress.stage === "finish"
                      ? "仕上げています…"
                      : `スライド ${progress.slide} / ${progress.total}を${progress.stage === "speech" ? "読み上げています" : "動画にしています"}`}
                  </p>
                </div>
              )}
              <button className="btn btn-primary" onClick={render} disabled={disabled || (!doc && !generated) || !hasScript}>
                {busy === "render" ? "動画を作っています..." : result ? "もう一度動画を作る" : "動画を作る"}
              </button>
              {!hasScript && <span className="text-muted" style={{ fontSize: 13, marginLeft: 8 }}>先に原稿を作ってください。</span>}

              {result && (
                <div style={{ marginTop: 16 }}>
                  <video src={result.url} controls style={{ width: "100%", maxWidth: 720, borderRadius: 8, background: "#000", display: "block" }} />
                  <p className="text-muted" style={{ fontSize: 13 }}>
                    長さ {formatDuration(result.durationSec)}・{(result.blob.size / 1024 / 1024).toFixed(1)}MB
                  </p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button className="btn btn-primary" onClick={sendToTraining} disabled={disabled}>
                      {busy === "upload" ? "Vimeo に送っています..." : "この動画で研修を作る(Vimeo に送る)"}
                    </button>
                    <a className="btn btn-outline" href={result.url} download={`${title || "研修動画"}.${result.ext}`}>
                      パソコンに保存
                    </a>
                  </div>
                  {uploadRatio !== null && (
                    <p className="text-muted" style={{ fontSize: 13 }}>
                      送信中 {Math.round(uploadRatio * 100)}%(画面は開いたままにしてください)
                    </p>
                  )}
                  <p className="text-muted" style={{ fontSize: 13, marginBottom: 0 }}>
                    送ると「研修動画から研修を作る」画面に移ります。原稿を資料にして、AIがタイトル・説明文・テストを自動で作ります(文字起こしの待ち時間はありません)。
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <p style={{ marginTop: 24 }}>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          style={{ color: "var(--color-error)" }}
          onClick={async () => {
            if (!confirm("この作りかけを消しますか？(PDFと原稿が消えます。作ったテストや動画は残ります)")) return;
            try {
              await api(`/api/training/authoring/slide-videos/${params.id}`, { method: "DELETE" });
              router.replace("/training/portal/slide-video");
            } catch (e) {
              setMessage({ type: "error", text: (e as Error).message });
            }
          }}
        >
          この作りかけを消す
        </button>
      </p>
    </main>
  );
}
