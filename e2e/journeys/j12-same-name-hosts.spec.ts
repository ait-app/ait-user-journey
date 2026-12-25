import { account, authorize, consoleReason, expect, localChat, noConsole, onHost, signIn, test } from "../support/hosted";
import { fileEditor, openTerminalTab, runInTerminal, statusEditor } from "../support/actions";
import { checkDiff, checkFile, checkTerminalDiff } from "../support/approval";

test.skip(noConsole, consoleReason);
test("J12 两个同名项目按主机切换，只在 H2 写入", async ({ page, origin, host, otherHost }) => {
  const user = account("Two");
  const one = host.user.demo();
  const two = otherHost.user.demo();
  const line = "H2-" + Date.now().toString(36);
  expect(one.marker).not.toBe(two.marker);
  await page.goto(origin);
  await signIn(page, user);
  for (const [machine, sample, alias] of [[host, one, "H1"], [otherHost, two, "H2"]] as const) {
    await localChat(machine, sample.demo, "只读 marker.txt", sample.marker);
    await authorize(page, machine, alias);
    await expect(onHost(page, alias)).toBeVisible({ timeout: 60_000 });
  }
  const select = async (alias: string, marker: string) => {
    await onHost(page, alias).click();
    await expect(page.getByLabel("Host status: " + alias, { exact: true })).toBeVisible();
    await fileEditor(page, "marker.txt", marker);
    return statusEditor(page);
  };
  await test.step("1 H1 的文件数字和初始内容匹配", async () => {
    await expect(await select("H1", one.marker)).toHaveText("pending");
    checkFile(host, one.demo);
  });
  await test.step("2 切换 H2，同名文件必须来自另一台主机", async () => {
    await expect(await select("H2", two.marker)).toHaveText("pending");
    checkFile(otherHost, two.demo);
  });
  await test.step("3 从 H2 终端核对数字后追加一次，只产生一处变更", async () => {
    await openTerminalTab(page);
    expect(await runInTerminal(page, "cat marker.txt")).toEqual({ output: two.marker, code: 0 });
    expect((await runInTerminal(page, `printf '%s\\n' '${line}' >> status.txt`)).code).toBe(0);
    checkFile(otherHost, two.demo, line);
    checkFile(host, one.demo);
    await checkTerminalDiff(page, line);
  });
  await test.step("4 返回 H1，状态文件及 Git 工作区均未被改动", async () => {
    await expect(await select("H1", one.marker)).toHaveText("pending");
    await checkDiff(page);
  });
  await test.step("5 刷新后 H2 保留唯一改动，两台主机仍可区分", async () => {
    await page.reload();
    await expect(onHost(page, "H1")).toBeVisible({ timeout: 60_000 });
    await expect(await select("H2", two.marker)).toContainText(line);
    checkFile(otherHost, two.demo, line);
    checkFile(host, one.demo);
  });
});
