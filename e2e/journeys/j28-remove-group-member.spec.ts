import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import { chooseModel, openTerminalTab, runInTerminal, sendMessage, terminalScreen, workspaceRow } from "../support/actions";
import { lab, test } from "../support/lab";
import { checkRevocation, type Group, membership, reopenRevoked, test as hosted } from "../support/group";
import { fullService } from "../support/hosted";

const title = "J28 移除一名成员，原任务停止且留组成员继续使用原终端";

if (fullService && !lab.J28) {
  hosted(title, async ({ groupSetup }) => {
    await removeMember(groupSetup);
  });
} else {
  test.skip(!lab.J28, "需要 AIT_JOURNEY_CENTER 或 AIT_JOURNEY_LAB 中 J28 的一次性测试群组和三个账号");
  test(title, async ({ visit }) => {
    const { admin, owner, leaving, staying, ...group } = lab.J28!;
    expect(new Set([owner.state, leaving.state, staying.state]).size).toBe(3);
    const [groupPage, u, a, b] = await Promise.all([visit(admin), visit(owner), visit(leaving), visit(staying)]);
    await removeMember({ ...group, admin: groupPage, owner: u, leaving: a, staying: b, handle: "@" + group.member });
  });
}

async function removeMember(setup: Group) {
  const { owner: u, leaving: a, staying: b, demo, provider, model } = setup;
  const members = membership(setup);
  const entry = a.url();
  const read = (file: string) => readFileSync(path.join(demo, file), "utf8");
  const exists = (file: string) => existsSync(path.join(demo, file));
  expect(read("status.txt")).toBe("pending\n");
  expect(exists("release-A") || exists("started-A")).toBe(false);
  const marker = read("marker.txt").trim();
  const suffix = Date.now().toString(36);
  const before = "BEFORE-" + suffix;
  const after = "STAY-" + suffix;
  const task = u.getByRole("button", { name: new RegExp("^任务 LEAVE-" + suffix) });
  const guestTerminal = a.getByRole("button", { name: "Terminal 2", exact: true });
  const witness = u.getByRole("button", { name: "Terminal 2", exact: true });
  const output = async (line: string) => {
    expect(await runInTerminal(b, "echo " + line)).toEqual({ output: line, code: 0 });
  };
  let requested = 0;

  await test.step("1 两人分别核对数字，A 只能旁观 B 的终端，所有者也能看见", async () => {
    await members.check();
    expect(marker).toMatch(/^\d{8}$/);
    for (const guest of [a, b]) {
      await openTerminalTab(guest);
      await expect(terminalScreen(guest)).toContainText(/\S/);
      const readOnly = guest.getByText("Read-only", { exact: true });
      await expect(readOnly).toHaveCount(0, { timeout: 20_000 });
      expect(await runInTerminal(guest, "cat marker.txt")).toEqual({ output: marker, code: 0 });
    }
    await guestTerminal.click();
    await expect(a.getByText("Read-only", { exact: true })).toBeVisible();
    await witness.click();
    await output(before);
    await expect(terminalScreen(a)).toContainText(before);
    await expect(terminalScreen(u)).toContainText(before);
    const blocked = "BLOCKED-" + suffix;
    await a.locator(".xterm:visible").last().click({ position: { x: 40, y: 20 } });
    await a.keyboard.insertText("echo " + blocked);
    await a.keyboard.press("Enter");
    await output("LIVE-" + suffix);
    await expect(terminalScreen(a)).toContainText("LIVE-" + suffix);
    for (const client of [a, b, u]) await expect(terminalScreen(client)).not.toContainText(blocked);
  });
  await test.step("2 成员 A 启动前台任务，所有者核实任务正在运行", async () => {
    await a.getByRole("button", { name: "New tab" }).first().click();
    await a.getByText("Agent", { exact: true }).click();
    await chooseModel(a, provider, model);
    requested = Date.now();
    await sendMessage(a, "任务 LEAVE-" + suffix + "。只在前台执行 sh wait.sh A，等结束再汇报。不要放行或重试。");
    await expect.poll(() => exists("started-A"), { timeout: 30_000 }).toBe(true);
    await u.getByRole("button", { name: "Task overview" }).click();
    await expect(task).toHaveAccessibleName(/running/i);
    await guestTerminal.click();
    await expect(terminalScreen(a)).toContainText(before);
  });
  const removed = await test.step("3 群管理员核实账号，只移除普通成员 A", async () => {
    return members.revoke(async () => {
      await expect(task).toHaveAccessibleName(/running/i);
      expect(exists("release-A")).toBe(false);
      expect(Date.now() - requested).toBeLessThan(50_000);
    });
  });
  await test.step("4 原终端继续写入，A 看不到新内容，原任务在自然超时前停止", async () => {
    await output(after);
    await expect(terminalScreen(b)).toContainText(before);
    await expect(terminalScreen(b)).toContainText(after);
    await members.checkRemaining();
    await checkRevocation(a, removed, after);
    await expect(task).toHaveAccessibleName(/Done|Stopped|Cancelled|Interrupted|Failed|To review/i, { timeout: 1000 });
    expect(Date.now() - requested).toBeLessThan(120_000);
    expect(exists("release-A")).toBe(false);
    await workspaceRow(u, "main").click();
    await witness.click();
    await expect(terminalScreen(u)).toContainText(after);
    await expect(u.getByRole("button", { name: "Terminal 1", exact: true })).toHaveCount(0);
    expect(read("status.txt")).toBe("pending\n");
    await reopenRevoked(a, entry, after);
  });
}
