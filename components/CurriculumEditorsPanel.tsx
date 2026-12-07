"use client";

import { useCallback, useEffect, useState } from "react";
import { portalApi } from "@/lib/trainingPortalClient";

/**
 * カリキュラムを作れる人(部長・課長など)の登録・解除。管理者にだけ表示する。
 * 登録した人は、管理画面の管理者でなくても ② カリキュラムを組む・③ 招待する・④ 進み具合 を使える。
 */

interface Editor {
  employeeId: string;
  name: string;
  addedBy: string | null;
}

export default function CurriculumEditorsPanel() {
  const [editors, setEditors] = useState<Editor[] | null>(null);
  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([]);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await portalApi<{ editors: Editor[]; employees: { id: string; name: string }[] }>("/api/training/program/editors");
      if (!d) return;
      setEditors(d.editors);
      setEmployees(d.employees);
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function add(id: string, name: string) {
    setBusy(true);
    setMessage(null);
    try {
      const d = await portalApi<{ editors: Editor[] }>("/api/training/program/editors", { method: "POST", json: { employeeIds: [id] } });
      if (d) setEditors(d.editors);
      setQuery("");
      setMessage({ type: "success", text: `${name}さんを、カリキュラムを作れる人に登録しました。` });
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function remove(e: Editor) {
    if (!confirm(`${e.name}さんを、カリキュラムを作れる人から外しますか？(作ったカリキュラムは残ります)`)) return;
    setBusy(true);
    setMessage(null);
    try {
      const d = await portalApi<{ editors: Editor[] }>(`/api/training/program/editors?employeeId=${e.employeeId}`, { method: "DELETE" });
      if (d) setEditors(d.editors);
    } catch (err) {
      setMessage({ type: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const registered = new Set((editors ?? []).map((e) => e.employeeId));
  const candidates = query.trim() ? employees.filter((e) => !registered.has(e.id) && e.name.includes(query.trim())).slice(0, 8) : [];

  return (
    <section className="card" style={{ marginTop: 24 }}>
      <h2 style={{ margin: "0 0 4px", fontSize: 17 }}>カリキュラムを作れる人(管理者だけに表示)</h2>
      <p className="text-muted" style={{ margin: "0 0 12px", fontSize: 14 }}>
        ここに登録した社員(部長・課長など)は、管理者でなくても「② カリキュラムを組む」「③ 招待する」「④ 進み具合を確認する」を使えます。管理画面(採用テストの結果など)は見えません。
      </p>
      {message && <div className={`alert ${message.type === "error" ? "alert-error" : "alert-success"}`}>{message.text}</div>}
      {editors === null ? (
        <p className="text-muted">読み込み中...</p>
      ) : editors.length === 0 ? (
        <p className="text-muted" style={{ marginTop: 0 }}>まだ誰も登録していません(今は管理者だけが作れます)。</p>
      ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          {editors.map((e) => (
            <span key={e.employeeId} style={{ display: "inline-flex", gap: 6, alignItems: "center", background: "#f4f6f9", borderRadius: 99, padding: "4px 6px 4px 12px", fontSize: 14 }}>
              {e.name}
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ padding: "2px 8px" }}
                onClick={() => remove(e)}
                disabled={busy}
                aria-label={`${e.name}さんを外す`}
              >
                外す
              </button>
            </span>
          ))}
        </div>
      )}
      <label htmlFor="editor-search" style={{ fontSize: 13, fontWeight: 700 }}>
        追加する人を名前でさがす
      </label>
      <input id="editor-search" type="text" placeholder="例: 上田" value={query} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 360 }} />
      {candidates.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", border: "1px solid var(--color-border)", borderRadius: 8, marginTop: 6, maxWidth: 360 }}>
          {candidates.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={busy}
              onClick={() => add(c.id, c.name)}
              style={{ textAlign: "left", background: "none", border: 0, borderBottom: "1px solid var(--color-border)", padding: "10px 12px", font: "inherit", cursor: "pointer" }}
            >
              + {c.name}
            </button>
          ))}
        </div>
      )}
      {query.trim() && candidates.length === 0 && (
        <p className="text-muted" style={{ fontSize: 13 }}>
          該当する社員がいません。まだポータルに登録していない人は、先に会社のメールアドレスでポータルに新規登録してもらってください。
        </p>
      )}
    </section>
  );
}
