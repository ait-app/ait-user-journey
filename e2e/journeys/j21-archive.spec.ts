import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { type AitUser, expect, test } from "../support/ait";
import { browserConfirmation, type Confirm, desktopConfirmation } from "../support/confirmation";
import { test as direct } from "../support/direct";
import { addProjectBySearch, launchTerminalWorkspace, newWorkspace, runInTerminal, statusEditor, workspaceRow } from "../support/actions";

async function chooseArchive(window: Page) {
  await window.getByRole("button", { name: "Workspace actions" }).click();
  await window.getByRole("menuitem", { name: /^Archive workspace/ }).click();
}

// journeys/J21-archive.md: archiving a worktree with uncommitted changes asks first; cancelling
// keeps it, confirming removes only that workspace.
test("J21 取消归档确认，再归档指定工作区", async ({ user }) => {
  const window = await user.launch();
  await archive(user, window, await desktopConfirmation(user), () => user.relaunch());
});

direct("J21 Web 在浏览器确认框取消和确认归档，重新连接核对主工作区", async ({ host }) => {
  const page = await host.connect();
  await archive(host.user, page, browserConfirmation(page), async () => {
    await page.reload();
    return page;
  });
});

async function archive(user: AitUser, window: Page, confirm: Confirm, reopen: () => Promise<Page>) {
  const { demo, marker } = user.demo();
  await addProjectBySearch(window, demo);

  await test.step("起点 主工作区作对照，新建工作树并留下未提交修改", async () => {
    await launchTerminalWorkspace(window);
    expect(await runInTerminal(window, "pwd; cat marker.txt")).toEqual({ output: demo + "\n" + marker, code: 0 });
    await newWorkspace(window);
    await launchTerminalWorkspace(window, "New worktree");
    await runInTerminal(window, "echo archive-test > status.txt");
  });
  const { output } = await runInTerminal(window, "pwd; git branch --show-current");
  const [worktree, branch] = output.trim().split("\n").slice(-2).map((line) => line.trim());
  expect(path.isAbsolute(worktree)).toBe(true);
  expect(branch).toBeTruthy();
  expect(branch).not.toBe("main");
  expect(worktree).not.toBe(demo);
  const status = () => readFileSync(path.join(worktree, "status.txt"), "utf8");

  const confirmTarget = async (button: "Cancel" | "Archive") => {
    try {
      await confirm(() => chooseArchive(window), button, (text) => {
        expect(text).toContain(branch);
        expect(text).toMatch(/uncommitted/i);
        expect(status()).toBe("archive-test\n");
      });
    } catch (error) {
      if (!existsSync(worktree)) throw new Error("尚未确认归档，含未提交改动的工作树已被删除", { cause: error });
      throw error;
    }
  };

  await test.step("1 Diff 可见后选择归档，确认框指向目标并提示未提交的更改", async () => {
    await expect(workspaceRow(window, branch)).toContainText(/\+1\s*-1/, { timeout: 60_000 });
    expect(status()).toBe("archive-test\n");
    expect(user.gitStatus(worktree)).toBe("M status.txt");
    if (process.env.AIT_JOURNEY_ARCHIVE_EARLY === "1") {
      test.info().annotations.push({ type: "observation", description: "侧栏出现改动后立即归档，未等待提交按钮" });
    } else {
      const diff = await runInTerminal(window, "git diff --no-color -- status.txt");
      expect(diff.code).toBe(0);
      expect(diff.output.split("\n").slice(-2)).toEqual(["-pending", "+archive-test"]);
      // The sidebar diff and the active worktree's Git actions refresh independently.
      // Check that both views have picked up the edit before starting this journey.
      await expect(window.getByRole("button", { name: "Commit", exact: true })).toBeEnabled({ timeout: 60_000 });
    }
    await confirmTarget("Cancel");
  });

  await test.step("2 取消，切到主工作区再回来，目标仍在且修改未丢", async () => {
    await workspaceRow(window, "main").click();
    await workspaceRow(window, branch).click();
    await expect(workspaceRow(window, branch)).toHaveCount(1);
    await expect(workspaceRow(window, branch)).toContainText(/\+1\s*-1/);
    expect(status()).toBe("archive-test\n");
  });

  await test.step("3 再次归档并确认，目标从活动列表消失", async () => {
    await expect(window.getByRole("button", { name: "Commit", exact: true })).toBeEnabled({ timeout: 60_000 });
    await confirmTarget("Archive");
    await expect(workspaceRow(window, branch)).toHaveCount(0, { timeout: 60_000 });
    await expect(workspaceRow(window, "main")).toHaveCount(1);
    // The sidebar can update before Git finishes removing the worktree.
    // Quitting the daemon here would interrupt the operation under test.
    await expect.poll(() => existsSync(worktree), { timeout: 60_000, message: "归档后工作树目录已移除" }).toBe(false);
  });

  await test.step("4 重开后主工作区可用，文件为 pending，Git 干净，归档项没有回来", async () => {
    const reopened = await reopen();
    await expect(workspaceRow(reopened, "main")).toHaveCount(1, { timeout: 60_000 });
    await expect(workspaceRow(reopened, branch)).toHaveCount(0);
    await workspaceRow(reopened, "main").click();
    await expect(await statusEditor(reopened)).toHaveText("pending");
    expect(readFileSync(path.join(demo, "status.txt"), "utf8")).toBe("pending\n");
    expect(user.gitStatus(demo)).toBe("");
    expect(existsSync(worktree), "归档后工作树目录已移除").toBe(false);
  });
}
