/** 状態の札。今までの丸の絵文字(🟢🟠🟡⚪⚫)を、色つきの札に置き換える */
const DOT_TO_PILL: Record<string, string> = {
  "🟢": "pill-ok",
  "🟠": "pill-wait",
  "🟡": "pill-doing",
  "⚪": "pill-none",
  "⚫": "pill-off",
};

export default function StatusPill({ dot, text, small = false }: { dot: string; text: string; small?: boolean }) {
  return (
    <span className={"pill " + (DOT_TO_PILL[dot] ?? "pill-none")} style={small ? { height: 20, fontSize: 11, padding: "0 8px" } : undefined}>
      {text}
    </span>
  );
}
