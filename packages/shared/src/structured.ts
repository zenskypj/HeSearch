// JSON-LD からリッチリザルト情報を抽出
import { normalizeUrl } from "./url.js";
import type { RichResult } from "./types.js";

function asArray<T>(v: T | T[] | undefined | null): T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function personName(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === "string") return v.trim() || null;
  if (Array.isArray(v)) {
    for (const x of v) {
      const n = personName(x);
      if (n) return n;
    }
    return null;
  }
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return str(o.name) ?? str(o["@id"]);
  }
  return null;
}

function firstStringFromObject(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) {
    for (const x of v) {
      const s = firstStringFromObject(x);
      if (s) return s;
    }
  }
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return str(o.url) ?? str(o.contentUrl) ?? str(o["@id"]);
  }
  return null;
}

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number.parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
}

function resolveImage(v: unknown, base: string): string | null {
  const raw = firstStringFromObject(v);
  return raw ? (normalizeUrl(raw, base) ?? raw) : null;
}

export function extractRich(nodes: unknown[], base: string): RichResult {
  const types = new Set<string>();
  let author: string | null = null;
  let publisher: string | null = null;
  let publishedAt: string | null = null;
  let modifiedAt: string | null = null;
  let image: string | null = null;
  let siteName: string | null = null;
  let rating: RichResult["rating"] = null;
  let price: RichResult["price"] = null;
  const breadcrumbs: RichResult["breadcrumbs"] = [];
  const faq: RichResult["faq"] = [];

  for (const raw of nodes) {
    if (!raw || typeof raw !== "object") continue;
    const node = raw as Record<string, unknown>;
    for (const t of asArray(node["@type"])) if (typeof t === "string") types.add(t.toLowerCase());

    author ??= personName(node.author) ?? personName(node.creator);
    publisher ??= personName(node.publisher);
    siteName ??= str(node.name);
    publishedAt ??= str(node.datePublished) ?? str(node.uploadDate);
    modifiedAt ??= str(node.dateModified);
    image ??= resolveImage(node.image, base);

    const agg = node.aggregateRating as Record<string, unknown> | undefined;
    if (agg && !rating) {
      const value = num(agg.ratingValue);
      const count = num(agg.ratingCount) ?? num(agg.reviewCount) ?? 0;
      if (value !== null) rating = { value, count };
    }

    const offers = asArray(node.offers as unknown)[0] as Record<string, unknown> | undefined;
    if (offers && !price) {
      const amount = num(offers.price) ?? num(offers.lowPrice);
      const currency = str(offers.priceCurrency) ?? "JPY";
      if (amount !== null) price = { amount, currency };
    }

    if (Array.isArray(node.itemListElement)) {
      for (const el of node.itemListElement) {
        if (!el || typeof el !== "object") continue;
        const item = el as Record<string, unknown>;
        const name = str(item.name);
        const urlRaw = firstStringFromObject(item.item) ?? firstStringFromObject(item.url);
        if (name) breadcrumbs.push({ name, url: urlRaw ? normalizeUrl(urlRaw, base) : null });
      }
    }

    if (Array.isArray(node.mainEntity)) {
      for (const el of node.mainEntity) {
        if (!el || typeof el !== "object") continue;
        const q = el as Record<string, unknown>;
        const question = str(q.name);
        const answerObj = q.acceptedAnswer as Record<string, unknown> | undefined;
        const answer = str(answerObj?.text);
        if (question && answer) faq.push({ question, answer });
      }
    }
  }

  return {
    types: [...types],
    author,
    publisher,
    publishedAt,
    modifiedAt,
    image,
    rating,
    price,
    breadcrumbs: breadcrumbs.slice(0, 20),
    faq: faq.slice(0, 20),
  };
}
