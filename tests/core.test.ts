import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeQuery, expandTerms, initTokenizer, setSynonymTable } from "@hisearch/analyzer";
import { parseHtml } from "@hisearch/parser";
import { computePageRank, predictLogistic, trainLogistic } from "@hisearch/ranker";

test("analyzes a synthetic local query and accepts caller-supplied synonyms", async () => {
  assert.deepEqual(expandTerms(["fictional"]), ["fictional"]);
  setSynonymTable(new Map([["fictional", ["invented"]]]));
  assert.deepEqual(expandTerms(["FICTIONAL", "invented"]), ["FICTIONAL", "invented"]);
  assert.equal(await initTokenizer(), "kuromoji");
  const result = analyzeQuery("架空の図書館 営業時間");
  assert.equal(result.intent, "local");
  assert.ok(result.terms.length > 0);
});

test("parses supplied HTML and resolves a relative link", () => {
  const url = "https://example.test/";
  const page = parseHtml({
    url,
    finalUrl: url,
    httpStatus: 200,
    contentType: "text/html",
    html: '<title>架空の図書館</title><p>今日の展示 <a href="/exhibit">案内</a></p>',
  });
  assert.equal(page.title, "架空の図書館");
  assert.match(page.text, /今日の展示/);
  assert.equal(page.links[0]?.href, "https://example.test/exhibit");
});

test("computes PageRank and fits a model from synthetic inputs", () => {
  const rank = computePageRank([1, 2], [{ from: 1, to: 2 }]);
  assert.equal(rank.get(2), 1);
  assert.ok((rank.get(1) ?? 0) < 1);
  const model = trainLogistic([{ x: [-1], y: 0 }, { x: [1], y: 1 }], 1);
  assert.ok(predictLogistic(model, [-1]) < predictLogistic(model, [1]));
});
