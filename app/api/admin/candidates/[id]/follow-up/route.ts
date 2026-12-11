import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/adminAuth";

/**
 * POST /api/admin/candidates/[id]/follow-up
 * 「もう催促しない」の付け外し。{ stop: true } で付け、{ stop: false } で外す(催促の一覧に戻す)。
 * 付けた人は、候補者管理の「フォローが必要な候補者」に出なくなる。
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const authResult = await requireAdmin(req);
  if (authResult instanceof NextResponse) return authResult;

  const body = (await req.json().catch(() => ({}))) as { stop?: boolean };
  const stop = body.stop !== false;

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("candidates")
    .update(
      stop
        ? { follow_up_stopped_at: new Date().toISOString(), follow_up_stopped_by: authResult.email ?? "管理者" }
        : { follow_up_stopped_at: null, follow_up_stopped_by: null }
    )
    .eq("id", params.id)
    .select("id, follow_up_stopped_at, follow_up_stopped_by")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "保存に失敗しました: " + (error?.message ?? "") }, { status: 500 });
  }
  return NextResponse.json({
    followUpStoppedAt: data.follow_up_stopped_at,
    followUpStoppedBy: data.follow_up_stopped_by,
  });
}
