/**
 * スライド(PDF)と読み上げ音声から、ブラウザの中で研修動画を組み立てる(PC の Chrome 向け)。
 *
 * - PDF は pdf.js(public/vendor に同梱)でページごとに画像と文字を取り出す
 * - 読み上げ音声(MP3)は 48kHz に変換してつなげ、スライドごとに少し間をあける
 * - WebCodecs で H.264 + AAC の MP4 にする。使えないブラウザでは VP9/VP8 + Opus の WebM にする
 *   (始める前に1コマだけ試しに書き出し、失敗する形はとばす。絵は PC のメモリ上の I420 で渡す)
 * - スライドは動かない絵なので、1秒に4コマで十分(ファイルも小さくなる)
 * メモリを食わないよう、スライド1枚ずつ「音声を作る → 絵と音を足す」を繰り返す。
 */

import { ArrayBufferTarget as Mp4Target, Muxer as Mp4Muxer } from "mp4-muxer";
import { ArrayBufferTarget as WebmTarget, Muxer as WebmMuxer } from "webm-muxer";

// アプリに同梱した pdf.js(社内のネットワークで外部のサイトが止められていても動くように)
const PDFJS = "/vendor/pdfjs-3.11.174/pdf.min.js";
const PDFJS_WORKER = "/vendor/pdfjs-3.11.174/pdf.worker.min.js";

interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> };
  getTextContent(): Promise<{ items: { str?: string; hasEOL?: boolean }[] }>;
}
export interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
}
interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(src: string | { data: ArrayBuffer }): { promise: Promise<PdfDoc> };
}

declare global {
  interface Window {
    pdfjsLib?: PdfJs;
  }
}

async function loadPdfJs(): Promise<PdfJs> {
  if (window.pdfjsLib) return window.pdfjsLib;
  await new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = PDFJS;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("PDFを読む部品を読み込めませんでした。通信を確かめてください。"));
    document.head.appendChild(s);
  });
  const lib = window.pdfjsLib!;
  lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  return lib;
}

export async function openPdf(src: string | ArrayBuffer): Promise<PdfDoc> {
  const lib = await loadPdfJs();
  try {
    return await lib.getDocument(typeof src === "string" ? src : { data: src }).promise;
  } catch {
    throw new Error("PDFを開けませんでした。PowerPoint の「ファイル → エクスポート → PDF」で保存したものを選んでください。");
  }
}

/** ページを、幅 width px の絵にする */
export async function renderPage(doc: PdfDoc, pageNo: number, width: number): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageNo);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

export async function pageText(doc: PdfDoc, pageNo: number): Promise<string> {
  const page = await doc.getPage(pageNo);
  const content = await page.getTextContent();
  return content.items
    .map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : ""))
    .join("")
    .replace(/[ \t]+/g, " ")
    .trim();
}

export function canvasToJpegBase64(canvas: HTMLCanvasElement, quality = 0.7): string {
  return canvas.toDataURL("image/jpeg", quality).split(",")[1];
}

// ---------------------------------------------------------------- 音声

const SAMPLE_RATE = 48000;

/** MP3(base64)の並びを 48kHz・モノラルの1本の音にする。文と文の間に gapSec 秒の間を入れる */
export async function decodeSpeech(mp3s: string[], gapSec = 0.25): Promise<Float32Array> {
  const parts: Float32Array[] = [];
  for (const b64 of mp3s) {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const ctx = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
    const buf = await ctx.decodeAudioData(bytes.buffer);
    const mono = new Float32Array(buf.length);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) mono[i] += d[i] / buf.numberOfChannels;
    }
    parts.push(mono, new Float32Array(Math.round(gapSec * SAMPLE_RATE)));
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Float32Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** 試聴: MP3 を順番に鳴らす。止めるときは返した関数を呼ぶ */
export function playSpeech(mp3s: string[], onEnd?: () => void): () => void {
  let stopped = false;
  let current: HTMLAudioElement | null = null;
  const playAt = (i: number) => {
    if (stopped || i >= mp3s.length) {
      onEnd?.();
      return;
    }
    current = new Audio(`data:audio/mpeg;base64,${mp3s[i]}`);
    current.onended = () => playAt(i + 1);
    current.play().catch(() => onEnd?.());
  };
  playAt(0);
  return () => {
    stopped = true;
    current?.pause();
  };
}

// ---------------------------------------------------------------- 組み立て

export function canRenderVideo(): boolean {
  return typeof window !== "undefined" && "VideoEncoder" in window && "AudioEncoder" in window;
}

const WIDTH = 1920;
const HEIGHT = 1080;
const FPS = 4;
/** スライドの最後に入れる間(秒) */
const TAIL_SEC = 0.8;
/** 原稿が空のスライドを見せる長さ(秒) */
const SILENT_SEC = 3;

type Format = {
  kind: "mp4" | "webm";
  video: string;
  audio: "aac" | "opus";
  /** 「no-preference」はPCに任せる(グラフィックの部品を使うことが多い)。「prefer-software」はブラウザ自身で書き出す */
  hw: HardwareAcceleration;
};

const videoConfig = (f: Format): VideoEncoderConfig => ({
  codec: f.video,
  width: WIDTH,
  height: HEIGHT,
  bitrate: 1_500_000,
  framerate: FPS,
  hardwareAcceleration: f.hw,
  ...(f.kind === "mp4" ? { avc: { format: "avc" as const } } : {}),
});
const audioConfig = (f: Format): AudioEncoderConfig => ({
  codec: f.audio === "aac" ? "mp4a.40.2" : "opus",
  sampleRate: SAMPLE_RATE,
  numberOfChannels: 1,
  bitrate: 96000,
});

/**
 * 絵を I420(動画の書き出しがそのまま受け取れる形)のデータにする。
 * canvas をそのまま VideoFrame にすると、Windows の Chrome ではグラフィックの部品(GPU)上の絵になり、
 * 書き出しの部品が受け取れずに「Encoding error. (Unexpected frame format.)」で止まることがある。
 * PC のメモリ上の I420 にしておけば、どの書き出し方でも受け取れる。スライドは動かないので1枚に1回で済む。
 */
export function rgbaToI420(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8Array {
  const cw = width >> 1;
  const ch = height >> 1;
  const out = new Uint8Array(width * height + cw * ch * 2);
  const uOff = width * height;
  const vOff = uOff + cw * ch;
  // BT.709・限定範囲(HD 動画の標準)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      out[y * width + x] = Math.round(16 + 0.1826 * rgba[i] + 0.6142 * rgba[i + 1] + 0.062 * rgba[i + 2]);
    }
  }
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const i = ((y * 2 + dy) * width + x * 2 + dx) * 4;
        r += rgba[i];
        g += rgba[i + 1];
        b += rgba[i + 2];
      }
      r /= 4;
      g /= 4;
      b /= 4;
      out[uOff + y * cw + x] = Math.round(128 - 0.1006 * r - 0.3386 * g + 0.4392 * b);
      out[vOff + y * cw + x] = Math.round(128 + 0.4392 * r - 0.3989 * g - 0.0403 * b);
    }
  }
  return out;
}

const I420_COLOR: VideoColorSpaceInit = { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false };

function i420Frame(data: Uint8Array, timestamp: number): VideoFrame {
  return new VideoFrame(data, {
    format: "I420",
    codedWidth: WIDTH,
    codedHeight: HEIGHT,
    timestamp,
    duration: Math.round(1e6 / FPS),
    colorSpace: I420_COLOR,
  });
}

/** 白い絵1コマと短い無音で、本当に書き出せるかを試す(PC によっては「使える」と答えても失敗するため) */
async function tryFormat(f: Format): Promise<boolean> {
  let failed = false;
  let videoOut = 0;
  let audioOut = 0;
  let ve: VideoEncoder | null = null;
  let ae: AudioEncoder | null = null;
  try {
    ve = new VideoEncoder({ output: () => videoOut++, error: () => (failed = true) });
    ve.configure(videoConfig(f));
    const white = new Uint8Array(WIDTH * HEIGHT * 1.5);
    white.fill(235, 0, WIDTH * HEIGHT);
    white.fill(128, WIDTH * HEIGHT);
    const vf = i420Frame(white, 0);
    ve.encode(vf, { keyFrame: true });
    vf.close();
    ae = new AudioEncoder({ output: () => audioOut++, error: () => (failed = true) });
    ae.configure(audioConfig(f));
    for (let k = 0; k < 3; k++) {
      const ad = new AudioData({
        format: "f32-planar",
        sampleRate: SAMPLE_RATE,
        numberOfFrames: 4800,
        numberOfChannels: 1,
        timestamp: k * 100_000,
        data: new Float32Array(4800),
      });
      ae.encode(ad);
      ad.close();
    }
    await ve.flush();
    await ae.flush();
    return !failed && videoOut > 0 && audioOut > 0;
  } catch {
    return false;
  } finally {
    for (const e of [ve, ae]) {
      try {
        if (e && e.state !== "closed") e.close();
      } catch {
        /* 閉じられなくても続ける */
      }
    }
  }
}

async function pickFormat(): Promise<Format> {
  const candidates: Format[] = [
    { kind: "mp4", video: "avc1.640028", audio: "aac", hw: "no-preference" },
    { kind: "mp4", video: "avc1.640028", audio: "aac", hw: "prefer-software" },
    { kind: "webm", video: "vp09.00.40.08", audio: "opus", hw: "no-preference" },
    { kind: "webm", video: "vp09.00.40.08", audio: "opus", hw: "prefer-software" },
    { kind: "webm", video: "vp8", audio: "opus", hw: "prefer-software" },
  ];
  for (const f of candidates) {
    const supported =
      (await VideoEncoder.isConfigSupported(videoConfig(f)).then((r) => !!r.supported).catch(() => false)) &&
      (await AudioEncoder.isConfigSupported(audioConfig(f)).then((r) => !!r.supported).catch(() => false));
    if (supported && (await tryFormat(f))) return f;
  }
  throw new Error("このブラウザでは動画を組み立てられません。PC の Google Chrome で開いてください。");
}

export interface RenderSlide {
  pageNo: number;
  narration: string;
}

/** スライドの絵を作る(PDF のページ、または文字から描いたスライド) */
export type SlideSource = (slide: RenderSlide, width: number) => Promise<HTMLCanvasElement>;

/** PDF のページをスライドの絵にする */
export function pdfSlides(doc: PdfDoc): SlideSource {
  return (slide, width) => renderPage(doc, slide.pageNo, width);
}

// ---------------------------------------------------------------- 文字から描くスライド

/** 長い文字を、幅に収まるよう折り返す(日本語は1文字ずつ) */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const ch of text) {
    if (ctx.measureText(line + ch).width > maxWidth && line) {
      lines.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * 「1行目が見出し、2行目から『・』の箇条書き」の文字から、16:9 のスライドを描く。
 * 1枚目(表紙)は紺の地に大きな見出し、2枚目からは紺の帯の見出しと白地の箇条書き。
 */
export function drawTextSlide(text: string, width: number, opts: { cover?: boolean; pageNo?: number; total?: number } = {}): HTMLCanvasElement {
  const W = width;
  const H = Math.round((width * 9) / 16);
  const u = W / 1920;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const font = (size: number, weight = 700) => `${weight} ${Math.round(size * u)}px "Hiragino Sans", "Yu Gothic UI", "Noto Sans JP", "Meiryo", sans-serif`;
  const [titleRaw = "", ...rest] = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const bullets = rest.map((b) => b.replace(/^[・\-•●]\s*/, ""));
  const navy = "#0f2942";
  const gold = "#b8923f";

  if (opts.cover) {
    ctx.fillStyle = navy;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = gold;
    ctx.fillRect(160 * u, 492 * u, 220 * u, 8 * u);
    ctx.fillStyle = "#ffffff";
    ctx.font = font(96);
    const titleLines = wrapLines(ctx, titleRaw, 1600 * u).slice(0, 3);
    titleLines.forEach((l, i) => ctx.fillText(l, 160 * u, (440 - (titleLines.length - 1 - i) * 120) * u));
    ctx.font = font(44, 500);
    ctx.fillStyle = "#d4b467";
    bullets.slice(0, 3).forEach((b, i) => ctx.fillText(b, 160 * u, (600 + i * 70) * u));
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = navy;
    ctx.fillRect(0, 0, W, 200 * u);
    ctx.fillStyle = gold;
    ctx.fillRect(0, 200 * u, W, 8 * u);
    ctx.fillStyle = "#ffffff";
    ctx.font = font(72);
    const t = wrapLines(ctx, titleRaw, 1700 * u)[0] ?? "";
    ctx.fillText(t, 110 * u, 128 * u);
    let y = 340 * u;
    for (const b of bullets.slice(0, 5)) {
      ctx.font = font(54, 500);
      const lines = wrapLines(ctx, b, 1540 * u).slice(0, 2);
      ctx.fillStyle = gold;
      ctx.beginPath();
      ctx.arc(140 * u, y - 18 * u, 12 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1a2433";
      lines.forEach((l, i) => ctx.fillText(l, 190 * u, y + i * 72 * u));
      y += (lines.length * 72 + 56) * u;
    }
  }
  ctx.font = font(26, 500);
  ctx.fillStyle = opts.cover ? "#c9d3e0" : "#64748b";
  ctx.fillText("Alpha Financial Planners", 110 * u, H - 50 * u);
  if (opts.pageNo && opts.total && !opts.cover) {
    const label = `${opts.pageNo} / ${opts.total}`;
    ctx.fillText(label, W - 110 * u - ctx.measureText(label).width, H - 50 * u);
  }
  return canvas;
}

/** 文字から描くスライド(1枚目は表紙) */
export function textSlides(slides: { page: number; text: string }[]): SlideSource {
  return async (slide, width) => {
    const s = slides.find((x) => x.page === slide.pageNo);
    return drawTextSlide(s?.text ?? "", width, { cover: slide.pageNo === 1, pageNo: slide.pageNo, total: slides.length });
  };
}

export interface RenderProgress {
  slide: number;
  total: number;
  stage: "speech" | "encode" | "finish";
}

/**
 * スライドと原稿から動画を作る。synthesize には「原稿 → MP3(base64)の並び」を渡す(サーバーの読み上げ)。
 */
export async function renderSlideVideo(params: {
  source: SlideSource;
  slides: RenderSlide[];
  synthesize: (text: string) => Promise<string[]>;
  onProgress: (p: RenderProgress) => void;
}): Promise<{ blob: Blob; ext: "mp4" | "webm"; durationSec: number }> {
  const format = await pickFormat();
  const muxer =
    format.kind === "mp4"
      ? new Mp4Muxer({
          target: new Mp4Target(),
          video: { codec: "avc", width: WIDTH, height: HEIGHT, frameRate: FPS },
          audio: { codec: "aac", sampleRate: SAMPLE_RATE, numberOfChannels: 1 },
          fastStart: "in-memory",
        })
      : new WebmMuxer({
          target: new WebmTarget(),
          video: { codec: format.video === "vp8" ? "V_VP8" : "V_VP9", width: WIDTH, height: HEIGHT, frameRate: FPS },
          audio: { codec: "A_OPUS", sampleRate: SAMPLE_RATE, numberOfChannels: 1 },
        });

  let failure: unknown = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (failure = e),
  });
  videoEncoder.configure(videoConfig(format));
  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (e) => (failure = e),
  });
  audioEncoder.configure(audioConfig(format));

  const frame = document.createElement("canvas");
  frame.width = WIDTH;
  frame.height = HEIGHT;
  // 絵のデータを読み出すので、PC のメモリ上に置く
  const ctx = frame.getContext("2d", { willReadFrequently: true })!;

  const fail = (e: unknown) =>
    new Error(
      `動画の書き出しの途中で止まりました(${(e as Error)?.message || String(e)})。` +
        "ページを読み込み直して、もう一度「動画を作る」を押してください。続くときは、この表示の写真を送ってください。",
    );
  const waitQueues = async () => {
    while (videoEncoder.encodeQueueSize > 6 || audioEncoder.encodeQueueSize > 20) {
      if (failure) break;
      await new Promise((r) => setTimeout(r, 5));
    }
    if (failure) throw fail(failure);
  };

  let samplesDone = 0; // 音の通し番号(48kHz)
  let framesDone = 0; // 絵の通し番号
  for (let i = 0; i < params.slides.length; i++) {
    const s = params.slides[i];
    params.onProgress({ slide: i + 1, total: params.slides.length, stage: "speech" });
    const speech = s.narration.trim() ? await decodeSpeech(await params.synthesize(s.narration)) : new Float32Array(0);
    const tail = Math.round((speech.length ? TAIL_SEC : SILENT_SEC) * SAMPLE_RATE);
    const audio = new Float32Array(speech.length + tail);
    audio.set(speech);

    // 絵: ページを 1920×1080 に収めて白い余白を付ける
    params.onProgress({ slide: i + 1, total: params.slides.length, stage: "encode" });
    const page = await params.source(s, WIDTH);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    const scale = Math.min(WIDTH / page.width, HEIGHT / page.height);
    const w = page.width * scale;
    const h = page.height * scale;
    ctx.drawImage(page, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h);
    const yuv = rgbaToI420(ctx.getImageData(0, 0, WIDTH, HEIGHT).data, WIDTH, HEIGHT);

    const endSample = samplesDone + audio.length;
    const endFrame = Math.round((endSample / SAMPLE_RATE) * FPS);
    for (; framesDone < endFrame; framesDone++) {
      const vf = i420Frame(yuv, Math.round((framesDone * 1e6) / FPS));
      // スライドの切り替わりと、2秒ごとにキーフレーム(先送りしたときにすぐ映るように)
      videoEncoder.encode(vf, { keyFrame: framesDone % (FPS * 2) === 0 || framesDone === Math.round((samplesDone / SAMPLE_RATE) * FPS) });
      vf.close();
      await waitQueues();
    }

    const STEP = 4800; // 0.1秒ずつ
    for (let o = 0; o < audio.length; o += STEP) {
      const part = audio.subarray(o, Math.min(o + STEP, audio.length));
      const ad = new AudioData({
        format: "f32-planar",
        sampleRate: SAMPLE_RATE,
        numberOfFrames: part.length,
        numberOfChannels: 1,
        timestamp: Math.round(((samplesDone + o) * 1e6) / SAMPLE_RATE),
        data: part.slice(),
      });
      audioEncoder.encode(ad);
      ad.close();
      await waitQueues();
    }
    samplesDone = endSample;
  }

  params.onProgress({ slide: params.slides.length, total: params.slides.length, stage: "finish" });
  try {
    await videoEncoder.flush();
    await audioEncoder.flush();
  } catch (e) {
    throw fail(failure ?? e);
  }
  if (failure) throw fail(failure);
  muxer.finalize();
  const buffer = (muxer.target as Mp4Target | WebmTarget).buffer;
  return {
    blob: new Blob([buffer], { type: format.kind === "mp4" ? "video/mp4" : "video/webm" }),
    ext: format.kind,
    durationSec: samplesDone / SAMPLE_RATE,
  };
}

/** 原稿の読み上げ時間の目安(秒)。日本語の読み上げは1秒に約7文字 */
export function estimateSeconds(text: string, rate = 1): number {
  return text.trim() ? text.trim().length / (7 * rate) + TAIL_SEC : SILENT_SEC;
}
