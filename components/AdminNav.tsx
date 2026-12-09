"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import HeaderBrand from "@/components/HeaderBrand";

/**
 * 管理画面の共通メニュー(どの管理画面でも同じ場所に出す)。
 * PC: 上の段に4つの分類、下の段にその分類の中の画面。
 * スマホ: 右上の「メニュー」ボタンで全部の画面を縦に並べて開く。
 */

type Item = { label: string; href: string; match: (p: string) => boolean; superOnly?: boolean; newTab?: boolean };
type Group = { key: string; label: string; items: Item[] };

const exact = (h: string) => (p: string) => p === h;
const prefix = (h: string) => (p: string) => p === h || p.startsWith(h + "/");

export const ADMIN_MENU: Group[] = [
  {
    key: "recruit",
    label: "採用",
    items: [
      {
        label: "候補者一覧",
        href: "/admin",
        match: (p) => p === "/admin" || p.startsWith("/admin/candidate/") || p.startsWith("/admin/report/") || p === "/admin/compare",
      },
      { label: "ロジカルテストだけ送る", href: "/admin/logic-test", match: prefix("/admin/logic-test") },
    ],
  },
  {
    key: "employees",
    label: "社員",
    items: [
      {
        label: "社員一覧",
        href: "/admin/employees",
        match: (p) => p === "/admin/employees" || /^\/admin\/employees\/(?!roles|network|org-chart|assignment)[^/]+$/.test(p),
      },
      { label: "職種別 適性マップ", href: "/admin/employees/roles", match: exact("/admin/employees/roles") },
      { label: "相性の相関図", href: "/admin/employees/network", match: exact("/admin/employees/network") },
      { label: "組織図", href: "/admin/employees/org-chart", match: exact("/admin/employees/org-chart") },
      { label: "配属シミュレーション", href: "/admin/employees/assignment", match: exact("/admin/employees/assignment") },
    ],
  },
  {
    key: "tests",
    label: "社内テスト",
    items: [
      { label: "分野別社内テスト", href: "/admin/training", match: exact("/admin/training") },
      { label: "社員が作ったテスト", href: "/admin/training/authoring", match: prefix("/admin/training/authoring") },
      { label: "作問ルール", href: "/admin/training/rules", match: exact("/admin/training/rules") },
      { label: "お知らせメール", href: "/admin/newsletter", match: exact("/admin/newsletter") },
      { label: "カリキュラム(研修)", href: "/training/portal/program", match: () => false, newTab: true },
      { label: "カリキュラムを作れる人", href: "/training/portal/program/editors", match: () => false, newTab: true },
    ],
  },
  {
    key: "settings",
    label: "設定",
    items: [{ label: "管理者の登録", href: "/admin/admins", match: exact("/admin/admins"), superOnly: true }],
  },
];

/** メニューを出さない画面(ログイン前の画面) */
const HIDDEN = ["/admin/login", "/admin/set-password"];

export default function AdminNav() {
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<string | null>(null);
  const [loggedIn, setLoggedIn] = useState(false);
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabaseBrowser.auth.getSession();
      const token = data.session?.access_token;
      if (!token || cancelled) return;
      setLoggedIn(true);
      const res = await fetch("/api/admin/me", { headers: { Authorization: "Bearer " + token } }).catch(() => null);
      if (!res || !res.ok || cancelled) return;
      const body = await res.json().catch(() => ({}));
      if (!cancelled) {
        setRole(body.role ?? null);
        setEmail(body.email ?? null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  if (HIDDEN.some((h) => pathname === h || pathname.startsWith(h + "/"))) return null;

  const groups = ADMIN_MENU.map((g) => ({
    ...g,
    items: g.items.filter((i) => !i.superOnly || role === "super_admin"),
  }));
  const activeGroup = groups.find((g) => g.items.some((i) => i.match(pathname))) ?? groups[0];

  async function logout() {
    await supabaseBrowser.auth.signOut();
    window.location.href = "/admin/login";
  }

  const isActive = (i: Item) => i.match(pathname);
  const link = (i: Item, className: string) => (
    <a
      key={i.href}
      href={i.href}
      className={className + (isActive(i) ? " active" : "")}
      aria-current={isActive(i) ? "page" : undefined}
      {...(i.newTab ? { target: "_blank", rel: "noreferrer" } : {})}
    >
      {i.label}
      {i.newTab && <span className="hdr-ext">別タブ</span>}
    </a>
  );
  const current = activeGroup.items.find(isActive);

  return (
    <header className="hdr no-print">
      <div className="hdr-inner">
        <HeaderBrand href="/admin" />
        <nav className="hdr-tabs" aria-label="管理画面のメニュー">
          {groups.map((g) => (
            <a
              key={g.key}
              href={g.items[0]?.href ?? "/admin"}
              className={"hdr-tab" + (g.key === activeGroup.key ? " active" : "")}
            >
              {g.label}
            </a>
          ))}
        </nav>
        <span className="hdr-where">
          {activeGroup.label}
          {current ? " › " + current.label : ""}
        </span>
        {loggedIn && (
          <div className="hdr-right">
            {email && <span className="hdr-who">{email}</span>}
            <button type="button" className="btn btn-outline btn-sm" onClick={logout}>
              ログアウト
            </button>
          </div>
        )}
        <button type="button" className="hdr-mbtn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "✕ 閉じる" : "☰ メニュー"}
        </button>
      </div>
      <div className="hdr-sub">
        <div className="hdr-inner">{activeGroup.items.map((i) => link(i, "hdr-subitem"))}</div>
      </div>
      {open && (
        <div className="hdr-drawer">
          {groups.map((g) => (
            <div key={g.key}>
              <div className="hdr-dgroup">{g.label}</div>
              {g.items.map((i) => link(i, "hdr-ditem"))}
              {g.key === "settings" && loggedIn && (
                <button type="button" className="hdr-ditem" onClick={logout}>
                  ログアウト
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </header>
  );
}
