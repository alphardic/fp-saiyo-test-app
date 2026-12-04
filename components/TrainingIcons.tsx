"use client";

/**
 * 研修の中身を表す小さなアイコン。カーソルを合わせると、何のアイコンかが出る(title)。
 * 読み上げソフトにも同じ説明が伝わるよう aria-label を付ける。
 */

export type TrainingIconKind = "video" | "test" | "slides" | "transcript" | "doc" | "roleplay" | "exam" | "draft";

const LABELS: Record<TrainingIconKind, string> = {
  video: "動画あり",
  test: "テストあり",
  slides: "スライド",
  transcript: "文字起こし",
  doc: "資料・教材",
  roleplay: "ロープレ",
  exam: "検定",
  draft: "作成中(まだ配布していない)",
};

const COLORS: Record<TrainingIconKind, { bg: string; fg: string }> = {
  video: { bg: "#e3ecf8", fg: "#1c4266" },
  test: { bg: "#e6f4ec", fg: "#1c7a4a" },
  slides: { bg: "#fbf1dd", fg: "#8a6516" },
  transcript: { bg: "#efe9fb", fg: "#5b3fa6" },
  doc: { bg: "#f1f3f6", fg: "#475569" },
  roleplay: { bg: "#e9f0f7", fg: "#43678f" },
  exam: { bg: "#fbeae9", fg: "#b3261e" },
  draft: { bg: "#fdf3d9", fg: "#9a6b00" },
};

function Glyph({ kind }: { kind: TrainingIconKind }) {
  const common = { width: 14, height: 14, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (kind) {
    case "video":
      return (
        <svg {...common}>
          <rect x="2" y="5" width="15" height="14" rx="2" />
          <path d="M17 10l5-3v10l-5-3z" />
        </svg>
      );
    case "test":
      return (
        <svg {...common}>
          <path d="M9 11l3 3 8-8" />
          <path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" />
        </svg>
      );
    case "slides":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="12" rx="1" />
          <path d="M12 16v4M8 20h8" />
        </svg>
      );
    case "transcript":
      return (
        <svg {...common}>
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          <path d="M8 9h8M8 13h5" />
        </svg>
      );
    case "doc":
      return (
        <svg {...common}>
          <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
          <path d="M14 3v6h6M8 13h8M8 17h6" />
        </svg>
      );
    case "roleplay":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="3" />
          <circle cx="17" cy="9" r="2.5" />
          <path d="M3 20c0-3 2.5-5 5-5s5 2 5 5M13 20c.3-2.5 2-4 4-4s3.5 1.5 4 4" />
        </svg>
      );
    case "exam":
      return (
        <svg {...common}>
          <circle cx="12" cy="9" r="5" />
          <path d="M9 13.5L7 21l5-3 5 3-2-7.5" />
        </svg>
      );
    case "draft":
      return (
        <svg {...common}>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
        </svg>
      );
  }
}

export function TrainingIcon({ kind, label }: { kind: TrainingIconKind; label?: string }) {
  const text = label ?? LABELS[kind];
  const c = COLORS[kind];
  return (
    <span
      title={text}
      aria-label={text}
      role="img"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 24,
        height: 24,
        borderRadius: 6,
        background: c.bg,
        color: c.fg,
        flexShrink: 0,
        cursor: "help",
      }}
    >
      <Glyph kind={kind} />
    </span>
  );
}

/** アイコンを横に並べる */
export function TrainingIcons({ kinds }: { kinds: TrainingIconKind[] }) {
  if (kinds.length === 0) return null;
  return (
    <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
      {kinds.map((k) => (
        <TrainingIcon key={k} kind={k} />
      ))}
    </span>
  );
}

/** アイコンの意味の一覧(凡例) */
export function TrainingIconLegend({ kinds }: { kinds: TrainingIconKind[] }) {
  return (
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12, color: "var(--color-text-muted)" }}>
      {kinds.map((k) => (
        <span key={k} style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
          <TrainingIcon kind={k} />
          {LABELS[k]}
        </span>
      ))}
    </div>
  );
}
