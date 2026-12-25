import { readFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import { sendMessage } from "../support/actions";
import { approval, writeRequest } from "../support/approval";
import { lab, test } from "../support/lab";
import { nativeAction, nativeText, Phone } from "../support/phone";

for (const branch of ["A", "B"] as const) {
  const setup = lab.J15?.[branch];
  const enabled = branch === "A";
  test.describe("真机通知 " + branch, () => {
    test.skip(!setup, `需要 AIT_JOURNEY_LAB 的 J15.${branch} 真机、推送服务和独立工作区`);
    test(`J15-${branch} ${enabled ? "锁屏点击真实通知直达审批" : "关闭通知后从任务总览找到审批"}`, async ({ visit }) => {
      const { owner, demo, device } = setup!;
      const phone = new Phone(device);
      const page = await visit(owner);
      const status = () => readFileSync(path.join(demo, "status.txt"), "utf8");
      const mark = "J15-" + branch + "-" + Date.now().toString(36);
      const request = writeRequest(mark);
      let started = 0;
      let requested = false;
      expect(status()).toBe("pending\n");
      expect(await phone.isLocked()).toBe(false);

      try {
        await test.step("1 确认系统权限和手机对照工作区，锁屏前清点通知", async () => {
          await phone.verifyPermission(enabled);
          await phone.activate();
          await phone.checkInApp(enabled);
          await expect(page.getByLabel("Host status: " + device.host, { exact: true })).toBeVisible();
          await expect(page.getByText(device.target, { exact: true }).first()).toBeVisible();
          await expect(approval(page)).toHaveCount(0);
          await phone.lock();
        });
        await test.step("2 仅在工作电脑发送一次，审批出现后文件保持原样", async () => {
          await sendMessage(page, request);
          requested = true;
          await expect(approval(page)).toBeEnabled({ timeout: 60_000 });
          started = Date.now();
          await expect(page.getByText(mark).first()).toBeVisible();
          expect(status()).toBe("pending\n");
        });
        await test.step(enabled ? "3 90 秒内从系统通知进入目标会话" : "3 锁屏观察完整 90 秒，从任务总览进入", async () => {
          await phone.observeNotification(started, enabled);
          test.info().annotations.push({ type: "observation", description: `锁屏观察 ${Date.now() - started} ms` });
          await phone.unlock();
          if (!enabled) {
            await phone.activate();
            await phone.tap(nativeAction("Open menu"));
            await phone.tap(nativeAction("Task overview"));
            await phone.tap(nativeText(mark));
          }
          await phone.waitFor(nativeText(device.host));
          await phone.waitFor(nativeText(device.target));
          await phone.waitFor(nativeText(mark));
          await phone.waitFor(nativeText("Allow once"));
          await expect(approval(page)).toBeEnabled();
          expect(status()).toBe("pending\n");
        });
        await test.step("4 手机上拒绝，工作电脑同步结束，目标文件没有写入", async () => {
          await phone.tap(nativeAction("Deny"));
          await expect(approval(page)).toHaveCount(0);
          await expect(page.getByText(/写入被拒绝|denied|declined/i).first()).toBeVisible();
          await expect(page.getByText(request, { exact: true }).filter({ visible: true }).first()).toBeVisible();
          expect(status()).toBe("pending\n");
        });
      } finally {
        if (requested && await approval(page).isVisible() && await page.getByText(mark).first().isVisible()) {
          await page.getByRole("button", { name: "Deny", exact: true }).click();
        }
        await phone.unlock();
      }
    });
  });
}
