import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import { browserConfirmation, type Confirm, desktopConfirmation } from "../support/confirmation";
import { test as direct } from "../support/direct";
import { expect, test } from "../support/ait";
import {
  addProjectBySearch,
  botComposer,
  botTaskRow,
  enableExperimentalFeatures,
  launchTerminalWorkspace,
  openBotConversation,
  openBotSettings,
  openBotTasks,
  openWorkspaceSettings,
  sendToBot,
  setUpBot,
  workspaceRow,
} from "../support/actions";

async function prepareBot(window: Page, demo: string) {
  await enableExperimentalFeatures(window);
  await addProjectBySearch(window, demo);
  await launchTerminalWorkspace(window);
  await setUpBot(window);
}

// journeys/J16-bot-lifecycle.md: pausing the Bot, cancelling its task and stopping its Agent are
// three separate things.
test.describe("J16 区分暂停 Bot、取消任务和停止 Agent", () => {
  test.skip(process.env.AIT_JOURNEY_REAL_AGENT === "1", "the Bot's replies are scripted in the stand-in Agent");

  test("J16-A 暂停后继续对话", async ({ user }, testInfo) => {
    test.setTimeout(6 * 60_000);
    const { demo } = user.demo();
    const mark = Date.now().toString(36);
    const pause = `请回复收到 PAUSE-${mark}，不要创建任务`;
    const resume = `请回复收到 RESUME-${mark}，不要创建任务`;
    let window = await user.launch();
    const enable = () => window.getByRole("switch", { name: "Enable Bot" });

    await test.step("1 发一条消息并收到回复", async () => {
      await prepareBot(window, demo);
      await sendToBot(window, pause);
      await expect(window.getByText(`收到 PAUSE-${mark}`)).toBeVisible({ timeout: 180_000 });
    });

    await test.step("2 在 Bot 设置中暂停，重开客户端后仍是暂停，Bot 对话不可打开", async () => {
      await openBotSettings(window);
      await enable().click();
      await expect(enable()).toHaveAttribute("aria-checked", "false");
      await expect(window.getByText("Resume the Bot to make changes.").first()).toBeVisible();
      window = await user.relaunch();
      await window.getByRole("button", { name: "Bots", exact: true }).click();
      await expect(window.getByText("Paused", { exact: true })).toBeVisible({ timeout: 60_000 });
      await workspaceRow(window, "main").click();
      await openWorkspaceSettings(window);
      await expect(enable()).toHaveAttribute("aria-checked", "false");
      // A paused Bot's conversation is closed and cannot be opened until the Bot resumes.
      await expect(window.getByRole("button", { name: "Bot", exact: true })).toHaveCount(0);
      await window.getByRole("button", { name: "New tab", expanded: false }).click();
      await expect(window.getByRole("menuitem", { name: /^Workspace settings|^Terminal/ }).first()).toBeVisible();
      await expect(window.getByRole("menuitem", { name: /^Bot\b/ })).toHaveCount(0);
      await window.keyboard.press("Escape");
      await testInfo.attach("paused", { body: await window.screenshot(), contentType: "image/png" });
    });

    await test.step("3 恢复后在同一对话发送：历史完整，两次请求各一份，没有额外任务", async () => {
      await enable().click();
      await expect(enable()).toHaveAttribute("aria-checked", "true");
      await window.getByRole("button", { name: "New tab", expanded: false }).click();
      await window.getByRole("menuitem", { name: /^Bot\b/ }).click();
      await expect(botComposer(window)).toBeVisible();
      await expect(window.getByText(pause, { exact: true })).toHaveCount(1);
      await expect(window.getByText(`收到 PAUSE-${mark}`)).toHaveCount(1);
      await sendToBot(window, resume);
      await expect(window.getByText(`收到 RESUME-${mark}`)).toBeVisible({ timeout: 180_000 });
      await expect(window.getByText(pause, { exact: true })).toHaveCount(1);
      await expect(window.getByText(resume, { exact: true })).toHaveCount(1);
      await expect(window.getByRole("button", { name: /^Bot tasks:/ })).toHaveAccessibleName(/0 open/);
      await openBotTasks(window);
      await expect(window.getByText(/^No open tasks/)).toBeVisible();
      await expect(window.getByText("No closed tasks.")).toBeVisible();
      await window.keyboard.press("Escape");
      await testInfo.attach("resumed", { body: await window.screenshot(), contentType: "image/png" });
    });
  });

  test("J16-B 取消任务后单独停止执行者", async ({ user }, testInfo) => {
    const window = await user.launch({ agentAsks: false });
    await cancelTask(window, user.demo().demo, await desktopConfirmation(user), testInfo);
  });
});

direct.describe("浏览器确认框", () => {
  direct.use({ scenario: "unattended" });
  direct("J16-B Web 取消任务后单独停止执行者", async ({ host }, testInfo) => {
    const page = await host.connect();
    await cancelTask(page, host.user.demo().demo, browserConfirmation(page), testInfo);
  });
});

async function cancelTask(window: Page, demo: string, confirm: Confirm, testInfo: TestInfo) {
  testInfo.setTimeout(8 * 60_000);
  const task = `J16B-${Date.now().toString(36)}`;
  const file = (name: string) => existsSync(path.join(demo, name));
  const agentTab = window.getByRole("button", { name: task, exact: true });

  await test.step("1 让 Bot 新建 Agent 运行等待脚本，打开任务和执行者", async () => {
    await prepareBot(window, demo);
    await sendToBot(window, `任务 ${task}。请新建一个 Agent 在当前工作区前台执行 sh wait.sh A 并等待真实输出。不要创建 release 文件，不要重试，也不要自行停止它。`);
    await expect.poll(() => file("started-A"), { timeout: 180_000 }).toBe(true);
    expect(file("release-A")).toBe(false);
    await openBotTasks(window);
    await expect(botTaskRow(window, task)).toHaveCount(1);
    await expect(botTaskRow(window, task)).toHaveAccessibleName(/In progress/);
    await botTaskRow(window, task).click();
    await expect(window.getByRole("dialog").getByRole("link", { name: task })).toBeVisible();
  });

  await test.step("2 在任务详情取消任务：提示说明执行者需另行停止，任务显示已取消", async () => {
    const cancel = window.getByRole("dialog").getByRole("button", { name: "Cancel task" });
    await confirm(() => cancel.click(), "Cancel task", (text) => expect(text).toMatch(/agents keep running/i));
    await expect(window.getByRole("dialog").getByText("Cancelled", { exact: true })).toBeVisible({ timeout: 30_000 });
    await testInfo.attach("cancelled", { body: await window.screenshot(), contentType: "image/png" });
    await window.keyboard.press("Escape");
  });

  await test.step("3 打开同一个 Agent：任务已取消，它仍在运行", async () => {
    await agentTab.click();
    expect(file("started-A")).toBe(true);
    expect(file("release-A")).toBe(false);
    await expect(window.getByRole("button", { name: "1 task running" })).toBeVisible();
  });

  await test.step("4 在执行者会话停止它，任务仍为已取消，没有第二个委派", async () => {
    await window.getByRole("button", { name: /^Stop/ }).filter({ visible: true }).first().click();
    await expect(window.getByRole("button", { name: "No tasks running" })).toBeVisible({ timeout: 60_000 });
    await openBotConversation(window);
    await openBotTasks(window);
    await expect(botTaskRow(window, task)).toHaveCount(1);
    await expect(botTaskRow(window, task)).toHaveAccessibleName(/Cancelled/);
    await window.keyboard.press("Escape");
    await expect(window.getByText(/^已为“.*”新建 Agent/)).toHaveCount(1);
    // Release the script only now, so a late second run would show up as started again.
    writeFileSync(path.join(demo, "release-A"), "");
  });
}
