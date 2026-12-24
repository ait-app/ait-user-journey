import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "../support/ait";
import { addProjectBySearch, launchTerminalWorkspace, newWorkspace, runInTerminal } from "../support/actions";
import type { Page } from "@playwright/test";

type Checkout = { name: string; pwd: string; branch: string; head: string };

async function describe(window: Page): Promise<Omit<Checkout, "name">> {
  const { output } = await runInTerminal(window, "pwd; git branch --show-current; git rev-parse HEAD");
  const [pwd, branch, head] = output.split("\n").map((line) => line.trim());
  return { pwd, branch, head };
}

/** The open workspace's name, from the sidebar entry the user would click to come back. */
async function currentWorkspace(window: Page, branch: string) {
  const entry = window.getByRole("group", { name: "demo" }).getByRole("button", { name: new RegExp(`^${branch}\\b`) });
  await expect(entry).toHaveCount(1);
  return branch;
}

async function open(window: Page, name: string) {
  await window.getByRole("group", { name: "demo" }).getByRole("button", { name: new RegExp(`^${name}\\b`) }).click();
}

// journeys/J13-parallel-worktrees.md: the same file changes differently in two worktrees, and the
// original checkout is untouched.
test("J13 同一项目的两个工作树并行修改", async ({ user }) => {
  test.setTimeout(10 * 60_000);
  const { demo } = user.demo();
  const window = await user.launch();
  await addProjectBySearch(window, demo);

  const original = await test.step("起点 原工作区终端记录 pwd 与 HEAD", async () => {
    await launchTerminalWorkspace(window);
    const found = await describe(window);
    expect(found.pwd).toBe(demo);
    expect(found.branch).toBe("main");
    return { ...found, name: await currentWorkspace(window, "main") };
  });

  const worktrees: Checkout[] = [];
  await test.step("1-2 从 main 新建工作树甲、乙，三处路径不同，分支不同，起点相同", async () => {
    for (const label of ["甲", "乙"]) {
      await newWorkspace(window);
      await launchTerminalWorkspace(window, "New worktree");
      const found = await describe(window);
      expect(found.head, `${label} 从 main 的提交开始`).toBe(original.head);
      worktrees.push({ ...found, name: await currentWorkspace(window, found.branch) });
    }
    const [a, b] = worktrees;
    expect(new Set([original.pwd, a.pwd, b.pwd]).size).toBe(3);
    expect(new Set(["main", a.branch, b.branch]).size).toBe(3);
  });

  const [a, b] = worktrees;
  await test.step("3 甲写 left，乙写 right，各自 Diff 只有 status.txt", async () => {
    for (const [checkout, value] of [[a, "left"], [b, "right"]] as const) {
      await open(window, checkout.name);
      await runInTerminal(window, `echo ${value} > status.txt`);
      const { output } = await runInTerminal(window, "git status --short; git diff --numstat");
      // The terminal renders tabs as spaces.
      expect(output.split("\n").map((line) => line.trim().split(/\s+/).join(" "))).toEqual(["M status.txt", "1 1 status.txt"]);
      expect(readFileSync(path.join(checkout.pwd, "status.txt"), "utf8")).toBe(`${value}\n`);
    }
  });

  await test.step("4 原主工作区仍为 pending，git status 为空", async () => {
    await open(window, original.name);
    const { output } = await runInTerminal(window, "pwd; cat status.txt; git status --short");
    expect(output.split("\n").map((line) => line.trim())).toEqual([demo, "pending"]);
  });

  await test.step("5 重新打开甲、乙，文件、分支没有交换", async () => {
    for (const [checkout, value] of [[a, "left"], [b, "right"]] as const) {
      await open(window, checkout.name);
      const { output } = await runInTerminal(window, "pwd; git branch --show-current; cat status.txt");
      expect(output.split("\n").map((line) => line.trim())).toEqual([checkout.pwd, checkout.branch, value]);
    }
  });
});
