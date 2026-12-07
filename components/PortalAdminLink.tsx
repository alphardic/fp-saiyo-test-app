"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

/** 社員用ページで、管理者としてログインしているときだけ「管理画面へ戻る」を出す */
export default function PortalAdminLink() {
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabaseBrowser.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      const res = await fetch("/api/admin/me", { headers: { Authorization: "Bearer " + token } }).catch(() => null);
      if (!cancelled && res?.ok) setIsAdmin(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  if (!isAdmin) return null;
  return (
    <div className="adm-back no-print">
      <div className="adm-inner">
        <a href="/admin/training">← 管理画面へ戻る</a>
      </div>
    </div>
  );
}
