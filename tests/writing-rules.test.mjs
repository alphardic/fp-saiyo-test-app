// 文章ルール(docs/文章ルール.md)の要点版・文体が、lib/writing-rules.ts の文と一字一句同じかを確かめる。
// 実行: npm test(node の組み込みのテスト。lib/writing-rules.ts は型を外して読む)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { JSON_FIELDS_NOTE, WRITING_RULES_SUMMARY, WRITING_STYLES, writingRules } from "../lib/writing-rules.ts";

const root = process.cwd();
const md = fs.readFileSync(path.join(root, "docs", "文章ルール.md"), "utf-8");
const between = (start, end) => {
  const i = md.indexOf(start);
  assert.ok(i >= 0, `${start} が docs/文章ルール.md に無い`);
  const j = md.indexOf(end, i + start.length);
  assert.ok(j >= 0, `${end} が docs/文章ルール.md に無い`);
  return md.slice(i + start.length, j).trim();
};
const KEYS = ["chat", "internal", "report", "sales", "personal"];

test("要点版が docs/文章ルール.md と同じ", () => {
  assert.equal(WRITING_RULES_SUMMARY, between("<!-- summary:start -->", "<!-- summary:end -->"));
});

test("第15条の5つの文体が docs/文章ルール.md と同じ", () => {
  assert.deepEqual(Object.keys(WRITING_STYLES).sort(), [...KEYS].sort());
  KEYS.forEach((k, n) => {
    const end = n + 1 < KEYS.length ? `<!-- style:${KEYS[n + 1]} -->` : "<!-- style:end -->";
    assert.equal(WRITING_STYLES[k], between(`<!-- style:${k} -->`, end), k);
  });
});

test("writingRules は要点版と選んだ文体を1つだけ入れる", () => {
  const r = writingRules("internal");
  assert.ok(r.includes(WRITING_RULES_SUMMARY));
  assert.ok(r.includes(WRITING_STYLES.internal));
  for (const k of KEYS.filter((k) => k !== "internal")) assert.ok(!r.includes(WRITING_STYLES[k]), k);
  assert.ok(!writingRules().includes("第15条"));
  assert.ok(JSON_FIELDS_NOTE.length > 0);
});

test("AI に文章を作らせる箇所が文章ルールを使っている", () => {
  const src = (f) => fs.readFileSync(path.join(root, "lib", f), "utf-8");
  // 研修の文(作問・解説・動画の説明・原稿)
  const authoring = src("trainingAuthoringAI.ts");
  assert.match(authoring, /system: `\$\{params\.system\}\$\{writingRules\(params\.style\)\}/);
  assert.equal((authoring.match(/^export async function /gm) || []).length, (authoring.match(/^    style: "/gm) || []).length);
  // お知らせメール(4人のエージェント・赤入れ)
  const newsletter = src("newsletter.ts");
  assert.match(newsletter, /system: `\$\{params\.system\}\$\{writingRules\(params\.style\)\}/);
  assert.equal((newsletter.match(/await runAgent</g) || []).length, (newsletter.match(/^    style: "/gm) || []).length);
  // 採点コメント・総評・比較・総合レポート・チーム分析(Anthropic の API を直接呼ぶ5か所すべて)
  const grading = src("aiGrading.ts");
  const calls = (grading.match(/api\.anthropic\.com\/v1\/messages/g) || []).length;
  assert.equal(calls, 5);
  assert.equal((grading.match(/^      system: REPORT_RULES(_JSON)?,/gm) || []).length, calls);
});
