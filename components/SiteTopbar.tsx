"use client";

import { usePathname } from "next/navigation";

/**
 * 受験画面・ログイン画面などの上の帯。
 * 管理画面と社員用ページは、メニュー付きの帯(AdminNav・PortalNav)を自分で出すので、ここでは出さない。
 */
export function hasOwnHeader(pathname: string): boolean {
  if (pathname.startsWith("/admin")) return !["/admin/login", "/admin/set-password"].some((p) => pathname.startsWith(p));
  return pathname.startsWith("/training/portal/");
}

export default function SiteTopbar() {
  const pathname = usePathname() ?? "";
  if (hasOwnHeader(pathname)) return null;
  return (
    <div className="topbar">
      <div className="topbar-inner">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Alpha Financial Planners" className="topbar-mark" />
        <div>
          <div className="topbar-title">金融リテラシーチェックテスト</div>
          <div className="topbar-sub">Supported by Alpha Financial Planners</div>
        </div>
      </div>
    </div>
  );
}
