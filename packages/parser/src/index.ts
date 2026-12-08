// HTML 解析: メタ情報 / canonical / robots / 構造化データ / リンク / 本文抽出
import * as cheerio from "cheerio";
import {
  normalizeText,
  normalizeUrl,
  isSameSite,
  sha256Hex,
  simhash64,
  type ParsedPage,
  type ParsedLink,
  type HeadingSet,
  type ImageRef,
  extractRich,
} from "@hisearch/shared";
import { extractReadable } from "./readability.js";

function shouldUseReadability(): boolean {
  return process.env.PARSER_READABILITY !== "false";
}

export interface ParseOptions {
  url: string;
  finalUrl: string;
  httpStatus: number;
  contentType: string | null;
  html: string;
  maxLinks?: number;
}

const BLOCK_TAGS =
  "p, div, li, tr, h1, h2, h3, h4, h5, h6, section, article, header, footer, blockquote, pre, table, ul, ol, dl, dt, dd, br, hr";

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const v of values) if (v && v.trim()) return v.trim();
  return null;
}

function abs(href: string | undefined, base: string): string | null {
  if (!href) return null;
  const t = href.trim();
  if (!t || t.startsWith("#")) return null;
  if (/^(mailto:|tel:|javascript:|data:|blob:)/i.test(t)) return null;
  return normalizeUrl(t, base);
}

/** <base href> を尊重した実効ベース URL。 */
function effectiveBase($: cheerio.CheerioAPI, finalUrl: string): string {
  const href = $("base[href]").first().attr("href");
  if (href) {
    const resolved = abs(href, finalUrl);
    if (resolved) return resolved;
  }
  return finalUrl;
}

function metaContent($: cheerio.CheerioAPI, selectors: string[]): string | null {
  for (const sel of selectors) {
    const el = $(sel).first();
    if (el.length) {
      const v = el.attr("content") ?? el.text();
      if (v && v.trim()) return v.trim();
    }
  }
  return null;
}

function extractHeadings($: cheerio.CheerioAPI): HeadingSet {
  const pick = (tag: string): string[] =>
    $(tag)
      .toArray()
      .map((el) => normalizeText($(el).text()).slice(0, 200))
      .filter(Boolean)
      .slice(0, 30);
  return { h1: pick("h1"), h2: pick("h2"), h3: pick("h3") };
}

function extractImages($: cheerio.CheerioAPI, base: string): ImageRef[] {
  const out: ImageRef[] = [];
  const seen = new Set<string>();
  $("img[src]").each((_, el) => {
    if (out.length >= 50) return;
    const src = abs($(el).attr("src"), base);
    if (!src || seen.has(src)) return;
    seen.add(src);
    out.push({ src, alt: normalizeText($(el).attr("alt") ?? "").slice(0, 300) });
  });
  return out;
}

function parseJsonLd($: cheerio.CheerioAPI): unknown[] {
  const nodes: unknown[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text();
    if (!raw.trim()) return;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) nodes.push(...parsed);
      else if (parsed && typeof parsed === "object" && "@graph" in parsed) {
        const graph = (parsed as { "@graph": unknown })["@graph"];
        if (Array.isArray(graph)) nodes.push(...graph);
        else nodes.push(parsed);
      } else nodes.push(parsed);
    } catch {
      // 不正な JSON-LD は無視
    }
  });
  return nodes;
}

function jsonLdString(value: unknown, key: string): string | null {
  if (!value || typeof value !== "object") return null;
  const v = (value as Record<string, unknown>)[key];
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && "name" in v) {
    const name = (v as { name?: unknown }).name;
    if (typeof name === "string") return name;
  }
  return null;
}

function jsonLdTypes(nodes: unknown[]): string[] {
  const types: string[] = [];
  for (const n of nodes) {
    if (!n || typeof n !== "object") continue;
    const t = (n as Record<string, unknown>)["@type"];
    if (typeof t === "string") types.push(t.toLowerCase());
    else if (Array.isArray(t)) for (const x of t) if (typeof x === "string") types.push(x.toLowerCase());
  }
  return types;
}

function extractPublished(nodes: unknown[]): { published: string | null; modified: string | null } {
  let published: string | null = null;
  let modified: string | null = null;
  for (const n of nodes) {
    published ??= jsonLdString(n, "datePublished");
    modified ??= jsonLdString(n, "dateModified");
  }
  return { published: isIsoDate(published) ? published : null, modified: isIsoDate(modified) ? modified : null };
}

function isIsoDate(value: string | null | undefined): boolean {
  if (!value) return false;
  const t = Date.parse(value);
  return Number.isFinite(t);
}

// 本文抽出時に除去する定型要素 (ナビ・目次・言語リンク・フッタ等)
const BOILERPLATE_SELECTORS = [
  "script, style, noscript, template, svg, canvas, iframe, object, embed",
  "nav, aside, footer, form, [aria-hidden='true']",
  "[role='navigation'], [role='banner'], [role='contentinfo'], [role='search']",
  "[class*='interlanguage'], [id*='interlanguage'], #p-lang",
  "[class*='breadcrumb'], [class*='sidebar'], [class*='navbox'], [class*='catlinks']",
  "[class*='vector-toc'], [class*='vector-menu'], [class*='vector-page-tools'], .vector-toc-landmark",
  ".mw-editsection, .noprint, .mw-jump-link, .mw-indicators, .printfooter, .mw-empty-elt",
];

// 本文領域の候補 (上にあるほど優先)。ナビ・広告を避けて本文を抽出する。
const CONTENT_SELECTORS = [
  "article",
  "main",
  "[role='main']",
  "#mw-content-text",
  ".post-content",
  ".entry-content",
  ".article-body",
  ".article-content",
  "#content",
  "#main",
];

/** 本文プレーンテキストを抽出 (ナビ・フッタ等を除いた本文領域を優先)。 */
function extractText($: cheerio.CheerioAPI): string {
  let container: cheerio.Cheerio<any> | null = null;
  for (const sel of CONTENT_SELECTORS) {
    const el = $(sel).first();
    if (el.length && el.text().replace(/\s/g, "").length > 200) {
      container = el;
      break;
    }
  }
  const root: cheerio.Cheerio<any> = container ?? ($("body").length ? $("body") : $.root());
  // 本文以外の定型要素 (ナビ・目次・言語リンク・広告枠など) を除去
  for (const sel of BOILERPLATE_SELECTORS) {
    root.find(sel).remove();
  }
  root.find(BLOCK_TAGS.split(",").join(",")).each((_, el) => {
    $(el).append("\n");
  });
  return normalizeText(root.text());
}

// 言語版リンクとして保存する言語 (サイズ抑制のため主要言語のみ)
const LANG_LINK_ALLOW = new Set([
  "ja", "en", "zh", "ko", "fr", "de", "es", "pt", "ru", "it", "ar", "hi", "th", "vi", "id",
]);

/** <link rel="alternate" hreflang> から言語版リンクを抽出 (Wikipedia 等)。 */
function extractLangLinks($: cheerio.CheerioAPI, base: string): { lang: string; url: string }[] {
  const out: { lang: string; url: string }[] = [];
  const seen = new Set<string>();
  $('link[rel="alternate"][hreflang]').each((_, el) => {
    const hreflang = ($(el).attr("hreflang") ?? "").trim().toLowerCase();
    if (!hreflang || hreflang === "x-default") return;
    const lang = hreflang.split("-")[0]!;
    if (!LANG_LINK_ALLOW.has(lang) || seen.has(lang)) return;
    const href = abs($(el).attr("href"), base);
    if (!href) return;
    seen.add(lang);
    out.push({ lang, url: href });
  });
  return out;
}

/**
 * 記事リード (導入部) を抽出。最初の見出し (h1〜h4) より前の <p> を連結する。
 * infobox 等の表・画像・脚注は除去。Wikipedia の「概要」節より前の導入文に相当。
 */
function extractLead($: cheerio.CheerioAPI): string | null {
  let container: cheerio.Cheerio<any> | null = null;
  for (const sel of CONTENT_SELECTORS) {
    const el = $(sel).first();
    if (el.length && el.text().replace(/\s/g, "").length > 200) {
      container = el;
      break;
    }
  }
  if (!container) return null;
  const clone = container.clone();
  for (const sel of BOILERPLATE_SELECTORS) clone.find(sel).remove();
  clone
    .find("table, figure, .infobox, .thumb, .navbox, .metadata, sup.reference, .reference, .mw-editsection")
    .remove();

  const parts: string[] = [];
  let stop = false;
  clone.find("p, h1, h2, h3, h4").each((_, el) => {
    if (stop) return false;
    const tag = String($(el).prop("tagName") ?? "").toLowerCase();
    if (/^h[1-4]$/.test(tag)) {
      stop = true;
      return false;
    }
    const t = normalizeText($(el).text());
    if (t) parts.push(t);
  });
  const lead = parts.join("\n").trim();
  return lead ? lead.slice(0, 1500) : null;
}

function extractLinks(
  $: cheerio.CheerioAPI,
  base: string,
  pageUrl: string,
  maxLinks: number,
): ParsedLink[] {
  const out: ParsedLink[] = [];
  const seen = new Set<string>();
  $("a[href]").each((_, el) => {
    if (out.length >= maxLinks) return;
    const href = abs($(el).attr("href"), base);
    if (!href || seen.has(href)) return;
    seen.add(href);
    const rel = ($(el).attr("rel") ?? "").trim().toLowerCase();
    out.push({
      href,
      anchor: normalizeText($(el).text()).slice(0, 300),
      rel: rel || null,
      nofollow: rel.includes("nofollow"),
      noindex: false,
      isInternal: isSameSite(href, pageUrl),
    });
  });
  return out;
}

/** 言語非依存の文字 n-gram シングル (日本語の SimHash に有効)。 */
function shingles(text: string, size = 3, max = 4000): string[] {
  const s = text.replace(/\s+/g, "").toLowerCase();
  if (s.length <= size) return s ? [s] : [];
  const step = Math.max(1, Math.floor(s.length / max));
  const out: string[] = [];
  for (let i = 0; i + size <= s.length; i += step) out.push(s.slice(i, i + size));
  return out;
}

/** 英語は単語数、日本語は文字数で概算。 */
function roughWordCount(text: string): number {
  const cjk = text.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g)?.length ?? 0;
  const words = text.replace(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g, " ").split(/\s+/).filter(Boolean).length;
  return cjk + words;
}

function isNewsPage(types: string[], ogType: string | null): boolean {
  if (types.some((t) => t.includes("newsarticle") || t.includes("reportagenewsarticle"))) return true;
  if (ogType === "article") return true;
  return false;
}

export function parseHtml(opts: ParseOptions): ParsedPage {
  const { url, finalUrl, httpStatus, contentType, html } = opts;
  const maxLinks = opts.maxLinks ?? 5000;
  const $ = cheerio.load(html);

  const base = effectiveBase($, finalUrl);
  const structuredData = parseJsonLd($);
  const rich = extractRich(structuredData, base);
  const ogType = metaContent($, ['meta[property="og:type"]'])?.toLowerCase() ?? null;

  // Readability による本文抽出 (ボイラープレート除去)。
  // 巨大 HTML は jsdom の CPU コストが大きいためスキップして軽量抽出に回す。
  const readable = shouldUseReadability() && html.length <= 800_000 ? extractReadable(html, finalUrl) : null;

  const title = firstNonEmpty(
    metaContent($, ['meta[property="og:title"]', 'meta[name="twitter:title"]']),
    readable?.title,
    $("title").first().text(),
    $("h1").first().text(),
  );

  const description = firstNonEmpty(
    metaContent($, [
      'meta[name="description"]',
      'meta[property="og:description"]',
      'meta[name="twitter:description"]',
    ]),
    readable?.excerpt,
  );

  const robotsMeta = metaContent($, [
    'meta[name="robots"]',
    'meta[name="googlebot"]',
    'meta[name="bingbot"]',
  ]);
  const robotsLower = (robotsMeta ?? "").toLowerCase();
  const noindex = /\bnoindex\b/.test(robotsLower) || /none/.test(robotsLower);
  const nofollow = /\bnofollow\b/.test(robotsLower) || /none/.test(robotsLower);

  const canonicalHref = $('link[rel="canonical"]').first().attr("href");
  const canonicalUrl = canonicalHref ? abs(canonicalHref, base) : null;

  const lang = firstNonEmpty($("html").attr("lang"), metaContent($, ['meta[property="og:locale"]']));

  const siteName = firstNonEmpty(
    metaContent($, ['meta[property="og:site_name"]']),
    rich.publisher,
    readable?.siteName,
    jsonLdString(structuredData.find((n) => jsonLdString(n, "name") !== null) ?? null, "name"),
  );

  let { published, modified } = extractPublished(structuredData);
  published ??=
    firstNonEmpty(
      metaContent($, ['meta[property="article:published_time"]', 'meta[name="date"]']),
      $("time[datetime]").first().attr("datetime"),
      rich.publishedAt,
    ) ?? null;
  modified ??= firstNonEmpty(
    metaContent($, ['meta[property="article:modified_time"]', 'meta[name="last-modified"]']),
    rich.modifiedAt,
  );
  if (!isIsoDate(published)) published = null;
  if (!isIsoDate(modified)) modified = null;

  const faviconHref = firstNonEmpty(
    $('link[rel="icon"]').first().attr("href"),
    $('link[rel="shortcut icon"]').first().attr("href"),
    $('link[rel="apple-touch-icon"]').first().attr("href"),
  );
  const favicon = faviconHref ? abs(faviconHref, base) : null;

  // og:image / twitter:image も代表画像の候補にする
  const ogImageHref = firstNonEmpty(
    metaContent($, ['meta[property="og:image"]', 'meta[property="og:image:url"]']),
    metaContent($, ['meta[name="twitter:image"]']),
  );
  const ogImage = ogImageHref ? abs(ogImageHref, base) : null;

  const headings = extractHeadings($);
  // 代表画像は Wikipedia 系だけが対象。他サイトは favicon のみ使う。
  const pageHost = (() => {
    try {
      return new URL(finalUrl).hostname.toLowerCase();
    } catch {
      return "";
    }
  })();
  const keepSiteImages =
    pageHost === "wikipedia.org" ||
    pageHost.endsWith(".wikipedia.org") ||
    pageHost === "wikimedia.org" ||
    pageHost.endsWith(".wikimedia.org");
  const images = keepSiteImages ? extractImages($, base) : [];
  const links = extractLinks($, base, finalUrl, maxLinks);
  const langLinks = extractLangLinks($, base);

  const heuristicText = extractText($);
  const useReadable =
    readable !== null &&
    readable.length >= 200 &&
    readable.length >= heuristicText.length * 0.5;
  const text = (useReadable ? readable!.text : heuristicText).slice(0, 2_000_000);
  const lead = extractLead($);

  const author = firstNonEmpty(rich.author, readable?.byline);
  const image = keepSiteImages ? firstNonEmpty(rich.image, ogImage, images[0]?.src) : null;

  const hashTokens = shingles(text.slice(0, 300_000));
  const simhash = simhash64(hashTokens.length ? hashTokens : [title ?? url]);

  return {
    url,
    finalUrl,
    httpStatus,
    contentType,
    title: title ? title.slice(0, 500) : null,
    description: description ? description.slice(0, 1000) : null,
    lang: lang ? lang.slice(0, 20) : null,
    siteName: siteName ? siteName.slice(0, 200) : null,
    canonicalUrl: canonicalUrl ?? finalUrl,
    robotsMeta,
    noindex,
    nofollow,
    isIndexable: !noindex && httpStatus >= 200 && httpStatus < 300,
    text,
    textHash: sha256Hex(text),
    simhash,
    wordCount: roughWordCount(text),
    links,
    structuredData,
    publishedAt: published,
    modifiedAt: modified,
    headings,
    images,
    favicon,
    author,
    image,
    rich,
    isNews: isNewsPage(rich.types, ogType),
    langLinks,
    lead,
  };
}

/** リンク先がクロール対象 (HTML/本文) かどうかの雑判定を parser 側でも提供。 */
export function isLikelyHtmlUrl(url: string): boolean {
  try {
    const path = new URL(url).pathname.toLowerCase();
    if (/\.(?:css|js|mjs|json|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|mp4|webm|mp3|pdf|zip|gz|exe|dmg|rss|atom|xml)$/.test(path)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export { cheerio };
