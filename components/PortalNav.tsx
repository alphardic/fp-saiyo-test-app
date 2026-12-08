"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { portalApi, PORTAL_LOGIN_PATH } from "@/lib/trainingPortalClient";

/**
 * 社員用ページ(/training/portal/*)の共通メニュー。
 * PC: 上に1段のタブ。スマホ: 「メニュー」ボタンで縦に並べて開く。
 * 「カリキュラム」はカリキュラムを作れる人(部長・課長など)だけ、「管理画面へ」は管理者だけに出す。
 */

type Item = { label: string; href: string; match: (p: string) => boolean; managerOnly?: boolean };

const ITEMS: Item[] = [
  { label: "ホーム", href: "/training/portal/home", match: (p) => p === "/training/portal/home" },
  {
    label: "研修を作る",
    href: "/training/portal/create",
    match: (p) =>
      p === "/training/portal/create" ||
      p.startsWith("/training/portal/video-new") ||
      p.startsWith("/training/portal/slide-video") ||
      p.startsWith("/training/portal/course/"),
  },
  {
    label: "カリキュラム",
    href: "/training/portal/program",
    managerOnly: true,
    match: (p) =>
      p.startsWith("/training/portal/program") &&
      !p.startsWith("/training/portal/program/today") &&
      !p.startsWith("/training/portal/program/trainee/"),
  },
  {
    label: "今日のチェック",
    href: "/training/portal/program/today",
    match: (p) => p.startsWith("/training/portal/program/today") || p.startsWith("/training/portal/program/trainee/"),
  },
];

export default function PortalNav() {
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [manager, setManager] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabaseBrowser.auth.getSession();
      const token = data.session?.access_token;
      if (!token || cancelled) return;
      setLoggedIn(true);
      portalApi<{ manager: boolean }>("/api/training/program")
        .then((d) => !cancelled && setManager(!!d?.manager))
        .catch(() => {});
      fetch("/api/admin/me", { headers: { Authorization: "Bearer " + token } })
        .then((r) => !cancelled && setIsAdmin(r.ok))
        .catch(() => {});
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // ログイン画面にはメニューを出さない
  if (pathname === PORTAL_LOGIN_PATH || !loggedIn) return null;

  const items = ITEMS.filter((i) => !i.managerOnly || manager);
  const current = items.find((i) => i.match(pathname));

  async function logout() {
    await supabaseBrowser.auth.signOut();
    window.location.href = PORTAL_LOGIN_PATH;
  }

  const link = (i: Item, className: string) => (
    <a
      key={i.href}
      href={i.href}
      className={className + (i.match(pathname) ? " active" : "")}
      aria-current={i.match(pathname) ? "page" : undefined}
    >
      {i.label}
    </a>
  );

  return (
    <nav className="adm-nav no-print" aria-label="社員用ページのメニュー">
      <div className="adm-tabs">
        <div className="adm-inner">
          {items.map((i) => link(i, "adm-tab"))}
          <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            {isAdmin && (
              <a href="/admin/training" className="adm-logout" style={{ textDecoration: "none" }}>
                管理画面へ
              </a>
            )}
            <button type="button" className="adm-logout" style={{ marginLeft: 0 }} onClick={logout}>
              ログアウト
            </button>
          </span>
        </div>
      </div>

      <div className="adm-mbar">
        <span className="adm-mcurrent">社員用ページ{current ? " › " + current.label : ""}</span>
        <button type="button" className="adm-mbtn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "✕ 閉じる" : "☰ メニュー"}
        </button>
      </div>
      {open && (
        <div className="adm-drawer">
          {items.map((i) => link(i, "adm-ditem"))}
          {isAdmin && (
            <a href="/admin/training" className="adm-ditem">
              管理画面へ
            </a>
          )}
          <button type="button" className="adm-ditem" onClick={logout}>
            ログアウト
          </button>
        </div>
      )}
    </nav>
  );
}
