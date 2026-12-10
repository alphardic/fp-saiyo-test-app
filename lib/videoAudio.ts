/**
 * ブラウザで動画ファイルから音声を取り出し、文字起こし用に 16kHz・モノラル・16bit の WAV に分ける。
 * (Whisper は 16kHz の音声で学習されているので、この形が最も小さく、精度も落ちない)
 */

export const SAMPLE_RATE = 16000;

export interface AudioTrack {
  /** モノラルの音声(-1〜1) */
  samples: Float32Array;
  durationSec: number;
}

/**
 * 動画ファイルから音声を取り出す(16kHz・モノラル)。
 * - mp4 / mov / m4a は、ファイルを 8MB ずつ読みながら音声だけを取り出して少しずつ読み解く(WebCodecs)。
 *   大きな動画(数百MB〜数GB)でも、ブラウザのメモリを食いつぶさない
 * - それ以外の形式、または上の方法が使えないブラウザでは、ファイルを丸ごと読む方法(Web Audio)に戻す
 * onProgress には 0〜1 の読み終えた割合を渡す
 */
export async function decodeAudio(file: File, onProgress?: (ratio: number) => void): Promise<AudioTrack> {
  const isMp4 = /\.(mp4|m4v|mov|m4a)$/i.test(file.name) || /mp4|quicktime|m4a/.test(file.type);
  let streamingError: unknown = null;
  if (isMp4 && typeof window !== "undefined" && "AudioDecoder" in window) {
    try {
      return await decodeMp4Streaming(file, onProgress);
    } catch (e) {
      if (e instanceof NoAudioError) throw e;
      streamingError = e;
      console.warn("音声の取り出し(分けて読む方法)に失敗したので、丸ごと読む方法を試します:", e);
    }
  }
  // 丸ごと読む方法は、大きすぎるファイルではブラウザが失敗するので試さない
  if (file.size > WHOLE_FILE_LIMIT) {
    throw new Error(
      "動画から音声を取り出せませんでした(動画が大きく、この形式では読めませんでした)。" +
        "文字起こしのファイル(Word・テキスト・Zoom の .vtt)があれば、それを使って続けられます。" +
        (streamingError instanceof Error ? `(${streamingError.message})` : "")
    );
  }
  return decodeWithWebAudio(file);
}

/** 丸ごと読む方法で試すファイルの大きさの上限 */
const WHOLE_FILE_LIMIT = 250 * 1024 * 1024;

export class NoAudioError extends Error {}

async function decodeWithWebAudio(file: File): Promise<AudioTrack> {
  const buffer = await file.arrayBuffer();
  // OfflineAudioContext は音を鳴らさずに、指定したサンプルレートへ変換しながら読み込める
  const ctx = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(buffer);
  } catch {
    throw new Error(
      "動画から音声を取り出せませんでした。音声の入っていない動画か、ブラウザが読めない形式の可能性があります。文字起こしのファイルがあれば、それを使って続けられます。"
    );
  }
  const length = decoded.length;
  const samples = new Float32Array(length);
  for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
    const data = decoded.getChannelData(ch);
    for (let i = 0; i < length; i++) samples[i] += data[i] / decoded.numberOfChannels;
  }
  return { samples, durationSec: length / SAMPLE_RATE };
}

/** 一度に読むファイルの大きさ */
const READ_BYTES = 8 * 1024 * 1024;

/**
 * mp4 を分けて読み、音声トラックだけを WebCodecs の AudioDecoder で読み解いて 16kHz・モノラルにする。
 */
async function decodeMp4Streaming(file: File, onProgress?: (ratio: number) => void): Promise<AudioTrack> {
  const { createFile, MP4BoxBuffer } = await import("mp4box");
  const mp4 = createFile();
  let failure: unknown = null;
  let trackId = -1;
  let ready = false;
  let decoder: AudioDecoder | null = null;
  const pending: { data: Uint8Array; timestamp: number; duration: number; number: number }[] = [];

  // 16kHz に間引きながら、モノラルにしてためる(線形補間。ブロックをまたいでもつながるよう状態を持つ)
  const out: Float32Array[] = [];
  let outLength = 0;
  let ratio = 1;
  let pos = 0; // 次に取り出す位置(いまのブロックの先頭からの、入力のサンプル数。前のブロックの最後の値を -1 番とみなす)
  let last = 0;
  const pushBlock = (x: Float32Array) => {
    const n = x.length;
    if (n === 0) return;
    const buf = new Float32Array(Math.ceil((n + 1) / ratio) + 2);
    let k = 0;
    let t = pos;
    while (t < n - 1) {
      const i = Math.floor(t);
      const f = t - i;
      const a = i < 0 ? last : x[i];
      const b = x[i + 1];
      buf[k++] = a * (1 - f) + b * f;
      t += ratio;
    }
    pos = t - n;
    last = x[n - 1];
    out.push(buf.subarray(0, k));
    outLength += k;
  };

  mp4.onError = (e: unknown) => {
    failure = e;
  };
  mp4.onReady = (info) => {
    const track = info.audioTracks?.[0];
    if (!track) {
      failure = new NoAudioError("この動画には音声が入っていません。");
      return;
    }
    trackId = track.id;
    const sampleRate = track.audio?.sample_rate ?? 48000;
    const channels = track.audio?.channel_count ?? 2;
    ratio = sampleRate / SAMPLE_RATE;
    // AAC は、読み解くのに必要な設定(DecoderSpecificInfo)を esds から渡す
    let description: Uint8Array | undefined;
    try {
      const trak = mp4.getTrackById(track.id) as unknown as {
        mdia: { minf: { stbl: { stsd: { entries: { esds?: { esd?: { descs?: { descs?: { data?: Uint8Array }[] }[] } } }[] } } } };
      };
      description = trak.mdia.minf.stbl.stsd.entries[0]?.esds?.esd?.descs?.[0]?.descs?.[0]?.data;
    } catch {
      description = undefined;
    }
    decoder = new AudioDecoder({
      output: (data) => {
        try {
          const n = data.numberOfFrames;
          const ch = data.numberOfChannels;
          const mono = new Float32Array(n);
          const tmp = new Float32Array(n);
          for (let c = 0; c < ch; c++) {
            data.copyTo(tmp, { planeIndex: c, format: "f32-planar" });
            for (let i = 0; i < n; i++) mono[i] += tmp[i] / ch;
          }
          pushBlock(mono);
        } catch (e) {
          failure = e;
        } finally {
          data.close();
        }
      },
      error: (e) => {
        failure = e;
      },
    });
    const codec = track.codec === "mp4a" ? "mp4a.40.2" : track.codec.toLowerCase() === "opus" ? "opus" : track.codec;
    decoder.configure({ codec, sampleRate, numberOfChannels: channels, ...(description ? { description } : {}) });
    mp4.setExtractionOptions(track.id, null, { nbSamples: 500 });
    mp4.start();
    ready = true;
  };
  mp4.onSamples = (_id, _user, samples) => {
    for (const s of samples) {
      if (!s.data) continue;
      pending.push({
        data: s.data,
        timestamp: Math.round((s.cts * 1e6) / s.timescale),
        duration: Math.round((s.duration * 1e6) / s.timescale),
        number: s.number,
      });
    }
  };

  const drain = async () => {
    if (!decoder) return;
    while (pending.length) {
      const s = pending.shift()!;
      decoder.decode(new EncodedAudioChunk({ type: "key", timestamp: s.timestamp, duration: s.duration, data: s.data }));
      if (pending.length === 0 || s.number % 200 === 0) mp4.releaseUsedSamples(trackId, s.number);
      while (decoder.decodeQueueSize > 64) await new Promise((r) => setTimeout(r, 2));
      if (failure) throw failure;
    }
  };

  let offset = 0;
  let reads = 0;
  while (offset < file.size) {
    if (++reads > 100000) throw new Error("動画の読み取りが終わりませんでした。");
    const ab = await file.slice(offset, Math.min(offset + READ_BYTES, file.size)).arrayBuffer();
    const next = mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(ab, offset), offset + ab.byteLength >= file.size);
    if (failure) throw failure;
    await drain();
    onProgress?.(Math.min(1, (offset + ab.byteLength) / file.size));
    // mp4box が次に読みたい位置(moov が後ろにある動画では、後ろを読んでから前に戻って音声を読む)
    offset = typeof next === "number" && next !== offset ? next : offset + ab.byteLength;
  }
  mp4.flush();
  await drain();
  if (failure) throw failure;
  if (!ready || !decoder) throw new Error("動画の形式を読み取れませんでした。");
  await (decoder as AudioDecoder).flush();
  (decoder as AudioDecoder).close();
  if (failure) throw failure;
  if (outLength === 0) throw new NoAudioError("動画から音声を取り出せませんでした(音声が空でした)。");

  const samples = new Float32Array(outLength);
  let o = 0;
  for (const b of out) {
    samples.set(b, o);
    o += b.length;
  }
  return { samples, durationSec: outLength / SAMPLE_RATE };
}

/** 区間の数(chunkSec 秒ずつ) */
export function chunkCount(track: AudioTrack, chunkSec: number): number {
  return Math.max(1, Math.ceil(track.samples.length / (chunkSec * SAMPLE_RATE)));
}

/** index 番目の区間を WAV の base64 にする */
export function chunkToWavBase64(track: AudioTrack, index: number, chunkSec: number): string {
  const start = index * chunkSec * SAMPLE_RATE;
  const part = track.samples.subarray(start, Math.min(start + chunkSec * SAMPLE_RATE, track.samples.length));
  const bytes = new Uint8Array(44 + part.length * 2);
  const view = new DataView(bytes.buffer);
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeText(0, "RIFF");
  view.setUint32(4, 36 + part.length * 2, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true); // fmt チャンクの長さ
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // モノラル
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true); // 1秒あたりのバイト数
  view.setUint16(32, 2, true); // 1サンプルのバイト数
  view.setUint16(34, 16, true); // 16bit
  writeText(36, "data");
  view.setUint32(40, part.length * 2, true);
  for (let i = 0; i < part.length; i++) {
    const s = Math.max(-1, Math.min(1, part[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}
