import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { sendMessage } from "../support/actions";
import { lab, test as online } from "../support/lab";
import { account, authorize, fullService, localChat, onHost, signIn, test as hosted } from "../support/hosted";
import { type Page } from "@playwright/test";
import { expect, test } from "../support/direct";

async function peerSettings(page: Page, alias?: string) {
  await page.getByRole("button", { name: "Hosts", exact: true }).click();
  const settings = alias ? { name: "Open " + alias + " settings", exact: true } : { name: /^Open .+ settings$/ };
  await page.getByRole("button", settings).click();
  await page.getByText("Agents", { exact: true }).first().click();
  const toggle = page.getByLabel("Let agents on your other hosts use this host");
  await expect(toggle).toBeVisible();
  return toggle;
}

test("J27 本机默认不接受跨主机调用，开关可保存和撤销", async ({ host }) => {
  const page = await host.connect();
  const toggle = await peerSettings(page);
  await expect(toggle).not.toBeChecked();
  for (const enabled of [true, false]) {
    await test.step(enabled ? "1 允许其他主机调用" : "2 撤销授权", async () => {
      await toggle.click();
      await expect(toggle).toBeChecked({ checked: enabled });
      const other = await host.connect();
      await expect(await peerSettings(other)).toBeChecked({ checked: enabled });
    });
  }
});

type Peer = { alias: string; demo: string; open: () => Promise<Page> };

async function delegate(source: Peer, target: Peer) {
  expect(source.alias).not.toBe(target.alias);
  const marker = (dir: string) => readFileSync(path.join(dir, "marker.txt"), "utf8").trim();
  const [local, remote] = [marker(source.demo), marker(target.demo)];
  expect(remote).toMatch(/^\d{8}$/);
  expect(local).not.toBe(remote);
  const [sender, receiver, settings] = await Promise.all([source.open(), target.open(), target.open()]);
  const toggle = await peerSettings(settings, target.alias);
  await expect(toggle).not.toBeChecked();
  const suffix = Date.now().toString(36);
  const off = "OFF-" + suffix;
  const on = "ON-" + suffix;
  const worker = (page: Page, task: string) => page.getByRole("button", { name: task, exact: true });
  const request = (task: string) => sendMessage(sender,
    `任务 ${task}。请先用 Ait 查看 ${target.alias} 是否接受调用。不可用时原样返回 reason 并停止。` +
    `若可用，只在该主机已有的 demo 工作区创建一个标题为 ${task} 的 Agent，只读 marker.txt，等它完成再转述数字。禁止本地读取和重试。`);
  await test.step("1 确认目标主机在线，拒绝原请求", async () => {
    await expect(onHost(receiver, target.alias)).toBeVisible();
    await request(off);
    await expect(sender.getByText(/List hosts|host_list/).first()).toBeVisible({ timeout: 60_000 });
    await expect(sender.getByText("not_accepting").first()).toBeVisible({ timeout: 60_000 });
    await expect(sender.getByText(local)).toHaveCount(0);
    await expect(worker(sender, off)).toHaveCount(0);
    await expect(worker(receiver, off)).toHaveCount(0);
  });
  try {
    await test.step("2 仅授权目标主机，原请求不自动执行", async () => {
      await toggle.click();
      await expect(toggle).toBeChecked();
      await expect(await peerSettings(await target.open(), target.alias)).toBeChecked();
      await expect(await peerSettings(await source.open(), source.alias)).not.toBeChecked();
      const started = Date.now();
      await expect.poll(async () => {
        if (await worker(receiver, off).count()) throw new Error("授权后旧请求自动执行");
        return Date.now() - started;
      }, { timeout: 65_000 }).toBeGreaterThanOrEqual(60_000);
    });
    await test.step("3 新请求只交办一次，两端答案与目标文件一致", async () => {
      await request(on);
      await worker(receiver, on).click({ timeout: 120_000 });
      await expect(receiver.getByText(remote).first()).toBeVisible({ timeout: 180_000 });
      await expect(sender.getByText(remote).first()).toBeVisible({ timeout: 60_000 });
      await expect(worker(receiver, on)).toHaveCount(1);
      await expect(worker(receiver, off)).toHaveCount(0);
      await expect(worker(sender, on)).toHaveCount(0);
      await expect(worker(sender, off)).toHaveCount(0);
      await expect(sender.getByText(local)).toHaveCount(0);
      for (const cwd of [source.demo, target.demo]) {
        expect(execFileSync("git", ["status", "--short"], { cwd, encoding: "utf8" })).toBe("");
      }
    });
  } finally {
    if (await toggle.isChecked()) await toggle.click();
    await expect(await peerSettings(await target.open(), target.alias)).not.toBeChecked();
  }
}

const title = "J27 授权前拒绝，授权后仅在目标主机执行一次";

if (fullService && !lab.J27) {
  hosted.describe("双主机", () => {
    hosted.use({ scenario: "peer" });
    hosted(title, async ({ page, browser, host, otherHost, origin }) => {
      hosted.setTimeout(8 * 60_000);
      const client = account("Peer");
      const contexts: Page[] = [];
      await page.goto(origin);
      await signIn(page, client);

      async function setup(machine: typeof host, alias: string): Promise<Peer> {
        const { demo } = machine.user.demo();
        const ready = "READY-" + alias;
        await localChat(machine, demo, "请回复收到 " + ready, "收到 " + ready);
        await authorize(page, machine, alias);
        await expect(onHost(page, alias)).toBeVisible({ timeout: 60_000 });
        const open = async () => {
          const user = await browser.newPage({
            locale: "en-US", viewport: { width: 1440, height: 930 },
          });
          contexts.push(user);
          await user.goto(origin);
          await signIn(user, client, false);
          await onHost(user, alias).click({ timeout: 60_000 });
          await expect(user.getByText("收到 " + ready).first()).toBeVisible();
          return user;
        };
        return { demo, alias, open };
      }

      try {
        const source = await setup(host, "H1");
        const target = await setup(otherHost, "H2");
        await delegate(source, target);
      } finally {
        await Promise.all(contexts.map((p) => p.context().close()));
      }
    });
  });
} else {
  online.describe("双主机", () => {
    online.skip(!lab.J27, "需要 AIT_JOURNEY_CENTER 或 AIT_JOURNEY_LAB 中 J27 的两台测试主机");
    online(title, async ({ visit }) => {
      online.setTimeout(8 * 60_000);
      const { source, target } = lab.J27!;
      await delegate({ ...source, open: () => visit(source) }, { ...target, open: () => visit(target) });
    });
  });
}
