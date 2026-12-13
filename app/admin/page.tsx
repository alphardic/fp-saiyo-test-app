"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import StatusPill from "@/components/StatusPill";
import { formatMbti, MBTI_TYPES } from "@/lib/mbti";
import { STRENGTHS_DOMAINS } from "@/lib/strengths";
import {
  BirthdateInput,
  EditSheet,
  Field,
  FieldErrors,
  focusFirstError,
} from "@/components/AdminFormKit";

interface SessionRow {
  id: string;
  status: string;
  submitted_at: string | null;
  candidate_id: string;
  candidates: { name: string; email: string } | null;
}

interface CandidateRow {
  id: string;
  name: string;
  email: string;
  invite_token: string;
  created_at: string;
  age: number | null;
  fp_experience: string | null;
  fp_license: string | null;
  fp_affiliation: string | null;
  invited_by: string | null;
  birthdate: string | null;
  hired_employee_id: string | null;
  strengths: string[] | null;
  strengths_requested_at: string | null;
  follow_up_stopped_at?: string | null;
  follow_up_stopped_by?: string | null;
  selection_result?: "rejected" | "declined" | null;
  selection_result_at?: string | null;
  selection_result_by?: string | null;
}

interface LogicCandidateRow {
  id: string;
  main_candidate_id: string | null;
  invite_token: string;
  mbti: string | null;
  created_at: string;
  invited_by: string | null;
}

interface LogicSessionRow {
  id: string;
  candidate_id: string;
  status: string;
}

const FP_EXPERIENCE_OPTIONS = ["未経験", "経験者"];
const FP_LICENSE_OPTIONS = ["なし", "3級", "2級", "1級", "AFP", "CFP"];
const FP_AFFILIATION_OPTIONS = ["非FP", "他社FP", "当社FP"];

const MAIN_STATUS_DOT: Record<string, string> = {
  not_started: "⚪",
  in_progress: "🟡",
  submitted: "🟠",
  graded: "🟢",
};
const MAIN_STATUS_TEXT: Record<string, string> = {
  not_started: "未受験",
  in_progress: "受験中",
  submitted: "採点待ち",
  graded: "採点済",
};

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

/** 招待から何日たっても未完了なら「フォローが必要」とみなすか */
const FOLLOW_UP_AFTER_DAYS = 3;

function daysSince(iso: string): number {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

/** 今日から n 日後の日付(日本時間)を "10月28日" の形で返す */
function jpDateAfterDays(n: number): string {
  return new Date(Date.now() + n * 86400000).toLocaleDateString("ja-JP", {
    month: "long",
    day: "numeric",
    timeZone: "Asia/Tokyo",
  });
}

const CompactStatus = StatusPill;

/** 選択肢が少ない項目を、押して選ぶボタンで出す */
function Segmented({ id, value, options, onChange }: { id: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <div className="seg" id={id} role="radiogroup">
      {["", ...options].map((o) => (
        <button key={o || "none"} type="button" role="radio" aria-checked={value === o} className={value === o ? "on" : undefined} onClick={() => onChange(o)}>
          {o || "未選択"}
        </button>
      ))}
    </div>
  );
}

/** 選考の段階(2026-12-12 田中さん 13C)。入社した人は社員管理に出し、候補者一覧には出さない(14B) */
type Stage = "active" | "testing" | "deciding" | "closed";
const STAGE_TABS: { key: Stage; label: string }[] = [
  { key: "active", label: "いま対応する人" },
  { key: "testing", label: "選考中" },
  { key: "deciding", label: "判断待ち" },
  { key: "closed", label: "見送り" },
];

/** 「選考中」のタブの中で、金融リテラシーテストの状態でさらに絞り込む */
type StatusFilter = "all" | "not_started" | "in_progress" | "submitted";
const STATUS_FILTERS: { key: StatusFilter; label: string; color?: string }[] = [
  { key: "all", label: "選考中すべて" },
  { key: "not_started", label: "未受験", color: "#9aa3b2" },
  { key: "in_progress", label: "受験中", color: "#d9a400" },
  { key: "submitted", label: "採点待ち", color: "#e07a2a" },
];

/** 一覧の「結果」欄で選ぶもの(15A) */
const RESULT_LABEL: Record<string, string> = { "": "未決定", rejected: "不採用", declined: "辞退", hired: "入社" };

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

function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * 管理者向けダッシュボード。
 * データ取得・候補者登録はサーバー側API(/api/admin/*)経由で行う
 * (RLS越しの直接アクセスがSupabase側のJWT検証の問題で不安定なため)。
 */
export default function AdminDashboardPage() {
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  const [logicCandidates, setLogicCandidates] = useState<LogicCandidateRow[]>([]);
  const [logicSessions, setLogicSessions] = useState<LogicSessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [age, setAge] = useState("");
  const [fpExperience, setFpExperience] = useState("");
  const [fpLicense, setFpLicense] = useState("");
  const [fpAffiliation, setFpAffiliation] = useState("");
  const [birthdate, setBirthdate] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [addErrors, setAddErrors] = useState<FieldErrors>({});

  const [origin, setOrigin] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedLogicId, setCopiedLogicId] = useState<string | null>(null);
  const [copiedStrengthsId, setCopiedStrengthsId] = useState<string | null>(null);
  const [copiedFollowUpId, setCopiedFollowUpId] = useState<string | null>(null);
  const [issuingLogicId, setIssuingLogicId] = useState<string | null>(null);
  const [gradingId, setGradingId] = useState<string | null>(null);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [hiringId, setHiringId] = useState<string | null>(null);
  const [hireError, setHireError] = useState<string | null>(null);
  const [remindingKey, setRemindingKey] = useState<string | null>(null);
  const [remindResult, setRemindResult] = useState<{ key: string; ok: boolean; message: string } | null>(null);
  const [editingMbtiId, setEditingMbtiId] = useState<string | null>(null);
  const [editMbti, setEditMbti] = useState("");
  const [savingMbti, setSavingMbti] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showInviteList, setShowInviteList] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);

  const [myRole, setMyRole] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showFollow, setShowFollow] = useState(false);
  const [showStopped, setShowStopped] = useState(false);
  const [followSavingId, setFollowSavingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [stageTab, setStageTab] = useState<Stage>("active");
  const [resultSavingId, setResultSavingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editAge, setEditAge] = useState("");
  const [editFpExperience, setEditFpExperience] = useState("");
  const [editFpLicense, setEditFpLicense] = useState("");
  const [editFpAffiliation, setEditFpAffiliation] = useState("");
  const [editBirthdate, setEditBirthdate] = useState("");
  const [editStrengths, setEditStrengths] = useState<string[]>(["", "", "", "", ""]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editErrors, setEditErrors] = useState<FieldErrors>({});
  const [editFormError, setEditFormError] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
    load();
    loadMyRole();
  }, []);

  async function loadMyRole() {
    const token = await getAccessToken();
    if (!token) return;
    const res = await fetch("/api/admin/me", {
      headers: { Authorization: "Bearer " + token },
    });
    if (!res.ok) return;
    const body = await res.json();
    setMyRole(body.role ?? null);
  }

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
    const res = await fetch("/api/admin/dashboard", {
      headers: { Authorization: "Bearer " + token },
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setAuthError(
        body.error ||
          "データの取得に失敗しました(管理者権限が付与されているか確認してください)。"
      );
      setLoading(false);
      return;
    }
    const body = await res.json();
    setCandidates(body.candidates ?? []);
    setSessions(body.sessions ?? []);
    setLogicCandidates(body.logicCandidates ?? []);
    setLogicSessions(body.logicSessions ?? []);
    setLoading(false);
  }

  async function handleAddCandidate() {
    setAddError(null);
    const errs: FieldErrors = {};
    if (!name.trim()) errs.name = "氏名を入力してください。";
    if (!email.trim()) errs.email = "メールアドレスを入力してください。";
    if (!birthdate) errs.birthdate = "生年月日を選んでください(占いの計算に使用します)。";
    setAddErrors(errs);
    if (Object.keys(errs).length > 0) {
      setAddError("赤くなっている欄を入力してください。");
      focusFirstError(errs, [
        { key: "name", id: "cand-name" },
        { key: "email", id: "cand-email" },
        { key: "birthdate", id: "cand-birthdate" },
      ]);
      return;
    }
    const token = await getAccessToken();
    if (!token) {
      setAddError("ログインが必要です。");
      return;
    }
    setAdding(true);
    const res = await fetch("/api/admin/candidates", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({
        name,
        email,
        age: age === "" ? null : Number(age),
        fpExperience: fpExperience || null,
        fpLicense: fpLicense || null,
        fpAffiliation: fpAffiliation || null,
        birthdate: birthdate || null,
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
    setAge("");
    setFpExperience("");
    setFpLicense("");
    setFpAffiliation("");
    setBirthdate("");
    setAddErrors({});
    setShowAdd(false);
    await load();
  }

  async function gradeSession(sessionId: string) {
    setGradeError(null);
    const token = await getAccessToken();
    if (!token) {
      setGradeError("ログインが必要です。");
      return;
    }
    setGradingId(sessionId);
    const res = await fetch(`/api/admin/sessions/${sessionId}/grade`, {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
    });
    setGradingId(null);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setGradeError(body.error || "採点に失敗しました。");
      return;
    }
    await load();
  }

  function sessionFor(candidateId: string) {
    return sessions.find((s) => s.candidate_id === candidateId);
  }

  function toggleSelect(candidateId: string) {
    setSelectedIds((cur) =>
      cur.includes(candidateId) ? cur.filter((x) => x !== candidateId) : [...cur, candidateId]
    );
    setShowInviteList(false);
  }

  function selectAllNotStarted() {
    setSelectedIds(
      candidates
        .filter((c) => (sessionFor(c.id)?.status ?? "not_started") === "not_started")
        .map((c) => c.id)
    );
    setShowInviteList(false);
  }

  function clearSelection() {
    setSelectedIds([]);
    setShowInviteList(false);
  }

  /**
   * 候補者の選考の段階。
   * 見送り: 不採用・辞退を記録した人と、「もう催促しない」にした人(連絡なし)
   * 判断待ち: 金融リテラシーが採点済で、ロジカルも終わっている(または発行していない)のに、結果を決めていない人
   * 選考中: それ以外(テストを依頼した・受験中・採点待ち)
   */
  function stageOf(c: CandidateRow): Exclude<Stage, "active"> {
    if (c.selection_result || c.follow_up_stopped_at) return "closed";
    const main = sessionFor(c.id)?.status ?? "not_started";
    const lc = logicCandidateFor(c.id);
    const logic = !lc ? "not_issued" : logicSessionFor(lc.id)?.status ?? "not_started";
    if (main === "graded" && (logic === "completed" || logic === "not_issued")) return "deciding";
    return "testing";
  }
  const inList = candidates.filter((c) => !c.hired_employee_id);
  const hiredCount = candidates.length - inList.length;
  const stageCount = (k: Stage) =>
    k === "active" ? inList.filter((c) => stageOf(c) !== "closed").length : inList.filter((c) => stageOf(c) === k).length;

  async function setResult(c: CandidateRow, value: string) {
    if (value === "hired") {
      await hireCandidate(c, true);
      return;
    }
    const token = await getAccessToken();
    if (!token) return;
    setResultSavingId(c.id);
    const res = await fetch(`/api/admin/candidates/${c.id}/result`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ result: value || null }),
    });
    setResultSavingId(null);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      alert(body.error || "保存に失敗しました。");
      return;
    }
    const row = await res.json();
    setCandidates((prev) => prev.map((x) => (x.id === c.id ? { ...x, ...row } : x)));
  }

  const q = query.trim().toLowerCase();
  const visibleCandidates = inList.filter((c) => {
    const st = stageOf(c);
    if (stageTab === "active" ? st === "closed" : st !== stageTab) return false;
    if (stageTab === "testing" && statusFilter !== "all" && (sessionFor(c.id)?.status ?? "not_started") !== statusFilter) return false;
    if (q && !c.name.toLowerCase().includes(q) && !c.email.toLowerCase().includes(q)) return false;
    return true;
  });

  const canCompare =
    selectedIds.length >= 2 &&
    selectedIds.every((id) => sessionFor(id)?.status === "graded");

  function goToCompare() {
    if (!canCompare) return;
    const sessionIds = selectedIds
      .map((id) => sessionFor(id)?.id)
      .filter((v): v is string => Boolean(v));
    window.location.href =
      "/admin/compare?ids=" + sessionIds.join(",") + "&candidateIds=" + selectedIds.join(",");
  }

  function logicCandidateFor(mainCandidateId: string) {
    return logicCandidates.find((lc) => lc.main_candidate_id === mainCandidateId);
  }

  function logicSessionFor(logicCandidateId: string) {
    return logicSessions.find((ls) => ls.candidate_id === logicCandidateId);
  }

  function buildInviteListText(): string {
    const blocks: string[] = [];
    for (const id of selectedIds) {
      const cand = candidates.find((c) => c.id === id);
      if (!cand) continue;
      const mainLink = origin + "/exam/" + cand.invite_token;
      let block = `${cand.name} <${cand.email}>\n回答期限: ${jpDateAfterDays(FOLLOW_UP_AFTER_DAYS)}\n【金融リテラシーチェックテスト】(途中保存されないため、一度に最後までご回答ください)\n${mainLink}`;
      const lc = logicCandidateFor(cand.id);
      if (lc) {
        const logicLink = origin + "/logic-exam/" + lc.invite_token;
        block += `\n【ロジカルシンキング適性テスト】(目安30〜60分。後半に文章で答える設問があります)\n${logicLink}`;
      }
      blocks.push(block);
    }
    return blocks.join("\n\n");
  }

  // 招待から FOLLOW_UP_AFTER_DAYS 日たってもテストが終わっていない候補者(採用済みの人は除く)
  const followUpAll = candidates
    .filter((c) => !c.hired_employee_id && !c.selection_result)
    .map((c) => {
      const mainStatus = sessionFor(c.id)?.status ?? "not_started";
      const lc = logicCandidateFor(c.id);
      const logicStatus = !lc ? "not_issued" : logicSessionFor(lc.id)?.status ?? "not_started";
      return {
        candidate: c,
        logicCandidate: lc,
        mainStatus,
        logicStatus,
        mainPending: mainStatus === "not_started" || mainStatus === "in_progress",
        logicPending: logicStatus === "not_started" || logicStatus === "in_progress",
        days: daysSince(c.created_at),
      };
    })
    .filter((f) => (f.mainPending || f.logicPending) && f.days >= FOLLOW_UP_AFTER_DAYS)
    .sort((a, b) => a.days - b.days);
  // 「もう催促しない」にした人は、催促の一覧から外す
  const followUps = followUpAll.filter((f) => !f.candidate.follow_up_stopped_at);
  const followUpStopped = followUpAll.filter((f) => f.candidate.follow_up_stopped_at);

  async function setFollowUpStop(c: CandidateRow, stop: boolean) {
    const token = await getAccessToken();
    if (!token) return;
    setFollowSavingId(c.id);
    const res = await fetch(`/api/admin/candidates/${c.id}/follow-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ stop }),
    });
    setFollowSavingId(null);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      alert(body.error || "保存に失敗しました。");
      return;
    }
    const body = await res.json();
    setCandidates((prev) =>
      prev.map((x) =>
        x.id === c.id ? { ...x, follow_up_stopped_at: body.followUpStoppedAt, follow_up_stopped_by: body.followUpStoppedBy } : x
      )
    );
  }

  function buildFollowUpText(f: (typeof followUps)[number]): string {
    const lines = [
      `${f.candidate.name} 様`,
      "",
      "先日ご案内したテストのご回答が、まだお済みでないようでしたのでご連絡いたしました。",
      `お手数ですが、${jpDateAfterDays(FOLLOW_UP_AFTER_DAYS)}までにご回答をお願いいたします。`,
    ];
    if (f.mainPending) {
      lines.push(
        "",
        "【金融リテラシーチェックテスト】",
        "途中保存されないため、一度に最後までご回答ください。",
        origin + "/exam/" + f.candidate.invite_token
      );
    }
    if (f.logicPending && f.logicCandidate) {
      lines.push(
        "",
        "【ロジカルシンキング適性テスト】",
        "目安は30〜60分です。後半に文章で答える設問があります。回答は自動保存され、途中で閉じても同じリンクから再開できます。",
        origin + "/logic-exam/" + f.logicCandidate.invite_token
      );
    }
    lines.push("", "ご不明な点があれば、お気軽にご連絡ください。");
    return lines.join("\n");
  }

  async function copyFollowUp(f: (typeof followUps)[number]) {
    const text = buildFollowUpText(f);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFollowUpId(f.candidate.id);
      setTimeout(() => setCopiedFollowUpId((cur) => (cur === f.candidate.id ? null : cur)), 2000);
    } catch {
      prompt("この内容をコピーしてください:", text);
    }
  }

  async function copyInviteList() {
    const text = buildInviteListText();
    try {
      await navigator.clipboard.writeText(text);
      setInviteCopied(true);
      setTimeout(() => setInviteCopied(false), 2000);
    } catch {
      prompt("この内容をコピーしてください:", text);
    }
  }

  function startEdit(c: CandidateRow) {
    setEditingId(c.id);
    setEditErrors({});
    setEditFormError(null);
    setEditName(c.name);
    setEditEmail(c.email);
    setEditAge(c.age !== null ? String(c.age) : "");
    setEditFpExperience(c.fp_experience ?? "");
    setEditFpLicense(c.fp_license ?? "");
    setEditFpAffiliation(c.fp_affiliation ?? "");
    setEditBirthdate(c.birthdate ?? "");
    const existing = c.strengths ?? [];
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
    if (!editName.trim()) errs.name = "氏名は空にできません。";
    if (!editEmail.trim()) errs.email = "メールアドレスは空にできません。";
    setEditErrors(errs);
    if (Object.keys(errs).length > 0) {
      setEditFormError("赤くなっている欄を直してから、もう一度「保存する」を押してください。");
      focusFirstError(errs, [
        { key: "name", id: "cedit-name" },
        { key: "email", id: "cedit-email" },
      ]);
      return;
    }
    setSavingEdit(true);
    const res = await fetch(`/api/admin/candidates/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({
        name: editName.trim(),
        email: editEmail.trim(),
        age: editAge === "" ? null : Number(editAge),
        fpExperience: editFpExperience || null,
        fpLicense: editFpLicense || null,
        fpAffiliation: editFpAffiliation || null,
        birthdate: editBirthdate || null,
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

  async function deleteCandidate(c: CandidateRow) {
    if (!confirm(`${c.name} さんを削除します。両テストの受験データもすべて削除され、元に戻せません。よろしいですか？`)) {
      return;
    }
    const token = await getAccessToken();
    if (!token) return;
    setDeletingId(c.id);
    const res = await fetch(`/api/admin/candidates/${c.id}`, {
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

  async function hireCandidate(c: CandidateRow, fromList = false) {
    if (!confirm(`${c.name} さんを社員として登録します。よろしいですか？`)) return;
    setHireError(null);
    const token = await getAccessToken();
    if (!token) return;
    setHiringId(c.id);
    const res = await fetch(`/api/admin/candidates/${c.id}/hire`, {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
    });
    setHiringId(null);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setHireError(body.error || "入社処理に失敗しました。");
      if (fromList) alert(body.error || "入社処理に失敗しました。");
      return;
    }
    await load();
  }

  async function copyLink(id: string, token: string) {
    const link = origin + "/exam/" + token;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      prompt("このリンクをコピーしてください:", link);
    }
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

  async function copyStrengthsRequest(c: CandidateRow) {
    const text = `${c.name} 様\n\nストレングスファインダー(CliftonStrengths)の受検をお願いします。\n下記のGallup公式サイトから受検し、結果(上位5つの資質)を人事担当までご連絡ください。\n\n${GALLUP_URL}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      prompt("この内容をコピーしてください:", text);
    }
    setCopiedStrengthsId(c.id);
    setTimeout(() => setCopiedStrengthsId((cur) => (cur === c.id ? null : cur)), 2000);
    const token = await getAccessToken();
    if (!token) return;
    await fetch(`/api/admin/candidates/${c.id}/strengths-request`, {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
    });
    await load();
  }

  async function issueLogicInvite(candidateId: string) {
    const token = await getAccessToken();
    if (!token) return;
    setIssuingLogicId(candidateId);
    const res = await fetch(`/api/admin/candidates/${candidateId}/logic-invite`, {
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
      await copyLogicLink(candidateId, body.logicInviteToken);
    }
  }

  function toggleExpand(id: string) {
    setExpandedId((cur) => (cur === id ? null : id));
  }

  async function sendReminder(candidate: CandidateRow, test: "main" | "logic", url: string) {
    const key = `${candidate.id}:${test}`;
    if (!confirm(`${candidate.email} 宛にリマインドメールを送信します。よろしいですか？`)) return;
    const token = await getAccessToken();
    if (!token) return;
    setRemindingKey(key);
    setRemindResult(null);
    const res = await fetch(`/api/admin/candidates/${candidate.id}/remind`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ test, url }),
    });
    setRemindingKey(null);
    const body = await res.json().catch(() => ({}));
    setRemindResult({
      key,
      ok: res.ok,
      message: res.ok ? "リマインドメールを送信しました。" : body.error || "送信に失敗しました。",
    });
  }

  function startEditMbti(candidateId: string, currentMbti: string | null) {
    setEditingMbtiId(candidateId);
    setEditMbti(currentMbti ?? "");
  }

  async function saveMbti(candidateId: string) {
    const token = await getAccessToken();
    if (!token) return;
    setSavingMbti(true);
    const res = await fetch(`/api/admin/candidates/${candidateId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ mbti: editMbti || null }),
    });
    setSavingMbti(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      alert(body.error || "MBTIの更新に失敗しました。");
      return;
    }
    setEditingMbtiId(null);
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
      <div className="page-head">
        <div>
          <h1>候補者管理</h1>
          <p>候補者を招待して、2つのテストの受験状況を見ます。</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={() => setShowAdd(true)}>
            ＋ 候補者を招待
          </button>
        </div>
      </div>

      {showAdd && (
        <EditSheet
          title="候補者を招待"
          onCancel={() => setShowAdd(false)}
          onSave={handleAddCandidate}
          saving={adding}
          error={addError}
          saveLabel="招待してリンクを作る"
          savingLabel="登録中..."
        >
          <div className="kit-grid">
            <div className={"field" + (addErrors.name ? " field-invalid" : "")}>
              <label htmlFor="cand-name">氏名(必須)</label>
              <input id="cand-name" type="text" placeholder="山田 太郎" value={name} onChange={(e) => setName(e.target.value)} />
              {addErrors.name && <div className="field-error">⚠ {addErrors.name}</div>}
            </div>
            <div className={"field" + (addErrors.birthdate ? " field-invalid" : "")}>
              <label htmlFor="cand-birthdate">生年月日(必須)</label>
              <BirthdateInput id="cand-birthdate" value={birthdate} onChange={setBirthdate} />
              {addErrors.birthdate && <div className="field-error">⚠ {addErrors.birthdate}</div>}
            </div>
            <div className={"field kit-field-wide" + (addErrors.email ? " field-invalid" : "")}>
              <label htmlFor="cand-email">メールアドレス(必須)</label>
              <input id="cand-email" type="email" placeholder="taro@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              {addErrors.email && <div className="field-error">⚠ {addErrors.email}</div>}
            </div>
            <div className="field">
              <label htmlFor="cand-age">年齢(任意)</label>
              <input id="cand-age" type="number" min={0} placeholder="30" value={age} onChange={(e) => setAge(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="cand-fp-license">FP資格(任意)</label>
              <select id="cand-fp-license" value={fpLicense} onChange={(e) => setFpLicense(e.target.value)}>
                <option value="">未選択</option>
                {FP_LICENSE_OPTIONS.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="field kit-field-wide">
              <label htmlFor="cand-fp-exp">金融・FP実務経験(任意)</label>
              <Segmented id="cand-fp-exp" value={fpExperience} options={FP_EXPERIENCE_OPTIONS} onChange={setFpExperience} />
            </div>
            <div className="field kit-field-wide">
              <label htmlFor="cand-fp-affiliation">区分(任意)</label>
              <Segmented id="cand-fp-affiliation" value={fpAffiliation} options={FP_AFFILIATION_OPTIONS} onChange={setFpAffiliation} />
            </div>
          </div>
          <p className="text-muted" style={{ fontSize: 13, margin: "16px 0 0", background: "#f6f8fb", borderRadius: 8, padding: "10px 12px" }}>
            招待すると、金融リテラシーチェックテストとロジカルシンキング適性テストの2つの招待リンクができます。
          </p>
        </EditSheet>
      )}

      {followUpAll.length > 0 && (
        <div className="section" style={{ marginBottom: 16 }}>
          <div className="card" style={{ padding: 0 }}>
            <button type="button" className="follow-bar" aria-expanded={showFollow} onClick={() => setShowFollow((v) => !v)}>
              <span className={"pill " + (followUps.length > 0 ? "pill-wait" : "pill-none")}>フォローが必要</span>
              <span>
                {followUps.length > 0 ? (
                  <>
                    招待から{FOLLOW_UP_AFTER_DAYS}日たってもテストが終わっていない候補者が <b>{followUps.length}人</b> います
                  </>
                ) : (
                  <>催促が必要な候補者はいません</>
                )}
                {followUpStopped.length > 0 && <span className="text-muted">(もう催促しない人 {followUpStopped.length}人)</span>}
              </span>
              <span className="follow-toggle">{showFollow ? "閉じる ▴" : "見る ▾"}</span>
            </button>
            {showFollow && (
            <>
            <p className="text-muted" style={{ fontSize: 13, margin: 0, padding: "0 20px 8px" }}>
              「催促文をコピー」で、受験リンクと期限の入った文面をコピーできます。LINEやメールに貼り付けて送ってください。辞退した人など、もう催促しない人は「もう催促しない」にチェックを付けると、この一覧に出なくなります。
            </p>
            {followUps.length > 0 && (
            <div className="table-wrap follow-table">
              <table className="table">
                <thead>
                  <tr>
                    <th>氏名</th>
                    <th>招待した人</th>
                    <th>招待から</th>
                    <th>終わっていないテスト</th>
                    <th></th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {followUps.map((f) => (
                    <tr key={f.candidate.id} className="follow-row">
                      <td style={{ fontWeight: 500 }}>{f.candidate.name}</td>
                      <td className="text-muted">{f.candidate.invited_by ?? "記録なし"}</td>
                      <td
                        style={{
                          whiteSpace: "nowrap",
                          color: f.days >= 30 ? "var(--color-text-muted)" : "var(--color-error)",
                        }}
                      >
                        {f.days}日
                      </td>
                      <td className="text-muted">
                        {[
                          f.mainPending && `金融リテラシー(${MAIN_STATUS_TEXT[f.mainStatus]})`,
                          f.logicPending && `ロジカル(${LOGIC_STATUS_TEXT[f.logicStatus]})`,
                        ]
                          .filter(Boolean)
                          .join("、")}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <button onClick={() => copyFollowUp(f)} className="btn btn-outline btn-sm">
                          {copiedFollowUpId === f.candidate.id ? "コピーしました" : "催促文をコピー"}
                        </button>
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <label className="follow-stop">
                          <input
                            type="checkbox"
                            checked={false}
                            disabled={followSavingId === f.candidate.id}
                            onChange={() => setFollowUpStop(f.candidate, true)}
                          />
                          もう催促しない
                        </label>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
            {followUpStopped.length > 0 && (
              <div className="follow-stopped">
                <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showStopped} onClick={() => setShowStopped((v) => !v)}>
                  もう催促しない人({followUpStopped.length}人){showStopped ? " ▴" : " ▾"}
                </button>
                {showStopped && (
                  <ul>
                    {followUpStopped.map((f) => (
                      <li key={f.candidate.id}>
                        <span>
                          <b>{f.candidate.name}</b>
                          <small className="text-muted">
                            {f.candidate.follow_up_stopped_at && new Date(f.candidate.follow_up_stopped_at).toLocaleDateString("ja-JP")}
                            {f.candidate.follow_up_stopped_by ? ` ${f.candidate.follow_up_stopped_by} が設定` : ""}
                          </small>
                        </span>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={followSavingId === f.candidate.id}
                          onClick={() => setFollowUpStop(f.candidate, false)}
                        >
                          催促の一覧に戻す
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            </>
            )}
          </div>
        </div>
      )}

      <div className="section" style={{ marginBottom: 0 }}>
        <div className="list-card">
          <div className="stage-tabs" role="tablist" aria-label="選考の段階">
            {STAGE_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={stageTab === t.key}
                className={"stage-tab" + (stageTab === t.key ? " active" : "")}
                onClick={() => {
                  setStageTab(t.key);
                  setStatusFilter("all");
                }}
              >
                {t.label}
                <em>{stageCount(t.key)}</em>
              </button>
            ))}
          </div>
          {stageTab === "testing" && (
            <div className="kpis kpis-inline" role="group" aria-label="受験の状態で絞り込む">
              {STATUS_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={"kpi" + (statusFilter === f.key ? " active" : "")}
                  aria-pressed={statusFilter === f.key}
                  onClick={() => setStatusFilter(f.key)}
                >
                  <small>
                    {f.color && <i style={{ background: f.color }} />}
                    {f.label}
                  </small>
                  <b>
                    {
                      inList.filter(
                        (c) => stageOf(c) === "testing" && (f.key === "all" || (sessionFor(c.id)?.status ?? "not_started") === f.key)
                      ).length
                    }
                  </b>
                </button>
              ))}
            </div>
          )}
          <div className="list-tools">
            <input
              type="search"
              className="search"
              placeholder="名前・メールでさがす"
              aria-label="名前・メールでさがす"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button onClick={selectAllNotStarted} className="btn btn-outline btn-sm">
              未受験をまとめて選ぶ
            </button>
            <div className="grow">
              {selectedIds.length > 0 && (
                <>
                  <span>{selectedIds.length}人を選択中</span>
                  <button onClick={clearSelection} className="btn btn-ghost btn-sm">
                    選択を外す
                  </button>
                  <button onClick={() => setShowInviteList(true)} className="btn btn-outline btn-sm">
                    招待リンク一覧
                  </button>
                </>
              )}
              <button
                onClick={goToCompare}
                disabled={!canCompare}
                className="btn btn-primary btn-sm"
                title="採点済の人を2人以上選ぶと比べられます"
              >
                比較する
              </button>
            </div>
          </div>
          <div style={{ padding: gradeError || showInviteList ? "12px 14px 0" : 0 }}>
            {gradeError && <div className="alert alert-error">{gradeError}</div>}
            {showInviteList && (
              <div
                className="card"
                style={{ background: "#f7f8fa", marginTop: 0, marginBottom: 12, padding: 16, boxShadow: "none" }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 600 }}>
                    招待リンク一覧({selectedIds.length}名)
                  </span>
                  <button onClick={copyInviteList} className="btn btn-outline btn-sm">
                    {inviteCopied ? "コピーしました" : "全てコピー"}
                  </button>
                </div>
                <textarea
                  readOnly
                  value={buildInviteListText()}
                  rows={Math.max(4, selectedIds.length * 5)}
                  style={{
                    width: "100%",
                    fontFamily: "monospace",
                    fontSize: 12,
                    padding: 8,
                    boxSizing: "border-box",
                  }}
                />
              </div>
            )}
          </div>

          <div className="table-wrap cand-table-wrap" style={{ overflow: "visible", border: "none", borderRadius: 0 }}>
            <table className="table">
              <thead>
                <tr>
                  <th style={{ padding: "8px 12px" }}></th>
                  <th style={{ padding: "8px 12px" }}>氏名</th>
                  <th style={{ padding: "8px 12px" }}>属性</th>
                  <th style={{ padding: "8px 12px" }}>金融リテラシー</th>
                  <th style={{ padding: "8px 12px" }}>ロジカル</th>
                  <th style={{ padding: "8px 12px" }}>結果</th>
                  <th style={{ padding: "8px 12px" }}></th>
                </tr>
              </thead>
              <tbody>
                {visibleCandidates.length === 0 && (
                  <tr>
                    <td colSpan={7} className="table-empty">
                      {candidates.length === 0
                        ? "まだ候補者がいません。右上の「＋ 候補者を招待」から招待してください。"
                        : stageTab === "active"
                          ? "いま対応する候補者はいません。"
                          : "この中に候補者はいません。"}
                    </td>
                  </tr>
                )}
                {visibleCandidates.map((c) => {
                  const session = sessionFor(c.id);
                  const mainStatus = session?.status ?? "not_started";
                  const lc = logicCandidateFor(c.id);
                  const ls = lc ? logicSessionFor(lc.id) : null;
                  const logicStatus = !lc ? "not_issued" : ls?.status ?? "not_started";
                  const attrText =
                    [c.age !== null ? `${c.age}歳` : null, c.fp_affiliation, c.fp_experience]
                      .filter(Boolean)
                      .join("・") || "-";

                  return (
                    <>
                      <tr key={c.id} className="cand-row" style={editingId === c.id ? { height: 52, background: "#fff8e1" } : { height: 52 }}>
                        <td style={{ padding: "8px 12px" }}>
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(c.id)}
                            onChange={() => toggleSelect(c.id)}
                          />
                        </td>
                        <td style={{ padding: "8px 12px", fontWeight: 600 }}>
                          {c.name}
                          {c.hired_employee_id && (
                            <span className="pill pill-ok" style={{ marginLeft: 8, verticalAlign: "middle", height: 20, fontSize: 11 }}>
                              入社済み
                            </span>
                          )}
                          <div className="text-muted cand-email cand-list-extra" style={{ fontSize: 12, fontWeight: 400 }}>{c.email}</div>
                          {c.strengths && c.strengths.length > 0 && (
                            <div className="text-muted cand-list-extra" style={{ fontSize: 11, fontWeight: 400 }}>
                              {c.strengths.join(", ")}
                            </div>
                          )}
                        </td>
                        <td className="text-muted" style={{ padding: "8px 12px", fontSize: 12 }}>
                          {attrText}
                        </td>
                        <td style={{ padding: "8px 12px" }}>
                          <CompactStatus dot={MAIN_STATUS_DOT[mainStatus]} text={MAIN_STATUS_TEXT[mainStatus]} />
                        </td>
                        <td style={{ padding: "8px 12px" }}>
                          <CompactStatus dot={LOGIC_STATUS_DOT[logicStatus]} text={LOGIC_STATUS_TEXT[logicStatus]} />
                          {lc?.mbti && (
                            <span className="text-muted cand-list-extra" style={{ fontSize: 11, marginLeft: 6 }}>
                              {formatMbti(lc.mbti)}
                            </span>
                          )}
                        </td>
                        <td style={{ padding: "8px 12px", whiteSpace: "nowrap" }}>
                          <select
                            className="result-select"
                            aria-label={`${c.name}さんの結果`}
                            value={c.selection_result ?? ""}
                            disabled={resultSavingId === c.id || hiringId === c.id}
                            onChange={(e) => setResult(c, e.target.value)}
                          >
                            {["", "rejected", "declined", "hired"].map((v) => (
                              <option key={v} value={v}>
                                {RESULT_LABEL[v]}
                              </option>
                            ))}
                          </select>
                          {!c.selection_result && c.follow_up_stopped_at && (
                            <span className="pill pill-off" style={{ marginLeft: 6 }}>
                              連絡なし
                            </span>
                          )}
                        </td>
                        <td style={{ padding: "8px 12px", position: "relative", textAlign: "right", whiteSpace: "nowrap" }}>
                          <button
                            onClick={() => toggleExpand(c.id)}
                            className="btn btn-outline btn-sm"
                          >
                            {expandedId === c.id ? "閉じる" : "詳細"}
                          </button>
                          <button
                            onClick={() => setOpenMenuId((cur) => (cur === c.id ? null : c.id))}
                            className="btn btn-outline btn-sm"
                            style={{ marginLeft: 4, padding: "4px 10px", fontSize: 16, lineHeight: 1 }}
                            aria-label="操作メニュー"
                          >
                            ⋮
                          </button>
                          {openMenuId === c.id && (
                            <>
                              <div
                                onClick={() => setOpenMenuId(null)}
                                style={{ position: "fixed", inset: 0, zIndex: 20 }}
                              />
                              <div
                                style={{
                                  position: "absolute",
                                  top: "100%",
                                  right: 12,
                                  marginTop: 4,
                                  background: "#fff",
                                  border: "1px solid var(--color-border)",
                                  borderRadius: "var(--radius-md)",
                                  boxShadow: "var(--shadow-md)",
                                  minWidth: 120,
                                  overflow: "hidden",
                                  zIndex: 21,
                                }}
                              >
                                <button
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    startEdit(c);
                                  }}
                                  style={{
                                    display: "block",
                                    width: "100%",
                                    textAlign: "left",
                                    padding: "10px 14px",
                                    border: "none",
                                    background: "none",
                                    cursor: "pointer",
                                    fontSize: 13,
                                  }}
                                >
                                  編集
                                </button>
                                <button
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    deleteCandidate(c);
                                  }}
                                  disabled={deletingId === c.id}
                                  style={{
                                    display: "block",
                                    width: "100%",
                                    textAlign: "left",
                                    padding: "10px 14px",
                                    border: "none",
                                    background: "none",
                                    cursor: "pointer",
                                    fontSize: 13,
                                    color: "var(--color-error)",
                                  }}
                                >
                                  {deletingId === c.id ? "削除中..." : "削除"}
                                </button>
                              </div>
                            </>
                          )}
                        </td>
                      </tr>
                      {expandedId === c.id && (
                        <tr key={c.id + "-detail"} className="cand-detail">
                          <td colSpan={7} className="cand-detail-cell" style={{ background: "#f8fafc", padding: "16px 24px" }}>
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                flexWrap: "wrap",
                                gap: 8,
                                marginBottom: 12,
                              }}
                            >
                              <div className="cand-email" style={{ fontSize: 13, color: "var(--color-text-muted)" }}>
                                {c.email}
                              </div>
                              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                {c.hired_employee_id ? (
                                  <a
                                    href={"/admin/employees/" + c.hired_employee_id}
                                    className="btn btn-outline btn-sm"
                                  >
                                    入社済み(社員レポートを見る)
                                  </a>
                                ) : (
                                  <button
                                    onClick={() => hireCandidate(c)}
                                    disabled={hiringId === c.id}
                                    className="btn btn-outline btn-sm"
                                  >
                                    {hiringId === c.id ? "処理中..." : "入社"}
                                  </button>
                                )}
                                <a href={"/admin/candidate/" + c.id} className="btn btn-gold btn-sm">
                                  総合レポートを見る
                                </a>
                              </div>
                            </div>
                            {hireError && (
                              <div className="alert alert-error" style={{ marginBottom: 12 }}>
                                {hireError}
                              </div>
                            )}
                            <div
                              className="text-muted"
                              style={{ fontSize: 12, marginBottom: 12 }}
                            >
                              金融リテラシー招待: {c.invited_by ?? "不明"} が {formatDateTime(c.created_at)} に発行
                              {lc && (
                                <>
                                  {" ・ "}
                                  ロジカル招待: {lc.invited_by ?? "不明"} が {formatDateTime(lc.created_at)} に発行
                                </>
                              )}
                            </div>
                            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                                <span style={{ fontSize: 12, fontWeight: 600, minWidth: 140 }}>
                                  金融リテラシーテスト
                                </span>
                                <CompactStatus dot={MAIN_STATUS_DOT[mainStatus]} text={MAIN_STATUS_TEXT[mainStatus]} />
                                <button
                                  onClick={() => copyLink(c.id, c.invite_token)}
                                  className="btn btn-outline btn-sm"
                                >
                                  {copiedId === c.id ? "コピーしました" : "リンクをコピー"}
                                </button>
                                {mainStatus === "submitted" && session && (
                                  <button
                                    onClick={() => gradeSession(session.id)}
                                    disabled={gradingId === session.id}
                                    className="btn btn-outline btn-sm"
                                  >
                                    {gradingId === session.id ? "採点中..." : "採点する"}
                                  </button>
                                )}
                                {mainStatus === "graded" && session && (
                                  <a href={"/admin/report/" + session.id} className="btn btn-outline btn-sm">
                                    詳細レポート
                                  </a>
                                )}
                                {(mainStatus === "not_started" || mainStatus === "in_progress") && (
                                  <button
                                    onClick={() => sendReminder(c, "main", origin + "/exam/" + c.invite_token)}
                                    disabled={remindingKey === `${c.id}:main`}
                                    className="btn btn-outline btn-sm"
                                  >
                                    {remindingKey === `${c.id}:main` ? "送信中..." : "リマインドを送る"}
                                  </button>
                                )}
                                {remindResult?.key === `${c.id}:main` && (
                                  <span
                                    style={{
                                      fontSize: 12,
                                      color: remindResult.ok ? "var(--color-success)" : "var(--color-error)",
                                    }}
                                  >
                                    {remindResult.message}
                                  </span>
                                )}
                              </div>
                              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                                <span style={{ fontSize: 12, fontWeight: 600, minWidth: 140 }}>
                                  ロジカルシンキング適性テスト
                                </span>
                                <CompactStatus dot={LOGIC_STATUS_DOT[logicStatus]} text={LOGIC_STATUS_TEXT[logicStatus]} />
                                {!lc ? (
                                  <button
                                    onClick={() => issueLogicInvite(c.id)}
                                    disabled={issuingLogicId === c.id}
                                    className="btn btn-outline btn-sm"
                                  >
                                    {issuingLogicId === c.id
                                      ? "発行中..."
                                      : copiedLogicId === c.id
                                      ? "コピーしました"
                                      : "招待を発行してコピー"}
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      onClick={() => copyLogicLink(c.id, lc.invite_token)}
                                      className="btn btn-outline btn-sm"
                                    >
                                      {copiedLogicId === c.id ? "コピーしました" : "リンクをコピー"}
                                    </button>
                                    {logicStatus === "completed" && ls && (
                                      <a
                                        href={"/admin/logic-test/report/" + ls.id}
                                        className="btn btn-outline btn-sm"
                                      >
                                        詳細レポート
                                      </a>
                                    )}
                                    {(logicStatus === "not_started" || logicStatus === "in_progress") && (
                                      <button
                                        onClick={() =>
                                          sendReminder(c, "logic", origin + "/logic-exam/" + lc.invite_token)
                                        }
                                        disabled={remindingKey === `${c.id}:logic`}
                                        className="btn btn-outline btn-sm"
                                      >
                                        {remindingKey === `${c.id}:logic` ? "送信中..." : "リマインドを送る"}
                                      </button>
                                    )}
                                    {remindResult?.key === `${c.id}:logic` && (
                                      <span
                                        style={{
                                          fontSize: 12,
                                          color: remindResult.ok ? "var(--color-success)" : "var(--color-error)",
                                        }}
                                      >
                                        {remindResult.message}
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                                <span style={{ fontSize: 12, fontWeight: 600, minWidth: 140 }}>
                                  ストレングスファインダー
                                </span>
                                <CompactStatus
                                  dot={
                                    c.strengths && c.strengths.length > 0
                                      ? STRENGTHS_STATUS_DOT.done
                                      : c.strengths_requested_at
                                      ? STRENGTHS_STATUS_DOT.requested
                                      : STRENGTHS_STATUS_DOT.not_requested
                                  }
                                  text={
                                    c.strengths && c.strengths.length > 0
                                      ? STRENGTHS_STATUS_TEXT.done
                                      : c.strengths_requested_at
                                      ? STRENGTHS_STATUS_TEXT.requested
                                      : STRENGTHS_STATUS_TEXT.not_requested
                                  }
                                />
                                {!(c.strengths && c.strengths.length > 0) && (
                                  <button
                                    onClick={() => copyStrengthsRequest(c)}
                                    className="btn btn-outline btn-sm"
                                  >
                                    {copiedStrengthsId === c.id ? "コピーしました" : "受検依頼をコピー"}
                                  </button>
                                )}
                              </div>
                              {lc && (
                                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                                  <span style={{ fontSize: 12, fontWeight: 600, minWidth: 140 }}>MBTI</span>
                                  {editingMbtiId === c.id ? (
                                    <>
                                      <select value={editMbti} onChange={(e) => setEditMbti(e.target.value)}>
                                        <option value="">未設定</option>
                                        {MBTI_TYPES.map((code) => (
                                          <option key={code} value={code}>
                                            {formatMbti(code)}
                                          </option>
                                        ))}
                                      </select>
                                      <button
                                        onClick={() => saveMbti(c.id)}
                                        disabled={savingMbti}
                                        className="btn btn-primary btn-sm"
                                      >
                                        {savingMbti ? "保存中..." : "保存"}
                                      </button>
                                      <button
                                        onClick={() => setEditingMbtiId(null)}
                                        className="btn btn-outline btn-sm"
                                      >
                                        キャンセル
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <span style={{ fontSize: 13 }}>
                                        {lc.mbti ? formatMbti(lc.mbti) : "未設定(候補者が任意回答のため空欄の場合あり)"}
                                      </span>
                                      <button
                                        onClick={() => startEditMbti(c.id, lc.mbti)}
                                        className="btn btn-outline btn-sm"
                                      >
                                        編集
                                      </button>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        {hiredCount > 0 && (
          <p className="text-muted" style={{ fontSize: 13, margin: "10px 2px 0" }}>
            入社した人({hiredCount}人)は社員管理にいます。<a href="/admin/employees">社員一覧を開く</a>
          </p>
        )}
      </div>
      {editingId && (() => {
        const target = candidates.find((x) => x.id === editingId);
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
              <Field id="cedit-name" label="氏名" required error={editErrors.name}>
                <input
                  id="cedit-name"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </Field>
              <Field id="cedit-email" label="メールアドレス" required error={editErrors.email}>
                <input
                  id="cedit-email"
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                />
              </Field>
              <Field id="cedit-age" label="年齢">
                <input
                  id="cedit-age"
                  type="number"
                  min={0}
                  placeholder="例: 30"
                  value={editAge}
                  onChange={(e) => setEditAge(e.target.value)}
                />
              </Field>
              <Field id="cedit-birthdate" label="生年月日(占いの計算に使用)">
                <BirthdateInput id="cedit-birthdate" value={editBirthdate} onChange={setEditBirthdate} />
              </Field>
              <Field id="cedit-fp-exp" label="金融・FP実務経験">
                <select
                  id="cedit-fp-exp"
                  value={editFpExperience}
                  onChange={(e) => setEditFpExperience(e.target.value)}
                >
                  <option value="">未選択</option>
                  {FP_EXPERIENCE_OPTIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="cedit-fp-license" label="FP資格">
                <select
                  id="cedit-fp-license"
                  value={editFpLicense}
                  onChange={(e) => setEditFpLicense(e.target.value)}
                >
                  <option value="">未選択</option>
                  {FP_LICENSE_OPTIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="cedit-fp-affiliation" label="区分">
                <select
                  id="cedit-fp-affiliation"
                  value={editFpAffiliation}
                  onChange={(e) => setEditFpAffiliation(e.target.value)}
                >
                  <option value="">未選択</option>
                  {FP_AFFILIATION_OPTIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id={`cand-strength-${target.id}-0`} label="ストレングスファインダー 上位5資質" wide>
                <div className="kit-strengths">
                  <StrengthSelects
                    values={editStrengths}
                    onChange={(i, v) =>
                      setEditStrengths((prev) => prev.map((p, idx) => (idx === i ? v : p)))
                    }
                    idPrefix={`cand-strength-${target.id}`}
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