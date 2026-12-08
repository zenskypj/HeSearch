let synonyms = new Map<string, string[]>();

/** 呼び出し側が用意した同義語を設定する。 */
export function setSynonymTable(table: Map<string, string[]>): void {
  synonyms = table;
}

export function synonymsOf(term: string): string[] {
  return synonyms.get(term.toLowerCase()) ?? [];
}

export function expandTerms(terms: string[]): string[] {
  const expanded = new Set(terms);
  for (const term of terms) {
    for (const synonym of synonymsOf(term)) expanded.add(synonym);
  }
  return [...expanded];
}
