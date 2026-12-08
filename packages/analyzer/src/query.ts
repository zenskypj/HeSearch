// 検索クエリ解析: 正規化・内容語抽出・意図(ルーティング)判定・言語判定
import { japaneseRatio, normalizeQuery, normalizeText, type QueryIntent } from "@hisearch/shared";
import { contentTokens, tokenize, tokenizerKind, type Token } from "./tokenizer.js";
import { expandTerms } from "./synonyms.js";

export interface QueryAnalysis {
  raw: string;
  normalized: string;
  tokens: Token[];
  terms: string[];
  expanded: string[];
  intent: QueryIntent;
  isNavigational: boolean;
  language: "ja" | "en" | "mixed";
  /** 公式サイト・直接遷移を狙うドメイン候補 */
  domainHint: string | null;
  /** 辞書・百科の見出し引き用の名詞候補 (最大3。「人間とは」→ ["人間"]) */
  headwords: string[];
}

const DOMAIN_RE = /([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/|\s|$)/i;
const NAV_WORDS = /(公式サイト|公式|オフィシャル|ホームページ|homepage|official)/i;
const NEWS_WORDS = /(ニュース|速報|最新|今日|昨日|news|breaking)/i;
const TXN_WORDS = /(料金|価格|購入|買う|通販|予約|申込|申し込|登録|口コミ|比較|ランキング|おすすめ)/i;
const LOCAL_WORDS = /(駅|地図|住所|近く|最寄り|アクセス|営業時間|電話番号|周辺)/i;

// 一般名詞でも検索意図に関与しないノイズ
const QUERY_STOPWORDS = new Set([
  "こと", "もの", "ため", "よう", "これ", "それ", "あれ", "どこ", "何", "なに",
  "です", "ます", "する", "いる", "ある", "なる", "the", "a", "an", "of", "to", "in",
]);

function detectIntent(query: string): { intent: QueryIntent; domainHint: string | null } {
  const domainMatch = query.match(DOMAIN_RE);
  if (domainMatch) return { intent: "navigation", domainHint: domainMatch[1]!.toLowerCase() };
  if (NAV_WORDS.test(query)) return { intent: "navigation", domainHint: null };
  if (NEWS_WORDS.test(query)) return { intent: "news", domainHint: null };
  if (TXN_WORDS.test(query)) return { intent: "transactional", domainHint: null };
  if (LOCAL_WORDS.test(query)) return { intent: "local", domainHint: null };
  return { intent: "informational", domainHint: null };
}

function detectLanguage(raw: string): "ja" | "en" | "mixed" {
  const ratio = japaneseRatio(raw);
  const hasLatin = /[a-z]{2,}/i.test(raw);
  if (ratio > 0.3 && hasLatin) return "mixed";
  if (ratio > 0.3) return "ja";
  return "en";
}

/** クエリを解析する。tokenizer 未初期化でも bigram で動作する。 */
export function analyzeQuery(raw: string): QueryAnalysis {
  const normalized = normalizeQuery(raw);
  const tokens = tokenize(raw);
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const t of tokens) {
    if (!t.isContent) continue;
    const base = t.base.toLowerCase();
    if (base.length < 1) continue;
    if (QUERY_STOPWORDS.has(base)) continue;
    if (seen.has(base)) continue;
    seen.add(base);
    terms.push(base);
  }
  const { intent, domainHint } = detectIntent(raw);
  return {
    raw,
    normalized,
    tokens,
    terms,
    expanded: expandTerms(terms),
    intent,
    isNavigational: intent === "navigation",
    language: detectLanguage(raw),
    domainHint,
    headwords: extractDictHeadwords(raw),
  };
}

/** 本文からキーワードを抽出 (タグ・要約・サジェスト生成用)。 */
export function extractKeywords(text: string, limit = 15): string[] {
  const counts = new Map<string, number>();
  for (const t of contentTokens(text)) {
    if (t.pos !== "名詞" && t.pos !== "未知語") continue;
    if (t.base.length < 2) continue;
    // 数字・記号・空白のみを除外 (日本語の漢字/かなは \p{L} に含まれる)
    if (/^[\p{N}\p{P}\p{S}\s]+$/u.test(t.base)) continue;
    counts.set(t.base, (counts.get(t.base) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([term]) => term);
}

// ---- 辞書・百科の見出し抽出 ----

/** 末尾の疑問・説明要求パターン (長い順に適用)。「人間とは」→「人間」。 */
const QUESTION_SUFFIXES = [
  "とはどういう意味ですか",
  "とはどういう意味か",
  "とはどういう意味",
  "とはどういうことか",
  "とはどういうこと",
  "とは何でしょうか",
  "とはなんでしょうか",
  "とは何ですか",
  "とはなんですか",
  "とは何か",
  "とはなにか",
  "とは何",
  "とはなに",
  "とは",
  "ってどういう意味ですか",
  "ってどういう意味",
  "って何ですか",
  "ってなんですか",
  "って何か",
  "ってなにか",
  "って何",
  "ってなに",
  "というのは何ですか",
  "というのはなんですか",
  "というのは何",
  "というのはなに",
  "というのは",
  "について教えてください",
  "について教えて下さい",
  "についておしえて",
  "について教えて",
  "についての",
  "について",
  "の意味を教えて",
  "の意味は",
  "の意味",
  "の定義は",
  "の定義",
  "の説明",
  "の違いは",
  "の違い",
  "のちがいは",
  "のちがい",
  "との違いは",
  "との違い",
  "とのちがい",
  "の比較は",
  "の比較",
  "との比較は",
  "との比較",
  "の差は",
  "の差",
  "は何ですか",
  "はなんですか",
  "は何か",
  "はなにか",
  "は何",
  "はなに",
  "を教えてください",
  "をおしえて",
  "を教えて",
];

/** 末尾の疑問パターン (質問文判定用。strip とは独立した軽量検査)。 */
const QUESTION_TAIL =
  /(とはどういう意味ですか|とはどういう意味か|とはどういう意味|とは何でしょうか|とはなんでしょうか|とは何ですか|とはなんですか|とは何か|とはなにか|とは何|とはなに|とは|ってどういう意味ですか|ってどういう意味|って何ですか|ってなんですか|って何|ってなに|というのは|について教えてください|について教えて下さい|について教えて|についての|について|の意味を教えて|の意味|の定義|の説明|の違い|のちがい|との違い|の比較|との比較|の差|は何ですか|はなんですか|は何か|はなにか|は何|はなに|を教えてください|をおしえて|を教えて)$/;

/** 先頭の疑問詞 (質問文判定用)。 */
const QUESTION_HEAD = /^(なぜ|なに|何|どのように|どうやって|どうすれば|いつ|どこ|誰|だれ|どれ|どんな|いくら|どのくらい|本当|ほんと)/;

/**
 * 質問文か (FAQ優遇・回答向きランキング用)。
 * 「君の名は」のような末尾「は」のタイトルは質問とみなさない。
 * メイン検索・AI概要のクエリ自体は変えない (判定のみに使う)。
 */
export function isQuestionQuery(raw: string): boolean {
  const s = normalizeText(raw).trim();
  if (!s) return false;
  if (/[?？]$/.test(s)) return true;
  if (QUESTION_HEAD.test(s)) return true;
  const depunct = s.replace(/[？?！!。．、，\s]+$/g, "").trim();
  if (!depunct) return false;
  return QUESTION_TAIL.test(depunct);
}
/** 見出しとして使えない一般名詞 (「違い」「方法」等は辞書引きの対象にしない)。 */
const DICT_STOPWORDS = new Set([
  ...QUERY_STOPWORDS,
  "意味", "定義", "説明", "概要", "違い", "ちがい", "比較", "差", "理由", "わけ",
  "訳", "方法", "仕方", "しかた", "やり方", "使い方", "使いかた", "とは", "について",
]);

/**
 * 「〜とは」「〜って何」「〜について」等の末尾を取り除き、辞書引き用の核を返す。
 * NFKC・小文字化はしない (見出しの表記を保つ)。空になれば ""。
 * 内部的には stripQuestionStages の最終段階と同じ。
 */
export function stripQuestionSuffix(raw: string): string {
  const stages = stripQuestionStages(raw);
  return stages[stages.length - 1] ?? "";
}

/**
 * 疑問末尾除去の中間段階も含めた候補を順に返す (タイトル保持用)。
 * 例: 「君の名はとは」→ ["君の名は", "君の名"] (作品名の末尾「は」を先に試す)、
 * 「人間とは」→ ["人間"]、「人間は」→ ["人間は", "人間"]。
 * メイン検索・AI概要には使わない (あちらは自然言語の原文のまま)。
 * 辞書・百科の直接解決が上から順に試し、最初に見つかったものを採用する。
 */
export function stripQuestionStages(raw: string): string[] {
  let s = normalizeText(raw).trim();
  // 末尾の句読点・疑問符・空白をまず落とす
  s = s.replace(/[？?！!。．、，\s]+$/g, "").trim();
  if (!s) return [""];
  // 末尾除去のたびに中間形を残す (「君の名はとは」→「君の名は」をタイトル候補に)
  const stages: string[] = [];
  let changed = true;
  while (changed && s) {
    changed = false;
    for (const suf of QUESTION_SUFFIXES) {
      if (s.length > suf.length && s.endsWith(suf)) {
        s = s.slice(0, s.length - suf.length).trim();
        s = s.replace(/[？?！!。．、，\s]+$/g, "").trim();
        if (s) stages.push(s);
        // 「人間は?」の残り「は」だけ落とす (「とも」→「と」のような削り過ぎを避けるため1字のみ)
        if (s.length > 1) s = s.replace(/は$/g, "").trim();
        changed = true;
        break;
      }
    }
  }
  // 残った末尾助詞 (「人間と」「人間や」) を落とす
  s = s.replace(/[とや・、，\s]+$/g, "").trim();
  if (!s) return [...new Set(stages.filter(Boolean))];
  // 「は」付きの中間段階も先に試す (作品名等のタイトル対策)。無ければ最終形のみ。
  const withWa = s;
  const stripped = s.length > 1 ? s.replace(/は$/g, "").trim() : s;
  const out = [...stages, withWa];
  if (stripped && stripped !== withWa) out.push(stripped);
  const uniq = [...new Set(out.filter(Boolean))];
  return uniq.length > 0 ? uniq : [""];
}

/**
 * 英数・和文の境界に空白を補う (「日本におけるGoogle」→「日本における Google」)。
 * NFKC 正規化済みを前提としない (内部で正規化する)。変化がなければ入力相当を返す。
 * メイン検索の OR 混ぜ・タイトル照合の正規化に使う。
 */
export function addBoundarySpaces(raw: string): string {
  const s = normalizeText(raw).trim();
  if (!s) return "";
  return s
    .replace(/([一-鿐々〆ヵヶぁ-んァ-ヶー])([A-Za-z0-9])/g, "$1 $2")
    .replace(/([A-Za-z0-9])([一-鿐々〆ヵヶぁ-んァ-ヶー])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * タイトル照合用の正規化: 空白 (半角・全角) を除去して詰める。
 * 「日本における Google」と「日本におけるGoogle」を同一視するための比較用。
 */
export function squishForTitle(raw: string): string {
  return normalizeText(raw).replace(/[ \t　]+/g, "");
}
/**
 * クエリから辞書・百科の見出し候補を最大 max 件抽出する。
 * 例: 「人間とは」→ ["人間"]、「人間とチンパンジーの違い」→ ["人間", "チンパンジー"]。
 * kuromoji 未初期化 (bigram) 時は簡易ヒューリスティクスにフォールバックする。
 */
export function extractDictHeadwords(raw: string, max = 3): string[] {
  const stripped = stripQuestionSuffix(raw);
  if (!stripped) return [];
  // 30字を超える長文は辞書引きの対象にしない (文章検索のため)
  if (stripped.length > 30) return [];
  const out: string[] = [];
  const seen = new Set<string>();

  const push = (w: string) => {
    const word = normalizeText(w).trim().replace(/^[「『（(【\s]+|[」』）)】\s]+$/g, "").trim();
    if (!word || word.length > 30) return;
    if (seen.has(word)) return;
    if (DICT_STOPWORDS.has(word.toLowerCase())) return;
    seen.add(word);
    out.push(word);
  };

  if (tokenizerKind() !== "bigram") {
    for (const t of tokenize(stripped)) {
      if (out.length >= max) break;
      if (t.pos !== "名詞" && t.pos !== "未知語") continue;
      if (t.posDetail1 === "数") continue;
      const base = (t.base || t.surface).trim();
      if (!base) continue;
      // 1文字は漢字のみ採用 (「愛とは」→「愛」。「は」「が」等の混入を防ぐ)
      if (base.length < 2 && !/[一-鿐々〆ヵヶ]/.test(base)) continue;
      // ひらがな2字の断片 (「つけ麺」→「つけ」等) は2件目以降では採らない
      if (out.length >= 1 && /^[ぁ-ん]{1,2}$/.test(base)) continue;
      if (/^[\p{N}\p{P}\p{S}\s]+$/u.test(base)) continue;
      push(base);
    }
    // 名詞が取れなかった場合 (例: 形容詞のみ) は核全体を1件として返す
    if (out.length === 0 && stripped.length >= 1 && stripped.length <= 30) {
      push(stripped);
    }
    return out.slice(0, max);
  }

  // bigram フォールバック: 連続した日本語・英数字の塊を抜き出す
  const chunks = stripped.match(/[一-鿐々〆ヵヶ]+|[ぁ-ん]{2,}|[ァ-ヶー]{2,}|[A-Za-z0-9][A-Za-z0-9\-_]{1,}/g) ?? [];
  for (const c of chunks) {
    if (out.length >= max) break;
    push(c);
  }
  if (out.length === 0 && stripped.length >= 1) push(stripped);
  return out.slice(0, max);
}
