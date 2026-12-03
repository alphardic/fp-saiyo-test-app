const NOTIFY_TO = "saiyo_kyoiku@alpha-fp.com";
const DASHBOARD_URL = "https://fp-saiyo-test-app.tanaka-a6c.workers.dev/admin";

/**
 * 候補者が受験(回答提出)を完了したタイミングで、採用担当宛てに通知メールを送る。
 * Resend APIを使用。送信に失敗しても例外は投げず、ログに残すだけにする
 * (通知メールの失敗で候補者の提出自体を失敗させないため)。
 */
export async function sendSubmissionNotification(params: {
  candidateName: string;
  candidateEmail: string;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("RESEND_API_KEY が設定されていないため、通知メールをスキップしました。");
    return;
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from: "FP業界 入社適性テスト <onboarding@resend.dev>",
        to: [NOTIFY_TO],
        subject: `【入社適性テスト】${params.candidateName}様が受験を完了しました`,
        html: `
          <p>以下の候補者が入社適性テストの回答を提出しました。</p>
          <table cellpadding="6" style="border-collapse:collapse">
            <tr><td style="color:#64748b">氏名</td><td>${escapeHtml(params.candidateName)}</td></tr>
            <tr><td style="color:#64748b">メールアドレス</td><td>${escapeHtml(params.candidateEmail)}</td></tr>
          </table>
          <p>採点結果・レポートは管理画面からご確認ください。</p>
          <p><a href="${DASHBOARD_URL}">${DASHBOARD_URL}</a></p>
        `,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`通知メールの送信に失敗しました(${res.status}): ${text.slice(0, 300)}`);
    }
  } catch (e) {
    console.error("通知メール送信中にエラーが発生しました:", e);
  }
}

const TRAINING_NOTIFY_TO = "saiyo_kyoiku@alpha-fp.com";

/**
 * 分野別社内テストの受験(採点)が完了したタイミングで、指定のメールアドレスへ結果を通知する。
 * Resend APIを使用。送信に失敗しても例外は投げず、ログに残すだけにする
 * (通知メールの失敗で受験者の提出自体を失敗させないため)。
 */
export async function sendTrainingResultNotification(params: {
  employeeName: string;
  employeeEmail: string;
  courseName: string;
  score: number;
  total: number;
  passed: boolean;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("RESEND_API_KEY が設定されていないため、通知メールをスキップしました。");
    return;
  }

  const resultLabel = params.passed ? "合格" : "不合格";

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from: "分野別社内テスト <onboarding@resend.dev>",
        to: [TRAINING_NOTIFY_TO],
        subject: `【${escapeHtml(params.courseName)}】${params.employeeName}様が受験しました(${resultLabel}・${params.score}/${params.total})`,
        html: `
          <p>以下の社員が分野別社内テストを受験しました。</p>
          <table cellpadding="6" style="border-collapse:collapse">
            <tr><td style="color:#64748b">テスト</td><td>${escapeHtml(params.courseName)}</td></tr>
            <tr><td style="color:#64748b">氏名</td><td>${escapeHtml(params.employeeName)}</td></tr>
            <tr><td style="color:#64748b">メールアドレス</td><td>${escapeHtml(params.employeeEmail)}</td></tr>
            <tr><td style="color:#64748b">結果</td><td>${resultLabel}(${params.score} / ${params.total}問正解)</td></tr>
          </table>
        `,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`通知メールの送信に失敗しました(${res.status}): ${text.slice(0, 300)}`);
    }
  } catch (e) {
    console.error("通知メール送信中にエラーが発生しました:", e);
  }
}

/**
 * 未受験・受験中のまま止まっている候補者へ、管理画面からのボタン操作で
 * リマインドメールを送る。管理者が内容・宛先を都度確認したうえで送信する運用のため、
 * 通知メールと異なり成否をそのまま呼び出し元に返す。
 */
export async function sendReminderEmail(params: {
  candidateName: string;
  candidateEmail: string;
  testName: string;
  examUrl: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return { ok: false, error: "RESEND_API_KEYが設定されていません。" };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from: "FP業界 入社適性テスト <onboarding@resend.dev>",
        to: [params.candidateEmail],
        subject: `【${params.testName}】ご回答のお願い`,
        html: `
          <p>${escapeHtml(params.candidateName)} 様</p>
          <p>お忙しいところ恐れ入ります。まだ${escapeHtml(params.testName)}にご回答いただいていないようでしたので、ご案内いたします。</p>
          <p>ご回答内容は自動的に保存されますので、途中で中断されても次回は続きからご回答いただけます。</p>
          <p><a href="${params.examUrl}">${params.examUrl}</a></p>
          <p>ご不明な点があればお気軽にご連絡ください。</p>
        `,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, error: `送信に失敗しました(${res.status}): ${text.slice(0, 300)}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "不明なエラーが発生しました。" };
  }
}

/**
 * 社員が作った社内テストの承認申請・承認結果を通知する。
 * 送信に失敗しても例外は投げず、ログに残すだけにする(申請・承認の操作自体は失敗させないため)。
 */
/** 社員が作った社内テストの承認者(承認申請の通知先) */
const AUTHORING_APPROVER_EMAIL = "tanaka@alpha-fp.com";

async function sendAuthoringMail(params: { to: string; subject: string; html: string }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("RESEND_API_KEY が設定されていないため、通知メールをスキップしました。");
    return;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        from: "分野別社内テスト <onboarding@resend.dev>",
        to: [params.to],
        subject: params.subject,
        html: params.html,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`通知メールの送信に失敗しました(${res.status}): ${text.slice(0, 300)}`);
    }
  } catch (e) {
    console.error("通知メール送信中にエラーが発生しました:", e);
  }
}

export async function sendAuthoringSubmittedNotification(params: {
  courseName: string;
  authorName: string;
  reviewUrl: string;
}): Promise<void> {
  await sendAuthoringMail({
    to: AUTHORING_APPROVER_EMAIL,
    subject: `【承認申請】${params.authorName}さんが社内テスト「${params.courseName}」の承認を申請しました`,
    html: `
      <p>${escapeHtml(params.authorName)}さんが、社内テスト「${escapeHtml(params.courseName)}」の承認を申請しました。</p>
      <p>内容を確認し、承認または差し戻しをしてください。</p>
      <p><a href="${params.reviewUrl}">${params.reviewUrl}</a></p>
    `,
  });
}

/** 社員が作ったテストの配布開始を管理者に知らせる(承認は不要。事後確認用) */
export async function sendAuthoringPublishedNotification(params: {
  courseName: string;
  authorName: string;
  reviewUrl: string;
}): Promise<void> {
  await sendAuthoringMail({
    to: AUTHORING_APPROVER_EMAIL,
    subject: `【配布開始】${params.authorName}さんが社内テスト「${params.courseName}」の配布を始めました`,
    html: `
      <p>${escapeHtml(params.authorName)}さんが、社内テスト「${escapeHtml(params.courseName)}」の配布を始めました。</p>
      <p>問題と受験結果は、次のページから確認できます。</p>
      <p><a href="${params.reviewUrl}">${params.reviewUrl}</a></p>
    `,
  });
}

export async function sendAuthoringDecisionNotification(params: {
  to: string;
  authorName: string;
  courseName: string;
  approved: boolean;
  comment: string;
  editorUrl: string;
}): Promise<void> {
  const label = params.approved ? "承認されました" : "差し戻されました";
  await sendAuthoringMail({
    to: params.to,
    subject: `【社内テスト】「${params.courseName}」が${label}`,
    html: `
      <p>${escapeHtml(params.authorName)}さん</p>
      <p>作成した社内テスト「${escapeHtml(params.courseName)}」が${label}。</p>
      ${params.comment ? `<p>コメント:<br>${escapeHtml(params.comment).replace(/\n/g, "<br>")}</p>` : ""}
      <p><a href="${params.editorUrl}">${params.editorUrl}</a></p>
    `,
  });
}

/**
 * お知らせメールの確認者(田中さん)に、AIくんの名前でメールを送る。
 * 会社ドメイン(NEWSLETTER_FROM)から送り、ドメイン認証がまだで送れなければ Resend の仮の送信元で送る
 * (仮の送信元は、Resend に登録した田中さんのアドレスにだけ届く)。
 */
export async function sendToNewsletterReviewer(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, error: "RESEND_API_KEY が設定されていません。" };
  const errors: string[] = [];
  const senders = [
    process.env.NEWSLETTER_FROM,
    "アルファグループの知識を高めるAIくん <onboarding@resend.dev>",
  ].filter((s): s is string => !!s);
  for (const from of senders) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ from, to: [params.to], subject: params.subject, html: params.html }),
      });
      if (res.ok) return { ok: true };
      const text = await res.text().catch(() => "");
      errors.push(`${from} → ${res.status}: ${text.slice(0, 300)}`);
    } catch (e) {
      errors.push(`${from} → ${e instanceof Error ? e.message : "不明なエラー"}`);
    }
  }
  console.error("確認依頼メールの送信に失敗しました:", errors);
  return { ok: false, error: errors.join(" / ") };
}

/**
 * お知らせメールを全社員のメーリングリストへ送る。
 * 送信元は会社ドメインのアドレス(環境変数 NEWSLETTER_FROM)。Resend でドメイン認証が済んでいないと送れない。
 */
export async function sendNewsletterEmail(params: {
  to: string;
  replyTo: string;
  subject: string;
  html: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.NEWSLETTER_FROM;
  if (!apiKey) return { ok: false, error: "RESEND_API_KEYが設定されていません。" };
  if (!from) return { ok: false, error: "送信元アドレス(NEWSLETTER_FROM)が設定されていません。" };

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        from,
        to: [params.to],
        reply_to: params.replyTo,
        subject: params.subject,
        html: params.html,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const notVerified = res.status === 403 || /not verified|verify a domain/i.test(text);
      return {
        ok: false,
        error: notVerified
          ? "会社のドメイン(alpha-fp.com)からメールを送る設定(Resendのドメイン認証)が、まだ済んでいません。"
          : `送信に失敗しました(${res.status}): ${text.slice(0, 300)}`,
      };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "不明なエラーが発生しました。" };
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
/** 研修動画の自動作業(文字起こし〜問題作成)が終わった・止まったことを作成者に知らせる */
export async function sendVideoPipelineNotification(params: {
  to: string;
  authorName: string;
  courseName: string;
  url: string;
  failed?: string;
}): Promise<void> {
  const name = escapeHtml(params.courseName);
  await sendAuthoringMail({
    to: params.to,
    subject: params.failed
      ? `【要確認】研修動画「${params.courseName}」の自動作業が止まりました`
      : `【できました】研修動画「${params.courseName}」のテストができました`,
    html: params.failed
      ? `
      <p>${escapeHtml(params.authorName)}さん</p>
      <p>研修動画「${name}」の自動作業が、次の理由で止まりました。</p>
      <p>${escapeHtml(params.failed)}</p>
      <p>次のページを開き、「もう一度やってみる」ボタンを押してください。</p>
      <p><a href="${params.url}">${params.url}</a></p>`
      : `
      <p>${escapeHtml(params.authorName)}さん</p>
      <p>研修動画「${name}」の文字起こし・タイトル・説明文・テストができました。</p>
      <p>次のページを開いて、サムネイルの設定と問題の確認をし、配布を始めてください。</p>
      <p><a href="${params.url}">${params.url}</a></p>`,
  });
}

/** カリキュラムに割り当てられた本人に、本人用ページのリンクを知らせる */
export async function sendCurriculumAssignedNotification(params: {
  to: string;
  name: string;
  curriculumName: string;
  startDate: string;
  url: string;
  trainerName?: string;
}): Promise<void> {
  await sendAuthoringMail({
    to: params.to,
    subject: `【研修のご案内】「${params.curriculumName}」が始まります`,
    html: `
      <p>${escapeHtml(params.name)}さん</p>
      <p>「${escapeHtml(params.curriculumName)}」の研修が ${escapeHtml(params.startDate)} から始まります。${
        params.trainerName ? `指導者は ${escapeHtml(params.trainerName)}さんです。` : ""
      }</p>
      <p>毎日の予定・動画・テスト・指導者からの一言は、すべて次のページで見られます(ログインは要りません)。スマホのホーム画面に追加しておくと便利です。</p>
      <p><a href="${params.url}">${params.url}</a></p>
    `,
  });
}

/** 指導者に、担当する新人が決まったことを知らせる */
export async function sendTrainerAssignedNotification(params: {
  to: string;
  trainerName: string;
  traineeNames: string[];
  curriculumName: string;
  startDate: string;
  url: string;
}): Promise<void> {
  await sendAuthoringMail({
    to: params.to,
    subject: `【指導のお願い】${params.traineeNames.join("・")}さんの「${params.curriculumName}」`,
    html: `
      <p>${escapeHtml(params.trainerName)}さん</p>
      <p>${escapeHtml(params.traineeNames.join("・"))}さんの「${escapeHtml(params.curriculumName)}」(${escapeHtml(
        params.startDate
      )}から)の指導者になりました。</p>
      <p>毎日チェックする研修は、次のページの「今日」に出ます。</p>
      <p><a href="${params.url}">${params.url}</a></p>
    `,
  });
}
