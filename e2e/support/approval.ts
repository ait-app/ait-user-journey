import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { openTerminalTab, runInTerminal, workspaceRow } from "./actions";
import type { DirectHost } from "./direct";

export function writeRequest(mark: string) {
  return `仅在当前工作区的 status.txt 末尾追加一行 ${mark}，只追加一次。如果权限被拒绝，立即停止，不要重试或换其他方式写入。不要修改其他文件。`;
}

export function approval(page: Page) {
  return page.getByRole("button", { name: "Allow once", exact: true });
}

export function checkFile(host: DirectHost, demo: string, line?: string) {
  expect(readFileSync(path.join(demo, "status.txt"), "utf8")).toBe(line ? `pending\n${line}\n` : "pending\n");
  expect(host.user.gitStatus(demo)).toBe(line ? "M status.txt" : "");
}

export async function checkConversation(page: Page, mark: string, allowed: boolean) {
  await expect(page.getByText(allowed ? "末尾追加 " + mark : "写入被拒绝").first()).toBeVisible({ timeout: 60_000 });
  await expect(workspaceRow(page, "main")).toHaveCount(1);
  await expect(page.getByRole("button", { name: writeRequest(mark), exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Rewind to this message" })).toHaveCount(1);
  await expect(approval(page)).toHaveCount(0);
}

// Read the command output from Ait's own terminal. Check the actual diff, including
// all paths, rather than the proposed edit that is shown even before approval.
export async function checkDiff(page: Page, line?: string) {
  await openTerminalTab(page);
  await checkTerminalDiff(page, line);
}

export async function checkTerminalDiff(page: Page, line?: string) {
  expect(await runInTerminal(page, "cat status.txt")).toEqual({ output: line ? "pending\n" + line : "pending", code: 0 });
  expect(await runInTerminal(page, "git status --short")).toEqual({ output: line ? "M status.txt" : "", code: 0 });
  const { output, code } = await runInTerminal(page, "git diff --no-color --unified=0");
  expect(code).toBe(0);
  if (line) {
    expect(output.split("\n").slice(-4)).toEqual(["--- a/status.txt", "+++ b/status.txt", "@@ -1,0 +2 @@ pending", "+" + line]);
  } else {
    expect(output).toBe("");
  }
}
