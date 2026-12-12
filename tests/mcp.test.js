import test from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/store.js";
import { markPr } from "../src/mcp.js";
import { makePr, NOW } from "./helpers.js";

async function boardWith(pr) {
  const store = createStore({ load: async () => null, save: async () => {}, debounceMs: 1 });
  await store.init();
  store.setRepos([{ slug: "acme/desktop-cc-gui", enabled: true, available: true }]);
  store.setSnapshot("acme/desktop-cc-gui", { syncedAt: NOW, prs: [pr], daily: {} });
  return store;
}

test("mark_pr：需要修复 → 待修复，记为 MCP 调用的本地标记", async () => {
  const pr = makePr({ number: 1579 });
  const store = await boardWith(pr);

  const result = markPr(store, { repo: "acme/desktop-cc-gui", number: 1579, action: "changes" }, NOW);

  assert.deepEqual(result, {
    pr: "acme/desktop-cc-gui#1579",
    title: pr.title,
    status: "changes_requested",
    label: "待修复",
    ignored: false,
  });
  assert.deepEqual(store.getSnapshot().local.marks[pr.key], [
    { type: "mark", verdict: "changes", via: "mcp", at: NOW, sha: pr.headSha },
  ]);
});

test("mark_pr：仓库名不分大小写，PR 号可以是数字字符串", async () => {
  const store = await boardWith(makePr({ number: 7 }));

  const result = markPr(store, { repo: "Acme/Desktop-CC-GUI", number: "7", action: "approve" }, NOW);

  assert.equal(result.status, "approved");
});

test("mark_pr：撤销上一次标记，没有标记时说清楚", async () => {
  const pr = makePr({ number: 7 });
  const store = await boardWith(pr);
  const args = { repo: "acme/desktop-cc-gui", number: 7 };
  assert.throws(() => markPr(store, { ...args, action: "undo" }), /no marks to undo/);

  markPr(store, { ...args, action: "changes" }, NOW);
  const result = markPr(store, { ...args, action: "undo" });

  assert.equal(result.status, "needs_review");
  assert.equal(store.getSnapshot().local.marks[pr.key], undefined);
});

test("mark_pr：忽略与取消忽略按要求设置，重复调用不来回切换", async () => {
  const store = await boardWith(makePr({ number: 7 }));
  const args = { repo: "acme/desktop-cc-gui", number: 7 };

  markPr(store, { ...args, action: "ignore" });
  assert.equal(markPr(store, { ...args, action: "ignore" }).ignored, true);
  assert.equal(markPr(store, { ...args, action: "unignore" }).ignored, false);
});

test("mark_pr：已合并的 PR 不能标记，和抽屉里按钮变灰一致", async () => {
  const store = await boardWith(makePr({ number: 7, timeline: [{ type: "merged", at: NOW, by: "maintainer" }] }));

  assert.throws(
    () => markPr(store, { repo: "acme/desktop-cc-gui", number: 7, action: "changes" }, NOW),
    /finished pull requests can't be marked/,
  );
});

test("mark_pr：参数不对或 PR 不在看板上时报清楚原因", async () => {
  const store = await boardWith(makePr({ number: 7 }));

  assert.throws(() => markPr(store, { repo: "desktop-cc-gui", number: 7, action: "changes" }), /owner\/name/);
  assert.throws(() => markPr(store, { repo: "acme/desktop-cc-gui", number: 0, action: "changes" }), /number/);
  assert.throws(() => markPr(store, { repo: "acme/desktop-cc-gui", number: 7, action: "merge" }), /action must be one of/);
  assert.throws(
    () => markPr(store, { repo: "acme/desktop-cc-gui", number: 8, action: "changes" }),
    /not on the Git Tasks board/,
  );
});

test("mark_pr：AI 审完交给人工 → 人工审核；已结束的 PR 不能交", async () => {
  const store = await boardWith(makePr({ number: 7 }));
  const result = markPr(store, { repo: "acme/desktop-cc-gui", number: 7, action: "human" }, NOW);
  assert.equal(result.status, "human_review");
  assert.equal(result.label, "人工审核");

  const merged = await boardWith(makePr({ number: 7, timeline: [{ type: "merged", at: NOW, by: "maintainer" }] }));
  assert.throws(
    () => markPr(merged, { repo: "acme/desktop-cc-gui", number: 7, action: "human" }, NOW),
    /finished pull requests can't be marked/,
  );
});
