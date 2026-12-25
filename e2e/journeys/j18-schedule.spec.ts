import { readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../support/ait";
import { addProjectBySearch, chooseModel, DEFAULT_AGENT, launchTerminalWorkspace, workspaceRow } from "../support/actions";

const pad = (value: number) => String(value).padStart(2, "0");
/** The schedule form's local time format, YYYY-MM-DD HH:mm. */
const localTime = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
const clock = (date: Date) => date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
const sleepUntil = (time: number) => new Promise((resolve) => setTimeout(resolve, Math.max(0, time - Date.now())));

async function openWorkspaceSchedules(window: Page) {
  await workspaceRow(window, "main").click();
  // The workspace has one schedules tab; the New tab menu offers it only while it is closed.
  const tab = window.getByRole("button", { name: /^Workspace schedules/ });
  if (await tab.isVisible()) return tab.click();
  await window.getByRole("button", { name: "New tab", expanded: false }).click();
  await window.getByRole("menuitem", { name: /^Schedule/ }).click();
}

// journeys/J18-schedule.md: a schedule runs once on the host while the client is closed, and the
// user verifies it from the run history and the file.
test("J18 客户端关闭后仍执行一次计划", async ({ user }, testInfo) => {
  test.setTimeout(12 * 60_000);
  const { demo } = user.demo();
  const mark = `S${Date.now().toString(36)}`;
  const name = `J18-${mark}`;
  const prompt = `只在当前工作区 status.txt 的末尾追加一行 ${mark}，保留原文，不要改其他文件或创建计划。`;
  const status = () => readFileSync(path.join(demo, "status.txt"), "utf8");
  // The schedule's Agent writes without a person to approve it, as Codex does in its sandbox.
  const window = await user.launch({ agentAsks: false });

  await test.step("起点 设置工作主机在退出客户端后继续运行", async () => {
    await window.getByRole("button", { name: "Settings", exact: true }).click();
    await window.getByText("Overview", { exact: true }).first().click();
    const keep = window.getByRole("switch", { name: "Keep daemon running after quit" });
    await keep.click();
    await expect(keep).toBeChecked();
    await window.getByText("Back", { exact: true }).click();
    await addProjectBySearch(window, demo);
    await launchTerminalWorkspace(window);
  });

  // At least three minutes ahead, on a whole minute.
  const first = new Date(Math.ceil((Date.now() + 3 * 60_000) / 60_000) * 60_000);

  await test.step("1 新建定时任务：每次新建 Agent，间隔 2 分钟，只运行 1 次，首次在 3 分钟后", async () => {
    await openWorkspaceSchedules(window);
    await window.getByRole("button", { name: "New schedule" }).click();
    await window.getByRole("button", { name: "Start from scratch" }).click();
    await window.getByRole("textbox", { name: "Schedule name" }).fill(name);
    await window.getByRole("textbox", { name: "Prompt" }).fill(prompt);
    await expect(window.getByRole("button", { name: /^Execution agent/ })).toContainText("Temporary agent");
    await chooseModel(window, DEFAULT_AGENT.provider, DEFAULT_AGENT.model);
    // A fixed interval counts from the first trigger; "Every N minutes" would align to the clock.
    await window.getByRole("radio", { name: "Fixed interval" }).click();
    await window.getByRole("textbox", { name: "Interval amount" }).fill("2");
    await window.getByRole("button", { name: /^Interval unit/ }).click();
    await window.getByText("Minutes", { exact: true }).last().click();
    await expect(window.getByRole("button", { name: /^Interval unit/ })).toContainText("Minutes");
    await window.getByRole("textbox", { name: "First trigger (optional)" }).fill(localTime(first));
    await window.getByRole("radio", { name: "Run once" }).click();
    await window.getByRole("button", { name: "Create schedule" }).click();
    const row = window.getByText(name, { exact: true });
    await expect(row).toBeVisible();
    const entry = row.locator("xpath=../..");
    await expect(entry).toContainText(clock(first));
    await expect(entry).toContainText(/1 run/);
    expect(status()).toBe("pending\n");
    await testInfo.attach("schedule-created", { body: await window.screenshot(), contentType: "image/png" });
  });

  await test.step("2 在首次触发前关闭客户端", async () => {
    await user.quit();
    expect(Date.now()).toBeLessThan(first.getTime());
  });

  await test.step("3 触发后 1 分钟重开客户端，只有一条运行记录，开始时间不早于首次时间", async () => {
    await sleepUntil(first.getTime() + 60_000);
    const reopened = await user.relaunch();
    await expect.poll(status, { timeout: 3 * 60_000, message: "计划在客户端关闭期间写入了文件" }).toBe(`pending\n${mark}\n`);
    await openWorkspaceSchedules(reopened);
    await reopened.getByText("Finished", { exact: true }).click();
    await expect(reopened.getByText(name, { exact: true })).toBeVisible({ timeout: 60_000 });
    await testInfo.attach("schedule-finished", { body: await reopened.screenshot(), contentType: "image/png" });
  });

  await test.step("4 至少到首次时间后 4 分钟：文件只有 pending 和一行标记，没有再次运行", async () => {
    await sleepUntil(first.getTime() + 4 * 60_000);
    expect(status()).toBe(`pending\n${mark}\n`);
    expect(user.gitStatus(demo)).toBe("M status.txt");
  });
});
