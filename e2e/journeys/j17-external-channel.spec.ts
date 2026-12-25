import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { botComposer, botTaskRow, openBotSettings, openBotTasks } from "../support/actions";
import { lab, test } from "../support/lab";

type Chat = NonNullable<typeof lab.J17>["x"];

async function selectHistory(page: Page, chat: Chat) {
  await page.getByRole("button", { name: "Conversation", exact: true }).click();
  await page.getByRole("button", { name: chat.label, exact: true }).click();
  await expect(page.getByText(chat.last, { exact: true }).first()).toBeVisible();
  await expect(botComposer(page)).toHaveCount(0);
}

// These are two real Telegram Web K sessions, each with its own disposable private
// chat. No Telegram API, Ait database, delivery receipts or screenshots are used.
test.skip(!lab.J17 || process.env.AIT_JOURNEY_TELEGRAM !== "1",
  "需要 J17 专用机器人、两个私聊和 AIT_JOURNEY_TELEGRAM=1");
test("J17 从 Telegram 私聊 X 交办一次，仅 X 收到正确结果", async ({ browser, visit }) => {
  test.setTimeout(9 * 60_000);
  const { owner, demo, bot, displayName, x, y } = lab.J17!;
  expect(bot).toMatch(/^[a-z][a-z0-9_]{1,28}bot$/i);
  expect(displayName.trim()).toBeTruthy();
  expect(x.state).not.toBe(y.state);
  expect(x.label).not.toBe(y.label);
  expect(x.last).not.toBe(y.last);
  for (const chat of [x, y]) {
    expect(chat.last).toMatch(/^J17-[A-Za-z0-9-]+$/);
    expect(chat.label).toMatch(/^Telegram · [1-9][0-9]*$/);
  }
  const marker = readFileSync(path.join(demo, "marker.txt"), "utf8").trim();
  expect(marker).toMatch(/^\d{8}$/);
  const changes = () => execFileSync("git", ["status", "--short"], { cwd: demo, encoding: "utf8" });
  expect(changes()).toBe("");
  const task = "J17-" + Date.now().toString(36);
  const request = `任务 ${task}。请在此工作区新建一个 Agent，只读取 marker.txt。请在这里回复任务标记和文件中的数字，不修改文件。`;
  const result = new RegExp(task + ".*" + marker + "|" + marker + ".*" + task, "s");
  const ait = await visit(owner);
  const channel = ait.getByRole("switch", { name: "Enabled", exact: true });
  const pages: Page[] = [];
  let verified = false;

  async function telegram(chat: Chat) {
    const page = await browser.newPage({ storageState: chat.state, locale: "en-US" });
    pages.push(page);
    await page.goto("https://web.telegram.org/k/#@" + bot);
    const view = page.locator("#column-center .chat:visible");
    await expect(view.locator(".chat-info .peer-title").first()).toHaveText(displayName);
    const messages = view.locator(".bubbles .bubble .message");
    // Verify both ends of the prepared conversation before enabling any input.
    await expect(messages.last()).toContainText(chat.last);
    expect(new URL(page.url()).origin).toBe("https://web.telegram.org");
    return { view, messages };
  }

  try {
    const first = await telegram(x);
    const other = await telegram(y);
    const incoming = first.view.locator(".bubbles .bubble:not(.is-out) .message").filter({ hasText: result });
    const outgoing = first.view.locator(".bubbles .bubble.is-out .message").filter({ hasText: request });
    const checkDelivery = async () => {
      await expect(incoming).toHaveCount(1);
      await expect(outgoing).toHaveCount(1);
      await expect(other.messages.last()).toContainText(y.last);
      await expect(other.messages.filter({ hasText: new RegExp(task + "|" + marker) })).toHaveCount(0);
    };
    await test.step("1 对照两个外部历史，核实唯一的专用通道，Ait 中无代发入口", async () => {
      await openBotSettings(ait);
      await expect(ait.getByText("Telegram", { exact: true }).first()).toBeVisible();
      await expect(channel).toHaveCount(1);
      await expect(channel).toBeChecked();
      await ait.getByRole("button", { name: "Bot", exact: true }).click();
      await selectHistory(ait, y);
      await selectHistory(ait, x);
      verified = true;
    });
    await test.step("2 仅在 X 发送一次，在 Ait 查看对应的原始请求和执行者", async () => {
      const input = first.view.locator(".input-message-input[contenteditable=true]:visible");
      await expect(input).toBeEmpty();
      await expect(first.messages.last()).toContainText(x.last);
      await input.fill(request);
      await input.press("Enter");
      await expect(outgoing).toHaveCount(1);
      await expect(ait.getByText(request, { exact: true })).toHaveCount(1, { timeout: 90_000 });
      await openBotTasks(ait);
      const row = botTaskRow(ait, task);
      await expect(row).toHaveCount(1, { timeout: 90_000 });
      await row.click();
      const details = ait.getByRole("dialog");
      await expect(details).toContainText("marker.txt");
      await expect(details.getByRole("link", { name: task })).toHaveCount(1);
      await ait.keyboard.press("Escape");
    });
    await test.step("3 私聊 X 实际收到标记与文件数字，和 Ait 外部历史一致", async () => {
      await expect(incoming).toBeVisible({ timeout: 180_000 });
      await expect(ait.getByText(result)).toHaveCount(1);
      await checkDelivery();
    });
    await test.step("4 保持两个私聊在线 60 秒，刷新后 Y 没有误投，X 没有重复投递", async () => {
      const start = Date.now();
      do {
        await checkDelivery();
        await ait.waitForTimeout(1_000);
      } while (Date.now() - start < 60_000);
      await selectHistory(ait, y);
      await ait.reload();
      await selectHistory(ait, y);
      await expect(ait.getByText(new RegExp(task + "|" + marker))).toHaveCount(0);
      await selectHistory(ait, x);
      await expect(ait.getByText(result)).toHaveCount(1);
      await expect(ait.getByText(request, { exact: true })).toHaveCount(1);
      await openBotTasks(ait);
      await expect(botTaskRow(ait, task)).toHaveCount(1);
      await ait.keyboard.press("Escape");
      await checkDelivery();
      expect(changes()).toBe("");
    });
  } finally {
    try {
      if (verified) {
        await ait.keyboard.press("Escape");
        await openBotSettings(ait);
        await expect(channel).toHaveCount(1);
        if (await channel.isChecked()) await channel.click();
        await expect(channel).not.toBeChecked();
      }
    } finally {
      await Promise.all(pages.map((page) => page.context().close()));
    }
  }
});
