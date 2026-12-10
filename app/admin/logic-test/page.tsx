"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/browser";

interface Candidate {
  id: string;
  name: string;
  email: string;
  invite_token: string;
  created_at: string;
}

interface SessionRow {
  id: string;
  candidate_id: string;
  status: "not_started" | "in_progress" | "completed";
  started_at: string | null;
  completed_at: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  not_started: "未受験",
  in_progress: "受験中",
  completed: "完了",
};

const STATUS_BADGE: Record<string, string> = {
  not_started: "badge-muted",
  in_progress: "badge-progress",
  completed: "badge-done",
};

export default function LogicTestAdminPage() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [registering, setRegistering] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  async function authHeader() {
    const { data } = await supabaseBrowser.auth.getSession();
    return { authorization: `Bearer ${data.session?.access_token ?? ""}` };
  }

  async function load() {
    setLoading(true);
    setError(null);
    const headers = await authHeader();
    const res = await fetch("/api/logic-admin/candidates", { headers });
    const data = (await res.json()) as {
      error?: string;
      candidates?: Candidate[];
      sessions?: SessionRow[];
    };
    if (!res.ok) {
      setError(data.error ?? "読み込みに失敗しました。");
      setLoading(false);
      return;
    }
    setCandidates(data.candidates ?? []);
    setSessions(data.sessions ?? []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleRegister() {
    if (!name || !email) {
      setRegisterError("氏名とメールアドレスを入力してください。");
      return;
    }
    setRegistering(true);
    setRegisterError(null);
    const headers = await authHeader();
    const res = await fetch("/api/logic-admin/candidates", {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ name, email }),
    });
    setRegistering(false);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setRegisterError(data.error ?? "登録に失敗しました。");
      return;
    }
    setName("");
    setEmail("");
    await load();
  }

  function sessionFor(candidateId: string) {
    return sessions.find((s) => s.candidate_id === candidateId);
  }

  function inviteLink(token: string) {
    if (typeof window === "undefined") return "";
    return `${window.location.origin}/logic-exam/${token}`;
  }

  async function copyLink(token: string) {
    const link = inviteLink(token);
    try {
      await navigator.clipboard.writeText(link);
      alert("リンクをコピーしました。");
    } catch {
      prompt("以下のリンクをコピーしてください", link);
    }
  }

  return (
    <main className="page page-wide">
      <div className="page-head">
        <div>
          <h1>ロジカルテストだけ送る</h1>
          <p>ロジカルシンキング適性テストだけを受けてもらう人を登録し、招待リンクを発行します。</p>
        </div>
      </div>

      <p className="text-muted" style={{ fontSize: 13, margin: "-8px 0 16px" }}>
        ふだんは「候補者一覧」で候補者を招待すると、両方のテストのリンクが同時にできます。この画面は、ロジカルテストだけを受けてもらう場合に使います。
      </p>

      <div className="section" style={{ marginBottom: 0 }}>
        <div className="list-card">
          <div className="list-tools">
            <span style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap" }}>登録する</span>
            <input type="text" placeholder="氏名" aria-label="氏名" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: "1 1 160px", maxWidth: 220 }} />
            <input type="email" placeholder="メールアドレス" aria-label="メールアドレス" value={email} onChange={(e) => setEmail(e.target.value)} style={{ flex: "1 1 220px", maxWidth: 300 }} />
            <button onClick={handleRegister} disabled={registering} className="btn btn-primary btn-sm">
              {registering ? "登録中..." : "登録してリンクを作る"}
            </button>
          </div>
          {registerError && (
            <div style={{ padding: "12px 14px 0" }}>
              <div className="alert alert-error">{registerError}</div>
            </div>
          )}
          {loading ? (
            <p className="text-muted" style={{ padding: 16, margin: 0 }}>読み込み中...</p>
          ) : error ? (
            <div className="alert alert-error" style={{ margin: 14 }}>{error}</div>
          ) : candidates.length === 0 ? (
            <div className="table-empty">候補者が登録されていません。</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>氏名</th>
                    <th>メールアドレス</th>
                    <th>状況</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {candidates.map((c) => {
                    const session = sessionFor(c.id);
                    const status = session?.status ?? "not_started";
                    return (
                      <tr key={c.id}>
                        <td>{c.name}</td>
                        <td>{c.email}</td>
                        <td>
                          <span className={`badge ${STATUS_BADGE[status]}`}>
                            {STATUS_LABEL[status]}
                          </span>
                        </td>
                        <td>
                          <button
                            onClick={() => copyLink(c.invite_token)}
                            className="btn btn-outline btn-sm"
                          >
                            招待リンクをコピー
                          </button>
                          {status === "completed" && session && (
                            <Link
                              href={`/admin/logic-test/report/${session.id}`}
                              className="btn btn-gold btn-sm"
                              style={{ marginLeft: 8 }}
                            >
                              レポートを見る
                            </Link>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}