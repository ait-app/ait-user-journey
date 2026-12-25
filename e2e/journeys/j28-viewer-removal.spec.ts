import { expect } from "@playwright/test";
import { openTerminalTab, runInTerminal, terminalScreen } from "../support/actions";
import { checkRevocation, membership, reopenRevoked, test } from "../support/group";
import { fullService } from "../support/hosted";

// Independently exercise revocation even if a collaborator cannot start a job.
test.use({ groupRole: "Viewer" });
test.skip(!fullService, "需要 AIT_JOURNEY_CENTER 提供一次性测试群组");
test("J28 只读群组移除 A 后，仅留组的 B 能继续看到原终端输出", async ({ groupSetup }) => {
  const { owner, leaving, staying } = groupSetup;
  const members = membership(groupSetup);
  const suffix = Date.now().toString(36);
  const before = "BEFORE-" + suffix;
  const after = "STAY-" + suffix;
  const entry = leaving.url();
  const output = async (line: string) => {
    expect(await runInTerminal(owner, "echo " + line)).toEqual({ code: 0, output: line });
  };

  await test.step("1 两人均能在原页看到所有者的终端，均无操作权限", async () => {
    await members.check();
    await openTerminalTab(owner);
    for (const guest of [leaving, staying]) {
      await guest.getByRole("button", { name: "Terminal 1", exact: true }).click();
      await expect(guest.getByText("Read-only", { exact: true })).toBeVisible();
    }
    await output(before);
    for (const guest of [leaving, staying]) await expect(terminalScreen(guest)).toContainText(before);
  });
  const removed = await test.step("2 只移除 A，所有者立即在原终端写入新标记", async () => {
    const time = await members.revoke();
    await output(after);
    await members.checkRemaining();
    return time;
  });
  await test.step("3 B 无需重连，A 旧页持续 60 秒及重新进入均无新内容", async () => {
    await Promise.all([
      checkRevocation(leaving, removed, after),
      expect(terminalScreen(staying)).toContainText(after),
    ]);
    await expect(terminalScreen(staying)).toContainText(before);
    await expect(terminalScreen(staying)).toContainText(after);
    await reopenRevoked(leaving, entry, after);
  });
});
