/**
 * 新人研修の管理で、画面とサーバーの両方から使う定数と計算。
 * (スプレッドシート「研修計画」の 運用ルール・ロープレ評価シート・商談1〜3回目 をもとにしている)
 */

export type EntryKind =
  | "lecture"
  | "self_study"
  | "test"
  | "roleplay"
  | "exam"
  | "accompany"
  | "report"
  | "task";

export const ENTRY_KINDS: { value: EntryKind; label: string; icon: string }[] = [
  { value: "lecture", label: "研修", icon: "📘" },
  { value: "self_study", label: "自習", icon: "✏️" },
  { value: "test", label: "小テスト", icon: "📝" },
  { value: "roleplay", label: "ロープレ・自己練習", icon: "🗣️" },
  { value: "exam", label: "ロープレ検定", icon: "🎯" },
  { value: "accompany", label: "同行", icon: "🚶" },
  { value: "report", label: "レポート", icon: "📄" },
  { value: "task", label: "課題", icon: "📌" },
];

export function kindLabel(kind: string): string {
  const k = ENTRY_KINDS.find((x) => x.value === kind);
  return k ? `${k.icon} ${k.label}` : kind;
}

/** ロープレの観点(ロープレ評価シート) */
export const ROLEPLAY_POINTS = ["止まらない", "売らない", "順番OK", "質問が開いている"] as const;

/** 運用ルール */
export const OPERATING_RULES = [
  "毎日必ず「研修 → チェック」まで実施する",
  "小テストは点数で評価しない",
  "ロープレのフィードバックは1日1点だけ",
  "総合OKが出たら次の工程へ進む",
];

/** ロープレ検定の採点 */
export const EXAM_GRADES = ["良い", "条件付き", "あと一歩", "まだまだ"] as const;
export type ExamGrade = (typeof EXAM_GRADES)[number];
/** 合格とみなす採点(シートの見出しで「良い」「条件付き」が合格側) */
export const PASSING_GRADES: ExamGrade[] = ["良い", "条件付き"];

export interface ExamSheetItem {
  no: string;
  area: string;
  text: string;
  /** この項目の前に入る区切りの説明 */
  gate?: string;
}

export interface ExamSheet {
  key: string;
  title: string;
  items: ExamSheetItem[];
}

export const EXAM_SHEETS: ExamSheet[] = [
  {
    key: "shodan1",
    title: "商談1回目",
    items: [
      { no: "1", area: "基礎:全体", text: "態度しぐさ/不愉快な印象は無い" },
      { no: "2", area: "基礎:全体", text: "言葉使い/不愉快な印象は無い" },
      { no: "3", area: "導入", text: "会社紹介/6分野、独立系" },
      { no: "4", area: "導入", text: "自己紹介/権威性があり、かつ魅力的な印象付け" },
      { no: "5", area: "導入", text: "FP相談の全体の流れの説明/相談回数の明示" },
      { no: "6", area: "導入", text: "住宅屋との関係性の説明/回しものではない" },
      { no: "7", area: "導入", text: "個人情報の取り扱い/スムーズに" },
      { no: "10", area: "導入", text: "相談内容特定と網羅性・権威性ある引き出し方" },
      { no: "11", area: "導入", text: "住まいに関する検討段階は聞けているか" },
      { no: "8", area: "本編", text: "話のわかりやすさ/専門用語の羅列等は無し", gate: "上の導入が全てクリアしたうえで、下をチェック" },
      { no: "9", area: "本編", text: "話の間違い有無/正しい知識、正しいタイミング" },
      { no: "12", area: "コミュニケーション", text: "お客さんは話せているか" },
      { no: "13", area: "コミュニケーション", text: "お客さんからの質問に答えようとしているか" },
      { no: "16", area: "ヒアリング", text: "ライフプランに必要な項目は聞けているか" },
      { no: "14", area: "視点のチェンジ", text: "先々のゴールは握れているか" },
      { no: "15", area: "全体", text: "お客さんは検討したい気持ちになったか", gate: "上の本編が全てクリアしたうえで、下をチェック" },
      { no: "17", area: "コミュニケーション", text: "分からないときの応答/調べてお伝えします" },
      { no: "18", area: "提案", text: "全体の流れはスムーズか" },
      { no: "19", area: "クロージング", text: "お客さんに宿題を提示して、次回アポはとれたか" },
    ],
  },
  {
    key: "shodan2",
    title: "商談2回目",
    items: [
      { no: "1", area: "ラポール", text: "近況確認など/住宅屋どこか行ったか等" },
      { no: "2", area: "導入", text: "前回の振り返り/前回の内容、夫婦で話したか" },
      { no: "3", area: "本編", text: "顧客の宿題(各種数字など)ヒアリング" },
      { no: "4", area: "本編", text: "方向性の提案" },
      { no: "5", area: "クロージング", text: "疑問不安の解消" },
      { no: "6", area: "クロージング", text: "ここまでの意思確認、テストクロージング" },
      { no: "7", area: "クロージング", text: "お客さんに宿題を提示して、次回アポはとれたか" },
    ],
  },
  {
    key: "shodan3",
    title: "商談3回目",
    items: [
      { no: "1", area: "ラポール", text: "近況確認など/住宅購入のその後など" },
      { no: "2", area: "導入", text: "前回の振り返り/前回の内容、夫婦で話したか、独学など" },
      { no: "3", area: "本編", text: "顧客の宿題をヒアリング" },
      { no: "4", area: "本編", text: "提案" },
      { no: "5", area: "クロージング", text: "疑問不安の解消" },
      { no: "6", area: "クロージング", text: "明確に結論をいただく" },
    ],
  },
];

export function findExamSheet(key: string | null | undefined): ExamSheet | null {
  return EXAM_SHEETS.find((s) => s.key === key) ?? null;
}

/** 全項目が合格側の採点なら合格 */
export function isExamPassed(sheet: ExamSheet, grades: Record<string, string>): boolean {
  return sheet.items.every((i) => PASSING_GRADES.includes(grades[i.no] as ExamGrade));
}

/** 入社日(YYYY-MM-DD)から day_no 日後の日付(YYYY-MM-DD)。土日も数える */
export function entryDate(startDate: string, dayNo: number): string {
  const [y, m, d] = startDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + dayNo));
  return date.toISOString().slice(0, 10);
}

/** 今日(日本時間)の YYYY-MM-DD */
export function todayJst(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 日付を「1月8日(木)」の形にする */
export function formatJpDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const w = "日月火水木金土"[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${m}月${d}日(${w})`;
}

/** 1年目の全体像と卒業要件(1年目全体像シート) */
export const FIRST_YEAR_ROADMAP = [
  { period: "1か月目(1〜4週)", text: "研修期間: 社内学習、ロープレの自己練習を始める" },
  { period: "2週目〜2か月目", text: "お客様先への学び同行と、ロープレ検定を始める" },
  { period: "2か月目の終わりまで", text: "ロープレ検定に合格する" },
  { period: "3か月目〜", text: "検定合格後: 新人が主導して営業し、先輩は背面同行でフォロー" },
  { period: "6か月目〜", text: "手離れ手前: 1人で活動し、前後で社内フォロー → 手離れ: 一人前のプレイヤーへ" },
];

export const GRADUATION_REQUIREMENTS = [
  "売上: 月AC60万円〜を安定して",
  "資格: FP2級以上",
  "特定の営業マンからの継続依頼3回以上(2つ以上の分野・3人以上の営業マン)",
  "ライフプラン10件、不動産説明5件",
];
