"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import CurriculumNav from "@/components/CurriculumNav";
import { PORTAL_LOGIN_PATH, portalApi } from "@/lib/trainingPortalClient";

/**
 * 研修一覧(マスタ)。研修責任者のみ。
 * スプレッドシートの「研修一覧」タブ(大項目・中項目・小項目・教材・担当・動画URL)をアプリに移したもの。
 */

interface Item {
  id: string;
  category: string | null;
  section: string | null;
  title: string;
  materials: string | null;
  owner_name: string | null;
  owner_employee_id: string | null;
  video_url: string | null;
}

type Draft = Omit<Item, "id"> & { id?: string };

const EMPTY: Draft = {
  category: "",
  section: "",
  title: "",
  materials: "",
  owner_name: "",
  owner_employee_id: null,
  video_url: "",
};

export default function ItemsPage() {
  const router = useRouter();
  const [items, setItems] = useState<Item[] | null>(null);
  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [filter, setFilter] = useState("");
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await portalApi<{ items: Item[]; employees: { id: string; name: string }[] }>("/api/training/program/items");
      if (!d) return router.replace(PORTAL_LOGIN_PATH);
      setItems(d.items);
      setEmployees(d.employees);
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    if (!draft) return;
    setBusy(true);
    setMessage(null);
    try {
      const { id, ...body } = draft;
      await portalApi(id ? `/api/training/program/items/${id}` : "/api/training/program/items", {
        method: id ? "PATCH" : "POST",
        json: body,
      });
      setDraft(null);
      setMessage({ type: "success", text: "保存しました。" });
      await load();
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: Item) {
    if (!confirm(`「${item.title}」を研修一覧から消しますか？(プログラムに入っている分は残ります)`)) return;
    try {
      await portalApi(`/api/training/program/items/${item.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    }
  }

  const ownerLabel = (i: Item) => employees.find((e) => e.id === i.owner_employee_id)?.name ?? i.owner_name ?? "";
  const shown = (items ?? []).filter((i) => {
    const q = filter.trim();
    if (!q) return true;
    return [i.category, i.section, i.title, i.materials, ownerLabel(i)].some((v) => v?.includes(q));
  });

  const form = draft && (
    <div className="card" style={{ marginBottom: 16, border: "2px solid var(--color-primary, #1d4ed8)" }}>
      <p style={{ fontWeight: 700, marginTop: 0 }}>{draft.id ? "研修を直す" : "研修を足す"}</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <div className="field" style={{ flex: "1 1 120px" }}>
          <label>大項目(知識・スキル・実践)</label>
          <input type="text" value={draft.category ?? ""} onChange={(e) => setDraft({ ...draft, category: e.target.value })} />
        </div>
        <div className="field" style={{ flex: "1 1 180px" }}>
          <label>中項目</label>
          <input type="text" value={draft.section ?? ""} onChange={(e) => setDraft({ ...draft, section: e.target.value })} />
        </div>
      </div>
      <div className="field">
        <label>小項目(研修の名前)</label>
        <input type="text" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
      </div>
      <div className="field">
        <label>教材</label>
        <input type="text" value={draft.materials ?? ""} onChange={(e) => setDraft({ ...draft, materials: e.target.value })} />
      </div>
      <div className="field">
        <label>担当(社員から選ぶ)</label>
        <select value={draft.owner_employee_id ?? ""} onChange={(e) => setDraft({ ...draft, owner_employee_id: e.target.value || null })}>
          <option value="">選ばない(下に名前だけ書く)</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </div>
      {!draft.owner_employee_id && (
        <div className="field">
          <label>担当(名前だけ。社外の方など)</label>
          <input type="text" value={draft.owner_name ?? ""} onChange={(e) => setDraft({ ...draft, owner_name: e.target.value })} />
        </div>
      )}
      <div className="field">
        <label>動画・資料のURL</label>
        <input type="url" value={draft.video_url ?? ""} onChange={(e) => setDraft({ ...draft, video_url: e.target.value })} />
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn btn-primary btn-sm" onClick={save} disabled={busy || !draft.title.trim()}>
          {busy ? "保存中..." : "保存"}
        </button>
        <button className="btn btn-outline btn-sm" onClick={() => setDraft(null)}>
          やめる
        </button>
      </div>
    </div>
  );

  let lastGroup = "";

  return (
    <main className="page page-wide">
      <CurriculumNav active="items" manager />
      <div className="page-header">
        <h1>研修一覧(部品)</h1>
        <p>研修の項目・教材・担当・動画の一覧です。カリキュラムを組み立てるときに、ここから選んで入れます。</p>
      </div>

      {message && <div className={`alert ${message.type === "error" ? "alert-error" : "alert-success"}`}>{message.text}</div>}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <button className="btn btn-primary btn-sm" onClick={() => setDraft({ ...EMPTY })}>
          + 研修を足す
        </button>
        <input
          type="text"
          placeholder="絞り込む(例: 保険、阪上)"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ flex: "1 1 200px" }}
        />
      </div>

      {draft && !draft.id && form}

      {items === null ? (
        <p className="text-muted">読み込み中...</p>
      ) : shown.length === 0 ? (
        <p className="text-muted">該当する研修がありません。</p>
      ) : (
        shown.map((i) => {
          const group = [i.category, i.section].filter(Boolean).join(" / ");
          const header = group !== lastGroup;
          lastGroup = group;
          return (
            <div key={i.id}>
              {header && group && <p style={{ fontWeight: 700, margin: "14px 0 6px" }}>{group}</p>}
              {draft?.id === i.id ? (
                form
              ) : (
                <div className="card" style={{ marginBottom: 6, padding: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{i.title}</div>
                      <div className="text-muted" style={{ fontSize: 12 }}>
                        {[ownerLabel(i) && `担当 ${ownerLabel(i)}`, i.materials && `教材 ${i.materials}`].filter(Boolean).join("・")}
                        {i.video_url && (
                          <>
                            {" "}
                            <a href={i.video_url} target="_blank" rel="noreferrer">
                              動画・資料
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                      <button className="btn btn-outline btn-sm" onClick={() => setDraft({ ...i })}>
                        直す
                      </button>
                      <button className="btn btn-outline btn-sm" onClick={() => remove(i)} aria-label="消す">
                        ✕
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })
      )}
    </main>
  );
}
