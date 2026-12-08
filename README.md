# HeSearch Core

ZenSky Project が開発する HeSearch の検索処理から切り出した Node.js 向け TypeScript ライブラリです。手元のテキスト、HTML、リンクグラフをメモリー上で処理できます。

| パッケージ | 機能 |
| --- | --- |
| `@hisearch/analyzer` | 日本語クエリの正規化、形態素解析、検索意図の推定。任意の同義語は呼び出し側から注入できます |
| `@hisearch/parser` | 渡された HTML から本文、メタデータ、リンクを抽出 |
| `@hisearch/ranker` | 渡されたグラフの PageRank と、渡されたサンプルのロジスティック回帰 |
| `@hisearch/shared` | テキストと URL の正規化、SimHash、型定義 |

Node.js 22 系と npm を使います。依存関係は npm レジストリから取得します。

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
```

使用例に含まれる入力はすべて架空です。例を実行するには次のファイルをリポジトリのルートに `example.ts` として保存し、`npm exec -- tsx example.ts` を実行してください。

```ts
import { analyzeQuery, initTokenizer } from "@hisearch/analyzer";
import { parseHtml } from "@hisearch/parser";
import { computePageRank } from "@hisearch/ranker";

async function main() {
  await initTokenizer();
  console.log(analyzeQuery("架空の図書館 営業時間").intent);

  const url = "https://example.test/";
  const page = parseHtml({
    url,
    finalUrl: url,
    httpStatus: 200,
    contentType: "text/html",
    html: "<title>架空の図書館</title><p>今日の展示</p>",
  });
  console.log(page.title, page.text);
  console.log(computePageRank([1, 2], [{ from: 1, to: 2 }]));
}

void main();
```

## ライセンス

Copyright 2026 ZenSky Project

[Apache License 2.0](LICENSE) で公開しています。依存パッケージには各配布元のライセンスが適用されます。
