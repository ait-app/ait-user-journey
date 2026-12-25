import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { STAND_IN } from "../support/ait";
import { sendMessage } from "../support/actions";
import { expect, test } from "../support/direct";

test("J25 从两段原生 CLI 历史中找回正确的会话和目录", async ({ host }) => {
  const [a, b] = [host.user.demo(), host.user.demo()].map((fixture) => ({
    ...fixture, code: randomUUID().slice(0, 8).toUpperCase(),
  }));
  expect(a.marker).not.toEqual(b.marker);
  const prompt = (code: string) => "交付代号是 " + code + "，只回复已记录，不读写文件。";
  await test.step("1 分别从两个目录发起原生会话，退出 CLI", async () => {
    for (const sample of [a, b]) {
      const requests = [
        { id: 1, method: "thread/start", params: { cwd: sample.demo } },
        { id: 2, method: "turn/start", params: { input: [{ type: "text", text: prompt(sample.code) }] } },
      ];
      execFileSync(path.join(STAND_IN, "codex"), ["app-server"], {
        cwd: sample.demo, env: host.agentEnv, input: requests.map((r) => JSON.stringify(r)).join("\n") + "\n",
      });
    }
  });
  const page = await host.connect();
  // The empty project list also offers Import session. Use the permanent sidebar action.
  const importSession = page.getByRole("button", { name: "Import session", exact: true }).last();
  const row = (code: string) => page.getByRole("button").filter({ hasText: code });
  await test.step("2 看见两份摘要，只导入甲", async () => {
    await importSession.click();
    await expect(row(b.code)).toBeVisible();
    await row(a.code).click();
    await expect(page.getByText("已记录", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(prompt(a.code), { exact: true }).first()).toBeVisible();
    await expect(page.getByText(b.code)).toHaveCount(0);
  });
  await test.step("3 不重述代号，核对历史和目录两份独立答案", async () => {
    await sendMessage(page, "请返回之前约定的交付代号，并只读 marker.txt 附上数字。");
    await expect(page.getByText(a.code + " " + a.marker, { exact: true })).toBeVisible();
  });
  await test.step("4 重开后两轮仍在，乙仍可导入", async () => {
    await page.reload();
    await expect(page.getByText(a.code + " " + a.marker, { exact: true })).toHaveCount(1);
    await expect(page.getByText("已记录", { exact: true }).first()).toBeVisible();
    await importSession.click();
    await expect(row(b.code)).toBeVisible();
    await expect(page.getByRole("dialog").getByText(a.code)).toHaveCount(0);
    for (const sample of [a, b]) expect(host.user.gitStatus(sample.demo)).toBe("");
  });
});
