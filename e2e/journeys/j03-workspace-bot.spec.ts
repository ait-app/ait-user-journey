import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "../support/ait";
import {
  addProjectBySearch,
  enableExperimentalFeatures,
  launchTerminalWorkspace,
  newWorkspace,
  runInTerminal,
  sendToBot,
  setUpBot,
  workspaceRow,
} from "../support/actions";

// journeys/J03-workspace-bot.md: the user hands work to the workspace Bot once, can trace the
// Agent that did it, and finds the result again after leaving the tab.
test("J03 让工作区 Bot 交办任务", async ({ user }, testInfo) => {
  test.skip(process.env.AIT_JOURNEY_REAL_AGENT === "1", "the Bot's delegation is scripted in the stand-in Agent");
  test.setTimeout(8 * 60_000);
  const { demo, marker } = user.demo();
  const task = `J03-${Date.now().toString(36)}`;
  const request = `请为“${task}”在当前工作区新建一个 Agent，让它只读根目录的 marker.txt，把文件内容原样汇报给你。请把结果转告我。不要自己读取文件，不要修改文件。`;
  const window = await user.launch();
  const tasksChip = window.getByRole("button", { name: /^Bot tasks:/ });
  const taskRow = window.getByRole("button", { name: new RegExp(`^${task}, `) });

  await test.step("1-2 打开测试功能，在工作区设置里启用 Bot，允许它创建可读文件的 Agent", async () => {
    await enableExperimentalFeatures(window);
    await expect(window.getByRole("button", { name: "Bots", exact: true })).toBeVisible();
    await addProjectBySearch(window, demo);
    await launchTerminalWorkspace(window);
    await setUpBot(window);
    await window.getByRole("button", { name: "Settings" }).last().click();
    await expect(window.getByRole("switch", { name: "Create agents" })).toHaveAttribute("aria-checked", "true");
    await expect(window.getByText(/Auto-review · Medium/)).toBeVisible();
    await window.getByRole("button", { name: "Bot", exact: true }).click();
  });

  await test.step("3 只发一次请求，任务里能找到执行它的 Agent", async () => {
    await sendToBot(window, request);
    await expect(window.getByText(request, { exact: true })).toHaveCount(1);
    // The Bot's report reaches the conversation once its Agent has read the file.
    await expect(window.getByText(new RegExp(`汇报.*${marker}`))).toBeVisible({ timeout: 300_000 });
    await tasksChip.click();
    await expect(taskRow).toHaveCount(1);
    await taskRow.click();
    const details = window.getByRole("dialog");
    await expect(details.getByText("Agents", { exact: true })).toBeVisible();
    await expect(details.getByRole("link", { name: task })).toBeVisible();
    await testInfo.attach("task-details", { body: await window.screenshot(), contentType: "image/png" });
    await window.keyboard.press("Escape");
  });

  await test.step("4 关闭 Bot 标签，去另一个工作区再回来，原对话和任务都还在", async () => {
    const botTab = window.getByRole("button", { name: "Bot", exact: true });
    await botTab.hover();
    await botTab.locator("xpath=..").getByRole("button", { name: "Close" }).click();
    await expect(window.getByRole("button", { name: "Bot", exact: true })).toHaveCount(0);
    await newWorkspace(window);
    await launchTerminalWorkspace(window, "New worktree");
    const other = await runInTerminal(window, "pwd");
    expect(other.output.trim()).not.toBe(demo);
    await expect(window.getByText(task).filter({ visible: true })).toHaveCount(0);
    await workspaceRow(window, "main").click();
    await window.getByRole("button", { name: "New tab", expanded: false }).click();
    await window.getByRole("menuitem", { name: /^Bot\b/ }).click();
    await expect(window.getByText(request, { exact: true })).toHaveCount(1);
    await expect(window.getByText(new RegExp(`汇报.*${marker}`))).toBeVisible();
    await expect(tasksChip).toBeVisible();
  });

  await test.step("5 Agent 的记录与 Bot 的转告都和文件一致，只委派了一次，文件没变", async () => {
    await window.getByRole("link", { name: `Agent "${task}" finished` }).click();
    await expect(window.getByText(`的内容是：${marker}`).filter({ visible: true }).first()).toBeVisible();
    await window.getByRole("button", { name: "Bot", exact: true }).click();
    expect(readFileSync(path.join(demo, "marker.txt"), "utf8").trim()).toBe(marker);
    await expect(window.getByText(/^已为“.*”新建 Agent/)).toHaveCount(1);
  });

  await test.step("6 用户把任务标记完成，之后能从最近关闭的任务找回原始请求和执行者", async () => {
    await tasksChip.click();
    await taskRow.click();
    await window.getByRole("dialog").getByRole("button", { name: "Mark done" }).click();
    await expect(tasksChip).toHaveAccessibleName(/0 open/, { timeout: 30_000 });
    await testInfo.attach("after-mark-done", { body: await window.screenshot(), contentType: "image/png" });
    if (await window.getByRole("dialog").isVisible()) await window.keyboard.press("Escape");
    await tasksChip.click();
    await window.getByText("Show recently closed").click();
    await expect(taskRow).toHaveCount(1);
    await taskRow.click();
    const details = window.getByRole("dialog");
    await expect(details.getByText(/读.*marker\.txt/)).toBeVisible();
    await expect(details.getByRole("link", { name: task })).toBeVisible();
    await testInfo.attach("closed-task", { body: await window.screenshot(), contentType: "image/png" });
  });
});
