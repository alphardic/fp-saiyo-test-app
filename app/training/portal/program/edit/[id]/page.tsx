"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import CurriculumNav from "@/components/CurriculumNav";
import { TrainingIconLegend, TrainingIcons, type TrainingIconKind } from "@/components/TrainingIcons";
import { PORTAL_LOGIN_PATH, portalApi } from "@/lib/trainingPortalClient";
import {
  DEFAULT_DUE_DAYS,
  ENTRY_KINDS,
  EXAM_SHEETS,
  GATES,
  KIND_COLORS,
  kindLabel,
  resolveGate,
  type Gate,
} from "@/lib/trainingProgramShared";

/**
 * カリキュラムを組み立てる(研修責任者)。
 * 左: 部品(研修一覧・アプリのテスト) / 真ん中: 週ごとの日の枠 / 右: 選んだ研修の設定(次に進む条件・期限・担当など)
 * 部品は「つかんで日の枠に落とす」か「部品を選んでから、日の『ここに入れる』を押す」で入れる(スマホは後者)。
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
  gate: string | null;
  due_days: number | null;
}

interface Item {
  id: string;
  category: string | null;
  section: string | null;
  title: string;
  owner_employee_id: string | null;
  owner_name: string | null;
  video_url: string | null;
  course_id: string | null;
  materials: string | null;
}

interface CoursePart {
  id: string;
  name: string;
  status: string;
  hasVideo: boolean;
  points: number;
}

interface Data {
  program: { id: string; name: string; description: string | null; entries: Omit<Entry, "key">[] };
  items: Item[];
  employees: { id: string; name: string }[];
  courses: CoursePart[];
}

type Part = { type: "item"; id: string } | { type: "course"; id: string };

let seq = 0;
const newKey = () => `n${++seq}`;

function blank(dayNo: number): Entry {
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
    gate: null,
    due_days: null,
  };
}

const FILTERS = [
  { key: "all", label: "すべて" },
  { key: "course", label: "動画テスト" },
  { key: "item", label: "研修一覧" },
];

export default function CurriculumBuilderPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [part, setPart] = useState<Part | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [openWeeks, setOpenWeeks] = useState<Set<number>>(new Set([0, 1]));
  const [dirty, setDirty] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await portalApi<Data>(`/api/training/program/programs/${params.id}`);
      if (!d) return router.replace(PORTAL_LOGIN_PATH);
      setData(d);
      setName(d.program.name);
      setDescription(d.program.description ?? "");
      setEntries(d.program.entries.map((e) => ({ ...e, key: e.id ?? newKey() })));
      setDirty(0);
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    }
  }, [params.id, router]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const touch = () => setDirty((n) => n + 1);
  const employeeName = (id: string | null) => data?.employees.find((x) => x.id === id)?.name ?? "";
  const maxDay = entries.length ? Math.max(...entries.map((e) => e.day_no)) : 0;
  const weekCount = Math.floor(maxDay / 7) + 2; // 最後に空の週を1つ出して、そこにも足せるようにする
  const sel = entries.find((e) => e.key === selected) ?? null;

  const byDay = useMemo(() => {
    const map = new Map<number, Entry[]>();
    for (const e of entries) map.set(e.day_no, [...(map.get(e.day_no) ?? []), e]);
    return map;
  }, [entries]);

  function update(key: string, patch: Partial<Entry>) {
    setEntries((prev) => prev.map((e) => (e.key === key ? { ...e, ...patch } : e)));
    touch();
  }

  function entryFromPart(p: Part, dayNo: number): Entry | null {
    const e = blank(dayNo);
    if (p.type === "course") {
      const c = data?.courses.find((x) => x.id === p.id);
      if (!c) return null;
      if (entries.some((x) => x.course_id === c.id)) {
        setMessage({ type: "error", text: `「${c.name}」はもう入っています。` });
        return null;
      }
      return { ...e, kind: "test", title: c.name, course_id: c.id, gate: "test" };
    }
    const it = data?.items.find((x) => x.id === p.id);
    if (!it) return null;
    return {
      ...e,
      kind: it.course_id ? "test" : "lecture",
      title: it.title,
      item_id: it.id,
      owner_employee_id: it.owner_employee_id,
      video_url: it.video_url,
      course_id: it.course_id,
      content: it.materials ? `教材: ${it.materials}` : null,
    };
  }

  /** 日の枠に入れる: 部品なら新しく足す、研修ならその日へ移す */
  function dropOnDay(dayNo: number, payload?: string) {
    setMessage(null);
    const src = payload ?? (part ? `part:${part.type}:${part.id}` : sel ? `entry:${sel.key}` : "");
    if (src.startsWith("part:")) {
      const [, type, id] = src.split(":");
      const entry = entryFromPart({ type: type as Part["type"], id }, dayNo);
      if (!entry) return;
      entry.day_label = byDay.get(dayNo)?.[0]?.day_label ?? null;
      setEntries((prev) => [...prev, entry]);
      setSelected(entry.key);
      setPart(null);
      touch();
    } else if (src.startsWith("entry:")) {
      const key = src.slice(6);
      update(key, { day_no: dayNo, day_label: byDay.get(dayNo)?.[0]?.day_label ?? null });
      setSelected(key);
    }
  }

  function move(key: string, dir: -1 | 1) {
    setEntries((prev) => {
      const target = prev.find((e) => e.key === key);
      if (!target) return prev;
      const same = prev.filter((e) => e.day_no === target.day_no);
      const i = same.indexOf(target);
      const swap = same[i + dir];
      if (!swap) return prev;
      const a = prev.indexOf(target);
      const b = prev.indexOf(swap);
      const next = [...prev];
      [next[a], next[b]] = [next[b], next[a]];
      return next;
    });
    touch();
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const ordered = [...entries].sort((a, b) => a.day_no - b.day_no || entries.indexOf(a) - entries.indexOf(b));
      await portalApi(`/api/training/program/programs/${params.id}`, {
        method: "PUT",
        json: { name, description, entries: ordered.map(({ key: _key, ...e }) => e) },
      });
      await load();
      setMessage({ type: "success", text: "保存しました。受講中の人の予定にもすぐ反映されます。" });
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

  const q = search.trim();
  const parts: { part: Part; title: string; sub: string; color: string; icons: TrainingIconKind[] }[] = [
    ...(filter !== "item"
      ? data.courses
          .filter((c) => !q || c.name.includes(q))
          .map((c) => ({
            part: { type: "course" as const, id: c.id },
            title: c.name,
            sub: `知識ポイント${c.points}${c.status !== "active" ? "・作成中" : "・配布中"}`,
            color: KIND_COLORS.test,
            icons: [
              ...(c.hasVideo ? (["video"] as const) : []),
              "test" as const,
              ...(c.status !== "active" ? (["draft"] as const) : []),
            ],
          }))
      : []),
    ...(filter !== "course"
      ? data.items
          .filter((i) => !q || [i.title, i.section, i.category].some((v) => v?.includes(q)))
          .map((i) => ({
            part: { type: "item" as const, id: i.id },
            title: i.title,
            sub: [i.category, i.section].filter(Boolean).join("・") || "研修一覧",
            color: i.course_id ? KIND_COLORS.test : KIND_COLORS.lecture,
            icons: [
              ...(i.video_url ? [(/youtu|vimeo|works\.do|dropbox/.test(i.video_url) ? "video" : "doc") as TrainingIconKind] : []),
              ...(i.materials && !i.video_url ? (["doc"] as const) : []),
              ...(i.course_id ? (["test"] as const) : []),
            ],
          }))
      : []),
  ];
  const partKey = (p: Part) => `${p.type}:${p.id}`;
  const armed = !!part || !!sel;
  const gate = sel ? resolveGate(sel) : null;

  return (
    <main className="page page-wide" style={{ maxWidth: 1480 }}>
      <CurriculumNav active="list" manager />

      <div
        className="card"
        style={{ position: "sticky", top: 8, zIndex: 20, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginBottom: 16, padding: "12px 16px" }}
      >
        <a href="/training/portal/program" style={{ fontSize: 14 }}>
          ← 一覧へ
        </a>
        <input
          aria-label="カリキュラム名"
          type="text"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            touch();
          }}
          style={{ flex: "1 1 240px", fontWeight: 700, fontSize: 17 }}
        />
        {dirty > 0 && <span style={{ fontSize: 13, color: "var(--color-error)" }}>保存していない変更があります</span>}
        <button className="btn btn-primary" onClick={save} disabled={saving || dirty === 0}>
          {saving ? "保存中..." : dirty ? "変更を保存" : "保存済み"}
        </button>
        <a className="btn btn-outline btn-sm" href={`/training/portal/program/assign?program=${params.id}`}>
          人に割り当てる
        </a>
      </div>

      {message && <div className={`alert ${message.type === "error" ? "alert-error" : "alert-success"}`}>{message.text}</div>}

      {/* PCでは3つの欄を画面の高さに収め、それぞれ専用のスクロールで動かす(globals.css の .cur-builder) */}
      <div className="cur-builder">
        {/* 部品 */}
        <aside className="card cur-pane" aria-label="部品" style={{ display: "flex", flexDirection: "column", gap: 10, margin: 0 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>部品</h2>
          <p className="text-muted" style={{ margin: 0, fontSize: 13 }}>
            つかんで日の枠に落とすか、選んでから日の「ここに入れる」を押します。
          </p>
          <input aria-label="部品をさがす" type="text" placeholder="さがす(例: 住宅)" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                className={`btn btn-sm ${filter === f.key ? "btn-primary" : "btn-outline"}`}
                onClick={() => setFilter(f.key)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <TrainingIconLegend kinds={["video", "test", "doc", "draft"]} />
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {parts.length === 0 && <span className="text-muted" style={{ fontSize: 13 }}>該当する部品がありません</span>}
            {parts.map((p) => (
              <button
                key={partKey(p.part)}
                type="button"
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", `part:${p.part.type}:${p.part.id}`)}
                onClick={() => {
                  setPart(part && partKey(part) === partKey(p.part) ? null : p.part);
                  setSelected(null);
                }}
                className={`cur-part${part && partKey(part) === partKey(p.part) ? " selected" : ""}`}
              >
                <span className="swatch" style={{ background: p.color }} />
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 14, fontWeight: 700 }}>{p.title}</span>
                  <span style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 2 }}>
                    <TrainingIcons kinds={p.icons} />
                    <span style={{ fontSize: 12, color: "var(--color-text-muted)" }}>{p.sub}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
          <a href="/training/portal/video-new" style={{ fontSize: 13 }}>
            + 動画から新しいテストを作る
          </a>
          <a href="/training/portal/program/items" style={{ fontSize: 13 }}>
            研修一覧を編集する
          </a>
        </aside>

        {/* 週ごとの枠 */}
        <section className="cur-pane" aria-label="週ごとの予定" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span className="text-muted" style={{ fontSize: 13, flexGrow: 1 }}>
              開始日を1日目として数えます(土日も1日)。{armed ? "入れたい日の「ここに入れる」を押してください。" : ""}
            </span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setOpenWeeks(new Set(Array.from({ length: weekCount }, (_, i) => i)))}
            >
              すべての週を開く
            </button>
          </div>
          {Array.from({ length: weekCount }, (_, w) => {
            const isOpen = openWeeks.has(w);
            const inWeek = entries.filter((e) => Math.floor(e.day_no / 7) === w);
            return (
              <div key={w} className="card" style={{ margin: 0, padding: 14 }}>
                <button
                  type="button"
                  onClick={() => {
                    const next = new Set(openWeeks);
                    if (isOpen) next.delete(w);
                    else next.add(w);
                    setOpenWeeks(next);
                  }}
                  style={{ background: "none", border: 0, padding: 0, font: "inherit", cursor: "pointer", display: "flex", gap: 8, alignItems: "baseline", width: "100%", textAlign: "left" }}
                  aria-expanded={isOpen}
                >
                  <b style={{ fontSize: 16 }}>
                    {isOpen ? "▼" : "▶"} {w + 1}週目
                  </b>
                  <span className="text-muted" style={{ fontSize: 13 }}>
                    {w * 7 + 1}〜{w * 7 + 7}日目・{inWeek.length}件
                    {!isOpen && inWeek.length > 0 ? `(${inWeek.slice(0, 3).map((e) => e.title).join("、")}${inWeek.length > 3 ? "…" : ""})` : ""}
                  </span>
                </button>
                {isOpen && (
                  <div className="cur-week" style={{ marginTop: 10 }}>
                    {Array.from({ length: 7 }, (_, d) => {
                      const dayNo = w * 7 + d;
                      const list = byDay.get(dayNo) ?? [];
                      return (
                        <div
                          key={dayNo}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            dropOnDay(dayNo, e.dataTransfer.getData("text/plain"));
                          }}
                          style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}
                        >
                          <div style={{ fontSize: 13, fontWeight: 700, color: "var(--color-text-muted)" }}>{dayNo + 1}日目</div>
                          {list.map((e) => {
                            const g = resolveGate(e);
                            return (
                              <button
                                key={e.key}
                                type="button"
                                draggable
                                onDragStart={(ev) => ev.dataTransfer.setData("text/plain", `entry:${e.key}`)}
                                onClick={() => {
                                  setSelected(selected === e.key ? null : e.key);
                                  setPart(null);
                                }}
                                className={`cur-entry${selected === e.key ? " selected" : ""}`}
                                style={{ borderLeft: `5px solid ${e.course_id ? KIND_COLORS.test : KIND_COLORS[e.kind] ?? "#9aa9bb"}` }}
                              >
                                <b style={{ display: "block" }}>{e.title || "(名前なし)"}</b>
                                <span style={{ display: "block", fontSize: 12, color: g === "none" ? "var(--color-text-muted)" : "var(--color-navy-light)", fontWeight: g === "none" ? 400 : 700 }}>
                                  {g === "none" ? kindLabel(e.kind, !!e.course_id) : GATES.find((x) => x.value === g)?.short}
                                </span>
                                {e.owner_employee_id && (
                                  <span style={{ display: "block", fontSize: 12, color: "var(--color-text-muted)" }}>担当 {employeeName(e.owner_employee_id)}</span>
                                )}
                              </button>
                            );
                          })}
                          <button type="button" className={`cur-drop${armed ? " armed" : ""}`} onClick={() => {
                              if (armed) return dropOnDay(dayNo);
                              const e = blank(dayNo);
                              e.day_label = list[0]?.day_label ?? null;
                              setEntries((prev) => [...prev, e]);
                              setSelected(e.key);
                              touch();
                            }}
                            aria-label={armed ? undefined : `${dayNo + 1}日目に空の研修を足す`}
                          >
                            {armed ? (part ? "ここに入れる" : "ここへ移す") : "+"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          <div className="card" style={{ margin: 0 }}>
            <label htmlFor="cur-desc" style={{ fontSize: 13, fontWeight: 700 }}>
              説明(一覧に出ます。任意)
            </label>
            <input
              id="cur-desc"
              type="text"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                touch();
              }}
            />
          </div>
        </section>

        {/* 選んだ研修の設定 */}
        <aside
          className="card cur-pane"
          aria-label="選んだ研修の設定"
          style={{ margin: 0, border: sel ? "2px solid var(--color-gold)" : undefined }}
        >
          {!sel ? (
            <div style={{ fontSize: 14 }}>
              <p style={{ fontWeight: 700, marginTop: 0 }}>使い方</p>
              <ol style={{ paddingLeft: 18, margin: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                <li>左の部品を、日の枠につかんで落とす(または、選んでから「ここに入れる」)</li>
                <li>入れた研修を押すと、ここで「次に進む条件」や期限を決められます</li>
                <li>研修は別の日の枠に落とすと移せます</li>
                <li>最後に上の「変更を保存」</li>
              </ol>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ marginTop: 12 }}
                onClick={() => {
                  const e = blank(0);
                  setEntries((prev) => [...prev, e]);
                  setSelected(e.key);
                  touch();
                }}
              >
                + 部品にない研修を足す(1日目に)
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="text-muted" style={{ fontSize: 12 }}>選んでいる研修</div>
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="e-title">研修の名前</label>
                <input id="e-title" type="text" value={sel.title} onChange={(e) => update(sel.key, { title: e.target.value })} />
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <div className="field" style={{ margin: 0, flex: "0 0 96px" }}>
                  <label htmlFor="e-day">何日目</label>
                  <input
                    id="e-day"
                    type="number"
                    min={1}
                    max={401}
                    value={sel.day_no + 1}
                    onChange={(e) => update(sel.key, { day_no: Math.max(0, (Number(e.target.value) || 1) - 1) })}
                  />
                </div>
                <div className="field" style={{ margin: 0, flex: 1 }}>
                  <label htmlFor="e-kind">種類</label>
                  <select id="e-kind" value={sel.kind} onChange={(e) => update(sel.key, { kind: e.target.value })}>
                    {ENTRY_KINDS.map((k) => (
                      <option key={k.value} value={k.value}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <fieldset style={{ border: "1px solid var(--color-border)", borderRadius: 10, padding: "8px 12px", margin: 0 }}>
                <legend style={{ fontSize: 13, fontWeight: 700, padding: "0 4px" }}>次に進む条件</legend>
                {GATES.map((g) => {
                  const disabled = g.value === "test" && !sel.course_id;
                  return (
                    <label key={g.value} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, padding: "3px 0", fontWeight: 400, opacity: disabled ? 0.5 : 1 }}>
                      <input
                        type="radio"
                        name="gate"
                        style={{ width: "auto" }}
                        checked={gate === g.value}
                        disabled={disabled}
                        onChange={() => update(sel.key, { gate: g.value as Gate })}
                      />
                      {g.label}
                    </label>
                  );
                })}
                {!sel.course_id && (
                  <p className="text-muted" style={{ fontSize: 12, margin: "4px 0 0" }}>「テスト合格」は、下でアプリのテストを選ぶと使えます。</p>
                )}
              </fieldset>

              {gate !== "none" && (
                <div className="field" style={{ margin: 0 }}>
                  <label htmlFor="e-due">期限(この日から何日以内)</label>
                  <input
                    id="e-due"
                    type="number"
                    min={0}
                    max={60}
                    placeholder={String(DEFAULT_DUE_DAYS)}
                    value={sel.due_days ?? ""}
                    onChange={(e) => update(sel.key, { due_days: e.target.value === "" ? null : Number(e.target.value) })}
                    style={{ width: 100 }}
                  />
                </div>
              )}

              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="e-owner">チェックする人</label>
                <select id="e-owner" value={sel.owner_employee_id ?? ""} onChange={(e) => update(sel.key, { owner_employee_id: e.target.value || null })}>
                  <option value="">主に見る指導者に任せる</option>
                  {data.employees.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="e-course">アプリのテスト</label>
                <select
                  id="e-course"
                  value={sel.course_id ?? ""}
                  onChange={(e) => update(sel.key, { course_id: e.target.value || null, gate: e.target.value ? "test" : sel.gate === "test" ? null : sel.gate })}
                >
                  <option value="">なし</option>
                  {data.courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.status !== "active" ? "(作成中)" : ""}
                    </option>
                  ))}
                </select>
              </div>

              {(sel.kind === "exam" || gate === "exam") && (
                <div className="field" style={{ margin: 0 }}>
                  <label htmlFor="e-sheet">検定シート</label>
                  <select id="e-sheet" value={sel.exam_sheet ?? ""} onChange={(e) => update(sel.key, { exam_sheet: e.target.value || null })}>
                    <option value="">なし(総合OKで判定)</option>
                    {EXAM_SHEETS.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="e-cp">判定観点(任意)</label>
                <textarea id="e-cp" rows={2} value={sel.check_points ?? ""} onChange={(e) => update(sel.key, { check_points: e.target.value })} />
              </div>
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="e-content">内容・教材(任意)</label>
                <textarea id="e-content" rows={2} value={sel.content ?? ""} onChange={(e) => update(sel.key, { content: e.target.value })} />
              </div>
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="e-video">動画・資料のURL(任意)</label>
                <input id="e-video" type="url" value={sel.video_url ?? ""} onChange={(e) => update(sel.key, { video_url: e.target.value })} />
              </div>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => move(sel.key, -1)} aria-label="同じ日の中で上へ">
                  ↑ 上へ
                </button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => move(sel.key, 1)} aria-label="同じ日の中で下へ">
                  ↓ 下へ
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  style={{ color: "var(--color-error)", marginLeft: "auto" }}
                  onClick={() => {
                    if (!confirm(`「${sel.title || "この研修"}」を外しますか？(保存するまで確定しません)`)) return;
                    setEntries((prev) => prev.filter((e) => e.key !== sel.key));
                    setSelected(null);
                    touch();
                  }}
                >
                  このカリキュラムから外す
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>

      <div style={{ marginTop: 28 }}>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          style={{ color: "var(--color-error)" }}
          onClick={async () => {
            if (!confirm("このカリキュラムを削除しますか？(受けている人がいると削除できません)")) return;
            try {
              await portalApi(`/api/training/program/programs/${params.id}`, { method: "DELETE" });
              router.replace("/training/portal/program");
            } catch (err) {
              setMessage({ type: "error", text: (err as Error).message });
            }
          }}
        >
          カリキュラムを削除
        </button>
      </div>
    </main>
  );
}
