import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../support/ait";
import { addProjectBySearch, launchTerminalWorkspace, newWorkspace, openTerminalTab, runInTerminal, workspaceRow } from "../support/actions";

async function chooseArchive(window: Page) {
  await window.getByRole("button", { name: "Workspace actions" }).click();
  await window.getByRole("menuitem", { name: /^Archive workspace/ }).click();
}

// journeys/J21-archive.md: archiving a worktree with uncommitted changes asks first; cancelling
// keeps it, confirming removes only that workspace.
test("J21 取消归档确认，再归档指定工作区", async ({ user }) => {
  const { demo } = user.demo();
  const window = await user.launch();
  await addProjectBySearch(window, demo);

  await test.step("起点 主工作区作对照，新建工作树并留下未提交修改", async () => {
    await launchTerminalWorkspace(window);
    await newWorkspace(window);
    await launchTerminalWorkspace(window, "New worktree");
    await runInTerminal(window, "echo archive-test > status.txt");
  });
  const { output } = await runInTerminal(window, "pwd; git branch --show-current");
  const [worktree, branch] = output.split("\n").map((line) => line.trim());
  expect(branch).toBeTruthy();
  expect(branch).not.toBe("main");
  expect(worktree).not.toBe(demo);
  const status = () => readFileSync(path.join(worktree, "status.txt"), "utf8");

  const confirmTarget = async () => {
    await chooseArchive(window);
    await expect
      .poll(async () => (await user.nativeDialogs()).length, { message: "归档前弹出确认框", timeout: 10_000 })
      .toBe(1);
    const [dialog] = await user.nativeDialogs();
    expect(`${dialog.title}\n${dialog.message}\n${dialog.detail ?? ""}`).toContain(branch);
    expect(dialog.message).toMatch(/uncommitted/i);
  };

  await test.step("1 Diff 可见后选择归档，确认框指向目标并提示未提交的更改", async () => {
    await expect(workspaceRow(window, branch)).toContainText(/\+1\s*-1/, { timeout: 60_000 });
    await confirmTarget();
  });

  await test.step("2 取消，切到主工作区再回来，目标仍在且修改未丢", async () => {
    await user.answerNativeDialog("Cancel");
    await workspaceRow(window, "main").click();
    await workspaceRow(window, branch).click();
    await expect(workspaceRow(window, branch)).toHaveCount(1);
    await expect(workspaceRow(window, branch)).toContainText(/\+1\s*-1/);
    expect(status()).toBe("archive-test\n");
  });

  await test.step("3 再次归档并确认，目标从活动列表消失", async () => {
    await confirmTarget();
    await user.answerNativeDialog("Archive");
    await expect(workspaceRow(window, branch)).toHaveCount(0, { timeout: 60_000 });
    await expect(workspaceRow(window, "main")).toHaveCount(1);
    // The sidebar can update before Git finishes removing the worktree.
    // Quitting the daemon here would interrupt the operation under test.
    await expect.poll(() => existsSync(worktree), { timeout: 60_000, message: "归档后工作树目录已移除" }).toBe(false);
  });

  await test.step("4 重启后主工作区可用，文件为 pending，Git 干净，归档项没有回来", async () => {
    const reopened = await user.relaunch();
    await expect(workspaceRow(reopened, "main")).toHaveCount(1, { timeout: 60_000 });
    await expect(workspaceRow(reopened, branch)).toHaveCount(0);
    await workspaceRow(reopened, "main").click();
    await openTerminalTab(reopened);
    const { output: main } = await runInTerminal(reopened, "pwd; cat status.txt; git status --short");
    expect(main.split("\n").map((line) => line.trim())).toEqual([demo, "pending"]);
    expect(existsSync(worktree), "归档后工作树目录已移除").toBe(false);
  });
});
