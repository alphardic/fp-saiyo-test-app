"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import CurriculumNav from "@/components/CurriculumNav";
import { portalApi, PORTAL_LOGIN_PATH } from "@/lib/trainingPortalClient";

/**
 * 作れる人の設定。カリキュラムを作れる人を2段で管理する。
 * - まとめ役: 管理者が指定。メンバーを指定し、自分が指定したメンバーを外せる
 * - メンバー: まとめ役(または管理者)が指定。カリキュラムの作業はできるが、人を指定することはできない
 * 誰が誰を追加・解除したかは「記録」に残る。
 */

type Role = "lead" | "member";

interface Editor {
  employeeId: string;
  name: string;
  role: Role;
  addedBy: string | null;
  addedByEmployeeId: string | null;
  createdAt: string;
}

interface LogRow {
  action: "add" | "remove";
  role: Role;
  targetName: string;
  actorName: string;
  createdAt: string;
}

interface View {
  standing: "admin" | "lead";
  me: string | null;
  editors: Editor[];
  log: LogRow[];
  employees?: { id: string; name: string }[];
}

const ROLE_LABEL: Record<Role, string> = { lead: "まとめ役", member: "メンバー" };

function when(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function AddBox({
  label,
  employees,
  registered,
  busy,
  onAdd,
}: {
  label: string;
  employees: { id: string; name: string }[];
  registered: Set<string>;
  busy: boolean;
  onAdd: (id: string, name: string) => Promise<boolean>;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim();
  const candidates = q ? employees.filter((e) => !registered.has(e.id) && e.name.includes(q)).slice(0, 8) : [];
  const id = "add-" + label;
  return (
    <div style={{ marginTop: 12 }}>
      <label htmlFor={id} style={{ fontSize: 13, fontWeight: 700 }}>
        {label}を追加:名前でさがす
      </label>
      <input id={id} type="text" placeholder="例: 上田" value={query} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 360 }} />
      {candidates.length > 0 && (
        <div className="ed-cands">
          {candidates.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={busy}
              onClick={async () => {
                if (await onAdd(c.id, c.name)) setQuery("");
              }}
            >
              + {c.name}
            </button>
          ))}
        </div>
      )}
      {q && candidates.length === 0 && (
        <p className="text-muted" style={{ fontSize: 13 }}>
          該当する社員がいません(すでに登録済みの人は出ません)。まだ社員用ページに登録していない人は、先に会社のメールアドレスで社員用ページに新規登録してもらってください。
        </p>
      )}
    </div>
  );
}

export default function CurriculumEditorsPage() {
  const router = useRouter();
  const [view, setView] = useState<View | null>(null);
  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([]);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await portalApi<View>("/api/training/program/editors");
      if (!d) return router.replace(PORTAL_LOGIN_PATH);
      setView(d);
      setEmployees(d.employees ?? []);
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function add(id: string, name: string, role: Role): Promise<boolean> {
    setBusy(true);
    setMessage(null);
    try {
      const d = await portalApi<View>("/api/training/program/editors", { method: "POST", json: { employeeIds: [id], role } });
      if (d) setView((v) => ({ ...d, employees: v?.employees }));
      setMessage({ type: "success", text: `${name}さんを${ROLE_LABEL[role]}にしました。` });
      return true;
    } catch (e) {
      setMessage({ type: "error", text: (e as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function remove(e: Editor) {
    if (!confirm(`${e.name}さんを${ROLE_LABEL[e.role]}から外しますか？(作ったカリキュラムは残ります)`)) return;
    setBusy(true);
    setMessage(null);
    try {
      const d = await portalApi<View>(`/api/training/program/editors?employeeId=${e.employeeId}`, { method: "DELETE" });
      if (d) setView((v) => ({ ...d, employees: v?.employees }));
      setMessage({ type: "success", text: `${e.name}さんを外しました。` });
    } catch (err) {
      setMessage({ type: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (!view) {
    return (
      <main className="page page-wide">
        <CurriculumNav active="editors" manager />
        {message ? <div className="alert alert-error">{message.text}</div> : <p className="text-muted">読み込み中...</p>}
      </main>
    );
  }

  const isAdmin = view.standing === "admin";
  const leads = view.editors.filter((e) => e.role === "lead");
  const members = view.editors.filter((e) => e.role === "member");
  const registered = new Set(view.editors.map((e) => e.employeeId));
  const canRemove = (e: Editor) => isAdmin || (e.role === "member" && !!view.me && e.addedByEmployeeId === view.me);

  const row = (e: Editor) => (
    <li key={e.employeeId} className="ed-row">
      <span>
        <b>{e.name}</b>
        {e.addedBy && <span className="text-muted ed-by">{e.addedBy}さんが指定</span>}
      </span>
      {canRemove(e) && (
        <button type="button" className="btn btn-outline btn-sm" onClick={() => remove(e)} disabled={busy} aria-label={`${e.name}さんを外す`}>
          外す
        </button>
      )}
    </li>
  );

  return (
    <main className="page page-wide">
      <CurriculumNav active="editors" manager />
      <h1 style={{ marginBottom: 4 }}>カリキュラムを作れる人</h1>
      <p className="text-muted" style={{ marginTop: 0 }}>
        ここに入っている人は、管理者でなくても「② カリキュラムを組む」「③ 招待する」「④ 進み具合を確認する」を使えます。管理画面(採用テストの結果など)は見えません。
      </p>
      {message && <div className={`alert ${message.type === "error" ? "alert-error" : "alert-success"}`}>{message.text}</div>}

      <section className="card" style={{ marginBottom: 16 }}>
        <h2 style={{ margin: "0 0 4px", fontSize: 17 }}>まとめ役(管理者が指定)</h2>
        <p className="text-muted" style={{ margin: "0 0 8px", fontSize: 14 }}>
          メンバーを指定できる人です。自分が指定したメンバーは自分で外せます。
        </p>
        {leads.length === 0 ? <p className="text-muted">まだいません。</p> : <ul className="ed-list">{leads.map(row)}</ul>}
        {isAdmin && <AddBox label="まとめ役" employees={employees} registered={registered} busy={busy} onAdd={(id, n) => add(id, n, "lead")} />}
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h2 style={{ margin: "0 0 4px", fontSize: 17 }}>メンバー(まとめ役が指定)</h2>
        <p className="text-muted" style={{ margin: "0 0 8px", fontSize: 14 }}>
          カリキュラムの作業を任せる人です。メンバーが、さらに別の人を指定することはできません。
        </p>
        {members.length === 0 ? <p className="text-muted">まだいません。</p> : <ul className="ed-list">{members.map(row)}</ul>}
        <AddBox label="メンバー" employees={employees} registered={registered} busy={busy} onAdd={(id, n) => add(id, n, "member")} />
      </section>

      <section className="card">
        <h2 style={{ margin: "0 0 8px", fontSize: 17 }}>記録</h2>
        {view.log.length === 0 ? (
          <p className="text-muted" style={{ marginBottom: 0 }}>まだ記録はありません。</p>
        ) : (
          <ul className="ed-log">
            {view.log.map((l, i) => (
              <li key={i}>
                <span className="ed-when">{when(l.createdAt)}</span>
                {l.actorName} が {l.targetName} を{ROLE_LABEL[l.role]}
                {l.action === "add" ? "に追加" : "から外した"}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
