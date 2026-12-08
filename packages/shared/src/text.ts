// 日本語を含むテキスト正規化ユーティリティ

/** NFKC 正規化 + 制御文字除去 + 空白圧縮。索引・クエリ双方で使う。 */
export function normalizeText(input: string): string {
  let s = input.normalize("NFKC");
  s = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ");
  s = s.replace(/[\u00a0\u3000]/g, " ");
  s = s.replace(/[ \t\f\v]+/g, " ");
  s = s.replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

/** クエリ用: 小文字化しつつ日本語は保持。 */
export function normalizeQuery(input: string): string {
  return normalizeText(input).toLowerCase();
}

/** 本文から検索スニペットを切り出す。keyword 周辺を優先。 */
export function makeSnippet(text: string, keyword: string, width = 220): string {
  const body = text.replace(/\s+/g, " ").trim();
  if (body.length <= width) return body;
  const kw = keyword.trim().toLowerCase();
  let idx = -1;
  if (kw) {
    idx = body.toLowerCase().indexOf(kw);
    if (idx < 0 && kw.length > 1) {
      // 語の一部だけでもヒットさせる
      for (const token of kw.split(/\s+/)) {
        if (!token) continue;
        idx = body.toLowerCase().indexOf(token);
        if (idx >= 0) break;
      }
    }
  }
  if (idx < 0) idx = 0;
  const start = Math.max(0, idx - Math.floor(width / 3));
  const end = Math.min(body.length, start + width);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < body.length ? "…" : "";
  return prefix + body.slice(start, end) + suffix;
}

/** 日本語比率をざっくり推定 (言語判定の補助)。 */
export function japaneseRatio(text: string): number {
  if (!text) return 0;
  const ja = text.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g);
  const total = text.replace(/\s/g, "").length;
  if (total === 0) return 0;
  return (ja?.length ?? 0) / total;
}

/** 制御文字や長大な空白を取り除いた表示用文字列。 */
export function cleanDisplay(input: string | null | undefined): string {
  if (!input) return "";
  return normalizeText(input).replace(/\s+/g, " ").trim();
}

export function truncate(input: string, max: number): string {
  return input.length <= max ? input : input.slice(0, Math.max(0, max - 1)) + "…";
}
