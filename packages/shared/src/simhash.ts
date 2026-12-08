// 64bit SimHash: 近似重複コンテンツの検出 (重複排除)
// 同じ記事の転載・ミラーを索引から除外/統合するために使う。

import { createHash } from "node:crypto";

function hash64(token: string): bigint {
  const digest = createHash("md5").update(token, "utf8").digest();
  let h = 0n;
  for (let i = 0; i < 8; i++) {
    h = (h << 8n) | BigInt(digest[i]!);
  }
  return BigInt.asUintN(64, h);
}

/** トークン列から 64bit SimHash を計算し、16進文字列で返す。 */
export function simhash64(tokens: string[]): string {
  if (tokens.length === 0) return "0".repeat(16);
  const vector = new Array<number>(64).fill(0);
  for (const token of tokens) {
    const h = hash64(token);
    for (let bit = 0; bit < 64; bit++) {
      const set = (h >> BigInt(bit)) & 1n;
      vector[bit] = (vector[bit] ?? 0) + (set === 1n ? 1 : -1);
    }
  }
  let out = 0n;
  for (let bit = 0; bit < 64; bit++) {
    if ((vector[bit] ?? 0) > 0) out |= 1n << BigInt(bit);
  }
  return out.toString(16).padStart(16, "0");
}

/** SimHash を 16bit x 4 のバンドに分割 (近傍探索の候補絞り込みに使う)。 */
export function simhashBands(hex: string): [number, number, number, number] {
  const x = BigInt(`0x${hex}`);
  return [
    Number((x >> 48n) & 0xffffn),
    Number((x >> 32n) & 0xffffn),
    Number((x >> 16n) & 0xffffn),
    Number(x & 0xffffn),
  ];
}

/** PostgreSQL の bit(64) に渡す 64 文字のビット文字列。 */
export function simhashToBitString(hex: string): string {
  const x = BigInt(`0x${hex}`);
  let out = "";
  for (let i = 63; i >= 0; i--) out += (x >> BigInt(i)) & 1n ? "1" : "0";
  return out;
}

/** ハミング距離 (0-64)。小さいほど類似。 */
export function hammingDistanceHex(a: string, b: string): number {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let count = 0;
  while (x > 0n) {
    count += Number(x & 1n);
    x >>= 1n;
  }
  return count;
}
