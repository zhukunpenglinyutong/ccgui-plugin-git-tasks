/** 开放给 CC GUI「设置 › MCP 服务」的 mark_pr：外部应用（如 Nengyong Bot）
 *  替用户点详情抽屉里的「手动标记」。效果和用户自己点一样：只存本地、
 *  不写 GitHub、能撤销，流转记录里记为「MCP 调用」。 */

import { derive } from "./domain/derive.js";

const ACTIONS = ["changes", "approve", "human", "undo", "ignore", "unignore"];
/** 抽屉里这些状态的「看过了 · …」按钮是灰的：先在看板上拖回其他列。 */
const FINISHED = new Set(["merged", "closed", "done"]);
const REPO = /^[\w.-]+\/[\w.-]+$/;

export const MARK_PR_TOOL = {
  key: "mark_pr",
  description:
    "Mark a pull request on the user's CC GUI Git Tasks board, the same as the user clicking the manual mark buttons in the PR's detail drawer. " +
    "changes = reviewed, changes needed (moves it to Changes requested); approve = reviewed, looks good (moves it to Approved); " +
    "human = you finished reviewing and the user should make the final call (moves it to Human review until the user gives a verdict; new commits move it back); " +
    "undo = remove the last mark; ignore / unignore = hide the PR from the board and counts, or bring it back. " +
    "Marks stay on this computer and are not written to GitHub; the user can undo them. Returns the PR's status afterwards.",
  inputSchema: {
    type: "object",
    properties: {
      repo: { type: "string", description: 'The repository as "owner/name", e.g. "zhukunpenglinyutong/desktop-cc-gui".' },
      number: { type: "integer", description: "The pull request number." },
      action: { type: "string", enum: ACTIONS, description: "What to do; see the tool description." },
    },
    required: ["repo", "number", "action"],
  },
};

/** 参数来自外部应用：先校验再动本地标记。 */
export function markPr(store, args, now = Date.now()) {
  const repo = typeof args.repo === "string" ? args.repo.trim() : "";
  if (!REPO.test(repo)) throw new Error('repo must be "owner/name", e.g. "zhukunpenglinyutong/desktop-cc-gui"');
  const number = Number(args.number);
  if (!Number.isInteger(number) || number < 1) throw new Error("number must be the pull request number, e.g. 1579");
  if (!ACTIONS.includes(args.action)) throw new Error(`action must be one of: ${ACTIONS.join(", ")}`);

  const wanted = `${repo}#${number}`.toLowerCase();
  const pr = store.allPrs().find((candidate) => candidate.key.toLowerCase() === wanted);
  if (!pr) {
    throw new Error(
      `${repo}#${number} is not on the Git Tasks board. It tracks pull requests in enabled repositories under the user's GitHub accounts; a new one shows after the next sync.`,
    );
  }
  apply(store, pr, args.action, now);
  return statusOf(store, pr.key);
}

function apply(store, pr, action, now) {
  const rules = store.getSnapshot().cfg.rules;
  switch (action) {
    case "changes":
    case "approve":
    case "human": {
      const status = derive(pr, rules).key;
      if (FINISHED.has(status)) {
        throw new Error(`${pr.key} is ${status}; finished pull requests can't be marked until the user drags them back on the board`);
      }
      store.addMark(pr.key, { verdict: action, via: "mcp", at: now, sha: pr.headSha });
      return;
    }
    case "undo":
      if (!(store.getSnapshot().local.marks[pr.key] || []).length) throw new Error(`${pr.key} has no marks to undo`);
      store.unmarkLast(pr.key);
      return;
    case "ignore":
    case "unignore":
      if (store.getSnapshot().local.ignored.includes(pr.key) !== (action === "ignore")) store.toggleIgnore(pr.key);
      return;
  }
}

function statusOf(store, key) {
  const state = store.getSnapshot();
  const pr = store.allPrs().find((candidate) => candidate.key === key);
  const status = derive(pr, state.cfg.rules).key;
  return {
    pr: key,
    title: pr.title,
    status,
    label: state.cfg.defs[status]?.label ?? status,
    ignored: state.local.ignored.includes(key),
  };
}
