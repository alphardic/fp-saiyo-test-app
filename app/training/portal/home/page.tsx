"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { portalHeaders, PORTAL_LOGIN_PATH } from "@/lib/trainingPortalClient";
import { EditSheet } from "@/components/AdminFormKit";

type CourseStatus = "draft" | "pending" | "rejected" | "active" | "archived";

interface MyCourse {
  id: string;
  name: string;
  status: CourseStatus;
  review_comment: string | null;
  published_at: string | null;
  created_at: string;
  reviewRequested: number;
  reviewDone: number;
  enrolledCount: number;
  fromVideo?: boolean;
}

interface ReviewRequest {
  courseId: string;
  name: string;
  courseStatus: CourseStatus;
  authorName: string | null;
  status: "requested" | "done";
  requestedAt: string;
}

const STATUS_PILL: Record<CourseStatus, string> = {
  draft: "pill-none",
  pending: "pill-wait",
  rejected: "pill-off",
  active: "pill-ok",
  archived: "pill-off",
};

const STATUS_LABEL: Record<CourseStatus, string> = {
  draft: "作成中",
  pending: "承認待ち",
  rejected: "差し戻し",
  active: "配布中",
  archived: "終了",
};

/**
 * 社員用ポータルのトップ: 自分が作ったテスト、確認を頼まれたテスト、新しいテストの作成。
 */
export default function TrainingPortalHomePage() {
  const router = useRouter();
  const [me, setMe] = useState<{ name: string; email: string | null } | null>(null);
  const [courses, setCourses] = useState<MyCourse[]>([]);
  const [reviewRequests, setReviewRequests] = useState<ReviewRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [targetAudience, setTargetAudience] = useState("");
  const [creating, setCreating] = useState(false);
  const [showNew, setShowNew] = useState(false);

  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const headers = await portalHeaders();
    if (!headers.Authorization) {
      router.replace(PORTAL_LOGIN_PATH);
      return;
    }
    const res = await fetch("/api/training/authoring/me", { headers });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      await supabaseBrowser.auth.signOut();
      router.replace(PORTAL_LOGIN_PATH);
      return;
    }
    if (!res.ok) {
      setError(data.error ?? "読み込みに失敗しました。");
    } else {
      setMe({ name: data.name, email: data.email });
      setCourses(data.courses ?? []);
      setReviewRequests(data.reviewRequests ?? []);
    }
    setLoading(false);
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function createCourse() {
    setError(null);
    if (!name.trim()) {
      setError("テスト名を入力してください。");
      return;
    }
    setCreating(true);
    const res = await fetch("/api/training/authoring/courses", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await portalHeaders()) },
      body: JSON.stringify({ name, description, targetAudience }),
    });
    const data = await res.json().catch(() => ({}));
    setCreating(false);
    if (!res.ok) {
      setError(data.error ?? "作成に失敗しました。");
      return;
    }
    router.push(`/training/portal/course/${data.courseId}?step=source`);
  }

  async function changePassword() {
    setPasswordMessage(null);
    if (newPassword.length < 8) {
      setPasswordMessage("パスワードは8文字以上にしてください。");
      return;
    }
    const { error: updateError } = await supabaseBrowser.auth.updateUser({ password: newPassword });
    setPasswordMessage(updateError ? "変更に失敗しました: " + updateError.message : "パスワードを変更しました。");
    if (!updateError) setNewPassword("");
  }

  if (loading) {
    return (
      <main className="page">
        <p className="text-muted">読み込み中...</p>
      </main>
    );
  }

  const pendingReviews = reviewRequests.filter((r) => r.status === "requested");

  return (
    <main className="page page-wide">
      <div className="page-head">
        <div>
          <h1>社員用ページ</h1>
          <p>
            {me?.name}さん({me?.email})
          </p>
        </div>
        <div className="page-actions">
          <button className="btn btn-outline btn-sm" onClick={() => setShowPassword((v) => !v)}>
            パスワード変更
          </button>
        </div>
      </div>

      {showPassword && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="field" style={{ maxWidth: 320 }}>
            <label htmlFor="new-password">新しいパスワード(8文字以上)</label>
            <input
              id="new-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
            />
          </div>
          <button className="btn btn-primary btn-sm" onClick={changePassword}>
            変更する
          </button>
          {passwordMessage && <p style={{ fontSize: 13, marginBottom: 0 }}>{passwordMessage}</p>}
        </div>
      )}

      {error && !showNew && (
        <div className="alert alert-error" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      <div className="home-grid">
        <div>
          <p className="home-sec">研修を作る</p>
          <div className="tiles">
            <a className="tile tile-main" href="/training/portal/create">
              <span className="tile-ic" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
              </span>
              <b>研修を作る</b>
              <span>手元の材料に合わせて作り方を選ぶ</span>
            </a>
            <a className="tile" href="/training/portal/video-new">
              <span className="tile-ic" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3" /></svg>
              </span>
              <b>動画をアップして作る</b>
              <span>撮った研修動画から、テストまで作る</span>
            </a>
            <a className="tile" href="/training/portal/slide-video">
              <span className="tile-ic" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>
              </span>
              <b>スライド・文字起こしから作る</b>
              <span>PDF と Zoom などの文字起こしから動画を作る</span>
            </a>
          </div>

          <p className="home-sec">カリキュラム</p>
          <div className="tiles tiles-2">
            <a className="tile" href="/training/portal/program">
              <span className="tile-ic" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 9h18M8 2v4M16 2v4" /></svg>
              </span>
              <b>カリキュラムを開く</b>
              <span>研修を日ごとに並べ、人に割り当てる。全員の進み具合も見られる</span>
            </a>
            <a className="tile" href="/training/portal/program/today">
              <span className="tile-ic" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
              </span>
              <b>今日のチェック(指導者)</b>
              <span>受け持っている人の、今日の研修を確かめる</span>
            </a>
          </div>
        </div>

        <div>
          {reviewRequests.length > 0 && (
            <div className="list-card home-list" style={{ marginBottom: 16 }}>
              <div className="home-list-head">
                <h2>確認を頼まれたテスト</h2>
                {pendingReviews.length > 0 && <span className="pill pill-wait">未確認 {pendingReviews.length}</span>}
              </div>
              {reviewRequests.map((r) => (
                <div className="home-row" key={r.courseId}>
                  <div>
                    <b>{r.name}</b>
                    <small>
                      {r.authorName ?? "-"} ・ {new Date(r.requestedAt).toLocaleDateString("ja-JP")}
                    </small>
                  </div>
                  {r.status === "done" ? (
                    <span className="pill pill-ok">確認済み</span>
                  ) : (
                    <a href={`/training/portal/course/${r.courseId}?step=questions`} className="btn btn-primary btn-sm">
                      確認する
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="list-card home-list">
            <div className="home-list-head">
              <h2>作成したテスト</h2>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowNew(true)}>
                ＋ 新しいテスト
              </button>
            </div>
            {courses.length === 0 ? (
              <p className="text-muted" style={{ margin: 0, padding: "16px" }}>
                まだありません。「＋ 新しいテスト」から作れます。
              </p>
            ) : (
              courses.map((c) => (
                <div className="home-row" key={c.id}>
                  <div>
                    <a href={`/training/portal/course/${c.id}${c.status === "active" ? "?step=publish" : ""}`} className="home-row-title">
                      {c.name}
                    </a>
                    <small>
                      {new Date(c.created_at).toLocaleDateString("ja-JP")}
                      {c.reviewRequested > 0 && ` ・ 確認 ${c.reviewDone}/${c.reviewRequested}人`}
                      {c.status === "active" && ` ・ 受験者 ${c.enrolledCount}人`}
                    </small>
                  </div>
                  <div className="home-row-acts">
                    <span className={"pill " + STATUS_PILL[c.status]}>{STATUS_LABEL[c.status]}</span>
                    {c.status === "active" && (
                      <a href={`/training/portal/course/${c.id}?step=results`} className="btn btn-outline btn-sm">
                        結果
                      </a>
                    )}
                    {c.fromVideo && c.status !== "active" && (
                      <a href={`/training/portal/video-new?courseId=${c.id}`} className="btn btn-outline btn-sm">
                        続ける
                      </a>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {showNew && (
        <EditSheet
          title="新しいテストを作る"
          onCancel={() => setShowNew(false)}
          onSave={createCourse}
          saving={creating}
          error={error}
          saveLabel="作成して資料の登録へ進む"
          savingLabel="作成中..."
        >
          <div className="field">
            <label htmlFor="new-course-name">テスト名</label>
            <input
              id="new-course-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例: 住宅ローン控除の基礎知識テスト"
            />
          </div>
          <div className="field">
            <label htmlFor="new-course-desc">目的・説明(任意。受験者にも表示されます)</label>
            <textarea id="new-course-desc" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="new-course-target">受験対象者(任意)</label>
            <input
              id="new-course-target"
              type="text"
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
              placeholder="例: 入社1年目のFP"
            />
          </div>
          <p className="text-muted" style={{ fontSize: 13, margin: "12px 0 0" }}>
            動画やスライドから作るときは、左の「研修を作る」から始めてください。
          </p>
        </EditSheet>
      )}
    </main>
  );
}
