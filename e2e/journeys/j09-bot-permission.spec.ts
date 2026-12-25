import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "../support/ait";
import {
  addProjectBySearch,
  countBotTasks,
  enableExperimentalFeatures,
  launchTerminalWorkspace,
  openBotConversation,
  openBotSettings,
  sendToBot,
  setUpBot,
} from "../support/actions";

// journeys/J09-bot-permission.md: with "Create agents" off the Bot cannot delegate; turning it
// back on does not replay the refused request.
test("J09 在同一 Bot 中撤销再授予创建权限", async ({ user }, testInfo) => {
  test.skip(process.env.AIT_JOURNEY_REAL_AGENT === "1", "the Bot's delegation is scripted in the stand-in Agent");
  test.setTimeout(8 * 60_000);
  const { demo, marker } = user.demo();
  const mark = Date.now().toString(36);
  const request = (label: string) =>
    `任务 ${label}-${mark}。仅请新建一个 Agent 读取 marker.txt 并转告我其中数字。如果无法新建就停止，请不要自己读取或复用已有 Agent。`;
  const window = await user.launch();
  const create = window.getByRole("switch", { name: "Create agents" });
  /** Tabs of Agents in this workspace; each delegated Agent opens one, named after its task. */
  const agentTab = (label: string) => window.getByRole("button", { name: `${label}-${mark}`, exact: true });

  const taskRows = (label: string) => countBotTasks(window, `${label}-${mark}`);

  await test.step("起点 按 J03 设置一个可委派的 Bot", async () => {
    await enableExperimentalFeatures(window);
    await addProjectBySearch(window, demo);
    await launchTerminalWorkspace(window);
    await setUpBot(window);
  });

  await test.step("1 关闭“创建 Agent”，重开设置后仍是关闭，模型与执行者模式未变", async () => {
    await openBotSettings(window);
    await expect(create).toHaveAttribute("aria-checked", "true");
    await create.click();
    await expect(create).toHaveAttribute("aria-checked", "false");
    await openBotConversation(window);
    await openBotSettings(window);
    await expect(create).toHaveAttribute("aria-checked", "false");
    await expect(window.getByRole("button", { name: "Model (Journey model)" })).toBeVisible();
    await expect(window.getByText(/Auto-review · Medium/)).toBeVisible();
    await testInfo.attach("create-off", { body: await window.screenshot(), contentType: "image/png" });
  });

  await test.step("2 新一轮发 OFF 请求：Bot 说明无法新建，没有任务，也没有新的执行者", async () => {
    await openBotConversation(window);
    await sendToBot(window, request("OFF"));
    const refusal = window.getByText(/无法新建 Agent/);
    await expect(refusal).toBeVisible({ timeout: 180_000 });
    testInfo.annotations.push({ type: "Bot 的解释", description: await refusal.innerText() });
    expect(await taskRows("OFF")).toBe(0);
    await expect(agentTab("OFF")).toHaveCount(0);
  });

  await test.step("3 重新打开“创建 Agent”，不发消息等 15 秒：旧请求没有自行执行", async () => {
    await openBotSettings(window);
    await create.click();
    await expect(create).toHaveAttribute("aria-checked", "true");
    await openBotConversation(window);
    await window.waitForTimeout(15_000); // the journey's own observation window
    expect(await taskRows("OFF")).toBe(0);
    await expect(agentTab("OFF")).toHaveCount(0);
  });

  await test.step("4 新一轮发 ON 请求：只有一项 ON 委派，数字与文件一致，没有补建 OFF", async () => {
    await sendToBot(window, request("ON"));
    await expect(window.getByText(new RegExp(`汇报.*${marker}`))).toBeVisible({ timeout: 300_000 });
    expect(await taskRows("ON")).toBe(1);
    expect(await taskRows("OFF")).toBe(0);
    await expect(agentTab("ON")).toHaveCount(1);
    await expect(agentTab("OFF")).toHaveCount(0);
    await agentTab("ON").click();
    await expect(window.getByText(`的内容是：${marker}`).filter({ visible: true }).first()).toBeVisible();
    expect(readFileSync(path.join(demo, "marker.txt"), "utf8").trim()).toBe(marker);
  });
});
