// HiSearch 全体で共有する型定義

export interface ParsedLink {
  /** 正規化済み絶対 URL */
  href: string;
  anchor: string;
  rel: string | null;
  nofollow: boolean;
  noindex: boolean;
  isInternal: boolean;
}

export interface RichResult {
  types: string[];
  author: string | null;
  publisher: string | null;
  publishedAt: string | null;
  modifiedAt: string | null;
  image: string | null;
  rating: { value: number; count: number } | null;
  price: { amount: number; currency: string } | null;
  breadcrumbs: { name: string; url: string | null }[];
  faq: { question: string; answer: string }[];
}

export interface HeadingSet {
  h1: string[];
  h2: string[];
  h3: string[];
}

export interface ImageRef {
  src: string;
  alt: string;
}

export interface ParsedPage {
  url: string;
  finalUrl: string;
  httpStatus: number;
  contentType: string | null;
  title: string | null;
  description: string | null;
  lang: string | null;
  siteName: string | null;
  canonicalUrl: string | null;
  robotsMeta: string | null;
  noindex: boolean;
  nofollow: boolean;
  isIndexable: boolean;
  text: string;
  textHash: string;
  simhash: string;
  wordCount: number;
  links: ParsedLink[];
  structuredData: unknown[];
  publishedAt: string | null;
  modifiedAt: string | null;
  headings: HeadingSet;
  images: ImageRef[];
  favicon: string | null;
  author: string | null;
  image: string | null;
  rich: RichResult | null;
  /** ニュース記事らしさ (JSON-LD/article 判定) */
  isNews: boolean;
  /** 言語版へのリンク (Wikipedia 等の hreflang alternate)。lang -> url */
  langLinks?: { lang: string; url: string }[];
  /** 記事リード (導入部)。最初の見出しより前の本文。 */
  lead?: string | null;
}

export interface SearchResultDTO {
  url: string;
  title: string;
  snippet: string;
  /** 記事リード (導入部)。ナレッジパネル表示用。 */
  lead?: string | null;
  score: number;
  pagerank: number;
  freshness: number;
  publishedAt: string | null;
  fetchedAt: string | null;
  domain: string;
  favicon: string | null;
  kind?: "news" | "web" | "official" | "navigation";
  author?: string | null;
  image?: string | null;
  siteName?: string | null;
  rich?: RichResult | null;
  /** クリック率 (匿名集計, 0..1)。学習・表示用。 */
  ctr?: number;
}

export interface SearchResponse {
  indexGeneration?: string;
  query: string;
  normalizedQuery: string;
  tookMs: number;
  total: number;
  page: number;
  limit: number;
  results: SearchResultDTO[];
  suggestions: string[];
  intent: QueryIntent;
  /** 使用したランキングアルゴリズム (UI 表示用) */
  ranker?: string;
  /** 辞書・百科の見出し候補 (「人間とは」→ ["人間"]。最大3) */
  headwords?: string[];
  /** 0件時に核で再検索した場合の実検索語 (「君の名はとは」→「君の名は」)。通常は省略 */
  fallbackQuery?: string;
  /** site:絞り込みの対象ホスト。指定なしは省略 */
  site?: string;
}

export type QueryIntent = "navigation" | "informational" | "transactional" | "news" | "local";

export interface SuggestResponse {
  query: string;
  suggestions: string[];
  tookMs: number;
}

export interface FrontierJob {
  url: string;
  host: string;
  domainId: number | null;
  depth: number;
  priority: number;
  isNews: boolean;
  discoveredFrom: number | null;
}
