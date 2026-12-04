"use client";

/**
 * カリキュラム管理の画面の上に出すタブ。作業の順番(① 研修を作る → ② カリキュラムを組む → ③ 招待する → ④ 進み具合)で並べる。
 * 研修責任者だけが使うタブは manager のときだけ出す。
 */
export default function CurriculumNav({ active, manager }: { active: string; manager: boolean }) {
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
