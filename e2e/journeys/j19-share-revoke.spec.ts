import { renameSync } from "node:fs";
import path from "node:path";
import { composer, fileEditor, openTerminalTab, runInTerminal, terminalScreen, workspaceRow } from "../support/actions";
import { account, authorize, expect, fullService, localChat, onHost, signIn, test } from "../support/hosted";

test.skip(!fullService, "需要 AIT_JOURNEY_CENTER 指向支持分享、带测试登录的隔离服务");
test("J19 单个工作区只读分享，撤回后访客不再收到输出", async ({ browser, page: owner, host, origin }) => {
  const u = account("Owner");
  const v = account("Viewer");
  const { demo, marker } = host.user.demo();
  const control = host.user.demo();
  const privateRoot = path.join(control.parent, "private-control");
  renameSync(control.demo, privateRoot);
  const before = "BEFORE-" + Date.now().toString(36);
  const after = "AFTER-" + before.slice(7);
  const guest = await browser.newPage({ locale: "en-US" });
  const shared = workspaceRow(guest, "main");
  const privateProject = guest.getByRole("group", { name: "private-control" });
  const dialog = owner.getByRole("dialog");
  const toggle = dialog.getByRole("switch", { name: "Share with people", exact: true });
  const manage = async () => {
    await onHost(owner, "Studio").click({ button: "right" });
    await owner.getByText("Share…", { exact: true }).click();
    await expect(dialog).toContainText("Only this workspace");
    await expect(toggle).toBeVisible();
  };
  const revoke = async () => {
    if (!await toggle.isVisible()) await manage();
    if (await toggle.isChecked()) await toggle.click();
    await expect(toggle).not.toBeChecked();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
  };
  let active = false;
  let entry = "";
  try {
    await guest.goto(origin);
    await signIn(guest, v);
    await owner.goto(origin);
    await signIn(owner, u);
    await localChat(host, privateRoot, "只读 marker.txt", control.marker);
    await localChat(host, demo, "只读 marker.txt", marker);
    await authorize(owner, host, "Studio");
    await onHost(owner, "Studio").click({ timeout: 60_000 });
    await expect(onHost(owner, "Studio", "private-control")).toBeVisible();
    await expect(owner.getByText(marker).first()).toBeVisible();
    await openTerminalTab(owner);
    expect(await runInTerminal(owner, "echo " + before)).toEqual({ output: before, code: 0 });

    await test.step("1 所有者仅邀请目标访客查看 main，访客独立接受", async () => {
      await manage();
      await expect(toggle).not.toBeChecked();
      await expect(dialog.getByRole("button", { name: "Viewer (Viewer)" }).first()).toBeVisible();
      await toggle.click();
      active = true;
      await expect(toggle).toBeChecked();
      await dialog.getByLabel("Email or username").fill(v.email);
      await dialog.getByRole("button", { name: "Generate invitation link" }).click();
      await expect(dialog.getByRole("button", { name: "Copy link" })).toBeVisible();
      const invite = new URL(await dialog.getByText(/\/dash\/share-invite#/).innerText());
      if (invite.origin !== origin || invite.pathname !== "/dash/share-invite" || !invite.hash) {
        throw new Error("邀请目标不在隔离站点内");
      }
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await guest.goto(invite.href);
      await expect(guest.getByText(/wants to share|想把/)).toContainText("main");
      await guest.getByRole("button", { name: /Accept invitation|接受分享/ }).click();
      await guest.waitForURL(origin + "/dash/groups");
      await guest.goto(origin);
      await guest.getByRole("button", { name: /^Shared(?:\s*1)?$/ }).click({ timeout: 60_000 });
      await expect(guest.getByText("Shared with me (1)")).toBeVisible();
      await expect(guest.getByText("main · Share with people")).toBeVisible();
      await expect(guest.getByRole("switch", { name: /Studio in Hosts/ })).toBeChecked();
      await expect(shared).toHaveAccessibleName(/Studio/);
      await expect(privateProject).toHaveCount(0);
      await shared.click();
    });

    await test.step("2 访客看得到原会话和终端，不能代发消息或输入命令", async () => {
      await guest.getByRole("button", { name: "只读 marker.txt", exact: true }).click();
      await expect(guest.getByText(marker).first()).toBeVisible();
      await expect(guest.getByText("You have read-only access to this workspace")).toBeVisible();
      await expect(composer(guest)).toHaveCount(0);
      await guest.getByRole("button", { name: "Terminal 1", exact: true }).click();
      await expect(terminalScreen(guest)).toContainText(before);
      const blocked = "GUEST-" + before.slice(7);
      const barrier = "OWNER-" + before.slice(7);
      // A non-destructive input attempt followed by a real owner message distinguishes
      // a read-only stream from a stalled connection or an empty terminal.
      await guest.locator(".xterm:visible").last().click({ position: { x: 40, y: 20 } });
      await guest.keyboard.type("echo " + blocked);
      await guest.keyboard.press("Enter");
      expect(await runInTerminal(owner, "echo " + barrier)).toEqual({ output: barrier, code: 0 });
      await expect(terminalScreen(guest)).toContainText(barrier);
      await expect(terminalScreen(owner)).not.toContainText(blocked);
      await expect(terminalScreen(guest)).not.toContainText(blocked);
      await expect(guest.getByText(control.marker)).toHaveCount(0);
      await expect(privateProject).toHaveCount(0);
      entry = guest.url();
    });

    await test.step("3 访客留在原页，所有者撤回，原工作区消失", async () => {
      await revoke();
      active = false;
      await expect(shared).toHaveCount(0, { timeout: 60_000 });
    });
    await test.step("4 原终端仍可写入，撤回后访客没有新的输出", async () => {
      await owner.getByRole("button", { name: "Terminal 1", exact: true }).click();
      expect(await runInTerminal(owner, "echo " + after)).toEqual({ output: after, code: 0 });
      await fileEditor(owner, "marker.txt", marker);
      await expect(guest.getByText(after)).toHaveCount(0);
      await expect(shared).toHaveCount(0);
    });
    await test.step("5 重开访客旧链接仍无权限，原分享保持关闭", async () => {
      await guest.goto(entry);
      await expect(guest.getByText("Welcome to Ait").or(guest.getByText("Nothing shared with you yet")).first())
        .toBeVisible({ timeout: 60_000 });
      await expect(shared).toHaveCount(0);
      await expect(guest.getByText(after)).toHaveCount(0);
      await expect(guest.getByText(marker)).toHaveCount(0);
      await manage();
      await expect(toggle).not.toBeChecked();
    });
  } finally {
    try { if (active) await revoke(); } finally { await guest.context().close(); }
  }
});
