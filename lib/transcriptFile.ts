/**
 * 文字起こしのファイル(Word の .docx・テキスト・Zoom の .vtt・字幕の .srt)から文字を取り出す(ブラウザ専用)。
 * .vtt / .srt は時刻と番号を除き、話者名(「田中: …」)は残す。
 */

import { unzipSync, strFromU8 } from "fflate";

export const TRANSCRIPT_ACCEPT = ".docx,.txt,.vtt,.srt,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function cleanSubtitles(text: string): string {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && l !== "WEBVTT" && !l.includes("-->") && !/^\d+$/.test(l) && !/^(NOTE|STYLE|REGION)\b/.test(l))
    .map((l) => l.replace(/<[^>]+>/g, ""))
    .join("\n");
}

function docxToText(bytes: Uint8Array): string {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name === "word/document.xml" });
  } catch {
    throw new Error("Word のファイルを開けませんでした。.docx 形式か確かめてください(古い .doc 形式は読めません)。");
  }
  const xml = files["word/document.xml"];
  if (!xml) throw new Error("Word のファイルの中身が見つかりませんでした。");
  return strFromU8(xml)
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br[^>]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function readTranscriptFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".doc")) {
    throw new Error("古い Word(.doc)は読めません。Word で開いて「名前を付けて保存」→ 種類を「Word 文書(.docx)」にして保存し直してください。");
  }
  if (name.endsWith(".docx")) return docxToText(new Uint8Array(await file.arrayBuffer()));
  const text = await file.text();
  if (name.endsWith(".vtt") || name.endsWith(".srt") || text.startsWith("WEBVTT")) return cleanSubtitles(text);
  return text.trim();
}
