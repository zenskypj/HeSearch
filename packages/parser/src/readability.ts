// Readability による本文抽出 (ボイラープレート除去の本命)
import { JSDOM, VirtualConsole } from "jsdom";
import { Readability } from "@mozilla/readability";
import { normalizeText } from "@hisearch/shared";

export interface ReadableResult {
  title: string | null;
  byline: string | null;
  siteName: string | null;
  excerpt: string | null;
  text: string;
  length: number;
}

export function extractReadable(html: string, url: string): ReadableResult | null {
  try {
    const virtualConsole = new VirtualConsole();
    virtualConsole.on("error", () => undefined);
    virtualConsole.on("jsdomError", () => undefined);
    const dom = new JSDOM(html, { url, virtualConsole });
    const reader = new Readability(dom.window.document, { charThreshold: 200 });
    const article = reader.parse();
    dom.window.close();
    if (!article) return null;
    const text = normalizeText(article.textContent ?? "");
    return {
      title: article.title?.trim() || null,
      byline: article.byline?.trim() || null,
      siteName: article.siteName?.trim() || null,
      excerpt: article.excerpt?.trim() || null,
      text,
      length: text.length,
    };
  } catch {
    return null;
  }
}
