"use client";

import { ReactNode, useEffect } from "react";

// 管理画面の入力フォーム用の部品。
// ・各欄に必ずラベルを付ける(placeholder だけにしない)
// ・足りない欄は赤くして、その欄までスクロールする
// ・生年月日以外の欄に日付が入っていたら「生年月日の欄はこちら」と案内する

export type FieldErrors = Record<string, string>;

/** 「1989/2/2」「1989-02-02」「1989年2月2日」「19890202」などを YYYY-MM-DD にする。日付でなければ null */
export function parseLooseDate(raw: string): string | null {
  const s = raw
    .trim()
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[／－ー.．]/g, "/");
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{4})\s*[\/\-年]\s*(\d{1,2})\s*[\/\-月]\s*(\d{1,2})\s*日?$/);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = s.match(/^(\d{4})(\d{2})(\d{2})$/))) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else {
    return null;
  }
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** 欄までスクロールしてカーソルを置く */
export function focusField(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  (el as HTMLElement).focus({ preventScroll: true });
}

/** エラーのうち、画面で一番上にある欄へ移動する(order の順) */
export function focusFirstError(errors: FieldErrors, order: { key: string; id: string }[]) {
  const first = order.find((o) => errors[o.key]);
  if (first) setTimeout(() => focusField(first.id), 0);
}

export function Field({
  id,
  label,
  required,
  error,
  children,
  wide,
}: {
  id: string;
  label: string;
  required?: boolean;
  error?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={"field kit-field" + (error ? " field-invalid" : "") + (wide ? " kit-field-wide" : "")}>
      <label htmlFor={id}>
        {label}
        {required ? <span className="kit-required">必須</span> : <span className="kit-optional">任意</span>}
      </label>
      {children}
      {error && (
        <div className="field-error" role="alert">
          ⚠ {error}
        </div>
      )}
    </div>
  );
}

/** 生年月日の欄。押すとカレンダーが開くことが分かる見た目にする */
export function BirthdateInput({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <>
      <div className="kit-date-wrap">
        <span className="kit-date-icon" aria-hidden>
          📅
        </span>
        <input
          id={id}
          type="date"
          className="kit-date"
          value={value}
          max="2100-12-31"
          onChange={(e) => onChange(e.target.value)}
          onClick={(e) => {
            // パソコンでも欄のどこを押してもカレンダーが開くようにする
            try {
              (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
            } catch {
              /* 対応していないブラウザはそのまま */
            }
          }}
        />
      </div>
      <div className="kit-hint">{value ? "押すと日付を変えられます" : "ここを押すとカレンダーが開きます(年→月→日の順に選べます)"}</div>
    </>
  );
}

/** 生年月日以外の欄に日付らしい文字が入っているときの案内 */
export function MisplacedDateHint({
  value,
  birthdateId,
  onMove,
}: {
  value: string;
  birthdateId: string;
  onMove: (isoDate: string) => void;
}) {
  const iso = parseLooseDate(value);
  if (!iso) return null;
  return (
    <div className="kit-misplaced">
      日付のようです。生年月日は「生年月日」の欄に入れてください。
      <button
        type="button"
        className="btn btn-outline btn-sm"
        onClick={() => {
          onMove(iso);
          focusField(birthdateId);
        }}
      >
        生年月日の欄へ移す
      </button>
    </div>
  );
}

/** 入力用の画面(スマホでは全画面、パソコンでは右から出る) */
export function EditSheet({
  title,
  onCancel,
  onSave,
  saving,
  error,
  children,
  saveLabel = "保存する",
  savingLabel = "保存中...",
  wide = false,
}: {
  title: string;
  onCancel: () => void;
  onSave: () => void;
  saving: boolean;
  error?: string | null;
  children: ReactNode;
  saveLabel?: string;
  savingLabel?: string;
  wide?: boolean;
}) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [onCancel]);
  return (
    <div className="kit-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className={"kit-sheet" + (wide ? " kit-sheet-wide" : "")}>
        <div className="kit-sheet-head">
          <h2>{title}</h2>
          <button type="button" className="btn btn-outline btn-sm" onClick={onCancel}>
            閉じる
          </button>
        </div>
        <div className="kit-sheet-body">{children}</div>
        <div className="kit-sheet-foot">
          {error && (
            <div className="alert alert-error" style={{ margin: "0 0 10px" }} role="alert">
              {error}
            </div>
          )}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button type="button" onClick={onCancel} className="btn btn-outline">
              やめる
            </button>
            <button type="button" onClick={onSave} disabled={saving} className="btn btn-primary">
              {saving ? savingLabel : saveLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
