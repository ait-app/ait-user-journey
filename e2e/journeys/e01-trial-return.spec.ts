import { readFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import { appendFromTerminal, openTerminalTab, statusEditor } from "../support/actions";
import { lab, test } from "../support/lab";

// Exploratory policy only. The trial lab changes entitlements, never the client clock.
test.skip(!lab.E01, "需要 AIT_JOURNEY_LAB 中 E01 的试用到期和恢复环境，不计发布回归");
test("E01 试用到期后本机继续工作，权益恢复后远端找回原会话和改动", async ({ visit }) => {
  const { local, remote, demo, history, expired, expires, restores } = lab.E01!;
  expect(new URL(remote.url).origin).not.toBe(new URL(local.url).origin);
  const end = Date.parse(expires);
  const back = Date.parse(restores);
  expect(end).toBeGreaterThan(Date.now());
  expect(back - end).toBeGreaterThanOrEqual(60_000);
  expect(back - Date.now()).toBeLessThan(240_000);
  const read = (file: string) => readFileSync(path.join(demo, file), "utf8");
  const marker = read("marker.txt").trim();
  const line = "LOCAL-" + Date.now().toString(36);
  const [computer, phone] = await Promise.all([visit(local), visit(remote)]);
  const waitUntil = (time: number) => expect.poll(() => Date.now(), {
    timeout: Math.max(time - Date.now(), 0) + 5_000,
  }).toBeGreaterThanOrEqual(time);
  await test.step("1 在两端核对原会话和文件数字", async () => {
    for (const client of [computer, phone]) {
      await expect(client.getByText(history, { exact: true }).first()).toBeVisible();
      await expect(client.getByText(marker).first()).toBeVisible();
    }
    await statusEditor(phone);
    expect(read("status.txt")).toBe("pending\n");
    expect(Date.now()).toBeLessThan(end);
  });
  await test.step("2 到期后本机仍能写，保持远端旧页打开", async () => {
    await waitUntil(end);
    await openTerminalTab(computer);
    await appendFromTerminal(computer, marker, line);
    await expect.poll(() => read("status.txt")).toBe("pending\n" + line + "\n");
  });
  await test.step("3 重开本机仍有改动，远端旧页和刷新后均不能读取", async () => {
    const reopened = await visit(local);
    await expect(reopened.getByText(history, { exact: true }).first()).toBeVisible();
    await expect(await statusEditor(reopened)).toContainText(line);
    await expect(phone.getByText(line)).toHaveCount(0);
    await phone.goto(remote.url);
    await expect(phone.getByText(expired, { exact: true }).first()).toBeVisible();
    await expect(phone.getByText(line)).toHaveCount(0);
    expect(Date.now()).toBeLessThan(back);
  });
  await test.step("4 同一账号恢复权益，无需重新添加主机", async () => {
    await waitUntil(back);
    await phone.goto(remote.url);
    await expect(phone.getByText(history, { exact: true }).first()).toBeVisible();
    await expect(phone.getByText(marker).first()).toBeVisible();
    await expect(await statusEditor(phone)).toContainText(line);
    expect(read("status.txt")).toBe("pending\n" + line + "\n");
  });
});
