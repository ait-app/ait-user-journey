import { openDemo } from "../support/direct";
import { fileEditor, openTerminalTab, runInTerminal } from "../support/actions";
import { account, authorize, consoleReason, expect, localChat, noConsole, signIn, test } from "../support/hosted";

test.skip(noConsole, consoleReason);
test("J04 首次登录空账号，授权主机后自动找到原工作区", async ({ page, origin, host }) => {
  const { demo, marker } = host.user.demo();
  const user = account("First");
  const alias = "Home-" + user.name;
  await localChat(host, demo, "只读 marker.txt", marker);

  await test.step("1 新客户端注册并登录，返回 Web", async () => {
    await page.goto(origin);
    await expect(page).toHaveURL(origin + "/login?client=1", { timeout: 60_000 });
    await signIn(page, user);
    await expect(page.getByText("Welcome to Ait")).toBeVisible({ timeout: 60_000 });
  });

  await test.step("2 显示当前账号与接入指引，没有本地项目或令牌输入", async () => {
    await expect(page.getByText("Connect your computer to get started")).toBeVisible();
    await expect(page.getByRole("group", { name: "demo" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Direct connection" })).toHaveCount(0);
    await expect(page.getByLabel("Server token")).toHaveCount(0);
    await page.getByRole("button", { name: "Online Service" }).click();
    await expect(page.getByText(user.name, { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await page.keyboard.press("Escape");
  });

  await test.step("3 在另一个标签页确认主机名并授权，原页面自动上线", async () => {
    await authorize(page, host, alias);
    await expect(page.getByRole("group", { name: "demo" })).toBeVisible({ timeout: 60_000 });
  });

  for (const reload of [false, true]) {
    await test.step(reload ? "5 刷新保留账号、唯一主机和原文件" : "4 从在线主机打开原工作区，核对路径和数字", async () => {
      if (reload) await page.reload();
      await expect(page.getByText(user.name, { exact: true }).first()).toBeVisible();
      await page.getByRole("button", { name: "Hosts", exact: true }).click();
      await expect(page.getByRole("button", { name: "Open " + alias + " settings", exact: true })).toHaveCount(1);
      await expect(page.getByText("Online relay").first()).toBeVisible();
      await page.keyboard.press("Escape");
      await openDemo(page);
      if (reload) {
        await fileEditor(page, "marker.txt", marker);
      } else {
        await openTerminalTab(page);
        expect(await runInTerminal(page, "pwd")).toEqual({ output: demo, code: 0 });
        expect(await runInTerminal(page, "cat marker.txt")).toEqual({ output: marker, code: 0 });
      }
    });
  }
});
