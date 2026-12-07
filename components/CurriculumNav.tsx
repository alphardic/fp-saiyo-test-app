"use client";

import { useEffect, useState } from "react";
import { portalApi } from "@/lib/trainingPortalClient";

/**
 * カリキュラム管理の画面の上に出すタブ。作業の順番(① 研修を作る → ② カリキュラムを組む → ③ 招待する → ④ 進み具合)で並べる。
 * 研修責任者だけが使うタブは manager のときだけ出す。
 * 「作れる人の設定」は管理者とまとめ役だけに出す。
 */
export default function CurriculumNav({ active, manager }: { active: string; manager: boolean }) {
  const [canManageEditors, setCanManageEditors] = useState(active === "editors");
  useEffect(() => {
    if (!manager) return;
    let cancelled = false;
    portalApi<{ canManage: boolean }>("/api/training/program/editors?check=1")
      .then((d) => !cancelled && setCanManageEditors(!!d?.canManage))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [manager]);
  const steps = [
    { key: "create", label: "研修を作る", href: "/training/portal/create" },
    ...(manager
      ? [
          { key: "list", label: "カリキュラムを組む", href: "/training/portal/program" },
          { key: "invite", label: "招待する", href: "/training/portal/program/assign" },
          { key: "progress", label: "進み具合を確認する", href: "/training/portal/program/progress" },
        ]
      : []),
  ];
  const extras = [
    { key: "today", label: "今日のチェック", href: "/training/portal/program/today" },
    ...(manager ? [{ key: "items", label: "研修一覧", href: "/training/portal/program/items" }] : []),
    ...(canManageEditors ? [{ key: "editors", label: "作れる人の設定", href: "/training/portal/program/editors" }] : []),
  ];
  return (
    <nav className="cur-nav" aria-label="カリキュラム管理">
      {steps.map((t, i) => (
        <a key={t.key} href={t.href} className={t.key === active ? "active" : undefined}>
          <span className="cur-nav-no" aria-hidden="true">
            {"①②③④"[i]}
          </span>
          {t.label}
        </a>
      ))}
      <span className="cur-nav-sep" aria-hidden="true" />
      {extras.map((t) => (
        <a key={t.key} href={t.href} className={`cur-nav-sub${t.key === active ? " active" : ""}`}>
          {t.label}
        </a>
      ))}
    </nav>
  );
}
