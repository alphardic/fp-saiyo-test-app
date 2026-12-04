import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { VOICES, deleteSlideVideo, loadSlideVideo, pdfDownloadUrl, updateSlideVideo } from "@/lib/slideVideo";

type Params = { params: { id: string } };

/** GET: 作りかけの内容と、PDF を読むための期限付き URL */
export async function GET(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    const row = await loadSlideVideo(await resolveActor(req), params.id);
    return { video: row, pdfUrl: await pdfDownloadUrl(row), voices: VOICES };
  });
}

/** PATCH: 名前・文字起こし・原稿などを保存する(送った項目だけ) */
export async function PATCH(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    const body = (await req.json().catch(() => ({}))) as Parameters<typeof updateSlideVideo>[2];
    await updateSlideVideo(await resolveActor(req), params.id, body);
    return { ok: true };
  });
}

/** DELETE: 作りかけを消す(PDF も消える。作ったテストは残る) */
export async function DELETE(req: NextRequest, { params }: Params) {
  return handleAuthoring(async () => {
    await deleteSlideVideo(await resolveActor(req), params.id);
    return { ok: true };
  });
}
