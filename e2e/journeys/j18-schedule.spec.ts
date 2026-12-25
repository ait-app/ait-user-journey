import { readFileSync, statSync } from "node:fs";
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
  // The run's agent and the history tab can both have the schedule's name.
  const tab = window.getByTestId("workspace-tab-schedule");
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
  const file = path.join(demo, "status.txt");
  const status = () => readFileSync(file, "utf8");
  const expected = `pending\n${mark}\n`;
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
    await window.getByRole("button", { name: "Execution agent (Temporary agent)" }).click();
    await window.getByText("New agent", { exact: true }).last().click();
    await expect(window.getByRole("button", { name: "Execution agent (New agent)" })).toBeVisible();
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
    await window.getByRole("button", { name: "Run history", exact: true }).click();
    await expect(window.getByText("Runs: 0 / 1")).toBeVisible();
    await expect(window.getByText("This schedule has not run yet.")).toBeVisible();
    await expect(window.getByText("Execution agent: New agent")).toBeVisible();
    await expect(window.getByText("Next trigger:")).toContainText(first.toLocaleString("en-US"));
    expect(status()).toBe("pending\n");
    await testInfo.attach("schedule-created", { body: await window.screenshot(), contentType: "image/png" });
    await window.getByRole("button", { name: "Back to task list", exact: true }).click();
    await expect(window.getByRole("button", { name: /^Workspace schedules/ })).toBeVisible();
  });

  await test.step("2 在首次触发前关闭客户端", async () => {
    await user.quit();
    expect(Date.now()).toBeLessThan(first.getTime());
  });

  const verifyHistory = async (page: Page, reopenedAt: number) => {
    await openWorkspaceSchedules(page);
    const runs = page.getByText("Runs: 1 / 1");
    await expect(page.getByText("Finished", { exact: true }).first()).toBeVisible({ timeout: 60_000 });
    if (!await runs.isVisible()) {
      await page.getByText("Finished", { exact: true }).first().click();
      await expect(page.getByRole("button", { name: "Edit " + name, exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Run history", exact: true }).click();
    }
    await expect(runs).toBeVisible();
    await expect(page.getByText("Next trigger:")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Run now" })).toHaveCount(0);
    const success = page.getByRole("button", { name: /^Succeeded / });
    await expect(success).toHaveCount(1);
    const time = (await success.getAttribute("aria-label"))!.replace(/^Succeeded /, "");
    const started = Date.parse(time.replace(/[\u202f\u00a0]/g, " "));
    expect(started, time).toBeGreaterThanOrEqual(first.getTime());
    expect(started, time).toBeLessThanOrEqual(reopenedAt);
    await expect(page.getByRole("button", { name: /^Running |^Failed / })).toHaveCount(0);
  };

  let reopenedAt = 0;
  await test.step("3 核对客户端关闭期间的首次写入，再从历史打开唯一成功的执行者", async () => {
    await sleepUntil(first.getTime() + 60_000);
    // A write caused by reopening the client must not count as a background run.
    await expect.poll(status, { timeout: 3 * 60_000, message: "计划在客户端关闭期间写入了文件" }).toBe(expected);
    expect(statSync(file).mtimeMs).toBeGreaterThanOrEqual(first.getTime());
    reopenedAt = Date.now();
    const reopened = await user.relaunch();
    await verifyHistory(reopened, reopenedAt);
    await testInfo.attach("schedule-finished", { body: await reopened.screenshot(), contentType: "image/png" });
    await reopened.getByRole("button", { name: "Open agent", exact: true }).click();
    await expect(reopened.getByText(prompt, { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(reopened.getByText("末尾追加 " + mark).filter({ visible: true }).first()).toBeVisible();
  });

  await test.step("4 到首次时间后 4 分钟，刷新核对没有第二条运行、下一次触发或重复改动", async () => {
    await sleepUntil(first.getTime() + 4 * 60_000);
    await user.window.reload();
    await verifyHistory(user.window, reopenedAt);
    expect(status()).toBe(expected);
    expect(user.gitStatus(demo)).toBe("M status.txt");
  });
});
