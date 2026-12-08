// 日本語形態素解析。kuromoji が利用可能なら使い、無ければ文字 bigram にフォールバック。
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { normalizeText } from "@hisearch/shared";

export interface Token {
  surface: string;
  base: string;
  pos: string;
  posDetail1: string;
  reading: string | null;
  isContent: boolean;
}

export type TokenizerKind = "kuromoji" | "bigram";

let kind: TokenizerKind = "bigram";
let kuromojiTokenizer: {
  tokenize: (text: string) => Array<{
    surface_form: string;
    base_form: string;
    pos: string;
    pos_detail_1: string;
    reading?: string;
  }>;
} | null = null;
let initPromise: Promise<TokenizerKind> | null = null;

const CONTENT_POS = new Set(["名詞", "動詞", "形容詞", "副詞", "未知語"]);
const STOP_POS = new Set(["助詞", "助動詞", "記号", "接続詞", "感動詞", "空白", "フィラー"]);

async function loadKuromoji(): Promise<TokenizerKind> {
  try {
    const require = createRequire(import.meta.url);
    const pkgPath = require.resolve("kuromoji/package.json");
    const dicPath = join(dirname(pkgPath), "dict");
    const mod = (await import("kuromoji")) as unknown as {
      builder: (opts: { dicPath: string }) => {
        build: (cb: (err: Error | null, t: typeof kuromojiTokenizer) => void) => void;
      };
      default?: { builder: unknown };
    };
    const builder = mod.builder ?? (mod.default as unknown as typeof mod).builder;
    const tokenizer = await new Promise<typeof kuromojiTokenizer>((resolve, reject) => {
      builder({ dicPath }).build((err, t) => (err ? reject(err) : resolve(t)));
    });
    kuromojiTokenizer = tokenizer;
    kind = "kuromoji";
    return kind;
  } catch {
    kuromojiTokenizer = null;
    kind = "bigram";
    return kind;
  }
}

/** 形態素解析器を初期化 (多重呼び出しは同一 Promise を共有)。 */
export function initTokenizer(): Promise<TokenizerKind> {
  initPromise ??= loadKuromoji();
  return initPromise;
}

export function tokenizerKind(): TokenizerKind {
  return kind;
}

function bigramTokens(text: string): Token[] {
  const s = normalizeText(text).toLowerCase().replace(/\s+/g, "");
  const out: Token[] = [];
  for (let i = 0; i < s.length; i++) {
    const uni = s[i]!;
    const bi = i + 1 < s.length ? s.slice(i, i + 2) : uni;
    out.push({
      surface: uni,
      base: bi,
      pos: "名詞",
      posDetail1: "一般",
      reading: null,
      isContent: true,
    });
  }
  return out;
}

/** 同期的にトークン化。initTokenizer() 済みであること (未初期化なら bigram)。 */
export function tokenize(text: string): Token[] {
  if (!text) return [];
  if (!kuromojiTokenizer) return bigramTokens(text);
  const raw = kuromojiTokenizer.tokenize(normalizeText(text));
  return raw.map((t) => {
    const pos = t.pos;
    return {
      surface: t.surface_form,
      base: t.base_form || t.surface_form,
      pos,
      posDetail1: t.pos_detail_1,
      reading: t.reading && t.reading !== "*" ? t.reading : null,
      isContent: CONTENT_POS.has(pos) && !STOP_POS.has(pos),
    };
  });
}

/** 内容語のみ。 */
export function contentTokens(text: string): Token[] {
  return tokenize(text).filter((t) => t.isContent);
}
