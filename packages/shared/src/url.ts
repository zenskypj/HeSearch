// URL 正規化・ドメイン判定・重複排除キー
// 「同一ドメインへの礼儀」と「重複コンテンツ排除」の基礎。
import { createHash } from "node:crypto";

const TRACKING_PARAMS = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "utm_id", "utm_name", "utm_reader", "utm_referrer",
  "gclid", "gclsrc", "fbclid", "dclid", "msclkid", "yclid",
  "mc_cid", "mc_eid", "igshid", "_ga", "_gl", "ref_src", "ref_url",
  "s_kwcid", "spm", "scm", "from", "share_token",
]);

// 日本で頻出するマルチパート eTLD。厳密な PSL ではなく実用重視。
// 自動検出だけでは取り切れないため、頻出分はここに手動で列挙する。
const MULTI_SUFFIX = new Set([
  // 日本
  "co.jp", "ne.jp", "or.jp", "ac.jp", "ad.jp", "ed.jp", "go.jp", "gr.jp",
  "lg.jp", "geo.jp", "tokyo.jp", "hokkaido.jp", "osaka.jp", "aichi.jp", "fukuoka.jp",
  "kyoto.jp", "hyogo.jp", "kanagawa.jp", "saitama.jp", "chiba.jp", "shizuoka.jp",
  "hiroshima.jp", "niigata.jp", "nagano.jp", "okayama.jp", "kumamoto.jp", "okinawa.jp",
  // オセアニア
  "com.au", "net.au", "org.au", "edu.au", "gov.au", "asn.au", "id.au",
  "co.nz", "net.nz", "org.nz", "govt.nz", "ac.nz", "school.nz",
  // イギリス
  "co.uk", "org.uk", "me.uk", "ltd.uk", "plc.uk", "net.uk", "sch.uk",
  "ac.uk", "gov.uk", "nhs.uk", "police.uk",
  // アジア
  "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn", "ac.cn",
  "co.kr", "ne.kr", "or.kr", "re.kr", "go.kr", "ac.kr", "pe.kr",
  "com.tw", "org.tw", "net.tw", "edu.tw", "gov.tw", "idv.tw",
  "com.hk", "org.hk", "net.hk", "edu.hk", "gov.hk", "idv.hk",
  "com.sg", "org.sg", "net.sg", "edu.sg", "gov.sg", "per.sg",
  "com.my", "org.my", "net.my", "edu.my", "gov.my",
  "co.id", "or.id", "net.id", "web.id", "ac.id", "go.id", "sch.id",
  "co.th", "or.th", "net.th", "ac.th", "go.th", "in.th",
  "com.ph", "org.ph", "net.ph", "edu.ph", "gov.ph",
  "com.vn", "org.vn", "net.vn", "edu.vn", "gov.vn",
  "com.pk", "com.bd", "com.np", "com.lk", "com.mm",
  "co.in", "net.in", "org.in", "gen.in", "firm.in", "ind.in", "ac.in", "edu.in", "gov.in", "nic.in",
  // 中東・アフリカ
  "co.il", "org.il", "net.il", "ac.il", "gov.il", "muni.il",
  "com.sa", "com.ae", "co.ae", "com.eg", "com.ng", "co.za", "org.za", "net.za",
  "com.tr", "org.tr", "net.tr", "edu.tr", "gov.tr",
  // ヨーロッパ・アメリカ
  "com.br", "net.br", "org.br", "gov.br", "edu.br",
  "com.mx", "org.mx", "net.mx", "edu.mx", "gob.mx",
  "com.ar", "org.ar", "net.ar", "edu.ar", "gob.ar",
  "com.co", "org.co", "net.co", "edu.co", "gov.co",
  "co.es", "com.es", "org.es", "nom.es", "gob.es", "edu.es",
  "com.pt", "org.pt", "net.pt", "edu.pt", "gov.pt",
  "com.ru", "net.ru", "org.ru", "edu.ru", "gov.ru",
  "com.ua", "org.ua", "net.ua", "edu.ua", "gov.ua",
]);

const DEFAULT_PORTS: Record<string, string> = { "http:": "80", "https:": "443" };

/**
 * 取得・索引に使う正規 URL を返す。無効なら null。
 * - フラグメント除去
 * - ホスト小文字化 / 国際化ドメインの punycode 化
 * - デフォルトポート除去
 * - トラッキングパラメータ除去
 * - パス正規化 (連続スラッシュ, .. 解決)
 */
export function normalizeUrl(input: string, base?: string): string | null {
  let raw = input.trim();
  if (!raw) return null;
  // 日本語 URL 等を安全に扱うため制御文字を除去
  raw = raw.replace(/[\u0000-\u001f\u007f\s]+/g, (s) => (s.includes(" ") ? "" : s));
  if (raw.startsWith("//")) raw = "https:" + raw;

  let u: URL;
  try {
    u = base ? new URL(raw, base) : new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;

  u.hash = "";
  u.username = "";
  u.password = "";

  // ホスト正規化 (punycode / 小文字)
  let host = u.hostname.toLowerCase();
  try {
    host = new URL(`${u.protocol}//${host}`).hostname;
  } catch {
    return null;
  }

  // デフォルトポート除去
  if (u.port && DEFAULT_PORTS[u.protocol] === u.port) u.port = "";

  // クエリ正規化: トラッキング除去 + ソート
  const kept: Array<[string, string]> = [];
  for (const [k, v] of u.searchParams.entries()) {
    if (TRACKING_PARAMS.has(k.toLowerCase())) continue;
    if (v === "" && (k.startsWith("utm_") || k === "fbclid")) continue;
    kept.push([k, v]);
  }
  kept.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const qs = new URLSearchParams();
  for (const [k, v] of kept) qs.append(k, v);
  u.search = qs.toString() ? `?${qs.toString()}` : "";

  // パス正規化
  let path = u.pathname.replace(/\/{2,}/g, "/");
  if (path.length > 1 && path.endsWith("/")) path = path.replace(/\/+$/, "") || "/";
  u.pathname = path;

  return u.toString();
}

export function getHost(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function getOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

export function getPath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
}

// 自動検出用の汎用セカンドレベル。`co`, `ne`, `or` 等は ccTLD 直下では
// レジストリ運用のラベルなので、その下を登録可能ドメインとする。
const GENERIC_SLD = new Set([
  "co", "com", "ne", "net", "or", "org", "ac", "edu", "go", "gov", "gr", "ad",
  "ed", "lg", "geo", "in", "id", "web", "per", "sch", "gen", "firm", "ind",
  "res", "ltd", "plc", "me", "mil",
]);
const GENERIC_TLD = new Set(["com", "net", "org", "edu", "gov", "mil", "int"]);

/** eTLD+1 (登録可能ドメイン)。手動リスト + 自動検出の簡易実装 (PSL ではない)。 */
export function getRegistrableDomain(host: string): string {
  const h = host.toLowerCase().replace(/\.$/, "");
  const parts = h.split(".");
  if (parts.length <= 2) return h;
  const sld = parts[parts.length - 2] ?? "";
  const tld = parts[parts.length - 1] ?? "";
  const last2 = `${sld}.${tld}`;
  if (MULTI_SUFFIX.has(last2) || (GENERIC_SLD.has(sld) && !GENERIC_TLD.has(tld))) {
    return parts.slice(-3).join(".");
  }
  return last2;
}

/** 同一「サイト」(eTLD+1) かどうか。サブドメインは同一サイト扱い。 */
export function isSameSite(a: string, b: string): boolean {
  return getRegistrableDomain(getHost(a)) === getRegistrableDomain(getHost(b));
}

/** 完全に同一ホストか。 */
export function isSameHost(a: string, b: string): boolean {
  return getHost(a) === getHost(b);
}

export function sha1Hex(input: string): string {
  return createHashHex("sha1", input);
}

export function sha256Hex(input: string): string {
  return createHashHex("sha256", input);
}

function createHashHex(algo: string, input: string): string {
  return createHash(algo).update(input, "utf8").digest("hex");
}

/** 拡張子から推定したコンテンツ種別。クロール対象判定に使う。 */
export function guessKind(url: string, contentType?: string | null): "html" | "xml" | "feed" | "asset" | "other" {
  const path = getPath(url).toLowerCase();
  if (/\.(?:html?|php|aspx?|jsp)$/.test(path) || path === "/" || !/\.[a-z0-9]{1,6}$/i.test(path)) {
    if (contentType?.includes("xml")) return "xml";
    return "html";
  }
  if (/\.(?:xml)$/.test(path)) return "xml";
  if (/\.(?:rss|atom)$/.test(path)) return "feed";
  if (/\.(?:css|js|mjs|json|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|mp4|webm|mp3|pdf|zip|gz|exe|dmg)$/.test(path)) {
    return "asset";
  }
  return "other";
}
