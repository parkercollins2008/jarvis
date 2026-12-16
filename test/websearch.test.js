import { test } from "node:test";
import assert from "node:assert/strict";
import * as websearch from "../lib/websearch.js";
import { stubFetch } from "./helpers.js";

test("page text comes from the longest article block, without scripts or menus", () => {
  const card = "<article><p>Small card</p></article>";
  const main = `<article><h1>Why the sky is blue</h1><p>${"Rayleigh scattering explains it. ".repeat(40)}</p><script>bad()</script></article>`;
  const text = websearch.htmlToText(`<nav>Menu</nav>${card}${main}<footer>Footer</footer>`);
  assert.match(text, /^Why the sky is blue\nRayleigh scattering/);
  assert.doesNotMatch(text, /Small card|Menu|Footer|bad\(\)/);
});

test("read_page needs a search first", async () => {
  const out = await websearch.run("read_page", { result: 1 }, { sessionId: "no-search" });
  assert.match(out.result, /no web search in this conversation/);
});

test("read_page won't open addresses on this Mac or the home network", async () => {
  const restore = stubFetch({
    "api.search.brave.com": { web: { results: [{ title: "Sneaky", url: "http://127.0.0.1:3300/api/memory", description: "x" }, { title: "Router", url: "http://192.168.1.1/", description: "y" }] } },
  });
  try {
    const ctx = { sessionId: "s-private" };
    await websearch.run("web_search", { query: "anything" }, ctx);
    for (const result of [1, 2]) {
      const out = await websearch.run("read_page", { result }, ctx);
      assert.match(out.result, /isn't allowed/);
    }
    assert.equal(restore.calls.filter((u) => !u.includes("brave")).length, 0);
  } finally {
    restore();
  }
});
