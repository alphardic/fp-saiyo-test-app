"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { portalHeaders, PORTAL_HOME_PATH, PORTAL_LOGIN_PATH } from "@/lib/trainingPortalClient";
import { canvasToPngBase64, drawThumbnail, type ThumbnailCopy } from "@/lib/trainingThumbnail";
import { chunkCount, chunkToWavBase64, decodeAudio } from "@/lib/videoAudio";
import { tusUpload } from "@/lib/tusUpload";
import { TRANSCRIPT_ACCEPT, readTranscriptFile } from "@/lib/transcriptFile";

/**
 * 研修動画から研修を作る(社員用ポータル)。
 * 1. 動画をアップロード(Vimeo へ直接送る。同時に音声をサーバーへ預ける)
 *    → 預け終わったら画面を閉じてよい
 * 2. AIの自動作業(サーバーの定期処理): 文字起こし → タイトル・説明文 → 知識ポイント → 問題
 *    待っている間に「伝えたいこと」「用語集」「カリキュラム」「招待する人」などを入れておける
 * 3. タイトル・説明文を確認 → 4. サムネイル → 5. 問題を確認して配布
 */

interface CourseDetail {
  course: {
    id: string;
    name: string;
    description: string | null;
    target_audience: string | null;
    source_notes: string;
    outline: { key: string; label: string; summary: string }[];
    status: string;
    video_url?: string | null;
  };
  questions: { id: string; group_key: string }[];
}

interface VideoState {
  ready: boolean;
  status: string;
  durationSec: number;
  link: string;
  customThumbnail?: boolean;
}

interface JobView {
  status: "staging" | "queued" | "running" | "ready" | "failed";
  step: "transcribe" | "package" | "outline" | "questions" | "done";
  chunkTotal: number;
  chunkDone: number;
  pointTotal: number;
  pointDone: number;
  pointCount: number;
  thumbnailCopy: ThumbnailCopy | null;
  inviteeIds: string[];
  uploadLink: string | null;
  error: string | null;
  attempts: number;
  updatedAt: string;
}

interface Settings {
  keyMessage: string;
  glossary: string;
  roleplayPoints: string;
  dueDate: string;
}

interface Curriculum {
  id: string;
  name: string;
  entryCount: number;
  courseIds: string[];
}

/** 時間のかかる処理の間、スマホの画面が消えないようにする(消えると送信が止まるため) */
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

const LONG_TASKS = new Set(["upload", "stage"]);

/** 音声を預けるときの1区切りの長さ(秒。サーバーの区切りと同じ)と、同時に送る数 */
const AUDIO_CHUNK_SEC = 60;
const AUDIO_PARALLEL = 3;

function StepTitle({ n, title, done }: { n: number | string; title: string; done?: boolean }) {
  return (
    <div className="section-title">
      <span className="dot" />
      <h2>
        {typeof n === "number" ? `${n}. ` : ""}
        {title}
        {done ? " ✅" : ""}
      </h2>
    </div>
  );
}

function Bar({ ratio }: { ratio: number }) {
  return (
    <div style={{ height: 8, background: "#e5e7eb", borderRadius: 4, overflow: "hidden" }}>
      <div
        style={{
          width: `${Math.max(3, Math.round(ratio * 100))}%`,
          height: "100%",
          background: "var(--color-primary, #1d4ed8)",
          transition: "width 0.3s",
        }}
      />
    </div>
  );
}

const ACTIVE_JOB = new Set(["queued", "running"]);

function VideoNewPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [courseId, setCourseId] = useState<string | null>(searchParams.get("courseId"));
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [video, setVideo] = useState<VideoState | null>(null);
  const [job, setJob] = useState<JobView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);

  // 1. アップロード
  const [file, setFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [stageProgress, setStageProgress] = useState<{ done: number; total: number; read?: number } | null>(null);
  /** 動画から音声を取り出せなかったときの理由(文字起こしのファイルで続けてもらう) */
  const [audioError, setAudioError] = useState<string | null>(null);
  const [pastedTranscript, setPastedTranscript] = useState("");
  // 待っている間に入れておくこと
  const [settings, setSettings] = useState<Settings>({ keyMessage: "", glossary: "", roleplayPoints: "", dueDate: "" });
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [extraBusy, setExtraBusy] = useState<string | null>(null);
  const [extraMessage, setExtraMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [script, setScript] = useState("");
  const [employees, setEmployees] = useState<{ id: string; name: string }[] | null>(null);
  const [inviteeIds, setInviteeIds] = useState<string[]>([]);
  const [employeeFilter, setEmployeeFilter] = useState("");
  const [curricula, setCurricula] = useState<Curriculum[]>([]);
  // 研修を作る画面で、カリキュラムを決めてから来たときは、そのカリキュラムを選んでおく
  const [curriculumId, setCurriculumId] = useState(searchParams.get("program") ?? "");
  const [newCurriculumName, setNewCurriculumName] = useState("");
  const [dayLabel, setDayLabel] = useState("");
  const [curriculumManager, setCurriculumManager] = useState(false);
  const [pointCount, setPointCount] = useState(10);
  // 3. タイトル・説明
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [targetAudience, setTargetAudience] = useState("");
  // 4. サムネイル
  const [thumb, setThumb] = useState<ThumbnailCopy>({ headline: "", subline: "", keywords: ["", "", ""] });
  const [thumbSaved, setThumbSaved] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const serverText = useRef({ title: "", description: "", targetAudience: "" });

  const api = useCallback(
    async (path: string, init: { method?: string; json?: unknown; form?: FormData } = {}) => {
      const headers = await portalHeaders();
      if (!headers.Authorization) {
        router.replace(PORTAL_LOGIN_PATH);
        throw new Error("ログインが必要です。");
      }
      const res = await fetch(path, {
        method: init.method ?? "GET",
        headers: init.json !== undefined ? { ...headers, "Content-Type": "application/json" } : headers,
        body: init.form ?? (init.json !== undefined ? JSON.stringify(init.json) : undefined),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "処理に失敗しました。");
      return data;
    },
    [router]
  );

  const loadCourse = useCallback(
    async (id: string) => {
      const data = (await api(`/api/training/authoring/courses/${id}`)) as CourseDetail;
      setDetail(data);
      // 自動作業でタイトルなどが変わるので、手で触っていない欄(前回サーバーから読んだ値のまま)は新しい値にそろえる
      const last = serverText.current;
      const next = {
        title: data.course.name,
        description: data.course.description || "",
        targetAudience: data.course.target_audience || "",
      };
      setTitle((prev) => (prev === last.title ? next.title : prev));
      setDescription((prev) => (prev === last.description ? next.description : prev));
      setTargetAudience((prev) => (prev === last.targetAudience ? next.targetAudience : prev));
      serverText.current = next;
      return data;
    },
    [api]
  );

  const loadVideo = useCallback(
    async (id: string) => {
      try {
        setVideo((await api(`/api/training/authoring/courses/${id}/video`)) as VideoState);
      } catch {
        // Vimeo 側の状態が取れなくても、ほかの手順は進められる
      }
    },
    [api]
  );

  const loadPipeline = useCallback(
    async (id: string, withEmployees = false) => {
      try {
        const data = await api(`/api/training/authoring/courses/${id}/pipeline${withEmployees ? "?employees=1" : ""}`);
        setJob(data.job);
        if (data.employees) setEmployees(data.employees);
        if (withEmployees) {
          setSettings(data.settings);
          setSettingsLoaded(true);
          setInviteeIds(data.job?.inviteeIds ?? []);
          if (data.job?.pointCount) setPointCount(data.job.pointCount);
        }
        return data.job as JobView | null;
      } catch {
        return null;
      }
    },
    [api]
  );

  const loadCurricula = useCallback(async () => {
    try {
      // カリキュラムは研修責任者が管理する(/training/portal/program)
      const data = await api("/api/training/program");
      setCurricula(data.programs ?? []);
      setCurriculumManager(!!data.manager);
    } catch {
      // カリキュラムが使えなくても、ほかの手順は進められる
    }
  }, [api]);

  useEffect(() => {
    if (!courseId) return;
    loadCourse(courseId).catch((e) => setMessage({ type: "error", text: e.message }));
    loadVideo(courseId);
    loadPipeline(courseId, true);
    loadCurricula();
  }, [courseId, loadCourse, loadVideo, loadPipeline, loadCurricula]);

  // Vimeo の変換が終わるまで、30秒ごとに状態を見る
  useEffect(() => {
    if (!courseId || video?.ready) return;
    const timer = window.setInterval(() => loadVideo(courseId), 30000);
    return () => window.clearInterval(timer);
  }, [courseId, video?.ready, loadVideo]);

  // 自動作業の途中は、10秒ごとに進み具合を見る
  const jobActive = !!job && ACTIVE_JOB.has(job.status);
  useEffect(() => {
    if (!courseId || !jobActive) return;
    const timer = window.setInterval(async () => {
      const next = await loadPipeline(courseId);
      if (next && !ACTIVE_JOB.has(next.status)) {
        await loadCourse(courseId).catch(() => undefined);
        if (next.status === "ready") {
          setMessage({ type: "success", text: "AIの自動作業が終わりました。下の手順3〜5で仕上げてください。" });
        }
      } else {
        // 知識ポイント・問題の数を更新する
        loadCourse(courseId).catch(() => undefined);
      }
    }, 10000);
    return () => window.clearInterval(timer);
  }, [courseId, jobActive, loadPipeline, loadCourse]);

  // AIが作ったサムネイルの文言を、まだ何も入っていなければ入れる
  useEffect(() => {
    if (job?.thumbnailCopy && !thumb.headline) {
      const keywords = [...(job.thumbnailCopy.keywords ?? []), "", "", ""].slice(0, 3);
      setThumb({ headline: job.thumbnailCopy.headline, subline: job.thumbnailCopy.subline, keywords });
    }
  }, [job?.thumbnailCopy, thumb.headline]);

  useEffect(() => {
    if (canvasRef.current) drawThumbnail(canvasRef.current, thumb);
  }, [thumb]);

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setMessage(null);
    const release = LONG_TASKS.has(key) ? await keepScreenOn() : () => undefined;
    try {
      await fn();
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    } finally {
      release();
      setBusy(null);
    }
  }

  /** 待ち時間の入力欄用。アップロード中でも使えるよう、全体の busy とは別に管理する */
  async function runExtra(key: string, fn: () => Promise<string>) {
    setExtraBusy(key);
    setExtraMessage(null);
    try {
      setExtraMessage({ type: "success", text: await fn() });
    } catch (e) {
      setExtraMessage({ type: "error", text: (e as Error).message });
    } finally {
      setExtraBusy(null);
    }
  }

  // ---- 1. アップロード
  /** 動画の音声を1分ずつ取り出してサーバーに預け、自動作業を始める */
  async function stageAudio(id: string, videoFile: File) {
    setStageProgress({ done: 0, total: 0 });
    try {
      const track = await decodeAudio(videoFile, (read) => setStageProgress({ done: 0, total: 0, read }));
      const total = chunkCount(track, AUDIO_CHUNK_SEC);
      let next = 0;
      let done = 0;
      setStageProgress({ done: 0, total });
      const worker = async () => {
        while (next < total) {
          const index = next++;
          const wav = chunkToWavBase64(track, index, AUDIO_CHUNK_SEC);
          let lastError: unknown = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await api(`/api/training/authoring/courses/${id}/pipeline/audio`, { method: "POST", json: { index, wav } });
              lastError = null;
              break;
            } catch (e) {
              lastError = e;
              await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
            }
          }
          if (lastError) throw lastError;
          done += 1;
          setStageProgress({ done, total });
        }
      };
      await Promise.all(Array.from({ length: Math.min(AUDIO_PARALLEL, total) }, worker));
      await api(`/api/training/authoring/courses/${id}/pipeline/start`, {
        method: "POST",
        json: { mode: "transcribe", chunkTotal: total },
      });
    } finally {
      setStageProgress(null);
    }
  }

  async function startUpload() {
    if (!file) return;
    await run("upload", async () => {
      const created = await api("/api/training/authoring/video-uploads", {
        method: "POST",
        json: { fileName: file.name, size: file.size },
      });
      // ここで画面のアドレスにテストの番号を入れる(待ち時間の入力欄が使えるようになる)
      setCourseId(created.courseId);
      router.replace(`/training/portal/video-new?courseId=${created.courseId}`);
      setUploadProgress(0);
      setAudioError(null);
      // 音声を取り出せなくても、動画の送信は最後まで続ける(あとで文字起こしのファイルで続けられる)
      const audio = stageAudio(created.courseId, file).then(
        () => null,
        (e: Error) => e.message || "動画から音声を取り出せませんでした。"
      );
      await tusUpload(file, created.uploadLink, setUploadProgress);
      const audioProblem = await audio;
      setUploadProgress(null);
      await loadPipeline(created.courseId);
      await loadVideo(created.courseId);
      if (audioProblem) {
        setAudioError(audioProblem);
        setMessage({
          type: "info",
          text: "動画の送信は終わりました。ただ、動画から音声を取り出せなかったので、文字起こしのファイルを選んで続けてください(下の「1. 動画をアップロードする」の欄)。",
        });
        return;
      }
      setMessage({
        type: "success",
        text: "送信が終わりました。ここから先はAIが自動で進めるので、この画面を閉じても大丈夫です。終わったらメールでお知らせします。",
      });
    });
  }

  /** 開き直したとき・送信が途中で止まったとき: 同じファイルを選び直して、続きから送る */
  async function resumeUpload(videoFile: File) {
    if (!courseId) return;
    await run("upload", async () => {
      setAudioError(null);
      const audio = stageAudio(courseId, videoFile).then(
        () => null,
        (e: Error) => e.message || "動画から音声を取り出せませんでした。"
      );
      if (job?.uploadLink && !video?.ready) {
        setUploadProgress(0);
        await tusUpload(videoFile, job.uploadLink, setUploadProgress);
      }
      const audioProblem = await audio;
      setUploadProgress(null);
      await loadPipeline(courseId);
      await loadVideo(courseId);
      if (audioProblem) {
        setAudioError(audioProblem);
        setMessage({ type: "info", text: "動画の送信は終わりました。音声を取り出せなかったので、文字起こしのファイルを選んで続けてください。" });
        return;
      }
      setMessage({
        type: "success",
        text: "送信が終わりました。ここから先はAIが自動で進めるので、この画面を閉じても大丈夫です。",
      });
    });
  }

  /** 音声を取り出せなかったとき: 文字起こし(ファイルか貼り付け)を資料にして、AIの自動作業を始める */
  async function continueWithTranscript(source: File | string) {
    if (!courseId) return;
    await run("transcript", async () => {
      const text = (typeof source === "string" ? source : await readTranscriptFile(source)).trim();
      if (text.length < 30) throw new Error("文字起こしが短すぎるか、空でした。ファイルの中身を確かめてください。");
      const current = await loadCourse(courseId);
      const rest = current.course.source_notes.replace(/## 動画の文字起こし[\s\S]*?(?=\n## |$)/, "").trim();
      const merged = [rest, `## 動画の文字起こし\n\n${text}`].filter(Boolean).join("\n\n");
      await api(`/api/training/authoring/courses/${courseId}`, { method: "PATCH", json: { sourceNotes: merged } });
      await api(`/api/training/authoring/courses/${courseId}/pipeline/start`, { method: "POST", json: { mode: "resume" } });
      setAudioError(null);
      setPastedTranscript("");
      await loadPipeline(courseId);
      await loadCourse(courseId);
      setMessage({
        type: "success",
        text: `文字起こし(${text.length.toLocaleString()}字)を入れて、AIの自動作業を始めました。この画面を閉じても大丈夫です。終わったらメールでお知らせします。`,
      });
    });
  }

  // ---- 2. 自動作業
  async function startPipeline(mode: "fresh" | "resume") {
    if (!courseId || !detail) return;
    if (
      mode === "fresh" &&
      detail.course.outline.length > 0 &&
      !confirm("知識ポイントから作り直します。今ある問題はすべて消えます。作り直しますか？")
    ) {
      return;
    }
    await run("pipeline", async () => {
      await api(`/api/training/authoring/courses/${courseId}/pipeline`, { method: "PATCH", json: { pointCount } });
      await api(`/api/training/authoring/courses/${courseId}/pipeline/start`, { method: "POST", json: { mode } });
      await loadPipeline(courseId);
      await loadCourse(courseId);
      setMessage({ type: "success", text: "AIの自動作業を始めました。この画面を閉じても進みます。終わったらメールでお知らせします。" });
    });
  }

  async function retryPipeline() {
    if (!courseId) return;
    await run("pipeline", async () => {
      await api(`/api/training/authoring/courses/${courseId}/pipeline/retry`, { method: "POST" });
      await loadPipeline(courseId);
      setMessage({ type: "success", text: "止まったところから、もう一度始めました(1分ほどで動き出します)。" });
    });
  }

  // ---- 待っている間に入れておくこと
  function editSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setSettingsDirty(true);
  }

  async function saveSettings() {
    if (!courseId) return;
    await runExtra("settings", async () => {
      await api(`/api/training/authoring/courses/${courseId}/pipeline`, {
        method: "PATCH",
        json: { ...settings, dueDate: settings.dueDate || null, pointCount, inviteeIds },
      });
      setSettingsDirty(false);
      return "保存しました。";
    });
  }

  async function uploadPdf(pdf: File) {
    if (!courseId) return;
    await runExtra("pdf", async () => {
      const form = new FormData();
      form.append("file", pdf);
      await api(`/api/training/authoring/courses/${courseId}/source`, { method: "POST", form });
      await loadCourse(courseId);
      return `「${pdf.name}」を読み込みました。`;
    });
  }

  async function saveScript() {
    if (!courseId || !script.trim()) return;
    await runExtra("script", async () => {
      const current = await loadCourse(courseId);
      const merged = [current.course.source_notes.trim(), `## 原稿\n\n${script.trim()}`].filter(Boolean).join("\n\n");
      await api(`/api/training/authoring/courses/${courseId}`, { method: "PATCH", json: { sourceNotes: merged } });
      setScript("");
      await loadCourse(courseId);
      return "原稿を読み込みました。";
    });
  }

  async function addToCurriculum() {
    if (!courseId) return;
    await runExtra("curriculum", async () => {
      let target = curriculumId;
      if (target === "new") {
        if (!newCurriculumName.trim()) throw new Error("カリキュラム名を入力してください。");
        const created = await api("/api/training/program/programs", {
          method: "POST",
          json: { name: newCurriculumName.trim() },
        });
        target = created.id;
      }
      if (!target) throw new Error("カリキュラムを選んでください。");
      const day = Number(dayLabel.replace(/[^0-9]/g, "")) || 1;
      await api(`/api/training/program/programs/${target}/courses`, {
        method: "POST",
        json: { courseId, dayNo: day - 1 },
      });
      await loadCurricula();
      setCurriculumId("");
      setNewCurriculumName("");
      setDayLabel("");
      return "カリキュラムに入れました。";
    });
  }

  function toggleInvitee(id: string) {
    setInviteeIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setSettingsDirty(true);
  }

  // ---- 3. タイトル・説明
  async function generatePackage() {
    if (!courseId) return;
    await run("package", async () => {
      const pkg = await api(`/api/training/authoring/courses/${courseId}/video/ai-package`, { method: "POST" });
      setTitle(pkg.title);
      setDescription(pkg.description);
      setTargetAudience(pkg.targetAudience);
      const keywords = [...(pkg.thumbnail.keywords ?? []), "", "", ""].slice(0, 3);
      setThumb({ headline: pkg.thumbnail.headline, subline: pkg.thumbnail.subline, keywords });
      setThumbSaved(false);
      await loadCourse(courseId);
      setMessage({ type: "success", text: "AIがタイトル・説明文・サムネイルの文言を作り直し、Vimeo にも反映しました。" });
    });
  }

  async function saveText() {
    if (!courseId) return;
    await run("text", async () => {
      await api(`/api/training/authoring/courses/${courseId}/video/ai-package`, {
        method: "PUT",
        json: { title, description, targetAudience },
      });
      await loadCourse(courseId);
      setMessage({ type: "success", text: "タイトルと説明文を保存し、Vimeo にも反映しました。" });
    });
  }

  // ---- 4. サムネイル
  async function saveThumbnail() {
    if (!courseId || !canvasRef.current) return;
    await run("thumb", async () => {
      await api(`/api/training/authoring/courses/${courseId}/video/thumbnail`, {
        method: "POST",
        json: { png: canvasToPngBase64(canvasRef.current!) },
      });
      setThumbSaved(true);
      setMessage({ type: "success", text: "サムネイルを Vimeo に設定しました。" });
    });
  }

  // ---- 5. 配布
  async function publish() {
    if (!courseId) return;
    if (!confirm("配布を始めると、このテストは編集できなくなります。配布しますか？")) return;
    await run("publish", async () => {
      if (settingsDirty) {
        await api(`/api/training/authoring/courses/${courseId}/pipeline`, {
          method: "PATCH",
          json: { ...settings, dueDate: settings.dueDate || null, pointCount, inviteeIds },
        });
        setSettingsDirty(false);
      }
      const res = await api(`/api/training/authoring/courses/${courseId}/publish`, { method: "POST" });
      await loadCourse(courseId);
      setMessage({
        type: "success",
        text: res.invited
          ? `配布を始め、選んでおいた${res.invited}人を招待しました。`
          : "配布を始めました。受講者の招待は、管理画面の「研修」から行えます。",
      });
    });
  }

  const notes = detail?.course.source_notes ?? "";
  const hasTranscript = notes.includes("## 動画の文字起こし");
  const questionCount = detail?.questions.length ?? 0;
  const pointsWithQuestions = detail
    ? detail.course.outline.filter((p) => detail.questions.some((q) => q.group_key === p.key)).length
    : 0;
  const testDone = !!detail && detail.course.outline.length > 0 && pointsWithQuestions === detail.course.outline.length;
  const inCurricula = curricula.filter((c) => !!courseId && c.courseIds.includes(courseId));
  const disabled = busy !== null;
  const published = detail?.course.status === "active";
  const remainingPoints = detail ? detail.course.outline.length - pointsWithQuestions : 0;
  const uploading = busy === "upload";
  const staging = job?.status === "staging";

  // 各手順が済んだか。開き直しても分かるよう、保存された内容と Vimeo・自動作業の状態から判断する
  const steps: { n: number; title: string; done: boolean }[] = [
    { n: 1, title: "動画をアップロード", done: !!courseId && !staging && !uploading },
    { n: 2, title: "AIの自動作業", done: testDone },
    { n: 3, title: "タイトル・説明文", done: !!detail?.course.description },
    { n: 4, title: "サムネイル", done: thumbSaved || !!video?.customThumbnail },
    { n: 5, title: "問題を確認して配布", done: published },
  ];
  const nextStep = steps.find((st) => !st.done) ?? null;
  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const stageLabel = (() => {
    if (!job) return null;
    const rows: { label: string; state: "done" | "now" | "wait"; detail?: string }[] = [];
    const order = ["transcribe", "package", "outline", "questions", "done"];
    const at = order.indexOf(job.step);
    const state = (i: number): "done" | "now" | "wait" => (at > i ? "done" : at === i ? "now" : "wait");
    if (job.chunkTotal > 0 || job.step === "transcribe") {
      rows.push({
        label: "動画の文字起こし",
        state: state(0),
        detail: job.chunkTotal ? `${job.chunkDone} / ${job.chunkTotal} 分` : undefined,
      });
    }
    rows.push({ label: "タイトル・説明文・サムネイルの文言", state: state(1) });
    rows.push({ label: "知識ポイントを決める", state: state(2) });
    rows.push({
      label: "問題を作る",
      state: state(3),
      detail: job.pointTotal ? `${job.pointDone} / ${job.pointTotal} ポイント` : undefined,
    });
    return rows;
  })();

  const filteredEmployees = (employees ?? []).filter(
    (e) => !employeeFilter.trim() || e.name.includes(employeeFilter.trim()) || inviteeIds.includes(e.id)
  );

  return (
    <main className="page page-wide">
      <div className="page-header">
        <h1>研修動画から研修を作る</h1>
        <p>
          動画をアップロードすると、文字起こし・タイトル・テストづくりまでAIが自動で進めます。送信が終われば画面を閉じても大丈夫です。待っている間に、伝えたいことや招待する人を入れておけます。
          <a href={PORTAL_HOME_PATH} style={{ marginLeft: 8 }}>
            ポータルのトップへ戻る
          </a>
          <a href="/training/portal/slide-video" style={{ marginLeft: 8 }}>
            動画が無いときは、スライドと文字起こしから作る
          </a>
        </p>
      </div>

      {courseId && detail && (
        <div className="card" style={{ marginBottom: 16 }}>
          <p style={{ fontWeight: 700, marginTop: 0, marginBottom: 8 }}>進み具合</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
            {steps.map((st) => (
              <button
                key={st.n}
                type="button"
                onClick={() => goTo(`step-${st.n}`)}
                className="btn btn-outline btn-sm"
                style={{
                  borderColor: st.done ? "var(--color-success, #1a7f37)" : nextStep?.n === st.n ? "#e53935" : undefined,
                  color: st.done ? "var(--color-success, #1a7f37)" : undefined,
                }}
              >
                {st.done ? "✅" : nextStep?.n === st.n ? "👉" : "⬜"} {st.n}. {st.title}
              </button>
            ))}
          </div>
          {(nextStep?.n === 2 && jobActive) || uploading ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <span style={{ alignSelf: "center" }}>
                {uploading ? "⏳ 送信中です(画面は開いたまま)。待っている間に:" : "⏳ AIが作業中です。待っている間に:"}
              </span>
              <button type="button" className="btn btn-primary" onClick={() => goTo("extras")}>
                伝えたいこと・招待する人などを入れておく
              </button>
            </div>
          ) : nextStep ? (
            <button type="button" className="btn btn-primary" onClick={() => goTo(`step-${nextStep.n}`)}>
              次にやること: {nextStep.n}. {nextStep.title} へ移動
            </button>
          ) : (
            <p style={{ margin: 0, color: "var(--color-success, #1a7f37)", fontWeight: 600 }}>
              🎉 すべて済みました。
            </p>
          )}
        </div>
      )}

      {message && (
        <div className={`alert ${message.type === "error" ? "alert-error" : message.type === "success" ? "alert-success" : "alert-info"}`}>
          {message.text}
        </div>
      )}

      {/* 1. アップロード */}
      <div className="section" id="step-1">
        <StepTitle n={1} title="動画をアップロードする" done={!!courseId && !staging && !uploading} />
        <div className="card">
          {uploading ? (
            <>
              {uploadProgress !== null && (
                <div style={{ marginBottom: 12 }}>
                  <Bar ratio={uploadProgress} />
                  <p className="text-muted" style={{ fontSize: 13, marginTop: 6 }}>
                    動画を Vimeo に送信中 {Math.round(uploadProgress * 100)}%
                  </p>
                </div>
              )}
              {stageProgress && (
                <div style={{ marginBottom: 12 }}>
                  <Bar ratio={stageProgress.total ? stageProgress.done / stageProgress.total : stageProgress.read ?? 0} />
                  <p className="text-muted" style={{ fontSize: 13, marginTop: 6 }}>
                    {stageProgress.total === 0
                      ? `動画から音声を取り出しています… ${Math.round((stageProgress.read ?? 0) * 100)}%`
                      : `文字起こし用の音声を送信中 ${stageProgress.done} / ${stageProgress.total} 分`}
                  </p>
                </div>
              )}
              <p style={{ margin: 0, fontWeight: 600 }}>
                送信が終わるまで、この画面を開いたままにしてください。待っている間に、下の「待っている間に入れておくこと」を入力できます。
              </p>
            </>
          ) : courseId && staging ? (
            <>
              {audioError ? (
                <div className="alert alert-error" style={{ marginBottom: 12 }}>
                  動画の送信は終わりましたが、動画から音声を取り出せませんでした。
                  <br />
                  <span style={{ fontSize: 13 }}>{audioError}</span>
                </div>
              ) : (
                <div className="alert alert-info" style={{ marginBottom: 12 }}>
                  送信が途中で止まっています。アップロードしたものと同じ動画ファイルを選ぶと、続きから送ります。
                </div>
              )}
              <div style={{ border: "2px solid var(--color-gold)", borderRadius: 12, padding: 14, marginBottom: 14 }}>
                <p style={{ fontWeight: 700, margin: "0 0 4px" }}>文字起こしのファイルで続ける</p>
                <p className="text-muted" style={{ fontSize: 13, margin: "0 0 8px" }}>
                  動画の文字起こし(Word の .docx・テキスト・Zoom の .vtt)があれば、ここで選ぶと、それをもとにAIがタイトルとテストを作ります。
                </p>
                <input
                  type="file"
                  aria-label="文字起こしのファイル"
                  accept={TRANSCRIPT_ACCEPT}
                  disabled={disabled}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) continueWithTranscript(f);
                    e.target.value = "";
                  }}
                />
                <details style={{ marginTop: 8 }}>
                  <summary style={{ cursor: "pointer", fontSize: 13 }}>ファイルが無いときは、文字起こしを貼り付ける</summary>
                  <textarea
                    aria-label="文字起こしを貼り付ける"
                    rows={5}
                    value={pastedTranscript}
                    onChange={(e) => setPastedTranscript(e.target.value)}
                    style={{ marginTop: 6 }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ marginTop: 6 }}
                    disabled={disabled || !pastedTranscript.trim()}
                    onClick={() => continueWithTranscript(pastedTranscript)}
                  >
                    {busy === "transcript" ? "始めています..." : "この文字起こしで続ける"}
                  </button>
                </details>
              </div>
              {!audioError && (
                <>
                  <p style={{ fontSize: 13, margin: "0 0 4px" }}>または、同じ動画ファイルを選び直す:</p>
                  <input
                    type="file"
                    accept="video/*"
                    disabled={disabled}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) resumeUpload(f);
                      e.target.value = "";
                    }}
                  />
                </>
              )}
            </>
          ) : courseId ? (
            <>
              <p style={{ marginBottom: 4 }}>動画は Vimeo に登録済みです。</p>
              <p className="text-muted" style={{ marginBottom: 0, fontSize: 13 }}>
                {video
                  ? video.ready
                    ? `✅ 再生できる状態です(長さ ${Math.round(video.durationSec / 60)}分)。`
                    : "⏳ Vimeo で動画を変換しています(長い動画は数十分かかります)。そのまま待っていて大丈夫です。"
                  : "Vimeo の状態を確認しています…"}
                {video?.link && (
                  <>
                    {" "}
                    <a href={video.link} target="_blank" rel="noreferrer">
                      Vimeo で開く
                    </a>
                  </>
                )}
              </p>
            </>
          ) : (
            <>
              <div className="field">
                <label>研修動画のファイル(mp4 など、5GBまで)</label>
                <input
                  type="file"
                  accept="video/*"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  disabled={disabled}
                />
              </div>
              <button className="btn btn-primary" onClick={startUpload} disabled={disabled || !file}>
                アップロードを始める
              </button>
            </>
          )}
        </div>
      </div>

      {courseId && detail && (
        <>
          {/* 2. 自動作業 */}
          <div className="section" id="step-2">
            <StepTitle n={2} title="AIの自動作業(画面を閉じても進みます)" done={testDone} />
            <div className="card">
              {published ? (
                <p style={{ margin: 0 }}>
                  ✅ 配布中です(知識ポイント {detail.course.outline.length}個・問題 {questionCount}問)。
                </p>
              ) : staging || uploading ? (
                <p className="text-muted" style={{ margin: 0 }}>
                  送信が終わると、文字起こし → タイトル・説明文 → 知識ポイント → 問題の順に、AIが自動で進めます。
                </p>
              ) : job && job.status !== "ready" ? (
                <>
                  {job.status === "failed" ? (
                    <div className="alert alert-error" style={{ marginBottom: 12 }}>
                      止まりました: {job.error}
                      <div style={{ marginTop: 8 }}>
                        <button className="btn btn-primary btn-sm" onClick={retryPipeline} disabled={disabled}>
                          もう一度やってみる
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p style={{ marginTop: 0 }}>
                      ⏳ AIが作業中です。画面を閉じても進みます。終わったらメールでお知らせします。
                      {job.error && job.attempts > 0 && (
                        <span className="text-muted" style={{ display: "block", fontSize: 12, marginTop: 4 }}>
                          (一度うまくいかなかったので、自動でやり直しています: {job.error})
                        </span>
                      )}
                    </p>
                  )}
                  <ul style={{ listStyle: "none", paddingLeft: 0, margin: 0 }}>
                    {stageLabel?.map((r) => (
                      <li key={r.label} style={{ padding: "4px 0" }}>
                        {r.state === "done" ? "✅" : r.state === "now" ? (job.status === "failed" ? "⚠️" : "⏳") : "⬜"} {r.label}
                        {r.detail && <span className="text-muted"> ({r.detail})</span>}
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  {testDone ? (
                    <p style={{ marginTop: 0 }}>
                      ✅ 知識ポイント {detail.course.outline.length}個・問題 {questionCount}問ができています。
                    </p>
                  ) : detail.course.outline.length > 0 && remainingPoints > 0 ? (
                    <div className="alert alert-info" style={{ marginBottom: 12 }}>
                      問題は {pointsWithQuestions} / {detail.course.outline.length} ポイントまでできています。残りもAIに任せられます(画面を閉じても進みます)。
                    </div>
                  ) : !notes.trim() ? (
                    <div className="field">
                      <label>動画の文字起こしがまだです。アップロードしたものと同じ動画ファイルを選んでください</label>
                      <input
                        type="file"
                        accept="video/*"
                        disabled={disabled}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f && courseId) run("stage", () => stageAudio(courseId, f).then(() => loadPipeline(courseId).then(() => undefined)));
                          e.target.value = "";
                        }}
                      />
                      {stageProgress && (
                        <p className="text-muted" style={{ fontSize: 13 }}>
                          {stageProgress.total === 0
                            ? `動画から音声を取り出しています… ${Math.round((stageProgress.read ?? 0) * 100)}%`
                            : `音声を送信中 ${stageProgress.done} / ${stageProgress.total} 分(終わるまで画面を開いたままに)`}
                        </p>
                      )}
                      <label style={{ marginTop: 10 }}>または、文字起こしのファイル(Word の .docx・テキスト・Zoom の .vtt)で続ける</label>
                      <input
                        type="file"
                        accept={TRANSCRIPT_ACCEPT}
                        disabled={disabled}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) continueWithTranscript(f);
                          e.target.value = "";
                        }}
                      />
                    </div>
                  ) : null}
                  {notes.trim() && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      {detail.course.outline.length > 0 && remainingPoints > 0 && (
                        <button className="btn btn-primary" onClick={() => startPipeline("resume")} disabled={disabled}>
                          残り{remainingPoints}ポイントの問題をAIに任せる
                        </button>
                      )}
                      {detail.course.outline.length === 0 && (
                        <button className="btn btn-primary" onClick={() => startPipeline("fresh")} disabled={disabled}>
                          AIにテストを作ってもらう
                        </button>
                      )}
                      {detail.course.outline.length > 0 && (
                        <button className="btn btn-outline btn-sm" onClick={() => startPipeline("fresh")} disabled={disabled}>
                          知識ポイントから作り直す
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* 待っている間に入れておくこと */}
          <div className="section" id="extras">
            <StepTitle n="" title="待っている間に入れておくこと(どれも任意)" />
            <div className="card">
              <p className="text-muted" style={{ fontSize: 13, marginTop: 0 }}>
                送信中・AIの作業中でも入力できます。早めに入れるほど、AIの仕上がりに反映されます。
              </p>
              {extraMessage && (
                <div className={`alert ${extraMessage.type === "error" ? "alert-error" : "alert-success"}`}>{extraMessage.text}</div>
              )}
              {!settingsLoaded ? (
                <p className="text-muted">読み込み中...</p>
              ) : (
                <>
                  <p style={{ fontWeight: 700, marginBottom: 4 }}>AIへの指示</p>
                  <div className="field">
                    <label>この研修で一番伝えたいこと(タイトル・説明文・問題の軸になります)</label>
                    <textarea
                      rows={3}
                      placeholder="例: 金利が上がっても、数字とライフプランで示せばお客様は判断できる"
                      value={settings.keyMessage}
                      onChange={(e) => editSetting("keyMessage", e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>用語集(社内用語・商品名・人名など。文字起こしの聞き間違いが減ります。文字起こしが始まる前に入れてください)</label>
                    <textarea
                      rows={2}
                      placeholder="例: アルファFP、マネソル、団信、フラット35、変動金利"
                      value={settings.glossary}
                      onChange={(e) => editSetting("glossary", e.target.value)}
                    />
                  </div>
                  {!testDone && !published && (
                    <div className="field">
                      <label>
                        知識ポイントの数:
                        <select
                          value={pointCount}
                          onChange={(e) => {
                            setPointCount(Number(e.target.value));
                            setSettingsDirty(true);
                          }}
                          style={{ marginLeft: 8, width: "auto" }}
                        >
                          {[5, 8, 10, 12, 15, 20].map((n) => (
                            <option key={n} value={n}>
                              {n}個前後
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                  <div className="field">
                    <label>ロープレの判定観点(この研修のあとのロープレで、指導者が見るところ)</label>
                    <textarea
                      rows={3}
                      placeholder={"例:\n・金利上昇の影響を数字で示せたか\n・お客様の不安を先に聞けたか"}
                      value={settings.roleplayPoints}
                      onChange={(e) => editSetting("roleplayPoints", e.target.value)}
                    />
                  </div>

                  <p style={{ fontWeight: 700, marginBottom: 4, marginTop: 16 }}>受講者</p>
                  <div className="field">
                    <label>受講の期限</label>
                    <input
                      type="date"
                      value={settings.dueDate}
                      onChange={(e) => editSetting("dueDate", e.target.value)}
                      style={{ width: "auto" }}
                    />
                  </div>
                  <div className="field">
                    <label>招待する人(配布を始めたときに招待します。{inviteeIds.length}人選択中)</label>
                    <input
                      type="text"
                      placeholder="名前で絞り込む"
                      value={employeeFilter}
                      onChange={(e) => setEmployeeFilter(e.target.value)}
                      style={{ marginBottom: 8 }}
                    />
                    <div style={{ maxHeight: 200, overflowY: "auto", border: "1px solid #e5e7eb", borderRadius: 6, padding: 8 }}>
                      {employees === null ? (
                        <span className="text-muted">読み込み中...</span>
                      ) : filteredEmployees.length === 0 ? (
                        <span className="text-muted">該当する社員がいません</span>
                      ) : (
                        filteredEmployees.map((e) => (
                          <label key={e.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0", fontWeight: 400 }}>
                            <input
                              type="checkbox"
                              checked={inviteeIds.includes(e.id)}
                              onChange={() => toggleInvitee(e.id)}
                              style={{ width: "auto" }}
                            />
                            {e.name}
                          </label>
                        ))
                      )}
                    </div>
                  </div>
                  <button className="btn btn-primary" onClick={saveSettings} disabled={extraBusy !== null || !settingsDirty}>
                    {extraBusy === "settings" ? "保存中..." : settingsDirty ? "ここまでの入力を保存" : "保存済み"}
                  </button>

                  <p style={{ fontWeight: 700, marginBottom: 4, marginTop: 20 }}>カリキュラム</p>
                  {inCurricula.length > 0 && (
                    <p style={{ marginTop: 0 }}>
                      ✅ 入っているカリキュラム:{" "}
                      {inCurricula.map((c) => `「${c.name}」`).join("、")}
                    </p>
                  )}
                  {!curriculumManager ? (
                    <p className="text-muted" style={{ fontSize: 13, marginTop: 0 }}>
                      カリキュラムへの追加は、カリキュラムを作れる人(管理者と、管理者が登録した部長・課長など)が「② カリキュラムを組む」の画面で行います。テストができたら、その人に知らせてください。
                    </p>
                  ) : (
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <select value={curriculumId} onChange={(e) => setCurriculumId(e.target.value)} style={{ width: "auto" }}>
                      <option value="">カリキュラムを選ぶ</option>
                      {curricula.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}({c.entryCount}件)
                        </option>
                      ))}
                      <option value="new">+ 新しいカリキュラムを作る</option>
                    </select>
                    {curriculumId === "new" && (
                      <input
                        type="text"
                        placeholder="例: 不動産営業 新人研修"
                        value={newCurriculumName}
                        onChange={(e) => setNewCurriculumName(e.target.value)}
                        style={{ flex: "1 1 220px" }}
                      />
                    )}
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="何日目"
                      placeholder="何日目(例: 3)"
                      value={dayLabel}
                      onChange={(e) => setDayLabel(e.target.value)}
                      style={{ width: 150 }}
                    />
                    <button className="btn btn-outline btn-sm" onClick={addToCurriculum} disabled={extraBusy !== null || !curriculumId}>
                      {extraBusy === "curriculum" ? "追加中..." : "カリキュラムに入れる"}
                    </button>
                  </div>
                  )}
                  {curriculumManager && (
                    <p className="text-muted" style={{ fontSize: 12, marginTop: 6 }}>
                      受講者に表示されるのは配布を始めてから。日や「次に進む条件」は <a href="/training/portal/program">カリキュラム</a> の画面で変えられます。
                    </p>
                  )}

                  <p style={{ fontWeight: 700, marginBottom: 4, marginTop: 20 }}>補足資料(数字や用語が正確になります)</p>
                  <div className="field">
                    <label>スライドなどのPDF(10MBまで。読み込みに2〜3分)</label>
                    <input
                      type="file"
                      accept="application/pdf"
                      disabled={extraBusy !== null}
                      onChange={(e) => {
                        const pdf = e.target.files?.[0];
                        if (pdf) uploadPdf(pdf);
                        e.target.value = "";
                      }}
                    />
                    {extraBusy === "pdf" && <p className="text-muted" style={{ fontSize: 13 }}>PDFを読んでいます…(2〜3分)</p>}
                  </div>
                  <div className="field">
                    <label>読み上げ原稿・補足(貼り付け)</label>
                    <textarea rows={3} value={script} onChange={(e) => setScript(e.target.value)} />
                    <button
                      className="btn btn-outline btn-sm"
                      style={{ marginTop: 8 }}
                      onClick={saveScript}
                      disabled={extraBusy !== null || !script.trim()}
                    >
                      {extraBusy === "script" ? "保存中..." : "原稿を読み込む"}
                    </button>
                  </div>
                  <p className="text-muted" style={{ fontSize: 12, marginBottom: 0 }}>
                    {notes.trim()
                      ? `AIに渡す内容: 約${notes.length.toLocaleString()}文字${hasTranscript ? "(動画の文字起こしを含む)" : ""}`
                      : "AIに渡す内容: まだありません(文字起こしが終わると入ります)"}
                  </p>
                </>
              )}
            </div>
          </div>

          {/* 3. タイトル・説明 */}
          <div className="section" id="step-3">
            <StepTitle n={3} title="タイトルと説明文を確認する" done={!!detail.course.description} />
            <div className="card">
              {!detail.course.description && (
                <p className="text-muted" style={{ fontSize: 13, marginTop: 0 }}>AIの自動作業で作られます。できたら確認してください。</p>
              )}
              <div className="field">
                <label>タイトル</label>
                <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} disabled={disabled || published} />
              </div>
              <div className="field">
                <label>説明文(Vimeo と受講ページに表示されます)</label>
                <textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} disabled={disabled || published} />
              </div>
              <div className="field">
                <label>受講対象者</label>
                <input type="text" value={targetAudience} onChange={(e) => setTargetAudience(e.target.value)} disabled={disabled || published} />
              </div>
              {!published && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button className="btn btn-primary btn-sm" onClick={saveText} disabled={disabled || !title.trim()}>
                    {busy === "text" ? "保存中..." : "手直しを保存して Vimeo に反映"}
                  </button>
                  <button className="btn btn-outline btn-sm" onClick={generatePackage} disabled={disabled || !notes.trim() || jobActive}>
                    {busy === "package" ? "AIが作成中...(30秒ほど)" : "AIで作り直す"}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 4. サムネイル */}
          <div className="section" id="step-4">
            <StepTitle n={4} title="サムネイルを設定する" done={thumbSaved || !!video?.customThumbnail} />
            <div className="card">
              <p className="text-muted" style={{ fontSize: 13, marginTop: 0 }}>
                文言はAIが入れておきます。直すとその場で画像が変わります。よければ下のボタンを押すだけです。
              </p>
              <canvas
                ref={canvasRef}
                style={{ width: "100%", maxWidth: 640, aspectRatio: "16 / 9", borderRadius: 8, display: "block", marginBottom: 12 }}
              />
              <div className="field">
                <label>見出し(16字以内がおすすめ)</label>
                <input
                  type="text"
                  value={thumb.headline}
                  onChange={(e) => {
                    setThumb({ ...thumb, headline: e.target.value });
                    setThumbSaved(false);
                  }}
                  disabled={disabled}
                />
              </div>
              <div className="field">
                <label>補足</label>
                <input
                  type="text"
                  value={thumb.subline}
                  onChange={(e) => {
                    setThumb({ ...thumb, subline: e.target.value });
                    setThumbSaved(false);
                  }}
                  disabled={disabled}
                />
              </div>
              <div className="field">
                <label>キーワード(3つまで)</label>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {thumb.keywords.map((k, i) => (
                    <input
                      key={i}
                      type="text"
                      value={k}
                      style={{ flex: "1 1 120px" }}
                      onChange={(e) => {
                        const keywords = [...thumb.keywords];
                        keywords[i] = e.target.value;
                        setThumb({ ...thumb, keywords });
                        setThumbSaved(false);
                      }}
                      disabled={disabled}
                    />
                  ))}
                </div>
              </div>
              <button className="btn btn-primary btn-sm" onClick={saveThumbnail} disabled={disabled || !thumb.headline.trim()}>
                {busy === "thumb" ? "設定中..." : thumbSaved ? "設定済み(もう一度設定する)" : "このサムネイルを Vimeo に設定"}
              </button>
            </div>
          </div>

          {/* 5. 確認・配布 */}
          <div className="section" id="step-5">
            <StepTitle n={5} title="問題を確認して配布する" done={published} />
            <div className="card">
              {published ? (
                <p style={{ margin: 0 }}>✅ 配布中です。受講者は動画を最後まで見てからテストを受けます。</p>
              ) : !testDone ? (
                <p className="text-muted" style={{ margin: 0 }}>AIの自動作業でテストができると、ここで配布できます。</p>
              ) : (
                <>
                  <ol style={{ paddingLeft: 20, marginTop: 0 }}>
                    <li style={{ marginBottom: 8 }}>
                      問題を見て、気になるところがあれば直す(任意)
                      <br />
                      <a
                        className="btn btn-outline btn-sm"
                        style={{ marginTop: 6 }}
                        href={`/training/portal/course/${courseId}?step=questions`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        問題を見る・直す(別のタブで開きます)
                      </a>
                    </li>
                    <li>
                      よければ配布を始める(配布後は編集できません)
                      {inviteeIds.length > 0 && <>。選んでおいた{inviteeIds.length}人を、このとき招待します</>}
                    </li>
                  </ol>
                  <button className="btn btn-primary" onClick={publish} disabled={disabled}>
                    {busy === "publish" ? "配布しています..." : "配布を始める"}
                  </button>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </main>
  );
}

export default function VideoNewPage() {
  return (
    <Suspense fallback={<main className="page page-narrow"><p className="text-muted">読み込み中...</p></main>}>
      <VideoNewPageInner />
    </Suspense>
  );
}
