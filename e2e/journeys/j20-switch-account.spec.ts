import { renameSync } from "node:fs";
import path from "node:path";
import { openTerminalTab, runInTerminal } from "../support/actions";
import { account, authorize, consoleReason, expect, localChat, noConsole, onHost, signIn, test } from "../support/hosted";

test.skip(noConsole, consoleReason);
test("J20 同一浏览器退出 U 再登录 V，旧入口不泄露私有内容", async ({ browser, page, origin, host, otherHost }) => {
  const u = account("Owner");
  const v = account("Visitor");
  const one = host.user.demo();
  const two = otherHost.user.demo();
  const control = path.join(two.parent, "control");
  renameSync(two.demo, control);
  const secret = "Private-" + u.name;
  const observer = await browser.newPage();
  const setup = await (await browser.newContext()).newPage();
  const target = onHost(page, "PrivatePC");
  const other = onHost(page, "VisitorPC", "control");
  const noPrivateData = async () => {
    await expect(target).toHaveCount(0);
    await expect(page.getByRole("group", { name: "demo", exact: true })).toHaveCount(0);
    for (const value of [u.name, "PrivatePC", secret, one.marker]) {
      await expect(page.getByText(value)).toHaveCount(0);
    }
  };
  try {
    // Give V an actual project: an empty page or a failed login must not pass the negative checks.
    await setup.goto(origin);
    await signIn(setup, v);
    await localChat(otherHost, control, "只读 marker.txt", two.marker);
    await authorize(setup, otherHost, "VisitorPC");
    await expect(onHost(setup, "VisitorPC", "control")).toBeVisible({ timeout: 60_000 });
    await setup.close();

    await test.step("1 同一账号 U 从两个独立客户端看到私有项目和任务", async () => {
      await page.goto(origin);
      await signIn(page, u);
      await localChat(host, one.demo, secret + " 只读 marker.txt", one.marker);
      await authorize(page, host, "PrivatePC");
      await observer.goto(origin);
      await signIn(observer, u, false);
      for (const client of [page, observer]) {
        await onHost(client, "PrivatePC").click({ timeout: 60_000 });
        await expect(client.getByText(one.marker).first()).toBeVisible();
        await expect(client.getByText(secret).first()).toBeVisible();
      }
      await page.getByRole("button", { name: "Task overview" }).click();
      await expect(page.getByRole("button", { name: new RegExp(secret) }).first()).toBeVisible();
      await target.click();
      await expect(page.getByText(one.marker).first()).toBeVisible();
    });
    const oldUrl = page.url();
    await test.step("2 主窗口退出并登录 V，原账号的会话和项目消失", async () => {
      await page.getByRole("button", { name: new RegExp("^" + u.name) }).click();
      await page.getByText("Sign out", { exact: true }).click();
      await expect(page).toHaveURL(origin + "/login?client=1", { timeout: 30_000 });
      await signIn(page, v, false);
      await expect(page.getByText(v.name, { exact: true }).first()).toBeVisible({ timeout: 60_000 });
      await other.click();
      await expect(page.getByText(two.marker).first()).toBeVisible();
      await noPrivateData();
    });
    await test.step("3 核对主机、任务、历史和搜索结果，并验证 V 的正向对照", async () => {
      await page.getByRole("button", { name: "Hosts", exact: true }).click();
      await expect(page.getByRole("button", { name: "Open VisitorPC settings" })).toBeVisible();
      await noPrivateData();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Task overview" }).click();
      await expect(page.getByText("control › main").first()).toBeVisible();
      await noPrivateData();
      await page.getByRole("button", { name: "History", exact: true }).click();
      await expect(page.getByRole("button", { name: /只读 marker.txt.*control.*VisitorPC/ })).toBeVisible();
      await noPrivateData();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Search", exact: true }).click();
      await page.getByRole("textbox", { name: /Search commands/ }).fill(secret);
      await expect(page.getByText("No matches", { exact: true })).toBeVisible();
      await noPrivateData();
      await page.keyboard.press("Escape");
    });
    await test.step("4 后退、刷新和原链接均不能重新打开 U 的项目", async () => {
      await page.goBack();
      await expect(other).toBeVisible();
      await noPrivateData();
      await page.goto(oldUrl);
      await expect(other).toBeVisible();
      await noPrivateData();
      await page.reload();
      await expect(other).toBeVisible();
      await noPrivateData();
    });
    await test.step("5 U 的独立客户端仍能读取主机实时文件，V 看不到", async () => {
      await observer.reload();
      await expect(observer.getByText(one.marker).first()).toBeVisible();
      await openTerminalTab(observer);
      expect(await runInTerminal(observer, "cat marker.txt")).toEqual({ output: one.marker, code: 0 });
      await noPrivateData();
    });
  } finally {
    await Promise.all([observer.context().close(), setup.context().close()]);
  }
});
