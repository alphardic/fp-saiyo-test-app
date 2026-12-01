// Cloudflare Workers の入口。OpenNext が生成する .open-next/worker.js に、定期実行(Cron Trigger)を足す。
// wrangler.jsonc の "main" と "triggers.crons" から使われる。

// @ts-ignore .open-next/worker.js は opennextjs-cloudflare build で生成される
import { default as handler } from "./.open-next/worker.js";

export default {
  fetch: handler.fetch,

  /**
   * 定期実行。wrangler.jsonc の crons ごとに呼ばれる。
   * - "0 * * * *"(毎時0分): お知らせメールの定期処理(下書き作成・催促・承認済みの号の配信)
   * - "* * * * *"(1分ごと): 研修動画の自動作業(文字起こし〜問題作成)を進める
   */
  async scheduled(event, env, ctx) {
    const path = event.cron === "0 * * * *" ? "/api/cron/newsletter" : "/api/cron/training-pipeline";
    const request = new Request("https://fp-saiyo-test-app.tanaka-a6c.workers.dev" + path, {
      method: "POST",
      headers: { "x-cron-secret": env.SUPABASE_SERVICE_ROLE_KEY ?? "" },
    });
    ctx.waitUntil(handler.fetch(request, env, ctx));
  },
};

// @ts-ignore OpenNext が使う Durable Object をそのまま公開する
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";
