/**
 * 研修動画のサムネイル(1280×720)を描くテンプレート10種類。
 * 研修ごとの見出し・補足・キーワード・札の言葉に合わせて、文字の大きさ・改行・置き方を自動で決める。
 *
 * テンプレートを足すときは、下の TEMPLATES に { id, name, mood, draw } を1つ足す。
 * draw の中では layoutTitle(見出しの組み方を決める)と drawTitle(描く)を使うと、長さに合わせて自動で収まる。
 * 文字は txt() で描くと外枠が記録され、checkThumbnailLayout() で重なり・はみ出しを調べられる。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

const W = 1280, H = 720;
const COMPANY = "α-Financial Planners";
const F = { sans: '"Noto Sans JP"', serif: '"Noto Serif JP"', inter: '"Inter"', play: '"Playfair Display"' };
let GRAD: any = null;

interface Rect { tag: string; l: number; t: number; r: number; b: number }
let REC: Rect[] = [];
function record(x: CanvasRenderingContext2D, l: number, t: number, r: number, b: number, tag: string) {
  const m = x.getTransform();
  const pts = [[l, t], [r, t], [l, b], [r, b]].map(([a, c]) => [m.a * a + m.c * c + m.e, m.b * a + m.d * c + m.f]);
  REC.push({ tag, l: Math.min(...pts.map((p) => p[0])), t: Math.min(...pts.map((p) => p[1])), r: Math.max(...pts.map((p) => p[0])), b: Math.max(...pts.map((p) => p[1])) });
}

// ---------------------------------------------------------------- 文字の基本
function setFont(x: any, w: any, s: any, f: any = F.sans, style: any = "") { x.font = `${style} ${w} ${s}px ${f}`.trim(); }
function sp(x: any, v: any) { x.letterSpacing = `${v}px`; }
/** 文字を描いて、外枠を記録する。o: fill, strokes[[色,太さ]], align, tag, shadow{color,blur,x,y} */
function txt(x: any, t: any, X: any, Y: any, o: any = {}) {
  if (!t) return 0;
  x.textAlign = o.align || "left"; x.textBaseline = "alphabetic"; x.lineJoin = "round";
  const m = x.measureText(t);
  if (o.shadow) { x.save(); x.shadowColor = o.shadow.color; x.shadowBlur = o.shadow.blur || 0; x.shadowOffsetX = o.shadow.x || 0; x.shadowOffsetY = o.shadow.y || 0; }
  for (const [c, w] of o.strokes || []) { x.strokeStyle = c; x.lineWidth = w; x.strokeText(t, X, Y); if (o.shadow) { x.shadowColor = "transparent"; } }
  if (o.fill) { x.fillStyle = o.fill; x.fillText(t, X, Y); }
  if (o.shadow) x.restore();
  const sw = Math.max(0, ...(o.strokes || []).map((s: any) => s[1])) / 2;
  if (o.tag !== null) record(x, X - m.actualBoundingBoxLeft - sw, Y - m.actualBoundingBoxAscent - sw, X + m.actualBoundingBoxRight + sw, Y + m.actualBoundingBoxDescent + sw, o.tag || t);
  return m.width;
}
function tw(x: any, t: any) { return x.measureText(t).width; }
/** 1行に収まる最大の大きさ */
function fitSize(x: any, t: any, w: any, f: any, maxW: any, max: any, min: any, style: any = "") { let s = max; for (; s > min; s -= 1) { setFont(x, w, s, f, style); if (tw(x, t) <= maxW) break; } setFont(x, w, s, f, style); return s; }
/** 補足など: 1行で入らなければ2行に分ける。返り値 {size, lines} */
function fitBlock(x: any, t: any, w: any, f: any, maxW: any, max: any, min: any, maxLines: any = 2) {
  if (!t) return { size: 0, lines: [] };
  for (let s = max; s >= min; s -= 1) { setFont(x, w, s, f); if (tw(x, t) <= maxW) return { size: s, lines: [t] }; }
  if (maxLines < 2) { const s = fitSize(x, t, w, f, maxW, min, 10); return { size: s, lines: [t] }; }
  const best = bestLines(x, chunks(t), 2, w, f);
  for (let s = max; s >= 12; s -= 1) { setFont(x, w, s, f); if (best.lines.every((l: any) => tw(x, l) <= maxW)) return { size: s, lines: best.lines }; }
  return { size: 12, lines: best.lines };
}

// ---------------------------------------------------------------- 見出しの改行
const HIRA = /^[ぁ-ゖ]+$/;
const KATA = /[ァ-ヺー]/;
const HAN = new RegExp("\\p{Script=Han}", "u");
const LAT = /[A-Za-z0-9]/;
const PARTICLE_START = /^(の|を|と|で|に|が|は|から|へ|まで|より|って|とは|について)/;
/** 改行してよい切れ目ごとの塊。pen は、その塊の前で改行するときの減点 */
function chunks(t: any) {
  const ws = [...new Intl.Segmenter("ja", { granularity: "word" }).segment(t)].map((s: any) => s.segment);
  const out: { s: string; pen: number }[] = [];
  for (const w of ws) {
    const prev = out[out.length - 1];
    if (!prev) { out.push({ s: w, pen: 0 }); continue; }
    const pl = prev.s.slice(-1), fc = w[0];
    let pen = 0;
    if ("「『（(【〈《".includes(pl) || "」』）)】〉》、。・ー！？!?，．ぁぃぅぇぉゃゅょっァィゥェォャュョッ".includes(fc) || /\s/.test(fc)) pen = Infinity;
    else if (KATA.test(pl) && KATA.test(fc)) pen = Infinity;
    else if (LAT.test(pl) && LAT.test(fc)) pen = Infinity;
    else if (HIRA.test(w) && HIRA.test(prev.s)) pen = 0.6;
    else if (HIRA.test(w)) pen = 0.18;
    else if (HAN.test(pl) && HAN.test(fc)) pen = 0.35;
    else if ((HAN.test(pl) && LAT.test(fc)) || (LAT.test(pl) && HAN.test(fc))) pen = 0.5;
    if (pen === Infinity) prev.s += w; else out.push({ s: w, pen });
  }
  return out;
}
const OPEN = /^[「『（【〈《(]/, CLOSE = /[」』）】〉》)]$/;
/** 括弧の外側の空きを除いた幅(括弧をぶら下げるため) */
function effW(x: any, t: any) { const em = parseFloat(x.font.match(/(\d+(?:\.\d+)?)px/)[1]); return tw(x, t) - ((OPEN.test(t) ? 0.5 : 0) + (CLOSE.test(t) ? 0.5 : 0)) * em; }
/** 塊を n 行に分ける中で、いちばん長い行が短く、減点が少ないもの */
function bestLines(x: any, cs: any, n: any, w: any, f: any) {
  setFont(x, w, 100, f);
  const widths = cs.map((c: any) => tw(x, c.s));
  let best: any = null;
  const rec = (start: number, left: number, acc: number[][]): void => {
    if (left === 1) { const parts = [...acc, [start, cs.length]]; score(parts); return; }
    for (let i = start + 1; i <= cs.length - left + 1; i++) rec(i, left - 1, [...acc, [start, i]]);
  };
  const score = (parts: number[][]) => {
    let pen = 0, maxw = 0;
    for (const [a, b] of parts) { if (a > 0) pen += cs[a].pen; let s = 0; for (let i = a; i < b; i++) s += widths[i]; maxw = Math.max(maxw, s); }
    if (pen === Infinity) return;
    const cost = maxw * (1 + pen);
    if (!best || cost < best.cost) best = { cost, pen, maxw, lines: parts.map(([a, b]) => cs.slice(a, b).map((c: any) => c.s).join("")) };
  };
  if (n > cs.length) return { cost: Infinity, lines: [] };
  rec(0, n, []);
  return best || { cost: Infinity, lines: [] };
}
/**
 * 見出しの組み方を決める。
 * - 短い見出しで「の基本」「を徹底解説」のような後ろの部分があれば、前を大きく後ろを小さく(主役と脇役)
 * - それ以外は、1〜3行に同じ大きさで分ける(最後の行を強調色にする)
 * - 見出しに「／」か改行を入れると、そこで改行する
 * box: {w,h}  opt: {weight, font, max, min, ratio(脇役の大きさ), lh(行の高さ), gap, maxLines}
 */
function layoutTitle(x: any, text: any, box: any, opt: any) {
  const o = { weight: 900, font: F.sans, max: 190, min: 46, ratio: 0.6, lh: 1.12, gap: 0, maxLines: 3, emphMax: 14, ...opt };
  text = text.trim();
  const manual = text.split(/[／\n]/).map((s: any) => s.trim()).filter(Boolean);
  let cand: any[] = [];
  // 主役と脇役
  const tryEmph = (main: string, tail: string) => {
    setFont(x, o.weight, 100, o.font); const mw = effW(x, main) / 100;
    setFont(x, o.tailWeight || o.weight, 100, o.tailFont || o.font); const tw1 = tw(x, tail) / 100;
    let s = Math.min(o.max, box.w / mw, box.w / (tw1 * o.ratio), box.h / (o.lh + o.lh * o.ratio + o.gap / 100));
    s = Math.floor(s);
    if (s < o.min) return;
    cand.push({ mode: "emph", score: s * 1.12, lines: [{ t: main, size: s, role: "main" }, { t: tail, size: Math.round(s * o.ratio), role: "tail" }] });
  };
  if (manual.length === 2 && manual[1].length <= 10) tryEmph(manual[0], manual[1]);
  if (manual.length === 1 && [...text].length <= o.emphMax) {
    const cs = chunks(text);
    for (let i = 1; i < cs.length; i++) {
      const main = cs.slice(0, i).map((c: any) => c.s).join(""), tail = cs.slice(i).map((c: any) => c.s).join("");
      if (PARTICLE_START.test(tail) && !/^[ぁ-ゖー]+$/.test(main) && [...tail].length <= 9 && [...main].length >= 2 && [...main].length >= [...tail].length - 1) tryEmph(main, tail);
    }
    // いちばん主役が長い(=まとまりの良い)ものを残す
    if (cand.length > 1) { cand.sort((a: any, b: any) => [...b.lines[0].t].length - [...a.lines[0].t].length); cand = [cand[0]]; }
  }
  // 同じ大きさで1〜3行
  const lineOpts = manual.length > 1 ? [{ lines: manual, pen: 0 }] : [1, 2, 3].filter((n: number) => n <= o.maxLines).map((n: number) => bestLines(x, chunks(text), n, o.weight, o.font)).filter((b: any) => b.lines.length);
  for (const b of lineOpts) {
    setFont(x, o.weight, 100, o.font);
    const mw = Math.max(...b.lines.map((l: any) => effW(x, l))) / 100, n = b.lines.length;
    const s = Math.floor(Math.min(o.max * (n > 1 ? 0.8 : 0.9), box.w / mw, box.h / (n * o.lh + (n - 1) * o.gap / 100)));
    cand.push({ mode: "lines", score: (s / (1 + (b.pen || 0) * 0.6)) * (1 - 0.06 * (n - 1)), lines: b.lines.map((t: string, i: number) => ({ t, size: s, role: i === n - 1 && n > 1 ? "accent" : "line" })) });
  }
  cand.sort((a: any, b: any) => b.score - a.score);
  const c = cand[0];
  // 大きすぎる文字を少し抑える(短い見出しが画面を埋めすぎないように)
  c.height = c.lines.reduce((h: number, l: any, i: number) => h + l.size * o.lh + (i ? o.gap : 0), 0);
  c.width = Math.max(...c.lines.map((l: any) => { setFont(x, l.role === "tail" ? o.tailWeight || o.weight : o.weight, l.size, l.role === "tail" ? o.tailFont || o.font : o.font); return effW(x, l.t); }));
  c.lh = o.lh; c.gap = o.gap;
  return c;
}
/** 組んだ見出しを、上端 top から描く。style(line, i) で行ごとの描き方を返す */
function drawTitle(x: any, lay: any, X: any, top: any, style: any) {
  let y = top;
  lay.lines.forEach((l: any, i: number) => {
    if (i) y += lay.gap;
    const st = style(l, i);
    setFont(x, st.weight || 900, l.size, st.font || F.sans, st.style || "");
    const base = y + l.size * (st.asc || 0.9);
    const lead = OPEN.test(l.t) ? 0.5 * l.size : 0, trail = CLOSE.test(l.t) ? 0.5 * l.size : 0;
    const al = st.align || "left";
    const X2 = al === "left" ? X - lead : al === "center" ? X + (trail - lead) / 2 : X + trail;
    sp(x, st.spacing ? st.spacing * l.size : 0);
    const fullW = tw(x, l.t) - (st.spacing ? st.spacing * l.size : 0);
    const left = al === "left" ? X2 : al === "center" ? X2 - fullW / 2 : X2 - fullW;
    sp(x, 0);
    if (st.before) st.before(base, l, left + lead, fullW - lead - trail);
    setFont(x, st.weight || 900, l.size, st.font || F.sans, st.style || "");
    sp(x, st.spacing ? st.spacing * l.size : 0);
    txt(x, l.t, X2, base, { ...st, tag: "title" });
    sp(x, 0);
    y += l.size * lay.lh;
  });
  return y;
}

// ---------------------------------------------------------------- 図形
function poly(x: any, pts: any, fill: any) { x.beginPath(); pts.forEach(([a, b]: number[], i: number) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.fillStyle = fill; x.fill(); }
function rr(x: any, X: any, Y: any, w: any, h: any, r: any, fill: any = null, stroke: any = null, lw: any = 2) { x.beginPath(); x.roundRect(X, Y, w, h, r); if (fill) { x.fillStyle = fill; x.fill(); } if (stroke) { x.strokeStyle = stroke; x.lineWidth = lw; x.stroke(); } }
function circle(x: any, cx: any, cy: any, r: any, fill: any) { x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = fill; x.fill(); }
function lin(x: any, x0: any, y0: any, x1: any, y1: any, stops: any) { const g = x.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]: [number, string]) => g.addColorStop(o, c)); return g; }
function noise(x: any, a: any = 0.03) { const d = x.getImageData(0, 0, W, H); let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (let i = 0; i < d.data.length; i += 4) { const n = (rnd() - 0.5) * 255 * a; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } x.putImageData(d, 0, 0); }
const kwList = (c: any): string[] => (c.keywords || []).map((k: string) => k.trim()).filter(Boolean).slice(0, 3);
/** 区切り記号つきで1行に並べる文字列の大きさを合わせる */
function inlineKw(x: any, items: any, sep: any, w: any, f: any, maxW: any, max: any, min: any) { const t = items.join(sep); return fitSize(x, t, w, f, maxW, max, min); }

// ================================================================ ① 知的なビジネスメディア風

function t1(x: any, c: any) {
  const Y = "#ffcf24", INK = "#0d0d0f";
  x.fillStyle = INK; x.fillRect(0, 0, W, H);
  poly(x, [[780, 0], [W, 0], [W, H], [580, H]], "#151519");
  poly(x, [[1030, 0], [W, 0], [W, H], [900, H]], "#1c1c22");
  x.save(); x.strokeStyle = "rgba(255,207,36,.55)"; x.lineWidth = 3; x.beginPath(); x.moveTo(1200, 0); x.lineTo(1100, 590); x.stroke(); x.restore();
  const kw = kwList(c);
  let top = 64;
  if (c.badge) { x.fillStyle = Y; x.fillRect(72, 60, 7, 32); setFont(x, 700, 26); txt(x, c.badge, 94, 86, { fill: "#fff", tag: "badge" }); top = 128; }
  const bottom = kw.length ? 596 : 640;
  // 補足を右に添えられるか、下に置くか
  const lay = layoutTitle(x, c.title, { w: 1100, h: bottom - top - (c.sub ? 20 : 0) }, { max: 190, ratio: 0.72, lh: 1.14, gap: 6 });
  const tail = lay.lines[lay.lines.length - 1];
  setFont(x, 900, tail.size); const tailW = tw(x, tail.t);
  let side = null;
  if (c.sub && lay.mode === "emph") { const avail = 1208 - (72 + tailW + 40) - 30; const b = fitBlock(x, c.sub, 700, F.sans, avail, 36, 28); if (avail >= 280 && b.size >= 28) side = b; }
  let subB = null;
  if (c.sub && !side) subB = fitBlock(x, c.sub, 700, F.sans, 1100, 40, 28);
  // 見出しの高さが足りなければ縮める
  let lay2 = lay;
  const subH = subB ? 28 + subB.lines.length * subB.size * 1.3 : 0;
  if (lay.height + subH > bottom - top) lay2 = layoutTitle(x, c.title, { w: 1100, h: bottom - top - subH }, { max: 190, ratio: 0.72, lh: 1.14, gap: 6 });
  const groupH = lay2.height + subH;
  let y = top + Math.max(0, (bottom - top - groupH) / 2);
  const endY = drawTitle(x, lay2, 72, y, (l: any) => (l.role === "main" || l.role === "accent")
    ? { fill: INK, spacing: -0.02, before: (base: number, l2: any, x0: number, w: number) => { poly(x, [[x0 - 16, base - l.size * 0.98], [x0 + w + 34, base - l.size * 0.98], [x0 + w + 14, base + l.size * 0.16], [x0 - 28, base + l.size * 0.16]], Y); } }
    : { fill: "#fff", spacing: -0.01 });
  if (side) {
    const lastBase = endY - tail.size * lay2.lh + tail.size * 0.9; const hx = 72 + tailW + 40; const bh = side.lines.length * side.size * 1.32;
    x.fillStyle = Y; x.fillRect(hx, lastBase - tail.size * 0.72, 4, tail.size * 0.72);
    setFont(x, 700, side.size); side.lines.forEach((l: any, i: number) => txt(x, l, hx + 24, lastBase - tail.size * 0.72 + side.size * 1.05 + i * side.size * 1.32 + (tail.size * 0.72 - bh) / 2, { fill: "#e9e9ee", tag: "sub" }));
  }
  if (subB) { let yy = endY + 28; x.fillStyle = Y; x.fillRect(72, yy, 4, subB.lines.length * subB.size * 1.3); setFont(x, 700, subB.size); subB.lines.forEach((l: any, i: number) => txt(x, l, 96, yy + subB.size * 1.02 + i * subB.size * 1.3, { fill: "#e9e9ee", tag: "sub" })); }
  // 下の行
  x.fillStyle = "#2a2a31"; x.fillRect(72, 624, 1136, 1);
  setFont(x, 600, 20, F.inter); sp(x, 2); const cw = tw(x, COMPANY); txt(x, COMPANY, 1208, 672, { fill: "#77777f", align: "right", tag: "company" }); sp(x, 0);
  if (kw.length) { x.fillStyle = Y; x.fillRect(72, 652, 12, 12); inlineKw(x, kw, "　／　", 500, F.sans, 1136 - cw - 60 - 24, 28, 18); txt(x, kw.join("　／　"), 96, 668, { fill: "#d0d0d8", tag: "kw" }); }
}

// ================================================================ ② 高級感のあるプレミアム風
function t2(x: any, c: any) {
  x.fillStyle = lin(x, 0, 0, W, H, [[0, "#06101f"], [0.55, "#0c1d36"], [1, "#050b16"]]); x.fillRect(0, 0, W, H);
  const g = x.createRadialGradient(640, 330, 10, 640, 330, 640); g.addColorStop(0, "rgba(212,175,95,0.22)"); g.addColorStop(1, "rgba(212,175,95,0)"); x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.save(); x.globalAlpha = 0.14; x.strokeStyle = "#d4af5f"; for (let i = 0; i < 9; i++) { x.beginPath(); x.moveTo(840 + i * 44, 0); x.lineTo(520 + i * 44, H); x.stroke(); } x.restore();
  const gold = lin(x, 0, 0, W, H, [[0, "#8a6a2a"], [0.3, "#f3dc9a"], [0.5, "#b8903f"], [0.75, "#f6e3a8"], [1, "#8a6a2a"]]);
  x.strokeStyle = gold; x.lineWidth = 2; x.strokeRect(34, 34, W - 68, H - 68); x.lineWidth = 1; x.strokeRect(46, 46, W - 92, H - 92);
  // 上: 会社名と飾り線
  setFont(x, 600, 20, F.inter); sp(x, 8); txt(x, COMPANY, 640 + 4, 108, { fill: "#cdb27a", align: "center", tag: "company" }); sp(x, 0);
  x.fillStyle = gold; x.fillRect(480, 132, 120, 1.5); x.fillRect(680, 132, 120, 1.5); x.save(); x.translate(640, 133); x.rotate(Math.PI / 4); x.fillRect(-6, -6, 12, 12); x.restore();
  const kw = kwList(c);
  const top = 160, bottom = kw.length ? 590 : 650;
  const subB = c.sub ? fitBlock(x, c.sub, 700, F.sans, 1000, 42, 32) : null;
  const subH = subB ? 34 + subB.lines.length * subB.size * 1.3 : 0;
  const lay = layoutTitle(x, c.title, { w: 1060, h: bottom - top - subH }, { font: F.serif, max: 176, ratio: 0.5, lh: 1.16, gap: 10, tailWeight: 700 });
  let y = top + (bottom - top - lay.height - subH) / 2;
  const end = drawTitle(x, lay, 640, y, (l: any) => {
    if (l.role === "tail") return { font: F.serif, weight: 700, fill: "#fff", align: "center", spacing: 0.22, before: (base: number) => { setFont(x, 700, l.size, F.serif); const w = tw(x, l.t) + 0.22 * l.size * [...l.t].length; x.fillStyle = "rgba(212,175,95,.7)"; x.fillRect(640 - w / 2 - 170, base - l.size * 0.36, 130, 1); x.fillRect(640 + w / 2 + 40, base - l.size * 0.36, 130, 1); setFont(x, 700, l.size, F.serif); } };
    const gt = lin(x, 0, 0, 0, 1, [[0, "#fff"], [1, "#fff"]]);
    return { font: F.serif, weight: 900, align: "center", spacing: 0.03, shadow: { color: "rgba(0,0,0,.6)", blur: 22, y: 8 }, before: (base: number) => { GRAD = lin(x, 0, base - l.size * 0.9, 0, base + l.size * 0.1, [[0, "#fff1c4"], [0.45, "#e4c06e"], [0.58, "#b88a35"], [1, "#f3d88f"]]); }, get fill() { return GRAD; } };
  });
  if (subB) { setFont(x, 700, subB.size); subB.lines.forEach((l: any, i: number) => txt(x, l, 640, end + 34 + subB.size * 0.95 + i * subB.size * 1.3, { fill: "#f6ead0", align: "center", tag: "sub" })); }
  if (kw.length) { const sep = "　◆　"; inlineKw(x, kw, sep, 500, F.sans, 1000, 28, 18); txt(x, kw.join(sep), 640, 640, { fill: "#d6be8a", align: "center", tag: "kw" }); }
  if (c.badge) { const s = Math.min(150 + Math.max(0, [...c.badge].length - 4) * 22, 230); poly(x, [[46, 46], [46 + s, 46], [46, 46 + s]], gold); x.save(); x.translate(46 + s * 0.33, 46 + s * 0.33); x.rotate(-Math.PI / 4); setFont(x, 900, 24); txt(x, c.badge, 0, 8, { fill: "#0b1a30", align: "center", tag: "badge" }); x.restore(); }
  noise(x, 0.025);
}

// ================================================================ ③ ポップで親しみやすい(色を絞った大人のポップ)
function t3(x: any, c: any) {
  const BG = "#fbeee4", CO = "#f0694a", NV = "#1f2547";
  x.fillStyle = BG; x.fillRect(0, 0, W, H);
  circle(x, 1210, 40, 240, CO);
  x.save(); x.strokeStyle = NV; x.lineWidth = 3; x.beginPath(); x.arc(1210, 40, 290, 1.2, 2.6); x.stroke(); x.restore();
  x.fillStyle = "rgba(31,37,71,.16)"; for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) { x.beginPath(); x.arc(1060 + i * 26, 560 + j * 26, 4, 0, Math.PI * 2); x.fill(); }
  circle(x, 1180, 690, 120, "#f6c9b8");
  const kw = kwList(c);
  let top = 70;
  if (c.badge) { x.save(); x.translate(72, 52); x.rotate(-0.05); setFont(x, 900, 28); const w = tw(x, c.badge) + 44; rr(x, 0, 0, w, 54, 27, NV); txt(x, c.badge, 22, 37, { fill: "#fff", tag: "badge" }); x.restore(); top = 132; }
  const bottom = kw.length ? 560 : 650;
  const subB = c.sub ? fitBlock(x, c.sub, 900, F.sans, 1000, 38, 26, 1) : null;
  const subH = subB ? 96 : 0;
  const lay = layoutTitle(x, c.title, { w: 880, h: bottom - top - subH }, { max: 176, ratio: 0.66, lh: 1.16, gap: 8 });
  const y = top + (bottom - top - lay.height - subH) / 2;
  x.save(); x.translate(0, 0);
  const end = drawTitle(x, lay, 80, y, (l: any) => {
    const s = l.size, main = l.role !== "tail" && l.role !== "line";
    return { fill: l.role === "tail" || l.role === "accent" ? CO : NV, strokes: [["#fff", s * 0.18]], before: (base: number, l2: any, x0: number) => { const X2 = 80 - (OPEN.test(l.t) ? 0.5 * s : 0); setFont(x, 900, s); x.save(); x.textAlign = "left"; x.lineJoin = "round"; x.strokeStyle = l.role === "tail" || l.role === "accent" ? NV : CO; x.lineWidth = s * 0.18; x.strokeText(l.t, X2 + s * 0.05, base + s * 0.06); x.fillStyle = x.strokeStyle; x.fillText(l.t, X2 + s * 0.05, base + s * 0.06); x.restore(); } };
  });
  x.restore();
  if (subB) { const yy = end + 22; setFont(x, 900, subB.size); const w = tw(x, subB.lines[0]) + 56; rr(x, 80, yy, w, 66, 33, NV); poly(x, [[120, yy + 62], [156, yy + 62], [112, yy + 96]], NV); txt(x, subB.lines[0], 108, yy + 33 + subB.size * 0.36, { fill: "#fff", tag: "sub" }); }
  if (kw.length) {
    setFont(x, 700, 26); let X = 80; const rots = [-0.025, 0.02, -0.015];
    const total = kw.reduce((a: number, k: string) => a + tw(x, k) + 44 + 18, 0); const sc = total > 1000 ? 1000 / total : 1;
    kw.forEach((k: string, i: number) => { setFont(x, 700, 26 * sc); const w = tw(x, k) + 44 * sc; x.save(); x.translate(X, 610); x.rotate(rots[i]); rr(x, 0, 0, w, 50 * sc, 25 * sc, "#fff", NV, 2.5); txt(x, k, 22 * sc, 34 * sc, { fill: NV, tag: "kw" + i }); x.restore(); X += w + 18; });
  }
  setFont(x, 700, 20, F.inter); txt(x, COMPANY, 1208, 688, { fill: NV, align: "right", tag: "company" });
}

// ================================================================ ④ 先進的なテクノロジー風
function t4(x: any, c: any) {
  x.fillStyle = lin(x, 0, 0, W, H, [[0, "#04050f"], [1, "#0a0f2e"]]); x.fillRect(0, 0, W, H);
  x.save(); x.strokeStyle = "rgba(80,160,255,0.22)"; x.lineWidth = 1; const hz = 470, vx = 1000;
  for (let i = -24; i <= 24; i++) { x.beginPath(); x.moveTo(vx, hz); x.lineTo(vx + i * 150, H); x.stroke(); }
  for (let k = 0; k < 10; k++) { const yy = hz + Math.pow(k / 9, 2.2) * (H - hz); x.beginPath(); x.moveTo(0, yy); x.lineTo(W, yy); x.stroke(); } x.restore();
  x.fillStyle = lin(x, 0, hz, 0, H, [[0, "rgba(4,5,15,0)"], [1, "rgba(4,5,15,0.8)"]]); x.fillRect(0, hz, W, H - hz);
  // 右の光る輪(文字は入れない)
  const cx = 1065, cy = 300;
  const ring = (r: number, col: string, w: number, blur = 26) => { x.save(); x.shadowColor = col; x.shadowBlur = blur; x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke(); x.restore(); };
  ring(150, "rgba(0,229,255,.9)", 3); ring(112, "rgba(167,92,255,.7)", 2); ring(64, "rgba(0,229,255,.5)", 1.5, 12);
  x.save(); x.setLineDash([3, 9]); x.strokeStyle = "rgba(0,229,255,.5)"; x.beginPath(); x.arc(cx, cy, 186, 0, Math.PI * 2); x.stroke(); x.restore();
  x.save(); x.strokeStyle = "rgba(167,92,255,.9)"; x.lineWidth = 5; x.shadowColor = "#a75cff"; x.shadowBlur = 20; x.beginPath(); x.arc(cx, cy, 150, -0.9, 0.2); x.stroke(); x.restore();
  for (const [a, r, col] of [[2.4, 150, "#00e5ff"], [0.2, 150, "#a75cff"], [4.2, 112, "#00e5ff"]] as [number, number, string][]) { x.save(); x.shadowColor = col; x.shadowBlur = 18; circle(x, cx + r * Math.cos(a), cy + r * Math.sin(a), 6, col); x.restore(); }
  const core = x.createRadialGradient(cx, cy, 0, cx, cy, 64); core.addColorStop(0, "rgba(0,229,255,.45)"); core.addColorStop(1, "rgba(0,229,255,0)"); x.fillStyle = core; x.beginPath(); x.arc(cx, cy, 64, 0, Math.PI * 2); x.fill();
  const kw = kwList(c);
  let top = 70;
  if (c.badge) { setFont(x, 700, 22); const w = tw(x, c.badge) + 36; rr(x, 72, 56, w, 40, 4, "rgba(0,229,255,.08)", "#00e5ff", 1.5); txt(x, c.badge, 90, 84, { fill: "#7fe9ff", tag: "badge" }); top = 128; }
  const bottom = kw.length ? 590 : 640;
  const subB = c.sub ? fitBlock(x, c.sub, 700, F.sans, 760, 34, 24, 1) : null;
  const subH = subB ? 30 + 64 : 0;
  const lay = layoutTitle(x, c.title, { w: 780, h: bottom - top - subH }, { max: 150, ratio: 0.72, lh: 1.14, gap: 6 });
  const y = top + (bottom - top - lay.height - subH) / 2;
  const end = drawTitle(x, lay, 72, y, (l: any) => (l.role === "main" || l.role === "accent")
    ? { shadow: { color: "rgba(0,229,255,.65)", blur: 26 }, before: (base: number) => { GRAD = lin(x, 72, 0, 72 + 780, 0, [[0, "#ffffff"], [0.35, "#9ff3ff"], [1, "#b07cff"]]); }, get fill() { return GRAD; } }
    : { fill: "#fff" });
  if (subB) { const yy = end + 30; setFont(x, 700, subB.size); const w = tw(x, subB.lines[0]) + 52; x.strokeStyle = "#00e5ff"; x.lineWidth = 2; x.strokeRect(72, yy, w, 60); x.fillStyle = "#00e5ff"; x.fillRect(72, yy, 7, 60); txt(x, subB.lines[0], 98, yy + 30 + subB.size * 0.36, { fill: "#e8f6ff", tag: "sub" }); }
  if (kw.length) { setFont(x, 700, 24); let X = 72; const gap = 44; const total = kw.reduce((a: number, k: string) => a + tw(x, k) + 30 + gap, 0); const sc = Math.min(1, 1100 / total); kw.forEach((k: string, i: number) => { setFont(x, 700, 24 * sc); poly(x, [[X, 646 - 14 * sc], [X + 14 * sc, 646 - 7 * sc], [X, 646]], "#00e5ff"); txt(x, k, X + 26 * sc, 654, { fill: "#c6d2ff", tag: "kw" + i }); X += tw(x, k) + 26 * sc + gap * sc; }); }
  setFont(x, 600, 18, F.inter); sp(x, 2); txt(x, COMPANY, 1208, kw.length ? 700 : 660, { fill: "#6a78a8", align: "right", tag: "company" }); sp(x, 0);
}

// ================================================================ ⑤ インパクト重視(品位のあるYouTube風)
function t5(x: any, c: any) {
  const NV = "#0a1a33", GD = "#e9b949";
  const kw = kwList(c);
  const split = kw.length && [...c.title].length <= 18 ? 900 : null;
  x.fillStyle = NV; x.fillRect(0, 0, W, H);
  // 斜めの光の帯
  x.save(); x.globalAlpha = 0.5; x.fillStyle = lin(x, 0, 0, W, H, [[0, "#163a6b"], [1, "#0a1a33"]]); poly(x, [[0, 0], [700, 0], [420, H], [0, H]], x.fillStyle); x.restore();
  x.fillStyle = "rgba(255,255,255,.035)"; for (let i = -10; i < 40; i++) poly(x, [[i * 46, 0], [i * 46 + 16, 0], [i * 46 - 300, H], [i * 46 - 316, H]], x.fillStyle);
  if (split) { poly(x, [[split + 60, 0], [W, 0], [W, H], [split - 80, H]], "#06101f"); x.save(); x.strokeStyle = GD; x.lineWidth = 10; x.beginPath(); x.moveTo(split + 60, 0); x.lineTo(split - 80, H); x.stroke(); x.restore(); }
  else { poly(x, [[1150, 0], [W, 0], [W, H], [1010, H]], GD); poly(x, [[1190, 0], [W, 0], [W, H], [1050, H]], "#06101f"); }
  let top = 56;
  if (c.badge) { x.save(); x.translate(64, 46); x.rotate(-0.04); setFont(x, 900, 36); const w = tw(x, c.badge) + 48; x.fillStyle = GD; x.fillRect(0, 0, w, 62); txt(x, c.badge, 24, 45, { fill: NV, tag: "badge" }); x.restore(); top = 132; }
  const subB = c.sub ? fitBlock(x, c.sub, 900, F.sans, (split ? split - 140 : 1000) - 60, 46, 28, 1) : null;
  const bottom = (subB ? 556 : 660) - (kw.length && !split ? 56 : 0);
  const tw0 = split ? split - 150 : 1080;
  const kwRow = kw.length && !split;
  const lay = layoutTitle(x, c.title, { w: tw0, h: bottom - top }, { max: 200, ratio: 0.74, lh: 1.12, gap: 6 });
  const y = top + (bottom - top - lay.height) / 2;
  x.save(); x.translate(60, 0);
  drawTitle(x, lay, 0, y, (l: any) => ({ fill: l.role === "tail" || l.role === "accent" ? GD : "#fff", strokes: [["#020812", l.size * 0.16]], shadow: { color: "rgba(0,0,0,.55)", blur: 0, x: l.size * 0.05, y: l.size * 0.06 }, spacing: -0.03 }));
  x.restore();
  if (subB) { const w = Math.min((split ? split - 120 : 1100), tw((setFont(x, 900, subB.size), x), subB.lines[0]) + 110); poly(x, [[0, 580], [w + 30, 580], [w, 664], [0, 664]], "#fff"); txt(x, subB.lines[0], 60, 622 + subB.size * 0.36, { fill: NV, tag: "sub" }); }
  if (kwRow) { setFont(x, 900, 26); let X = 64; const yy = bottom + 40; kw.forEach((k: string, i: number) => { x.save(); x.strokeStyle = GD; x.lineWidth = 4; x.lineCap = "round"; x.lineJoin = "round"; x.beginPath(); x.moveTo(X, yy - 8); x.lineTo(X + 8, yy); x.lineTo(X + 22, yy - 18); x.stroke(); x.restore(); txt(x, k, X + 34, yy, { fill: "#fff", tag: "kw" + i }); X += tw(x, k) + 34 + 44; }); }
  if (kw.length && split) {
    const X = split + 40; setFont(x, 700, 18, F.inter);
    const sz = Math.min(30, ...kw.map((k: string) => { setFont(x, 900, 30); return 30 * Math.min(1, (W - X - 90) / tw(x, k)); }));
    const y0 = 360 - ((kw.length - 1) * sz * 2) / 2;
    kw.forEach((k: string, i: number) => { const yy = y0 + i * sz * 2; const xx = X - i * 22 + 40; x.save(); x.strokeStyle = GD; x.lineWidth = 5; x.lineCap = "round"; x.lineJoin = "round"; x.beginPath(); x.moveTo(xx, yy - sz * 0.3); x.lineTo(xx + sz * 0.3, yy); x.lineTo(xx + sz * 0.8, yy - sz * 0.7); x.stroke(); x.restore(); setFont(x, 900, sz); txt(x, k, xx + sz * 1.2, yy, { fill: "#fff", tag: "kw" + i }); });
  }
  setFont(x, 600, 18, F.inter); txt(x, COMPANY, 1250, 702, { fill: "#a9b4c8", align: "right", tag: "company" });
}

// ================================================================ ⑥ おしゃれな雑誌の表紙風(横組み)
function t6(x: any, c: any) {
  const PAPER = "#f3eee4", INK = "#1b1b1b", TC = "#c8553d", NV = "#1f3b57", MU = "#d9a441";
  x.fillStyle = PAPER; x.fillRect(0, 0, W, H);
  const kw = kwList(c);
  const px0 = 940;
  x.fillStyle = NV; x.fillRect(px0, 0, W - px0, H);
  circle(x, 1170, 120, 110, TC); x.fillStyle = MU; x.fillRect(px0 - 70, 560, 140, 140);
  // 誌名(会社名)
  setFont(x, 900, 82, F.play, "italic"); sp(x, -1); txt(x, COMPANY, 56, 104, { fill: INK, tag: "company" }); sp(x, 0);
  x.fillStyle = INK; x.fillRect(60, 128, 820, 3); x.fillRect(60, 136, 820, 1);
  let top = 168;
  if (c.badge) { setFont(x, 700, 22); sp(x, 2); const w = tw(x, c.badge); txt(x, c.badge, 60, 186, { fill: TC, tag: "badge" }); x.fillStyle = TC; x.fillRect(60 + w + 16, 178, 80, 2); sp(x, 0); top = 206; }
  const bottom = 680;
  const subB = c.sub ? fitBlock(x, c.sub, 700, F.sans, 800, 34, 24) : null;
  const subH = subB ? 26 + subB.lines.length * subB.size * 1.35 : 0;
  const lay = layoutTitle(x, c.title, { w: 820, h: bottom - top - subH }, { font: F.serif, max: 168, ratio: 0.56, lh: 1.18, gap: 4 });
  const y = top + (bottom - top - lay.height - subH) / 2;
  const end = drawTitle(x, lay, 56, y, (l: any) => ({ font: F.serif, fill: l.role === "tail" || l.role === "accent" ? TC : INK, spacing: -0.01 }));
  if (subB) { x.fillStyle = INK; x.fillRect(60, end + 10, 46, 3); setFont(x, 700, subB.size); subB.lines.forEach((l: any, i: number) => txt(x, l, 60, end + 26 + subB.size * 1.05 + i * subB.size * 1.35, { fill: "#333", tag: "sub" })); }
  // 右の紺の面: キーワード(目次)
  if (kw.length) {
    const X = px0 + 50; const maxW = W - X - 40;
    let s = 30; for (const k of kw) { setFont(x, 700, 30); s = Math.min(s, 30 * Math.min(1, maxW / tw(x, k))); }
    const y0 = 400 - ((kw.length - 1) * s * 2.3) / 2;
    setFont(x, 700, 16, F.inter); sp(x, 4); x.fillStyle = MU; x.fillRect(X, y0 - s * 1.9, 30, 2); sp(x, 0);
    kw.forEach((k: string, i: number) => { const yy = y0 + i * s * 2.3; x.fillStyle = MU; x.fillRect(X, yy - s * 0.45, 10, 10); setFont(x, 700, s); txt(x, k, X + 24, yy, { fill: "#fff", tag: "kw" + i }); x.fillStyle = "rgba(255,255,255,.25)"; x.fillRect(X, yy + s * 0.75, maxW, 1); });
  }
  noise(x, 0.035);
}

// ================================================================ ⑦ ホワイト×ブルー(知的・清潔)
function t7(x: any, c: any) {
  const BL = "#2563eb", NV = "#0f1e3d";
  x.fillStyle = "#ffffff"; x.fillRect(0, 0, W, H);
  x.strokeStyle = "rgba(37,99,235,.07)"; x.lineWidth = 1; for (let i = 0; i < W; i += 40) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); } for (let j = 0; j < H; j += 40) { x.beginPath(); x.moveTo(0, j); x.lineTo(W, j); x.stroke(); }
  // 右: 上がっていく棒グラフと線
  poly(x, [[870, H], [W, 300], [W, H]], "rgba(37,99,235,.06)");
  const bars = [0.32, 0.45, 0.4, 0.62, 0.86]; const bx = 930, bw = 46, base = 600, bh = 380;
  bars.forEach((v: number, i: number) => { const h = bh * v; x.fillStyle = lin(x, 0, base - h, 0, base, [[0, i === bars.length - 1 ? BL : "#93b4f5"], [1, i === bars.length - 1 ? "#1d4ed8" : "#dbe6fd"]]); x.beginPath(); x.roundRect(bx + i * 62, base - h, bw, h, [8, 8, 0, 0]); x.fill(); });
  x.save(); x.strokeStyle = NV; x.lineWidth = 3; x.beginPath(); bars.forEach((v: number, i: number) => { const px = bx + i * 62 + bw / 2, py = base - bh * v - 34; i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke();
  bars.forEach((v: number, i: number) => { const px = bx + i * 62 + bw / 2, py = base - bh * v - 34; circle(x, px, py, 7, "#fff"); x.lineWidth = 3; x.beginPath(); x.arc(px, py, 7, 0, Math.PI * 2); x.stroke(); }); x.restore();
  x.fillStyle = NV; x.fillRect(910, base, 320, 2);
  const kw = kwList(c);
  x.fillStyle = BL; x.fillRect(0, 0, 14, H);
  let top = 76;
  if (c.badge) { setFont(x, 700, 24); const w = tw(x, c.badge) + 32; x.fillStyle = BL; x.fillRect(72, 56, w, 44); txt(x, c.badge, 88, 86, { fill: "#fff", tag: "badge" }); top = 140; }
  const bottom = kw.length ? 580 : 640;
  const subB = c.sub ? fitBlock(x, c.sub, 700, F.sans, 780, 36, 26) : null;
  const subH = subB ? 30 + subB.lines.length * subB.size * 1.35 : 0;
  const lay = layoutTitle(x, c.title, { w: 790, h: bottom - top - subH }, { max: 170, ratio: 0.62, lh: 1.14, gap: 4 });
  const y = top + (bottom - top - lay.height - subH) / 2;
  const end = drawTitle(x, lay, 72, y, (l: any) => ({ fill: l.role === "tail" || l.role === "accent" ? BL : NV, spacing: -0.02 }));
  if (subB) { setFont(x, 700, subB.size); subB.lines.forEach((l: any, i: number) => txt(x, l, 74, end + 30 + subB.size * 0.95 + i * subB.size * 1.35, { fill: "#4a5876", tag: "sub" })); }
  if (kw.length) { const sep = "　"; setFont(x, 700, 26); let X = 72; kw.forEach((k: string, i: number) => { circle(x, X + 7, 644, 7, BL); txt(x, k, X + 24, 654, { fill: NV, tag: "kw" + i }); X += tw(x, k) + 24 + 40; }); }
  setFont(x, 600, 18, F.inter); txt(x, COMPANY, 1216, 660, { fill: "#6b7a99", align: "right", tag: "company" });
}

// ================================================================ ⑧ ベージュ×セージグリーン(上品・親しみ)
function t8(x: any, c: any) {
  const BG = "#f4efe6", SG = "#8fa58a", DG = "#2f4a3a";
  x.fillStyle = BG; x.fillRect(0, 0, W, H);
  const kw = kwList(c);
  // 下の半円(日の出)と、細いアーチの線
  x.beginPath(); x.ellipse(640, kw.length ? 790 : 800, 700, kw.length ? 260 : 180, 0, 0, Math.PI * 2); x.fillStyle = SG; x.fill();
  x.save(); x.strokeStyle = SG; x.lineWidth = 2; x.beginPath(); x.moveTo(130, H); x.lineTo(130, 330); x.arc(640, 330, 510, Math.PI, 0); x.lineTo(1150, H); x.stroke();
  x.globalAlpha = 0.5; x.lineWidth = 1; x.beginPath(); x.moveTo(110, H); x.lineTo(110, 330); x.arc(640, 330, 530, Math.PI, 0); x.lineTo(1170, H); x.stroke(); x.restore();
  circle(x, 1215, 250, 38, "rgba(143,165,138,.35)"); circle(x, 62, 300, 20, "rgba(143,165,138,.35)");
  let top = 70;
  if (c.badge) { setFont(x, 700, 24); const w = tw(x, c.badge) + 40; rr(x, 640 - w / 2, 52, w, 44, 22, DG); txt(x, c.badge, 640, 82, { fill: "#fff", align: "center", tag: "badge" }); top = 124; }
  const bottom = kw.length ? 510 : 600;
  const subB = c.sub ? fitBlock(x, c.sub, 500, F.sans, 860, 36, 26) : null;
  const subH = subB ? 26 + subB.lines.length * subB.size * 1.35 : 0;
  const lay = layoutTitle(x, c.title, { w: 900, h: bottom - top - subH }, { max: 160, ratio: 0.56, lh: 1.16, gap: 4 });
  const y = top + (bottom - top - lay.height - subH) / 2;
  const end = drawTitle(x, lay, 640, y, (l: any) => ({ align: "center", fill: l.role === "tail" || l.role === "accent" ? "#5f7d5a" : DG, spacing: 0.01 }));
  if (subB) { setFont(x, 500, subB.size); subB.lines.forEach((l: any, i: number) => txt(x, l, 640, end + 26 + subB.size * 0.95 + i * subB.size * 1.35, { fill: "#4b5a4f", align: "center", tag: "sub" })); }
  if (kw.length) { const sep = "　・　"; inlineKw(x, kw, sep, 700, F.sans, 760, 28, 18); txt(x, kw.join(sep), 640, 612, { fill: "#fff", align: "center", tag: "kw" }); }
  setFont(x, 600, 18, F.inter); txt(x, COMPANY, 640, kw.length ? 676 : 668, { fill: kw.length ? "rgba(255,255,255,.85)" : "#fff", align: "center", tag: "company" });
}

// ================================================================ ⑨ ラベンダー×パープル(現代的・ガラス)
function t9(x: any, c: any) {
  const PU = "#5b21b6", DP = "#2e1065";
  x.fillStyle = lin(x, 0, 0, W, H, [[0, "#f1ecff"], [1, "#e2d6ff"]]); x.fillRect(0, 0, W, H);
  x.save(); x.filter = "blur(70px)"; circle(x, 1080, 160, 220, "#a78bfa"); circle(x, 1180, 560, 200, "#f0abfc"); circle(x, 860, 640, 160, "#818cf8"); circle(x, 120, 80, 140, "#ddd6fe"); x.restore();
  x.save(); x.strokeStyle = "rgba(91,33,182,.35)"; x.lineWidth = 2; x.beginPath(); x.arc(1090, 330, 210, 0, Math.PI * 2); x.stroke(); x.beginPath(); x.arc(1090, 330, 150, 0, Math.PI * 2); x.stroke(); x.restore();
  circle(x, 1240, 120, 16, PU); circle(x, 930, 520, 10, PU);
  const kw = kwList(c);
  // ガラスのカード
  const cx0 = 56, cy0 = 70, cw = 930, ch = 580;
  x.save(); x.shadowColor = "rgba(76,29,149,.18)"; x.shadowBlur = 50; x.shadowOffsetY = 20; rr(x, cx0, cy0, cw, ch, 36, "rgba(255,255,255,.55)"); x.restore(); rr(x, cx0, cy0, cw, ch, 36, null, "rgba(255,255,255,.95)", 2);
  let top = cy0 + 56;
  if (c.badge) { setFont(x, 700, 24); const w = tw(x, c.badge) + 40; rr(x, cx0 + 48, cy0 - 22, w, 46, 23, PU); txt(x, c.badge, cx0 + 68, cy0 + 9, { fill: "#fff", tag: "badge" }); top = cy0 + 64; }
  const bottom = kw.length ? cy0 + ch - 100 : cy0 + ch - 50;
  const subB = c.sub ? fitBlock(x, c.sub, 700, F.sans, cw - 120, 34, 24) : null;
  const subH = subB ? 28 + subB.lines.length * subB.size * 1.35 : 0;
  const lay = layoutTitle(x, c.title, { w: cw - 110, h: bottom - top - subH }, { max: 150, ratio: 0.62, lh: 1.14, gap: 4 });
  const y = top + (bottom - top - lay.height - subH) / 2;
  const end = drawTitle(x, lay, cx0 + 56, y, (l: any) => (l.role === "main" || l.role === "accent")
    ? { before: (base: number) => { GRAD = lin(x, cx0 + 56, 0, cx0 + 56 + lay.width, 0, [[0, DP], [1, "#7c3aed"]]); }, get fill() { return GRAD; }, spacing: -0.02 }
    : { fill: l.role === "tail" ? "#7c3aed" : DP, spacing: -0.02 });
  if (subB) { setFont(x, 700, subB.size); subB.lines.forEach((l: any, i: number) => txt(x, l, cx0 + 58, end + 28 + subB.size * 0.95 + i * subB.size * 1.35, { fill: "#5b4b80", tag: "sub" })); }
  if (kw.length) { x.fillStyle = "rgba(91,33,182,.18)"; x.fillRect(cx0 + 56, cy0 + ch - 92, cw - 112, 1); setFont(x, 700, 24); let X = cx0 + 56; const total = kw.reduce((a: number, k: string) => a + tw(x, k) + 56, 0); const sc = Math.min(1, (cw - 112) / total); kw.forEach((k: string, i: number) => { setFont(x, 700, 24 * sc); x.save(); x.translate(X + 6, cy0 + ch - 50); x.rotate(Math.PI / 4); x.fillStyle = "#8b5cf6"; x.fillRect(-5, -5, 10, 10); x.restore(); txt(x, k, X + 22, cy0 + ch - 41, { fill: DP, tag: "kw" + i }); X += tw(x, k) + 56 * sc; }); }
  setFont(x, 600, 18, F.inter); txt(x, COMPANY, 1224, 690, { fill: "#4c1d95", align: "right", tag: "company" });
}

// ================================================================ ⑩ ホワイト×コーラル(都会的なビジネスメディア)
function t10(x: any, c: any) {
  const CO = "#ef5b4c", INK = "#141414";
  x.fillStyle = "#ffffff"; x.fillRect(0, 0, W, H);
  // 右上の斜めの面と、下のコーラルの帯
  poly(x, [[1000, 0], [W, 0], [W, 260]], CO); poly(x, [[1120, 0], [W, 0], [W, 130]], "#ff8a7d");
  x.fillStyle = INK; x.fillRect(56, 44, W - 112, 6); x.fillRect(56, 56, W - 112, 1.5);
  const kw = kwList(c);
  const band = c.sub ? 112 : 0;
  if (band) { x.fillStyle = INK; x.fillRect(0, H - band, W, band); poly(x, [[0, H - band], [36, H - band], [0, H - band + 36]], CO); }
  let top = 84;
  if (c.badge) { setFont(x, 900, 24); const w = tw(x, c.badge) + 28; x.fillStyle = CO; x.fillRect(56, 82, w, 42); txt(x, c.badge, 70, 112, { fill: "#fff", tag: "badge" }); top = 146; }
  const kwH = kw.length ? 56 : 0;
  const bottom = H - band - 28 - kwH;
  const lay = layoutTitle(x, c.title, { w: 1120, h: bottom - top }, { max: 180, ratio: 0.6, lh: 1.14, gap: 6 });
  const y = top + (bottom - top - lay.height) / 2;
  const end = drawTitle(x, lay, 56, y, (l: any) => (l.role === "main" || l.role === "accent")
    ? { fill: INK, spacing: -0.03, before: (base: number, l2: any, x0: number, w: number) => { x.fillStyle = "rgba(239,91,76,.85)"; x.fillRect(x0 - 8, base - l.size * 0.36, w + 18, l.size * 0.42); } }
    : { fill: INK, spacing: -0.02 });
  if (kw.length) { setFont(x, 700, 26); let X = 58; const yy = Math.min(end + 44, H - band - 30); kw.forEach((k: string, i: number) => { x.fillStyle = CO; x.fillRect(X, yy - 11, 22, 3); txt(x, k, X + 32, yy, { fill: "#444", tag: "kw" + i }); X += tw(x, k) + 32 + 40; }); }
  if (band) { const b = fitBlock(x, c.sub, 900, F.sans, 900, 40, 26, 1); setFont(x, 900, b.size); txt(x, b.lines[0], 60, H - band / 2 + b.size * 0.36, { fill: "#fff", tag: "sub" }); setFont(x, 600, 18, F.inter); txt(x, COMPANY, 1224, H - band / 2 + 6, { fill: "#cfcfcf", align: "right", tag: "company" }); }
  else { setFont(x, 600, 18, F.inter); txt(x, COMPANY, 1224, 690, { fill: "#666", align: "right", tag: "company" }); }
}


/** 画面で直すサムネイルの文言(AI が見出し・補足・キーワードを作り、札は人が選ぶ) */
export interface ThumbnailCopy {
  headline: string;
  subline: string;
  keywords: string[];
  badge?: string;
}

export interface ThumbnailInput {
  headline: string;
  subline?: string;
  keywords?: string[];
  /** 札の言葉(THUMBNAIL_BADGES から選ぶ。空なら札なし) */
  badge?: string;
}

export interface ThumbnailTemplate {
  id: string;
  name: string;
  /** 雰囲気(選ぶときの説明) */
  mood: string;
  draw: (x: CanvasRenderingContext2D, c: any) => void;
}

export const THUMBNAIL_TEMPLATES: ThumbnailTemplate[] = [
  { id: "media", name: "ビジネスメディア", mood: "黒と黄色。知的で硬派", draw: t1 },
  { id: "premium", name: "プレミアム", mood: "紺と金。上質で落ち着いた", draw: t2 },
  { id: "pop", name: "ポップ", mood: "クリームとコーラル。親しみやすい", draw: t3 },
  { id: "tech", name: "テクノロジー", mood: "光る線。新しさと勢い", draw: t4 },
  { id: "impact", name: "インパクト", mood: "紺と金の極太文字。一覧で目立つ", draw: t5 },
  { id: "magazine", name: "雑誌の表紙", mood: "紙の質感と明朝体。おしゃれ", draw: t6 },
  { id: "blue", name: "ホワイト×ブルー", mood: "白と青のグラフ。清潔で知的", draw: t7 },
  { id: "sage", name: "ベージュ×セージ", mood: "やさしい緑。上品で親しみやすい", draw: t8 },
  { id: "lavender", name: "ラベンダー×パープル", mood: "すりガラス。現代的でおしゃれ", draw: t9 },
  { id: "coral", name: "ホワイト×コーラル", mood: "白とコーラル。都会的なメディア風", draw: t10 },
];

/** 札の言葉は、この中から選ぶ(空は札なし) */
export const THUMBNAIL_BADGES = ["", "社内研修", "新人向け", "基本", "実践", "保存版", "おさらい"] as const;

export const THUMB_WIDTH = W;
export const THUMB_HEIGHT = H;

/** テンプレートで canvas を 1280×720 に描く。返り値は文字の重なり・はみ出し(なければ空) */
export function drawThumbnailTemplate(canvas: HTMLCanvasElement, templateId: string, input: ThumbnailInput): string[] {
  canvas.width = W;
  canvas.height = H;
  const x = canvas.getContext("2d");
  if (!x) return [];
  const t = THUMBNAIL_TEMPLATES.find((tp) => tp.id === templateId) ?? THUMBNAIL_TEMPLATES[0];
  REC = [];
  x.save();
  t.draw(x, { title: input.headline.trim() || "研修動画", sub: (input.subline ?? "").trim(), keywords: input.keywords ?? [], badge: (input.badge ?? "").trim() });
  x.restore();
  x.letterSpacing = "0px";
  return checkThumbnailLayout();
}

/** 直前に描いたサムネイルの、文字の重なり・はみ出しを調べる */
export function checkThumbnailLayout(): string[] {
  const issues: string[] = [];
  for (const r of REC) if (r.l < 4 || r.t < 4 || r.r > W - 4 || r.b > H - 4) issues.push(`はみ出し: ${r.tag}`);
  for (let i = 0; i < REC.length; i++) for (let j = i + 1; j < REC.length; j++) {
    const a = REC[i], b = REC[j];
    const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l), oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    if (a.tag === "title" && b.tag === "title") { if (ox > 2 && oy > 6) issues.push("重なり: 見出しの行どうし"); continue; }
    if (ox > 2 && oy > 2) issues.push(`重なり: ${a.tag} と ${b.tag}`);
  }
  return [...new Set(issues)];
}

/** サムネイルに使う書体(アプリに同梱)を、描く前に読み込んでおく */
export async function loadThumbnailFonts(text: string): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const sample = text + COMPANY + "／・◆　社内研修新人向け基本実践保存版おさらい";
  const specs = ["500 100px " + F.sans, "700 100px " + F.sans, "900 100px " + F.sans, "700 100px " + F.serif, "900 100px " + F.serif, "600 100px " + F.inter, "italic 900 100px " + F.play];
  await Promise.all(specs.map((s) => document.fonts.load(s, sample).catch(() => [])));
}

/** canvas を PNG の base64(data: なし)にする */
export function canvasToPngBase64(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
}
