"use client";

/**
 * カリキュラム管理の画面の上に出すタブ。研修責任者だけが使うタブは manager のときだけ出す。
 */
export default function CurriculumNav({ active, manager }: { active: string; manager: boolean }) {
  const tabs = [
    ...(manager ? [{ key: "list", label: "カリキュラム", href: "/training/portal/program" }] : []),
    ...(manager ? [{ key: "progress", label: "進み具合", href: "/training/portal/program/progress" }] : []),
    { key: "today", label: "今日のチェック", href: "/training/portal/program/today" },
    ...(manager ? [{ key: "items", label: "研修一覧(部品)", href: "/training/portal/program/items" }] : []),
    { key: "video", label: "動画から作る", href: "/training/portal/video-new" },
    { key: "slide", label: "スライドから動画を作る", href: "/training/portal/slide-video" },
  ];
  return (
    <nav className="cur-nav" aria-label="カリキュラム管理">
      {tabs.map((t) => (
        <a key={t.key} href={t.href} className={t.key === active ? "active" : undefined}>
          {t.label}
        </a>
      ))}
    </nav>
  );
}
