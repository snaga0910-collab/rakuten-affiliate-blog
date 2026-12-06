// ブログ記事(content/*.md)を note.com 投稿用の Markdown に変換する。
//   使い方: npm run note            … 全記事を変換
//           npm run note oral-care  … 1記事だけ変換
// 出力先: note-out/<slug>.md（Note投稿くんの publish-hybrid.js にそのまま渡せる形式）
//
// note.com 側の制約に合わせた変換をしている:
//   1. Markdownテーブルは note が非対応（投稿ツールが行ごとスキップする）ため、
//      箇条書きブロックに展開する。比較表は記事の核なので消えると価値が半減する。
//   2. [テキスト](URL) のリンク記法は note のエディタでそのまま文字列として
//      打ち込まれてしまうため、「テキスト」＋次行に生URLの形へ展開する。
//      note は生URLを自動でリンク化する。
//   3. HTMLコメント（meta-description）は削除する。
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import matter from "gray-matter";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const CONTENT_DIR = path.join(ROOT, "content");
const OUT_DIR = path.join(ROOT, "note-out");
const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || "https://hitorikurashi-note.vercel.app";

// note のハッシュタグ（各記事の性格に合わせる。10個以内が扱いやすい）
const TAGS = {
  "kitchen-paper": ["キッチンペーパー", "キッチン", "節約", "一人暮らし", "暮らしの工夫"],
  "seasoning-allinone": ["調味料", "万能調味料", "自炊", "一人暮らし", "時短ごはん"],
  "air-fryer": ["エアフライヤー", "ノンフライヤー", "キッチン家電", "一人暮らし", "買ってよかったもの"],
  "sous-vide": ["低温調理器", "鶏むね", "サラダチキン", "自炊", "一人暮らし"],
  "kotatsu": ["こたつ", "電気代", "節約", "冬支度", "一人暮らし"],
  "yoshikei": ["ヨシケイ", "食材宅配", "ミールキット", "一人暮らし", "時短"],
  "tsukurioki": ["シェフの無添つくりおき", "食材宅配", "作り置き", "一人暮らし", "時短"],
  "laundry-bleach": ["漂白剤", "洗濯", "部屋干し", "生乾き臭", "一人暮らし"],
  "oral-care": ["オーラルケア", "マウスウォッシュ", "デンタルフロス", "一人暮らし", "買ってよかったもの"],
  "fabric-softener": ["柔軟剤", "部屋干し", "洗濯", "一人暮らし", "暮らしの工夫"],
  "water-filter": ["浄水器", "一人暮らし", "節約", "暮らしの工夫", "買ってよかったもの"],
  "coffee-drip": ["コーヒー", "ドリップコーヒー", "在宅ワーク", "おうち時間", "節約"],
  "diatomite-bathmat": ["バスマット", "珪藻土", "一人暮らし", "暮らしの工夫", "時短家事"],
  "dishwasher-detergent": ["食洗機", "時短家事", "キッチン", "一人暮らし", "暮らしの工夫"],
  "toothbrush-head": ["電動歯ブラシ", "オーラルケア", "節約", "一人暮らし", "買ってよかったもの"],
  "laundry-detergent": ["洗濯洗剤", "部屋干し", "生乾き臭", "洗濯", "一人暮らし"],
  "washer-cleaner": ["洗濯槽クリーナー", "部屋干し", "洗濯", "一人暮らし", "暮らしの工夫"],
  "toothpaste": ["歯磨き粉", "オーラルケア", "一人暮らし", "節約", "暮らしの工夫"],
  "water-server": ["ウォーターサーバー", "宅配水", "一人暮らし", "節約", "暮らしの工夫"],
  "shampoo": ["シャンプー", "ヘアケア", "一人暮らし", "節約", "暮らしの工夫"],
  "dish-soap": ["食器用洗剤", "キッチン", "節約", "一人暮らし", "暮らしの工夫"],
  // 香水は「節約・暮らしの工夫」ではなくビューティー側のタグに寄せる。
  // note でも Pinterest でも、読者層が消耗品の節約記事とは別のため。
  "perfume": ["香水", "フレグランス", "コスメ", "美容", "買ってよかったもの"],
  "water-purifier-server": ["ウォーターサーバー", "浄水型", "一人暮らし", "固定費見直し", "暮らしの工夫"],
  "hikari-internet": ["光回線", "一人暮らし", "固定費見直し", "節約", "賃貸"],
  "meal-delivery": ["食材宅配", "ミールキット", "一人暮らし", "自炊", "時短"],
  "laundry-odor": ["部屋干し", "生乾き臭", "洗濯", "暮らしの工夫", "一人暮らし"],
  "clothes-deodorant": ["消臭スプレー", "ファブリーズ", "部屋干し", "洗濯", "一人暮らし"],
  "video-streaming": ["動画配信", "サブスク", "固定費見直し", "一人暮らし", "節約"],
  "interdental-brush": ["歯間ブラシ", "オーラルケア", "デンタルケア", "一人暮らし", "買ってよかったもの"],
  "water-cost": ["浄水器", "ウォーターサーバー", "一人暮らし", "節約", "暮らしの工夫"],
};

/** Markdownテーブルを、note で読める箇条書きブロックに変換する。 */
// 表から拾った商品リンク。記事ごとに convert() の先頭でリセットする。
let productLinks = [];

function tableToList(lines) {
  const rows = lines
    .filter((l) => l.trim().startsWith("|"))
    .map((l) =>
      stripBold(l.trim())
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((c) => c.trim())
    );
  if (rows.length < 2) return [];
  const header = rows[0];
  // 2行目が |---|---| の区切りなら本体は3行目以降
  const isSep = rows[1].every((c) => /^:?-{2,}:?$/.test(c));
  const body = rows.slice(isSep ? 2 : 1);

  // 表のセルからリンク記法を外してテキストだけにする。
  // ヘッダー行に商品名リンクが入っている表（「| | [A社](url) | [B社](url) |」の形）
  // があり、そのままだと本文に長い広告URLが残ってしまう。
  const plain = (c) => String(c).replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

  const out = [];
  for (const row of body) {
    // 1列目は商品名（リンクを含むことが多い）
    const name = plain(row[0] || "");
    // 商品URLは本文には出さないが、記事末の「商品ページ」にまとめるため拾っておく。
    // 2026-09-12: 表にしか商品リンクがない記事で、note版の商品リンクが
    // 全部消えていた（interdental-brush / kitchen-paper / laundry-bleach /
    // seasoning-allinone が0本）。買える導線がないまま投稿していた。
    const href = /\[[^\]]+\]\(([^)]+)\)/.exec(row[0] || "");
    // A8は掲載サイトの登録が要るので note には絶対に出さない。楽天だけ拾う。
    if (
      href &&
      !isAdUrl(href[1]) &&
      /hb\.afl\.rakuten/.test(href[1]) &&
      !productLinks.some((x) => x.url === href[1])
    ) {
      productLinks.push({ name, url: href[1] });
    }
    out.push(`◾️ ${name}`);
    // 2列目以降を「項目: 値」で並べる
    const details = [];
    for (let i = 1; i < row.length; i++) {
      const key = plain(header[i] || "");
      const val = plain(row[i] || "");
      if (!val || val === "―") continue;
      details.push(`${key} ${val}`);
    }
    if (details.length) out.push(details.join(" ／ "));
    // 商品ごとのURLを、その商品のすぐ下に置く。
    //
    // 2026-09-12: もともと「生URLが6本並ぶと読めない」という理由で本文からは
    // 落とし、記事末の一覧に集約していた。しかし運営者から
    // 「ここにリンクが無いのは気持ちが悪い。活字だけで買いたいとは思えない」
    // と指摘があり、商品の真横に置く形へ変更した。読みやすさより、
    // 読んだその場で買えることを優先する。
    //
    // note は「前後が空行の単独URL」だけをリンクにするので、空行で挟む。
    if (href && !isAdUrl(href[1])) {
      out.push("", href[1]);
    }
    out.push("");
  }
  return out;
}

/** 1〜20を丸数字にする。21以上は「(21)」の形で返す。 */
function circled(n) {
  const marks = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";
  return n >= 1 && n <= 20 ? marks[n - 1] : `(${n})`;
}

/** note に出してはいけない広告URLか判定する。 */
function isAdUrl(url) {
  return /(?:^|\.)a8\.net\//.test(url) || /a8\.net\//.test(url);
}

/** expandLinks が広告URLを落としたことを convert() へ伝えるためのフラグ。 */
let adFound = false;

/** 太字記法(**...**)を外して素のテキストにする。
 *
 * note の投稿ツールは太字を Ctrl+B の切り替えで入力するが、日本語だと
 * 切り替え時に直前の1文字がその場に確定されず、後続ブロックの先頭へ
 * 移動してしまう（例:「配合タイプは」→「配合タイは」＋別の場所に「プ」）。
 * note 側では太字は装飾にすぎないので、記法ごと外して確実性を取る。
 */
function stripBold(line) {
  // ブログ側は「**〜。** 次の文」と半角スペースを置かないと太字にならないが、
  // 太字を外した note では「〜。 次の文」と余計な空白に見えるので、句読点の後なら消す。
  return line.replace(/\*\*(.+?)\*\*( )?/g, (_, text, space) =>
    space && /[。、！？」』）]$/.test(text) ? text : text + (space ?? ""),
  );
}

/** リンク記法を「テキスト＋生URL」に展開する。
 *
 * note は「前後が空行の単独URL」だけをリンクカードに変換する。
 * 直前の行にテキストがあると変換されず、長い生URLがそのまま本文に残って
 * 誤字のように見えてしまう。そのためURLの前後に必ず空行を入れる。
 *
 * 参考文献など、本文の流れでURLを出したくない箇所は SKIP_URL_IN で落とす。
 */
function expandLinks(line) {
  const links = [...line.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)];
  if (links.length === 0) return [line];
  let text = line;
  const urls = [];
  for (const m of links) {
    text = text.replace(m[0], m[1]);
    // A8のリンクは note に出さない。A8は掲載サイトの登録を求めており、
    // note を登録していない媒体に広告リンクを置くと規約違反になる。
    // リンク文字だけ残し、購入導線は末尾のブログへのリンクに集約する。
    if (isAdUrl(m[2])) {
      adFound = true;
      continue;
    }
    // 記事本文の内部リンクは相対パス（/articles/...）で書いてある。
    // ドメインを変えるときに本文を書き換えずに済ませるためだが、note には
    // 絶対URLでないとリンクにならないので、ここで SITE_URL を前に付ける。
    urls.push(m[2].startsWith("/") ? `${SITE_URL}${m[2]}` : m[2]);
  }
  // テキスト → 空行 → URL（1行1つ・間に空行）→ 空行
  const out = [text];
  for (const u of urls) out.push("", u);
  out.push("");
  return out;
}

function convert(slug) {
  const raw = fs.readFileSync(path.join(CONTENT_DIR, `${slug}.md`), "utf8");
  const { data, content } = matter(raw);
  // 引用記法（>）は本文を読む前に外しておく。
  //
  // 2026-08-29: 引用の中に比較表を置いた記事があり、Markdownの表がそのまま
  // note に出ていた。「>」を1行ずつ外す処理より先に表の判定をしていたため、
  // 「> | 商品 | 価格 |」が表として認識されずすり抜けていた。
  // 中身が表でも箇条書きでも同じ扱いになるよう、前処理でまとめて剥がす。
  const lines = content
    .split("\n")
    .map((l) => (/^\s*>/.test(l) ? l.replace(/^\s*>\s?/, "") : l))
    .filter((l, i, a) => !(a[i - 1] !== undefined && l === "" && a[i - 1] === "" ));
  const out = [];
  // 広告や商品URLを落としたかどうか。落としたときは記事へのリンクで補う。
  let adRemoved = false;
  adFound = false;
  productLinks = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // HTMLコメント（meta-description）は落とす
    if (/^\s*<!--/.test(line)) continue;
    // 生のHTMLブロック（A8のバナー広告など）は落とす。
    //
    // 2026-08-18: note に <div class="pa-ad">... がそのままテキストとして
    // 出力されていた。読めないうえに、A8のリンクが note に載ることになる。
    // A8は掲載サイトの登録を求めているので、登録していない媒体へ出すのは規約違反。
    // ブログ側の広告は note には持ち込まず、記事へのリンク1本に集約する。
    if (/^\s*<(?:div|p|a|img|span|iframe)[\s>]/i.test(line)) {
      adRemoved = true;
      continue;
    }
    // テーブルはまとめて箇条書きへ
    if (line.trim().startsWith("|")) {
      const block = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) block.push(lines[i++]);
      i--;
      out.push(...tableToList(block));
      continue;
    }
    // 水平線は note では不要
    if (/^\s*---\s*$/.test(line)) continue;
    // コードブロックの ``` は落とす（中の計算式は本文として残す）。
    // note にコードブロック記法はなく、そのまま「```」が文字として出てしまう。
    if (/^\s*```/.test(line)) continue;
    // 斜体記法（*…*）で囲んだ免責文は、note ではアスタリスクが露出する。
    // 記法だけ外して素のテキストにする。
    const ital = line.match(/^\s*\*([^*].*)\*\s*$/);
    if (ital) {
      out.push(...expandLinks(stripBold(ital[1])));
      continue;
    }
    // 番号付きリスト（1. 2. …）は丸数字に置き換える。
    //
    // 2026-08-21: note のエディタは行頭の「1. 」を見て自動的に番号付きリストへ
    // 変換する。そこへこちらの番号がそのまま入るため「2.2」「3.3」と二重になる。
    // 太字を Ctrl+B で入力すると日本語が壊れる問題と同じで、note 側の自動整形と
    // ぶつかっている。記法を使わず丸数字にすれば自動変換が起きない。
    const num = line.match(/^\s*(\d+)\.\s+(.*)$/);
    if (num) {
      out.push(...expandLinks(stripBold(`${circled(Number(num[1]))} ${num[2]}`)));
      continue;
    }
    let clean = stripBold(line);
    // 行の途中に埋め込まれたHTML（<a>広告リンク</a> や計測用の1px画像）を外す。
    // リンク文字だけ残して、URLは落とす。
    if (/<a\s|<img\s/i.test(clean)) {
      adRemoved = true;
      clean = clean
        .replace(/<a\s[^>]*>(.*?)<\/a>/gi, "$1")
        .replace(/<img\s[^>]*>/gi, "")
        .replace(/<\/?[a-z][^>]*>/gi, "");
    }
    // 参考文献など、楽天以外のURLは本文に出さない（生URLが誤字に見えるため）。
    // リンク文字だけ残し、出典名は文章として読めるようにする。
    if (/^\s*-\s*\[/.test(clean) && !clean.includes("hb.afl.rakuten")) {
      out.push(clean.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"));
      continue;
    }
    if (clean.includes("（参考:") && !clean.includes("hb.afl.rakuten")) {
      out.push(clean.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"));
      continue;
    }
    out.push(...expandLinks(clean));
  }

  // note用のフロントマター（Note投稿くんが読む形式）
  // TAGS への追加を忘れるとタグなしで静かに通ってしまうので、ここで気づけるようにする。
  // note のタグは流入経路そのものなので、空のまま投稿すると読まれない。
  const tags = TAGS[slug] || [];
  if (!tags.length) {
    console.warn(`  ⚠ ${slug}: TAGS に登録がありません。scripts/to-note.mjs に追加してください。`);
  }
  const fm = [
    "---",
    `title: ${data.title}`,
    "tags:",
    ...tags.map((t) => `  - ${t}`),
    "---",
    "",
  ].join("\n");

  // ステマ規制対応の表示を冒頭に入れる（note でも必須）。
  //
  // 2026-08-18: 「楽天アフィリエイト」「楽天市場のデータ」を全記事に固定で
  // 入れていたが、光回線や浄水型サーバーのように楽天のリンクもデータも
  // 使っていない記事がある。表示が事実と違うと、規制対応として意味をなさない。
  // 本文に楽天のリンクがあるかどうかで文面を切り替える。
  // 本文に楽天のリンクが残っているかで文面を切り替える。
  // A8の広告は上で落としているので、A8だけの記事には広告リンクが残らない。
  let body = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const hasRakutenLink = body.includes("hb.afl.rakuten");

  // 表から拾った商品リンクを末尾にまとめる。
  //
  // 2026-09-12: 本文の表からURLを落とす仕様のせいで、商品リンクが表にしかない
  // 記事は note版の買える導線が0本になっていた。本文中に生URLを並べると
  // 読めなくなるので、本文はそのままにして末尾に一覧を置く。
  // すでに本文に出ているURLは重ねない（本文にリンクを置いた記事がある）。
  const missing = productLinks.filter((p) => !body.includes(p.url));
  if (missing.length) {
    body +=
      "\n\n――――――\n\n" +
      "■ 商品ページ（楽天）\n\n" +
      missing.map((p) => `◾️ ${p.name}\n${p.url}`).join("\n\n") +
      "\n";
  }

  // ブログ記事へのリンクは常に置く。
  //
  // 2026-09-12: 条件が「楽天リンクが1本も残っていないとき」だったため、
  // 関連商品のリンクが1本だけ残った記事（air-fryer）で、商品リンクも
  // ブログへの導線も無い状態になっていた。条件を外して必ず出す。
  body +=
    "\n\n――――――\n\n" +
    (adRemoved || adFound
      ? "各社へのリンクと、全項目をそろえた比較表はブログにまとめています。\n\n"
      : "最新の価格と、全項目をそろえた比較表はブログにあります。\n\n") +
    `${SITE_URL}/articles/${slug}\n`;

  // 冒頭は広告表記の1行だけにする。
  // 2026-09-27: それまで2行あり、2行目（価格の但し書き）は広告表記ではないのに
  // 読み始めの前に並んでいた。但し書きは末尾へ移す。
  const disclosure = hasRakutenLink
    ? "※広告（楽天アフィリエイト）を含みます\n"
    : "※広告（アフィリエイト）を含むページへのリンクがあります\n";
  const tailNote = hasRakutenLink
    ? "※価格・評価は執筆時点の楽天市場のデータです。"
    : "※料金・条件は執筆時点で各社が公表している情報です。";
  body += `\n\n${tailNote}\n`;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outPath = path.join(OUT_DIR, `${slug}.md`);
  fs.writeFileSync(outPath, `${fm}${disclosure}\n${body}\n`, "utf8");
  return { outPath, chars: body.length, tags };
}

const target = process.argv[2];
const slugs = target
  ? [target]
  : fs.readdirSync(CONTENT_DIR).filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.md$/, ""));

for (const slug of slugs) {
  const { outPath, chars, tags } = convert(slug);
  console.log(`  ✓ ${path.relative(ROOT, outPath)}  (${chars.toLocaleString()}字 / タグ: ${tags.join("・")})`);
}

// 出力を機械で検査する。note に貼ったあとで気づいても遅い。
// 2026-08-29: 引用の中に置いた比較表がそのまま残り、複数行にまたがる太字が
// アスタリスクのまま出ていた。どちらも目視では見落とした。
const NOTE_NG = [
  [/a8\.net/, "A8のリンク（未登録サイトへの掲載は規約違反）"],
  [/\*\*/, "アスタリスクの露出"],
  [/^\|/m, "Markdownの表が残っている"],
  [/^>/m, "引用記法が残っている"],
  [/^```/m, "コードフェンスが残っている"],
  [/^\d+\.\s/m, "番号付きリスト（note が二重番号にする）"],
  [/<(div|a|img|p)[\s>]/, "生のHTML"],
  // 2026-09-03: 表のセルの改行に <br> を使ったら、note にそのまま出た。
  // 表は「◾️ 商品名／項目 値」に展開されるので、セル内改行はもともと要らない。
  [/<br\s*\/?>/, "改行タグ（表のセルで <br> を使わない）"],
];
let ngCount = 0;
for (const f of fs.readdirSync(OUT_DIR).filter((x) => x.endsWith(".md"))) {
  const text = fs.readFileSync(path.join(OUT_DIR, f), "utf8");
  for (const [re, label] of NOTE_NG) {
    if (re.test(text)) {
      console.log(`  ✗ ${f}: ${label}`);
      ngCount++;
    }
  }
}
if (ngCount) {
  console.log(`\n${ngCount}件、note に貼る前に直してください。`);
  process.exit(1);
}

console.log(`\n${slugs.length} 本を note 用に変換しました。`);
console.log("投稿手順は NOTE.md を参照してください。");
