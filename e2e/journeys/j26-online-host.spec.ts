import { readFileSync } from "node:fs";
import path from "node:path";
import { addProjectBySearch, launchTerminalWorkspace, openTerminalTab, runInTerminal, statusEditor } from "../support/actions";
import { account, authorize, consoleReason, expect, noConsole, onHost, signIn, test } from "../support/hosted";

test.skip(noConsole, consoleReason);
test("J26 在线授权独立主机，停服再启动后继续原工作区", async ({ page, origin, host }) => {
  const { demo, marker } = host.user.demo();
  const alias = "build-" + Date.now().toString(36);
  const read = () => readFileSync(path.join(demo, "status.txt"), "utf8");
  const workspace = onHost(page, alias);
  const before = "BEFORE-" + alias;
  const after = "AFTER-" + alias;
  const verify = async () => {
    expect(await runInTerminal(page, "pwd")).toEqual({ output: demo, code: 0 });
    expect(await runInTerminal(page, "cat marker.txt")).toEqual({ output: marker, code: 0 });
  };
  await test.step("1 登录网页，在终端启动设备授权，确认同名主机上线", async () => {
    await page.goto(origin);
    await signIn(page, account("Build"));
    await authorize(page, host, alias);
    await expect(page.getByText(alias, { exact: true }).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByLabel("Host status: " + alias, { exact: true })).toBeVisible();
  });
  await test.step("2 无模型，终端核对目录与数字，追加维护前标记", async () => {
    await addProjectBySearch(page, demo);
    await launchTerminalWorkspace(page);
    await expect(workspace).toHaveCount(1);
    await verify();
    await page.getByRole("button", { name: "Hosts", exact: true }).click();
    await expect(page.getByRole("button", { name: "Open " + alias + " settings" })).toBeVisible();
    await expect(page.getByText("Online relay").first()).toBeVisible();
    await page.keyboard.press("Escape");
    expect((await runInTerminal(page, `echo ${before} >> status.txt`)).code).toBe(0);
    expect(read()).toBe("pending\n" + before + "\n");
    await page.getByRole("button", { name: "Terminal 1", exact: true }).hover();
    page.once("dialog", async (dialog) => {
      if (dialog.type() === "confirm" && /terminal|process/i.test(dialog.message())) await dialog.accept();
      else await dialog.dismiss();
    });
    await page.getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(page.getByRole("textbox", { name: "Terminal input" })).toHaveCount(0);
  });
  await test.step("3 保留账号，正常停服，原页面显示连接中断", async () => {
    await host.stop();
    await expect(page.getByRole("button", { name: "Reconnect", exact: true })).toBeVisible({ timeout: 45_000 });
  });
  await test.step("4 用原数据目录重启，无需重新授权，只有一个原工作区", async () => {
    await host.start();
    await expect(page.getByRole("button", { name: "Reconnect", exact: true })).toBeHidden({ timeout: 60_000 });
    await workspace.click({ timeout: 60_000 });
    await expect(workspace).toHaveCount(1);
    await openTerminalTab(page);
    await verify();
    expect(await runInTerminal(page, "cat status.txt")).toEqual({ output: "pending\n" + before, code: 0 });
  });
  await test.step("5 新终端追加维护后标记，重开文件只看到两次写入", async () => {
    expect((await runInTerminal(page, `echo ${after} >> status.txt`)).code).toBe(0);
    const editor = await statusEditor(page);
    await expect(editor).toContainText(before);
    await expect(editor).toContainText(after);
    expect(read()).toBe(`pending\n${before}\n${after}\n`);
    expect(host.user.gitStatus(demo)).toBe("M status.txt");
  });
});
