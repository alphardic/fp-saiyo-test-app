import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/adminAuth";

/**
 * POST /api/admin/candidates/[id]/result
 * 選考結果の記録。{ result: "rejected" }(不採用)・{ result: "declined" }(辞退)・{ result: null }(未決定に戻す)。
 * 入社は /hire で社員に登録する(ここでは扱わない)。
 * 未決定に戻すときは「もう催促しない」も外し、選考中・判断待ちに戻す。
 */
const RESULTS = new Set(["rejected", "declined"]);

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const authResult = await requireAdmin(req);
  if (authResult instanceof NextResponse) return authResult;

  const body = (await req.json().catch(() => ({}))) as { result?: string | null };
  const result = body.result ?? null;
  if (result !== null && !RESULTS.has(result)) {
    return NextResponse.json({ error: "結果の指定が正しくありません。" }, { status: 400 });
  }

  const update: Record<string, string | null> =
    result === null
      ? { selection_result: null, selection_result_at: null, selection_result_by: null, follow_up_stopped_at: null, follow_up_stopped_by: null }
      : { selection_result: result, selection_result_at: new Date().toISOString(), selection_result_by: authResult.email ?? "管理者" };

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("candidates")
    .update(update)
    .eq("id", params.id)
    .select("id, selection_result, selection_result_at, selection_result_by, follow_up_stopped_at, follow_up_stopped_by")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "保存に失敗しました: " + (error?.message ?? "") }, { status: 500 });
  }
  return NextResponse.json(data);
}
