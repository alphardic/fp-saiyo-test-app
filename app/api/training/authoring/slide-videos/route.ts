import { NextRequest } from "next/server";
import { handleAuthoring, resolveActor } from "@/lib/trainingAuthoring";
import { createSlideVideo, listMySlideVideos } from "@/lib/slideVideo";

export const dynamic = "force-dynamic";

/** GET /api/training/authoring/slide-videos 自分が作っているスライド動画の一覧 */
export async function GET(req: NextRequest) {
  return handleAuthoring(async () => ({ videos: await listMySlideVideos(await resolveActor(req)) }));
}

/** POST /api/training/authoring/slide-videos 新しく作る。body: { title } */
export async function POST(req: NextRequest) {
  return handleAuthoring(async () => {
    const body = (await req.json().catch(() => ({}))) as { title?: string };
    return { id: await createSlideVideo(await resolveActor(req), body.title ?? "") };
  });
}
