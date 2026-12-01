import { supabaseBrowser } from "@/lib/supabase/browser";

/**
 * 社員用ポータル(/training/portal)から作問APIを呼ぶときのヘッダー。
 * x-portal: 1 を付けると、サーバー側はログイン中の社員として扱う(管理者としては扱わない)。
 */
export async function portalHeaders(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: "Bearer " + token, "x-portal": "1" } : { "x-portal": "1" };
}

export async function hasPortalSession(): Promise<boolean> {
  const { data } = await supabaseBrowser.auth.getSession();
  return !!data.session;
}

export const PORTAL_LOGIN_PATH = "/training/portal";
export const PORTAL_HOME_PATH = "/training/portal/home";

/**
 * 社員用ポータルから API を呼ぶ。ログインしていなければ null を返す(呼び出し側でログイン画面へ)。
 * 失敗したらサーバーのエラーメッセージで例外を投げる。
 */
export async function portalApi<T = Record<string, unknown>>(
  path: string,
  init: { method?: string; json?: unknown } = {}
): Promise<T | null> {
  const headers = await portalHeaders();
  if (!headers.Authorization) return null;
  const res = await fetch(path, {
    method: init.method ?? "GET",
    headers: init.json !== undefined ? { ...headers, "Content-Type": "application/json" } : headers,
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? "処理に失敗しました。");
  return data as T;
}
