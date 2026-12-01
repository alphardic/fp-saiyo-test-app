"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PORTAL_LOGIN_PATH, portalApi } from "@/lib/trainingPortalClient";
import { ENTRY_KINDS, EXAM_SHEETS, kindLabel } from "@/lib/trainingProgramShared";

/**
 * 研修プログラム(スケジュールの型)の編集。研修責任者のみ。
 * 「入社日から何日目に、何をするか」を並べる。土日も1日として数える(スプレッドシートと同じ)。
 */

interface Entry {
  id?: string;
  key: string;
  day_no: number;
  day_label: string | null;
  kind: string;
  title: string;
  content: string | null;
  check_points: string | null;
  item_id: string | null;
  owner_employee_id: string | null;
  video_url: string | null;
  course_id: string | null;
  exam_sheet: string | null;
}

interface Item {
  id: string;
  category: string | null;
  section: string | null;
  title: string;
  owner_employee_id: string | null;
  video_url: string | null;
  course_id: string | null;
  materials: string | null;
}

interface Data {
  program: { id: string; name: string; description: string | null; entries: Omit<Entry, "key">[] };
  items: Item[];
  employees: { id: string; name: string }[];
  courses: { id: string; name: string; status: string }[];
}

let seq = 0;
const newKey = () => `n${++seq}`;

function blankEntry(dayNo: number): Entry {
  return {
    key: newKey(),
    day_no: dayNo,
    day_label: null,
    kind: "lecture",
    title: "",
    content: null,
    check_points: null,
    item_id: null,
    owner_employee_id: null,
    video_url: null,
    course_id: null,
    exam_sheet: null,
  };
}

export default function ProgramEditPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [addDay, setAddDay] = useState(1);
  const [addItem, setAddItem] = useState("");

  const load = useCallback(async () => {
    try {
      const d = await portalApi<Data>(`/api/training/program/programs/${params.id}`);
      if (!d) return router.replace(PORTAL_LOGIN_PATH);
      setData(d);
      setName(d.program.name);
      setDescription(d.program.description ?? "");
      setEntries(d.program.entries.map((e) => ({ ...e, key: e.id ?? newKey() })));
      setDirty(false);
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    }
  }, [params.id, router]);

  useEffect(() => {
    load();
  }, [load]);

  // 離れる前に、保存していない変更があれば確認する
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const sorted = useMemo(
    () => entries.map((e, i) => ({ e, i })).sort((a, b) => a.e.day_no - b.e.day_no || a.i - b.i).map((x) => x.e),
    [entries]
  );
  const employeeName = (id: string | null) => data?.employees.find((x) => x.id === id)?.name ?? "";

  function update(key: string, patch: Partial<Entry>) {
    setEntries((prev) => prev.map((e) => (e.key === key ? { ...e, ...patch } : e)));
    setDirty(true);
  }

  function remove(key: string) {
    setEntries((prev) => prev.filter((e) => e.key !== key));
    setDirty(true);
  }

  function add() {
    const entry = blankEntry(Math.max(0, addDay - 1));
    const item = data?.items.find((i) => i.id === addItem);
    if (item) {
      Object.assign(entry, {
        title: item.title,
        item_id: item.id,
        owner_employee_id: item.owner_employee_id,
        video_url: item.video_url,
        course_id: item.course_id,
        content: item.materials ? `教材: ${item.materials}` : null,
        kind: item.course_id ? "test" : "lecture",
      });
    }
    // 同じ日の最後に入れる
    const sameDay = entries.filter((e) => e.day_no === entry.day_no).at(-1);
    entry.day_label = sameDay?.day_label ?? null;
    setEntries((prev) => {
      const idx = sameDay ? prev.indexOf(sameDay) + 1 : prev.length;
      return [...prev.slice(0, idx), entry, ...prev.slice(idx)];
    });
    setOpen(entry.key);
    setAddItem("");
    setDirty(true);
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      await portalApi(`/api/training/program/programs/${params.id}`, {
        method: "PUT",
        json: {
          name,
          description,
          entries: sorted.map(({ key: _key, ...e }) => e),
        },
      });
      await load();
      setMessage({ type: "success", text: "保存しました。このプログラムで研修中の新人のスケジュールにも反映されます。" });
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  if (!data) {
    return (
      <main className="page page-wide">
        {message ? <div className="alert alert-error">{message.text}</div> : <p className="text-muted">読み込み中...</p>}
      </main>
    );
  }

  let lastDay = -1;

  return (
    <main className="page page-wide">
      <div className="page-header">
        <h1>研修プログラムの編集</h1>
        <p>
          入社日から何日目に何をするかを並べます(土日も1日として数えます)。
          <a href="/training/portal/program" style={{ marginLeft: 8 }}>
            新人研修の管理へ戻る
          </a>
        </p>
      </div>

      {message && <div className={`alert ${message.type === "error" ? "alert-error" : "alert-success"}`}>{message.text}</div>}

      <div className="card" style={{ marginBottom: 16, position: "sticky", top: 8, zIndex: 5 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button className="btn btn-primary" onClick={save} disabled={saving || !dirty}>
            {saving ? "保存中..." : dirty ? "変更を保存" : "保存済み"}
          </button>
          <span className="text-muted" style={{ fontSize: 13 }}>{entries.length}件</span>
          {dirty && <span style={{ fontSize: 13, color: "#e53935" }}>保存していない変更があります</span>}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="field">
          <label>プログラム名</label>
          <input type="text" value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} />
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label>説明(任意)</label>
          <input type="text" value={description} onChange={(e) => { setDescription(e.target.value); setDirty(true); }} />
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <p style={{ fontWeight: 700, marginTop: 0 }}>研修を足す</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <label style={{ fontWeight: 400 }}>
            <input
              type="number"
              min={1}
              max={400}
              value={addDay}
              onChange={(e) => setAddDay(Number(e.target.value) || 1)}
              style={{ width: 80, display: "inline-block" }}
            />{" "}
            日目に
          </label>
          <select value={addItem} onChange={(e) => setAddItem(e.target.value)} style={{ flex: "1 1 240px" }}>
            <option value="">(空の行を足す)</option>
            {data.items.map((i) => (
              <option key={i.id} value={i.id}>
                研修一覧から: {[i.section, i.title].filter(Boolean).join(" / ")}
              </option>
            ))}
          </select>
          <button className="btn btn-outline btn-sm" onClick={add}>
            + 足す
          </button>
        </div>
      </div>

      {sorted.length === 0 && <p className="text-muted">まだ何も入っていません。</p>}
      {sorted.map((e) => {
        const header = e.day_no !== lastDay;
        lastDay = e.day_no;
        const isOpen = open === e.key;
        return (
          <div key={e.key}>
            {header && (
              <p style={{ fontWeight: 700, margin: "16px 0 6px" }}>
                {e.day_no + 1}日目{e.day_label ? `・${e.day_label}` : ""}
              </p>
            )}
            <div className="card" style={{ marginBottom: 6, padding: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                <div style={{ minWidth: 0 }}>
                  <span className="text-muted" style={{ fontSize: 12 }}>{kindLabel(e.kind)}</span>
                  {e.owner_employee_id && <span className="text-muted" style={{ fontSize: 12 }}> ・担当 {employeeName(e.owner_employee_id)}さん</span>}
                  <div style={{ fontWeight: 600 }}>{e.title || "(名前なし)"}</div>
                </div>
                <button className="btn btn-outline btn-sm" onClick={() => setOpen(isOpen ? null : e.key)}>
                  {isOpen ? "閉じる" : "編集"}
                </button>
              </div>
              {isOpen && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <div className="field" style={{ flex: "0 0 110px" }}>
                      <label>何日目</label>
                      <input
                        type="number"
                        min={1}
                        max={400}
                        value={e.day_no + 1}
                        onChange={(ev) => update(e.key, { day_no: Math.max(0, (Number(ev.target.value) || 1) - 1) })}
                      />
                    </div>
                    <div className="field" style={{ flex: "1 1 140px" }}>
                      <label>区切り(例: 2週目)</label>
                      <input type="text" value={e.day_label ?? ""} onChange={(ev) => update(e.key, { day_label: ev.target.value })} />
                    </div>
                    <div className="field" style={{ flex: "1 1 160px" }}>
                      <label>種類</label>
                      <select value={e.kind} onChange={(ev) => update(e.key, { kind: ev.target.value })}>
                        {ENTRY_KINDS.map((k) => (
                          <option key={k.value} value={k.value}>
                            {k.icon} {k.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="field">
                    <label>研修の名前</label>
                    <input type="text" value={e.title} onChange={(ev) => update(e.key, { title: ev.target.value })} />
                  </div>
                  <div className="field">
                    <label>内容・インプット</label>
                    <textarea rows={2} value={e.content ?? ""} onChange={(ev) => update(e.key, { content: ev.target.value })} />
                  </div>
                  <div className="field">
                    <label>判定観点(指導者がチェックで見るところ)</label>
                    <input type="text" value={e.check_points ?? ""} onChange={(ev) => update(e.key, { check_points: ev.target.value })} />
                  </div>
                  <div className="field">
                    <label>担当(この研修をチェックする人)</label>
                    <select value={e.owner_employee_id ?? ""} onChange={(ev) => update(e.key, { owner_employee_id: ev.target.value || null })}>
                      <option value="">主に見る指導者に任せる</option>
                      {data.employees.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>動画・資料のURL</label>
                    <input type="url" value={e.video_url ?? ""} onChange={(ev) => update(e.key, { video_url: ev.target.value })} />
                  </div>
                  <div className="field">
                    <label>アプリのテスト(選ぶと本人のページに「テストを受ける」ボタンが出ます)</label>
                    <select value={e.course_id ?? ""} onChange={(ev) => update(e.key, { course_id: ev.target.value || null })}>
                      <option value="">なし</option>
                      {data.courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.status !== "active" ? "(作成中)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  {e.kind === "exam" && (
                    <div className="field">
                      <label>検定シート</label>
                      <select value={e.exam_sheet ?? ""} onChange={(ev) => update(e.key, { exam_sheet: ev.target.value || null })}>
                        <option value="">なし</option>
                        {EXAM_SHEETS.map((s) => (
                          <option key={s.key} value={s.key}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <button
                    className="btn btn-outline btn-sm"
                    style={{ color: "var(--color-error)" }}
                    onClick={() => {
                      if (confirm(`「${e.title || "この行"}」を消しますか？(保存するまで確定しません)`)) remove(e.key);
                    }}
                  >
                    この行を消す
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}

      <div style={{ marginTop: 24 }}>
        <button
          className="btn btn-outline btn-sm"
          style={{ color: "var(--color-error)" }}
          onClick={async () => {
            if (!confirm("このプログラムを削除しますか？(研修中の新人がいると削除できません)")) return;
            try {
              await portalApi(`/api/training/program/programs/${params.id}`, { method: "DELETE" });
              router.replace("/training/portal/program");
            } catch (err) {
              setMessage({ type: "error", text: (err as Error).message });
            }
          }}
        >
          プログラムを削除
        </button>
      </div>
    </main>
  );
}
