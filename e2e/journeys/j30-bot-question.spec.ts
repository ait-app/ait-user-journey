import { expect, startChat, openDemo, test } from "../support/direct";
import type { Page } from "@playwright/test";
import { botTaskRow, openBotConversation, openBotTasks } from "../support/actions";

test.use({ scenario: "bot" });

async function enableBots(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByText("About", { exact: true }).first().click();
  const experimental = page.getByLabel("Experimental features", { exact: true });
  await experimental.click();
  await expect(experimental).toBeChecked();
  await page.keyboard.press("Escape");
  await openDemo(page);
}

test("J30 Bot 执行者发起问题，另一个客户端补答", async ({ host }) => {
  const { demo, marker } = host.user.demo();
  const first = await host.connect();
  const task = "ASK-" + Date.now().toString(36);
  const code = "REPLY-" + Date.now().toString(36);
  const request = "请交办 " + task + "，先问我读哪个文件和代号，收到回答再读取。";
  const question = "要核对哪个文件？交付代号是什么？";
  const answer = "marker.txt " + code;
  const ticket = async (page: Page) => {
    await openBotTasks(page);
    await expect(botTaskRow(page, task)).toHaveCount(1);
    await botTaskRow(page, task).click();
    const details = page.getByRole("dialog");
    await expect(details.getByRole("link", { name: task, exact: true })).toHaveCount(1);
    return details;
  };
  await test.step("1 设置 Bot 并授权一个执行者配置", async () => {
    await startChat(first, demo, "只回复收到");
    await expect(first.getByText("已收到：只回复收到").first()).toBeVisible();
    await enableBots(first);
    await first.getByRole("button", { name: "Workspace actions" }).click();
    await first.getByText("Workspace settings", { exact: true }).click();
    await first.getByLabel("Enable Bot").click();
    await first.getByRole("button", { name: /^Model / }).click();
    await first.getByRole("button", { name: /^Journey model/ }).click();
    await first.getByText("Custom", { exact: true }).click();
    await first.getByRole("button", { name: "Add agent", exact: true }).click();
    const choose = async (field: string, match: RegExp) => {
      await first.getByRole("button", { name: new RegExp("^" + field) }).last().click();
      await first.getByRole("dialog").getByRole("button", { name: match }).press("Enter");
    };
    await choose("Provider", /^Codex$/i);
    await choose("Model", /Journey model|journey-model/);
    await choose("Reasoning", /^Medium$/);
    await choose("Permission mode", /^Default permissions$/i);
    await first.getByRole("button", { name: "Add agent", exact: true }).last().click();
    await first.getByRole("button", { name: "Set up Bot" }).click();
  });
  await test.step("2 发出一次委派，在另一端找到等待中的问题", async () => {
    const input = first.getByRole("textbox");
    await input.fill(request);
    await input.press("Enter");
    await expect(first.getByText("正在等你回答").first()).toBeVisible({ timeout: 45_000 });
    await expect(first.getByText(request, { exact: true })).toHaveCount(1);
    await expect(first.getByText(marker)).toHaveCount(0);
    const details = await ticket(first);
    await expect(details).toContainText(question);
    await expect(details.getByLabel("Answer the agent's question")).toBeVisible();
    await first.keyboard.press("Escape");
  });
  const second = await host.connect();
  await test.step("3 第二端仅回答一次，任务解除等待", async () => {
    await enableBots(second);
    await second.getByRole("button", { name: "New tab" }).click();
    await second.getByText("Bot", { exact: true }).last().click();
    await expect(second.getByRole("button", { name: /Bot tasks: 1 open, 1 waiting on you/ })).toBeVisible();
    await second.getByRole("link", { name: "Task: " + task, exact: true }).click();
    const field = second.getByLabel("Answer the agent's question");
    const details = second.getByRole("dialog");
    await expect(details).toContainText(question);
    await expect(details.getByRole("link", { name: task, exact: true })).toHaveCount(1);
    await expect(first.getByText(marker)).toHaveCount(0);
    await field.fill(answer);
    await second.getByRole("button", { name: "Send answer" }).click();
    await expect(field).toHaveCount(0);
  });
  await test.step("4 原对话收到执行者带回的代号和实际文件内容", async () => {
    const reply = first.getByText("核对结果为 " + code + " " + marker, { exact: true });
    await expect(reply).toHaveCount(1, { timeout: 60_000 });
    await expect(reply).toBeVisible();
    await expect(first.getByRole("button", { name: "Bot tasks: 1 open, 0 waiting on you" })).toBeVisible();
    const dialog = second.getByRole("dialog");
    await expect(dialog).toContainText(answer);
    await expect(dialog.getByRole("link", { name: task, exact: true })).toHaveCount(1);
    await expect(second.getByLabel("Answer the agent's question")).toHaveCount(0);
    await dialog.getByRole("link", { name: task, exact: true }).click();
    await expect(second.getByText(question, { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(second.getByText(code + " " + marker, { exact: true }).filter({ visible: true })).toHaveCount(1);
    expect(host.user.gitStatus(demo)).toBe("");
  });
  await test.step("5 两端重开仅有一个执行者和一条回答，用户手动关闭任务", async () => {
    for (const page of [second, first]) {
      await page.reload();
      await openBotConversation(page);
      await expect(page.getByText(request, { exact: true })).toHaveCount(1);
      await expect(page.getByText("核对结果为 " + code + " " + marker, { exact: true })).toHaveCount(1);
      const details = await ticket(page);
      await expect(details).toContainText(answer);
      expect((await details.innerText()).split(answer)).toHaveLength(2);
      await expect(details.getByLabel("Answer the agent's question")).toHaveCount(0);
      const close = details.getByRole("button", { name: "Mark done", exact: true });
      await expect(close).toBeEnabled();
      if (page === first) await close.click();
      else await page.keyboard.press("Escape");
    }
    for (const page of [first, second]) {
      await expect(page.getByRole("button", { name: /^Bot tasks: 0 open/ })).toBeVisible();
    }
    expect(host.user.gitStatus(demo)).toBe("");
  });
});
