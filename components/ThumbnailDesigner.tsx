"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
// サムネイルの書体(アプリに同梱。どの PC で作っても同じ見た目になるように)
import "@fontsource/noto-sans-jp/500.css";
import "@fontsource/noto-sans-jp/700.css";
import "@fontsource/noto-sans-jp/900.css";
import "@fontsource/noto-serif-jp/700.css";
import "@fontsource/noto-serif-jp/900.css";
import "@fontsource/inter/600.css";
import "@fontsource/playfair-display/900-italic.css";
import {
  THUMBNAIL_BADGES,
  THUMBNAIL_TEMPLATES,
  canvasToPngBase64,
  drawThumbnailTemplate,
  loadThumbnailFonts,
  type ThumbnailCopy,
} from "@/lib/thumbnailTemplates";

/** 研修ごとに違うテンプレートから始まるように、id から最初の1つを選ぶ */
function initialTemplate(seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return THUMBNAIL_TEMPLATES[h % THUMBNAIL_TEMPLATES.length].id;
}

/**
 * サムネイルを作る部分: 10種類のテンプレートの一覧、選んだものの大きな見本、スマホの一覧での見え方、文字の入力。
 * 大きな見本の canvas(1280×720)は canvasRef で親に渡し、親が Vimeo に送る。
 */
export default function ThumbnailDesigner(props: {
  copy: ThumbnailCopy;
  onCopyChange: (copy: ThumbnailCopy) => void;
  canvasRef: RefObject<HTMLCanvasElement>;
  seed: string;
  disabled: boolean;
}) {
  const { copy, onCopyChange, canvasRef, seed, disabled } = props;
  const [templateId, setTemplateId] = useState(() => initialTemplate(seed));
  const [fontsTick, setFontsTick] = useState(0);
  const [issues, setIssues] = useState<string[]>([]);
  const phoneRef = useRef<HTMLCanvasElement>(null);
  const galleryRefs = useRef<(HTMLCanvasElement | null)[]>([]);

  const text = [copy.headline, copy.subline, ...copy.keywords, copy.badge ?? ""].join("");

  // 書体を読み込んでから描き直す(新しい文字が入ったときも)
  useEffect(() => {
    let alive = true;
    const t = window.setTimeout(() => {
      loadThumbnailFonts(text).then(() => alive && setFontsTick((n) => n + 1));
    }, 200);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [text]);

  // 文字やテンプレートが変わったら、少し待ってから描き直す(打っている途中で重くならないように)
  useEffect(() => {
    const t = window.setTimeout(() => {
      const input = { headline: copy.headline, subline: copy.subline, keywords: copy.keywords, badge: copy.badge };
      const main = canvasRef.current;
      if (main) {
        setIssues(drawThumbnailTemplate(main, templateId, input));
        const phone = phoneRef.current;
        const ctx = phone?.getContext("2d");
        if (phone && ctx) {
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(main, 0, 0, phone.width, phone.height);
        }
      }
      THUMBNAIL_TEMPLATES.forEach((tp, i) => {
        const c = galleryRefs.current[i];
        if (c) drawThumbnailTemplate(c, tp.id, input);
      });
    }, 150);
    return () => window.clearTimeout(t);
  }, [copy, templateId, fontsTick, canvasRef]);

  const set = (patch: Partial<ThumbnailCopy>) => onCopyChange({ ...copy, ...patch });
  const current = THUMBNAIL_TEMPLATES.find((t) => t.id === templateId) ?? THUMBNAIL_TEMPLATES[0];

  function downloadPng() {
    if (!canvasRef.current) return;
    const a = document.createElement("a");
    a.href = `data:image/png;base64,${canvasToPngBase64(canvasRef.current)}`;
    a.download = `${(copy.headline || "サムネイル").replace(/[\\/:*?"<>|／]/g, "")}.png`;
    a.click();
  }

  return (
    <div>
      <p className="text-muted" style={{ fontSize: 13, marginTop: 0 }}>
        文言はAIが入れておきます。デザインを選び、文言を直すと、その場で画像が変わります。
      </p>

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start", marginBottom: 12 }}>
        <div style={{ flex: "1 1 420px", maxWidth: 680 }}>
          <canvas ref={canvasRef} style={{ width: "100%", aspectRatio: "16 / 9", borderRadius: 8, display: "block" }} />
          <p className="text-muted" style={{ fontSize: 12, margin: "6px 0 0" }}>
            選んでいるデザイン: {current.name}({current.mood})
          </p>
        </div>
        <div style={{ flex: "0 0 auto" }}>
          <p style={{ fontSize: 12, fontWeight: 700, margin: "0 0 4px" }}>スマホの一覧での見え方</p>
          <canvas ref={phoneRef} width={672} height={378} style={{ width: 336, maxWidth: "100%", aspectRatio: "16 / 9", borderRadius: 6, display: "block" }} />
        </div>
      </div>

      {issues.length > 0 && (
        <div className="alert alert-error" style={{ fontSize: 13 }}>
          文字が重なっているか、はみ出しています。見出しを短くするか、別のデザインを選んでください。
        </div>
      )}

      <div className="field">
        <label>デザインを選ぶ(10種類)</label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10 }}>
          {THUMBNAIL_TEMPLATES.map((tp, i) => (
            <button
              key={tp.id}
              type="button"
              onClick={() => setTemplateId(tp.id)}
              disabled={disabled}
              title={tp.mood}
              style={{
                padding: 4,
                borderRadius: 8,
                border: tp.id === templateId ? "3px solid var(--color-primary, #1d4ed8)" : "1px solid #d1d5db",
                background: "#fff",
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <canvas
                ref={(el) => {
                  galleryRefs.current[i] = el;
                }}
                style={{ width: "100%", aspectRatio: "16 / 9", borderRadius: 4, display: "block" }}
              />
              <span style={{ display: "block", fontSize: 12, fontWeight: tp.id === templateId ? 700 : 400, marginTop: 4 }}>
                {i + 1}. {tp.name}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label>見出し(16字以内がおすすめ。途中に「／」を入れると、そこで改行します)</label>
        <input type="text" value={copy.headline} onChange={(e) => set({ headline: e.target.value })} disabled={disabled} />
      </div>
      <div className="field">
        <label>補足(空でもかまいません)</label>
        <input type="text" value={copy.subline} onChange={(e) => set({ subline: e.target.value })} disabled={disabled} />
      </div>
      <div className="field">
        <label>キーワード(3つまで。空でもかまいません)</label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {copy.keywords.map((k, i) => (
            <input
              key={i}
              type="text"
              value={k}
              style={{ flex: "1 1 120px" }}
              onChange={(e) => {
                const keywords = [...copy.keywords];
                keywords[i] = e.target.value;
                set({ keywords });
              }}
              disabled={disabled}
            />
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor="thumb-badge">札の言葉</label>
        <select id="thumb-badge" value={copy.badge ?? ""} onChange={(e) => set({ badge: e.target.value })} disabled={disabled} style={{ maxWidth: 240 }}>
          {THUMBNAIL_BADGES.map((b) => (
            <option key={b} value={b}>
              {b || "(札なし)"}
            </option>
          ))}
        </select>
      </div>
      <button type="button" className="btn btn-outline btn-sm" onClick={downloadPng} style={{ marginBottom: 12 }}>
        この画像を保存する(PNG・1280×720)
      </button>
    </div>
  );
}
