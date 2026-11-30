"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { formatMbti } from "@/lib/mbti";
import { STRENGTHS_DOMAINS } from "@/lib/strengths";
import {
  BirthdateInput,
  EditSheet,
  Field,
  FieldErrors,
  MisplacedDateHint,
  focusFirstError,
} from "@/components/AdminFormKit";

interface EmployeeRow {
  id: string;
  name: string;
  email: string | null;
  department: string | null;
  position: string | null;
  manager_id: string | null;
  birthdate: string | null;
  mbti: string | null;
  notes: string | null;
  strengths: string[] | null;
  strengths_requested_at: string | null;
  invited_by: string | null;
  created_at: string;
}

interface LogicCandidateRow {
  id: string;
  employee_id: string | null;
  invite_token: string;
  created_at: string;
  invited_by: string | null;
}

interface LogicSessionRow {
  id: string;
  candidate_id: string;
  status: string;
}

const LOGIC_STATUS_DOT: Record<string, string> = {
  not_issued: "⚫",
  not_started: "⚪",
  in_progress: "🟡",
  completed: "🟢",
};
const LOGIC_STATUS_TEXT: Record<string, string> = {
  not_issued: "未発行",
  not_started: "未受験",
  in_progress: "受験中",
  completed: "採点済",
};

const STRENGTHS_STATUS_DOT: Record<string, string> = {
  not_requested: "⚫",
  requested: "🟡",
  done: "🟢",
};
const STRENGTHS_STATUS_TEXT: Record<string, string> = {
  not_requested: "未依頼",
  requested: "依頼済み・未受験",
  done: "受験済み",
};
const GALLUP_URL = "https://www.gallup.com/cliftonstrengths";

const MBTI_TYPES = [
  { code: "INTJ", name: "建築家" },
  { code: "INTP", name: "論理学者" },
  { code: "ENTJ", name: "指揮官" },
  { code: "ENTP", name: "討論者" },
  { code: "INFJ", name: "提唱者" },
  { code: "INFP", name: "仲介者" },
  { code: "ENFJ", name: "主人公" },
  { code: "ENFP", name: "広報運動家" },
  { code: "ISTJ", name: "管理者" },
  { code: "ISFJ", name: "擁護者" },
  { code: "ESTJ", name: "幹部" },
  { code: "ESFJ", name: "領事官" },
  { code: "ISTP", name: "巨匠" },
  { code: "ISFP", name: "冒険家" },
  { code: "ESTP", name: "起業家" },
  { code: "ESFP", name: "エンターテイナー" },
];

function formatDate(iso: string | null) {
  if (!iso) return "-";
  return iso;
}

function StrengthSelects({
  values,
  onChange,
  idPrefix,
}: {
  values: string[];
  onChange: (index: number, value: string) => void;
  idPrefix: string;
}) {
  return (
    <>
      {[0, 1, 2, 3, 4].map((i) => (
        <select
          key={i}
          id={`${idPrefix}-${i}`}
          value={values[i] ?? ""}
          onChange={(e) => onChange(i, e.target.value)}
        >
          <option value="">資質{i + 1}未選択</option>
          {STRENGTHS_DOMAINS.map((d) => (
            <optgroup key={d.domain} label={d.domain}>
              {d.themes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      ))}
    </>
  );
}

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [logicCandidates, setLogicCandidates] = useState<LogicCandidateRow[]>([]);
  const [logicSessions, setLogicSessions] = useState<LogicSessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const [issuingLogicId, setIssuingLogicId] = useState<string | null>(null);
  const [copiedLogicId, setCopiedLogicId] = useState<string | null>(null);
  const [copiedStrengthsId, setCopiedStrengthsId] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [department, setDepartment] = useState("");
  const [position, setPosition] = useState("");
  const [managerId, setManagerId] = useState("");
  const [birthdate, setBirthdate] = useState("");
  const [mbti, setMbti] = useState("");
  const [notes, setNotes] = useState("");
  const [strengths, setStrengths] = useState<string[]>(["", "", "", "", ""]);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [addErrors, setAddErrors] = useState<FieldErrors>({});

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editDepartment, setEditDepartment] = useState("");
  const [editPosition, setEditPosition] = useState("");
  const [editManagerId, setEditManagerId] = useState("");
  const [editBirthdate, setEditBirthdate] = useState("");
  const [editMbti, setEditMbti] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editStrengths, setEditStrengths] = useState<string[]>(["", "", "", "", ""]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editErrors, setEditErrors] = useState<FieldErrors>({});
  const [editFormError, setEditFormError] = useState<string | null>(null);

  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
    load();
  }, []);

  async function getAccessToken(): Promise<string | null> {
    const { data } = await supabaseBrowser.auth.getSession();
    return data.session?.access_token ?? null;
  }

  async function load() {
    const token = await getAccessToken();
    if (!token) {
      setAuthError("ログインが必要です。");
      setLoading(false);
      return;
    }
    const res = await fetch("/api/admin/employees", {
      headers: { Authorization: "Bearer " + token },
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setAuthError(body.error || "データの取得に失敗しました。");
      setLoading(false);
      return;
    }
    const body = await res.json();
    setEmployees(body.employees ?? []);
    setLogicCandidates(body.logicCandidates ?? []);
    setLogicSessions(body.logicSessions ?? []);
    setLoading(false);
  }

  function nameFor(employeeId: string | null) {
    if (!employeeId) return "-";
    return employees.find((e) => e.id === employeeId)?.name ?? "-";
  }

  // 上司の連鎖を辿り、targetId(編集中の本人)に戻ってこないか確認する(循環防止)
  function wouldCreateCycle(employeeId: string, newManagerId: string): boolean {
    let currentId: string | null = newManagerId;
    const visited = new Set<string>();
    while (currentId) {
      if (currentId === employeeId) return true;
      if (visited.has(currentId)) return true;
      visited.add(currentId);
      currentId = employees.find((e) => e.id === currentId)?.manager_id ?? null;
    }
    return false;
  }

  function logicCandidateFor(employeeId: string) {
    return logicCandidates.find((lc) => lc.employee_id === employeeId);
  }

  function logicSessionFor(logicCandidateId: string) {
    return logicSessions.find((ls) => ls.candidate_id === logicCandidateId);
  }

  async function copyLogicLink(id: string, token: string) {
    const link = origin + "/logic-exam/" + token;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLogicId(id);
      setTimeout(() => setCopiedLogicId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      prompt("このリンクをコピーしてください:", link);
    }
  }

  async function issueLogicInvite(employeeId: string) {
    const token = await getAccessToken();
    if (!token) return;
    setIssuingLogicId(employeeId);
    const res = await fetch(`/api/admin/employees/${employeeId}/logic-invite`, {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
    });
    setIssuingLogicId(null);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      alert(body.error || "発行に失敗しました。");
      return;
    }
    const body = (await res.json()) as { logicInviteToken?: string };
    await load();
    if (body.logicInviteToken) {
      await copyLogicLink(employeeId, body.logicInviteToken);
    }
  }

  async function copyStrengthsRequest(e: EmployeeRow) {
    const text = `${e.name} 様\n\nストレングスファインダー(CliftonStrengths)の受検をお願いします。\n下記のGallup公式サイトから受検し、結果(上位5つの資質)を人事担当までご連絡ください。\n\n${GALLUP_URL}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      prompt("この内容をコピーしてください:", text);
    }
    setCopiedStrengthsId(e.id);
    setTimeout(() => setCopiedStrengthsId((cur) => (cur === e.id ? null : cur)), 2000);
    const token = await getAccessToken();
    if (!token) return;
    await fetch(`/api/admin/employees/${e.id}/strengths-request`, {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
    });
    await load();
  }

  async function handleAdd() {
    setAddError(null);
    const errs: FieldErrors = {};
    if (!name.trim()) errs.name = "氏名を入力してください。";
    if (!birthdate) errs.birthdate = "生年月日を選んでください(占いの計算に必要です)。";
    if (!mbti) errs.mbti = "MBTIを選んでください(総合レポートの相性診断に必要です)。";
    setAddErrors(errs);
    if (Object.keys(errs).length > 0) {
      setAddError("赤くなっている欄を入力してください。");
      focusFirstError(errs, [
        { key: "name", id: "emp-name" },
        { key: "birthdate", id: "emp-birthdate" },
        { key: "mbti", id: "emp-mbti" },
      ]);
      return;
    }
    const token = await getAccessToken();
    if (!token) {
      setAddError("ログインが必要です。");
      return;
    }
    setAdding(true);
    const res = await fetch("/api/admin/employees", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({
        name: name.trim(),
        email: email || null,
        department: department || null,
        position: position || null,
        manager_id: managerId || null,
        birthdate: birthdate || null,
        mbti: mbti || null,
        notes: notes || null,
        strengths: strengths.filter(Boolean),
      }),
    });
    setAdding(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setAddError(body.error || "登録に失敗しました。");
      return;
    }
    setName("");
    setEmail("");
    setDepartment("");
    setPosition("");
    setManagerId("");
    setBirthdate("");
    setMbti("");
    setNotes("");
    setStrengths(["", "", "", "", ""]);
    setAddErrors({});
    await load();
  }

  function startEdit(e: EmployeeRow) {
    setEditingId(e.id);
    setEditErrors({});
    setEditFormError(null);
    setEditName(e.name);
    setEditEmail(e.email ?? "");
    setEditDepartment(e.department ?? "");
    setEditPosition(e.position ?? "");
    setEditManagerId(e.manager_id ?? "");
    setEditBirthdate(e.birthdate ?? "");
    setEditMbti(e.mbti ?? "");
    setEditNotes(e.notes ?? "");
    const existing = e.strengths ?? [];
    setEditStrengths([0, 1, 2, 3, 4].map((i) => existing[i] ?? ""));
  }

  function cancelEdit() {
    setEditingId(null);
  }

  async function saveEdit(id: string) {
    const token = await getAccessToken();
    if (!token) {
      setEditFormError("ログインが切れています。ページを読み込み直してください。");
      return;
    }
    setEditFormError(null);
    const errs: FieldErrors = {};
    if (!editName.trim()) errs.name = "氏名を入力してください。";
    if (editManagerId && wouldCreateCycle(id, editManagerId))
      errs.manager = "この上司にすると、上司のつながりが一周してしまいます。別の人を選んでください。";
    if (!editBirthdate) errs.birthdate = "生年月日を選んでください(占いの計算に必要です)。";
    if (!editMbti) errs.mbti = "MBTIを選んでください(総合レポートの相性診断に必要です)。";
    setEditErrors(errs);
    if (Object.keys(errs).length > 0) {
      setEditFormError("赤くなっている欄を直してから、もう一度「保存する」を押してください。");
      focusFirstError(errs, [
        { key: "name", id: "edit-name" },
        { key: "manager", id: "edit-manager" },
        { key: "birthdate", id: "edit-birthdate" },
        { key: "mbti", id: "edit-mbti" },
      ]);
      return;
    }
    setSavingEdit(true);
    const res = await fetch(`/api/admin/employees/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({
        name: editName.trim(),
        email: editEmail || null,
        department: editDepartment || null,
        position: editPosition || null,
        manager_id: editManagerId || null,
        birthdate: editBirthdate || null,
        mbti: editMbti || null,
        notes: editNotes || null,
        strengths: editStrengths.filter(Boolean),
      }),
    });
    setSavingEdit(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setEditFormError(body.error || "更新に失敗しました。");
      return;
    }
    setEditingId(null);
    await load();
  }

  async function deleteEmployee(e: EmployeeRow) {
    if (!confirm(`${e.name} さんを削除します。よろしいですか？`)) return;
    const token = await getAccessToken();
    if (!token) return;
    setDeletingId(e.id);
    const res = await fetch(`/api/admin/employees/${e.id}`, {
      method: "DELETE",
      headers: { Authorization: "Bearer " + token },
    });
    setDeletingId(null);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      alert(body.error || "削除に失敗しました。");
      return;
    }
    await load();
  }

  if (loading) {
    return (
      <main className="page">
        <p className="text-muted">読み込み中...</p>
      </main>
    );
  }

  if (authError) {
    return (
      <main className="page page-narrow">
        <div className="card">
          <div className="alert alert-error" style={{ marginBottom: 12 }}>
            {authError}
          </div>
          <a href="/admin/login" className="btn btn-outline">
            ログイン画面へ
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="page page-wide">
      <div className="page-header">
        <a href="/admin" className="text-muted" style={{ fontSize: 13 }}>
          ← ダッシュボードへ戻る
        </a>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
          <div>
            <h1 style={{ marginTop: 8 }}>社員管理</h1>
            <p>社員の基本情報とMBTIを登録します。総合レポートで使用します。</p>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <a href="/admin/training" className="btn btn-outline btn-sm">
              分野別社内テスト
            </a>
            <a href="/admin/employees/roles" className="btn btn-outline btn-sm">
              職種別 適性マップ
            </a>
            <a href="/admin/employees/network" className="btn btn-outline btn-sm">
              相性の相関図
            </a>
            <a href="/admin/employees/org-chart" className="btn btn-outline btn-sm">
              組織図
            </a>
            <a href="/admin/employees/assignment" className="btn btn-outline btn-sm">
              配属シミュレーション
            </a>
          </div>
        </div>
      </div>

      <div className="section">
        <div className="section-title">
          <span className="dot" />
          <h2>社員の登録</h2>
        </div>
        <div className="card">
          <div className="kit-grid" style={{ marginBottom: 16 }}>
            <Field id="emp-name" label="氏名" required error={addErrors.name}>
              <input
                id="emp-name"
                type="text"
                placeholder="例: 山田 太郎"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field id="emp-email" label="メールアドレス" error={addErrors.email}>
              <input
                id="emp-email"
                type="email"
                placeholder="例: taro@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field id="emp-department" label="部署">
              <input
                id="emp-department"
                type="text"
                placeholder="例: 営業部"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              />
              <MisplacedDateHint
                value={department}
                birthdateId="emp-birthdate"
                onMove={(d) => {
                  setBirthdate(d);
                  setDepartment("");
                }}
              />
            </Field>
            <Field id="emp-position" label="役職">
              <input
                id="emp-position"
                type="text"
                placeholder="例: 課長"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
              />
              <MisplacedDateHint
                value={position}
                birthdateId="emp-birthdate"
                onMove={(d) => {
                  setBirthdate(d);
                  setPosition("");
                }}
              />
            </Field>
            <Field id="emp-manager" label="上司">
              <select id="emp-manager" value={managerId} onChange={(e) => setManagerId(e.target.value)}>
                <option value="">未選択</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="emp-birthdate" label="生年月日(占いの計算に使用)" required error={addErrors.birthdate}>
              <BirthdateInput id="emp-birthdate" value={birthdate} onChange={setBirthdate} />
            </Field>
            <Field id="emp-mbti" label="MBTI" required error={addErrors.mbti}>
              <select id="emp-mbti" value={mbti} onChange={(e) => setMbti(e.target.value)}>
                <option value="">未選択</option>
                {MBTI_TYPES.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.code}({t.name})
                  </option>
                ))}
              </select>
            </Field>
            <Field id="emp-notes" label="メモ">
              <input
                id="emp-notes"
                type="text"
                placeholder="例: 配属・特記事項など"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <MisplacedDateHint
                value={notes}
                birthdateId="emp-birthdate"
                onMove={(d) => {
                  setBirthdate(d);
                  setNotes("");
                }}
              />
            </Field>
            <Field id="emp-strength-0" label="ストレングスファインダー 上位5資質" wide>
              <div className="kit-strengths">
                <StrengthSelects
                  values={strengths}
                  onChange={(i, v) =>
                    setStrengths((prev) => prev.map((p, idx) => (idx === i ? v : p)))
                  }
                  idPrefix="emp-strength"
                />
              </div>
            </Field>
          </div>
          {addError && <div className="alert alert-error" style={{ marginBottom: 12 }}>{addError}</div>}
          <button onClick={handleAdd} disabled={adding} className="btn btn-primary">
            {adding ? "登録中..." : "社員を追加"}
          </button>
        </div>
      </div>

      <div className="section" style={{ marginBottom: 0 }}>
        <div className="section-title">
          <span className="dot" />
          <h2>社員一覧</h2>
        </div>
        <div className="card" style={{ padding: 0 }}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>氏名</th>
                  <th>部署</th>
                  <th>役職</th>
                  <th>上司</th>
                  <th>生年月日</th>
                  <th>MBTI</th>
                  <th>ロジカルテスト</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {employees.map((e) => {
                  return (
                    <tr key={e.id} style={editingId === e.id ? { background: "#fff8e1" } : undefined}>
                      <td style={{ fontWeight: 500 }}>
                        {e.name}
                        {e.strengths && e.strengths.length > 0 ? (
                          <div className="text-muted" style={{ fontSize: 11, fontWeight: 400 }}>
                            {e.strengths.join(", ")}
                          </div>
                        ) : (
                          <div style={{ fontWeight: 400, marginTop: 2 }}>
                            <span style={{ fontSize: 11 }}>
                              {e.strengths_requested_at
                                ? STRENGTHS_STATUS_DOT.requested
                                : STRENGTHS_STATUS_DOT.not_requested}{" "}
                              {e.strengths_requested_at
                                ? STRENGTHS_STATUS_TEXT.requested
                                : STRENGTHS_STATUS_TEXT.not_requested}
                            </span>
                            <button
                              onClick={() => copyStrengthsRequest(e)}
                              className="btn btn-outline btn-sm"
                              style={{ marginLeft: 6, padding: "0 6px", fontSize: 11 }}
                            >
                              {copiedStrengthsId === e.id ? "コピーしました" : "受検依頼をコピー"}
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="text-muted">{e.department || "-"}</td>
                      <td className="text-muted">{e.position || "-"}</td>
                      <td className="text-muted">{nameFor(e.manager_id)}</td>
                      <td className="text-muted">{formatDate(e.birthdate)}</td>
                      <td className="text-muted">{e.mbti ? formatMbti(e.mbti) : "-"}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {(() => {
                          const lc = logicCandidateFor(e.id);
                          const ls = lc ? logicSessionFor(lc.id) : null;
                          const status = !lc ? "not_issued" : ls?.status ?? "not_started";
                          return (
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <span style={{ fontSize: 13 }}>
                                {LOGIC_STATUS_DOT[status]} {LOGIC_STATUS_TEXT[status]}
                              </span>
                              {!lc ? (
                                <button
                                  onClick={() => issueLogicInvite(e.id)}
                                  disabled={issuingLogicId === e.id}
                                  className="btn btn-outline btn-sm"
                                >
                                  {issuingLogicId === e.id
                                    ? "発行中..."
                                    : copiedLogicId === e.id
                                    ? "コピーしました"
                                    : "招待を発行"}
                                </button>
                              ) : (
                                <>
                                  <button
                                    onClick={() => copyLogicLink(e.id, lc.invite_token)}
                                    className="btn btn-outline btn-sm"
                                  >
                                    {copiedLogicId === e.id ? "コピーしました" : "リンクをコピー"}
                                  </button>
                                  {status === "completed" && ls && (
                                    <a
                                      href={"/admin/logic-test/report/" + ls.id}
                                      className="btn btn-outline btn-sm"
                                    >
                                      詳細レポート
                                    </a>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <a href={"/admin/employees/" + e.id} className="btn btn-gold btn-sm">
                          総合レポート
                        </a>
                        <button
                          onClick={() => startEdit(e)}
                          className="btn btn-outline btn-sm"
                          style={{ marginLeft: 4 }}
                        >
                          編集
                        </button>
                        <button
                          onClick={() => deleteEmployee(e)}
                          disabled={deletingId === e.id}
                          className="btn btn-outline btn-sm"
                          style={{ marginLeft: 4, color: "var(--color-error)" }}
                        >
                          {deletingId === e.id ? "削除中..." : "削除"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {employees.length === 0 && (
              <div className="table-empty">まだ社員が登録されていません。</div>
            )}
          </div>
        </div>
      </div>

      {editingId && (() => {
        const target = employees.find((x) => x.id === editingId);
        if (!target) return null;
        return (
          <EditSheet
            title={`${target.name} さんを編集`}
            onCancel={cancelEdit}
            onSave={() => saveEdit(target.id)}
            saving={savingEdit}
            error={editFormError}
          >
            <div className="kit-grid">
              <Field id="edit-name" label="氏名" required error={editErrors.name}>
                <input
                  id="edit-name"
                  type="text"
                  value={editName}
                  onChange={(ev) => setEditName(ev.target.value)}
                />
              </Field>
              <Field id="edit-email" label="メールアドレス">
                <input
                  id="edit-email"
                  type="email"
                  placeholder="例: taro@example.com"
                  value={editEmail}
                  onChange={(ev) => setEditEmail(ev.target.value)}
                />
              </Field>
              <Field id="edit-department" label="部署">
                <input
                  id="edit-department"
                  type="text"
                  placeholder="例: 営業部"
                  value={editDepartment}
                  onChange={(ev) => setEditDepartment(ev.target.value)}
                />
                <MisplacedDateHint
                  value={editDepartment}
                  birthdateId="edit-birthdate"
                  onMove={(d) => {
                    setEditBirthdate(d);
                    setEditDepartment("");
                    setEditErrors((prev) => ({ ...prev, birthdate: "" }));
                  }}
                />
              </Field>
              <Field id="edit-position" label="役職">
                <input
                  id="edit-position"
                  type="text"
                  placeholder="例: 課長"
                  value={editPosition}
                  onChange={(ev) => setEditPosition(ev.target.value)}
                />
                <MisplacedDateHint
                  value={editPosition}
                  birthdateId="edit-birthdate"
                  onMove={(d) => {
                    setEditBirthdate(d);
                    setEditPosition("");
                    setEditErrors((prev) => ({ ...prev, birthdate: "" }));
                  }}
                />
              </Field>
              <Field id="edit-manager" label="上司" error={editErrors.manager}>
                <select
                  id="edit-manager"
                  value={editManagerId}
                  onChange={(ev) => setEditManagerId(ev.target.value)}
                >
                  <option value="">未選択</option>
                  {employees
                    .filter((other) => other.id !== target.id)
                    .map((other) => (
                      <option key={other.id} value={other.id}>
                        {other.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field id="edit-birthdate" label="生年月日(占いの計算に使用)" required error={editErrors.birthdate}>
                <BirthdateInput
                  id="edit-birthdate"
                  value={editBirthdate}
                  onChange={(v) => {
                    setEditBirthdate(v);
                    if (v) setEditErrors((prev) => ({ ...prev, birthdate: "" }));
                  }}
                />
              </Field>
              <Field id="edit-mbti" label="MBTI" required error={editErrors.mbti}>
                <select
                  id="edit-mbti"
                  value={editMbti}
                  onChange={(ev) => {
                    setEditMbti(ev.target.value);
                    if (ev.target.value) setEditErrors((prev) => ({ ...prev, mbti: "" }));
                  }}
                >
                  <option value="">未選択</option>
                  {MBTI_TYPES.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.code}({t.name})
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="edit-notes" label="メモ">
                <input
                  id="edit-notes"
                  type="text"
                  placeholder="例: 配属・特記事項など"
                  value={editNotes}
                  onChange={(ev) => setEditNotes(ev.target.value)}
                />
                <MisplacedDateHint
                  value={editNotes}
                  birthdateId="edit-birthdate"
                  onMove={(d) => {
                    setEditBirthdate(d);
                    setEditNotes("");
                    setEditErrors((prev) => ({ ...prev, birthdate: "" }));
                  }}
                />
              </Field>
              <Field id={`edit-strength-${target.id}-0`} label="ストレングスファインダー 上位5資質" wide>
                <div className="kit-strengths">
                  <StrengthSelects
                    values={editStrengths}
                    onChange={(i, v) =>
                      setEditStrengths((prev) => prev.map((p, idx) => (idx === i ? v : p)))
                    }
                    idPrefix={`edit-strength-${target.id}`}
                  />
                </div>
              </Field>
            </div>
          </EditSheet>
        );
      })()}
    </main>
  );
}