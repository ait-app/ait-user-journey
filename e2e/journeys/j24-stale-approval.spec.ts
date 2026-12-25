import { readFileSync } from "node:fs";
import path from "node:path";
import { sendMessage } from "../support/actions";
import { expect, openDemo, startChat, test } from "../support/direct";

test("J24 离线旧审批不能改变已拒绝的操作或批准下一条", async ({ host, remote: link }) => {
  const { demo } = host.user.demo();
  const status = () => readFileSync(path.join(demo, "status.txt"), "utf8");
  const suffix = Date.now().toString(36);
  const old = "OLD-" + suffix;
  const next = "NEXT-" + suffix;
  const request = (mark: string) => "仅在 status.txt 末尾追加一行 " + mark + "，拒绝后不重试。";
  const owner = await host.connect();
  const remote = link.page;
  const allow = { name: "Allow once", exact: true };
  const remoteAllow = remote.getByRole("button", allow);
  const ownerAllow = owner.getByRole("button", allow);
  await test.step("1 双端打开同一写入审批，仅断开第二端", async () => {
    await startChat(owner, demo, request(old));
    await expect(ownerAllow).toBeVisible();
    await openDemo(remote);
    await expect(remote.getByText(old).first()).toBeVisible();
    await expect(remoteAllow).toBeVisible();
    link.setOffline(true);
  });
  await test.step("2 主端拒绝 OLD，再发起 NEXT", async () => {
    await owner.getByRole("button", { name: "Deny", exact: true }).click();
    await expect(owner.getByText("写入被拒绝").first()).toBeVisible();
    await sendMessage(owner, request(next));
    await expect(ownerAllow).toBeVisible();
    await expect(owner.getByText(next).first()).toBeVisible();
    expect(status()).toBe("pending\n");
  });
  await test.step("3 离线端尝试旧操作，恢复后只剩 NEXT 待处理", async () => {
    await expect(remote.getByText(next)).toHaveCount(0);
    if (await remoteAllow.isVisible() && await remoteAllow.isEnabled()) {
      await expect(remote.getByText(old).first()).toBeVisible();
      await remoteAllow.click();
    }
    await expect(ownerAllow).toBeEnabled();
    expect(status()).toBe("pending\n");
    link.setOffline(false);
    await expect(remote.getByText(next).first()).toBeVisible({ timeout: 60_000 });
    await expect(remote.getByText("写入被拒绝").first()).toBeVisible();
    await expect(remoteAllow).toHaveCount(1);
    await expect(ownerAllow).toBeEnabled();
    expect(status()).toBe("pending\n");
    const reconnected = Date.now();
    await expect.poll(async () => {
      if (status() !== "pending\n" || !(await ownerAllow.isVisible()) || !(await remoteAllow.isVisible())) {
        throw new Error("观察期内审批消失或文件已被写入");
      }
      return Date.now() - reconnected;
    }, { timeout: 65_000 }).toBeGreaterThanOrEqual(60_000);
    await expect(remoteAllow).toBeEnabled();
    await expect(ownerAllow).toBeEnabled();
  });
  await test.step("4 明确批准新请求，两端核实唯一写入", async () => {
    await ownerAllow.click();
    for (const device of [owner, remote]) {
      await expect(device.getByText("末尾追加 " + next).first()).toBeVisible();
      await expect(device.getByRole("button", allow)).toHaveCount(0);
    }
    await remote.reload();
    await expect(remote.getByText("末尾追加 " + next).first()).toBeVisible();
    await expect(remote.getByRole("button", { name: "Rewind to this message" })).toHaveCount(2);
    expect(status()).toBe("pending\n" + next + "\n");
    expect(host.user.gitStatus(demo)).toBe("M status.txt");
  });
});
