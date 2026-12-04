import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { pdfUploadUrl } from "@/lib/slideVideo";

/** POST: スライドの PDF を画面から直接 Storage に送るための、期限付きのアップロード先 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handleAuthoring(async () => pdfUploadUrl(await resolveActor(req), params.id));
}
