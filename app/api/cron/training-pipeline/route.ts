import { NextRequest, NextResponse } from "next/server";
import { runPipelineTick } from "@/lib/trainingPipeline";

/**
 * POST /api/cron/training-pipeline
 * 定期実行(custom-worker.js の scheduled、1分ごと)から呼ばれ、研修動画の自動作業
 * (文字起こし → タイトル・説明文 → 知識ポイント → 問題)を少しずつ進める。
 * Worker 内部からの呼び出しだけを受け付けるため、サーバー専用の秘密値をヘッダーで照合する。
 */
export async function POST(req: NextRequest) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || req.headers.get("x-cron-secret") !== secret) {
    return NextResponse.json({ error: "許可されていません。" }, { status: 401 });
  }
  try {
    const done = await runPipelineTick(req.nextUrl.origin);
    return NextResponse.json({ success: true, done });
  } catch (e) {
    console.error("研修動画の自動作業の定期処理に失敗しました:", e);
    return NextResponse.json({ error: "研修動画の自動作業に失敗しました。" }, { status: 500 });
  }
}
