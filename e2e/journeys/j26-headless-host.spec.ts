import { readFileSync } from "node:fs";
import path from "node:path";
import { appendFromTerminal, openTerminalTab, statusEditor } from "../support/actions";
import { expect, openDemo, startChat, test } from "../support/direct";

test("J26 直连无桌面主机，停服后重启并继续写入", async ({ host }) => {
  const { demo, marker } = host.user.demo();
  const page = await host.connect();
  const mark = Date.now().toString(36);
  const before = "pending\nBEFORE-" + mark + "\n";
  const read = () => readFileSync(path.join(demo, "status.txt"), "utf8");
  await test.step("1 主机上线，在目标工作区留下维护前的标记", async () => {
    await startChat(page, demo, "只读 marker.txt");
    await expect(page.getByText(marker).first()).toBeVisible();
    await openTerminalTab(page);
    await appendFromTerminal(page, marker, "BEFORE-" + mark);
    await expect.poll(read).toBe(before);
  });
  await test.step("2 正常停止独立 aitd，客户端可辨认断线", async () => {
    await host.stop();
    await page.reload();
    await expect(page.getByText(/offline|disconnected|reconnect|connecting|not connected/i).first()).toBeVisible();
  });
  await test.step("3 重启同一服务，无需重配连接或添加项目", async () => {
    await host.start();
    await openDemo(page);
    await openTerminalTab(page);
    await appendFromTerminal(page, marker, "AFTER-" + mark);
    await expect.poll(read).toBe(before + "AFTER-" + mark + "\n");
    await page.reload();
    await expect(await statusEditor(page)).toContainText("AFTER-" + mark);
    await expect(page.getByRole("group", { name: "demo", exact: true })).toHaveCount(1);
    expect(host.user.gitStatus(demo)).toBe("M status.txt");
  });
});
