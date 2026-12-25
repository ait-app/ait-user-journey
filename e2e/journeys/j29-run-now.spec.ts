import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, startChat, test } from "../support/direct";

test.use({ scenario: "unattended" });

test("J29 手动执行计入唯一一次，原定时间不再运行", async ({ host }) => {
  const { demo, marker } = host.user.demo();
  const page = await host.connect();
  const mark = "J29-" + Date.now().toString(36);
  const read = () => readFileSync(path.join(demo, "status.txt"), "utf8");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const interval = 25;
  let created = 0;
  let deadline = 0;
  await test.step("1 创建仅运行一次的固定间隔计划", async () => {
    await startChat(page, demo, "只读 marker.txt");
    await expect(page.getByText(marker).first()).toBeVisible();
    await button("New tab").click();
    await page.getByText(/^Schedules?$/).last().click();
    await button("New schedule").click();
    await page.getByText("Start from scratch", { exact: true }).click();
    await page.getByLabel("Schedule name").fill(mark);
    await page.getByLabel("Prompt", { exact: true }).fill("请在 status.txt 末尾追加一行 " + mark);
    await page.getByText("Fixed interval", { exact: true }).click();
    await page.getByText(/^(Minutes|Hours|Days)$/).first().click();
    await page.getByText("Seconds", { exact: true }).click();
    await page.getByLabel("Interval amount").fill(String(interval));
    await expect(page.getByLabel("Max runs")).toHaveValue("1");
    await button("Execution agent (Temporary agent)").click();
    await page.getByText("New agent", { exact: true }).click();
    await expect(button("Execution agent (New agent)")).toBeVisible();
    deadline = Date.now() + interval * 1000;
    await button("Create schedule").click();
    await button("Run history").click();
    await expect(page.getByText("Runs: 0 / 1")).toBeVisible();
    await expect(page.getByText("Next trigger:")).toBeVisible();
    created = Date.now();
    expect(read()).toBe("pending\n");
  });
  const verify = async () => {
    await expect(page.getByText("Runs: 1 / 1")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Succeeded / })).toHaveCount(1);
    await expect(button("Run now")).toHaveCount(0);
    await expect(page.getByText("Next trigger:")).toHaveCount(0);
    expect(read()).toBe("pending\n" + mark + "\n");
    expect(host.user.gitStatus(demo)).toBe("M status.txt");
  };
  await test.step("2 提前手动运行，核实历史与文件", async () => {
    await button("Run now").click();
    await verify();
    expect(Date.now(), "手动运行必须在最早可能的自动触发前成功").toBeLessThan(deadline);
  });
  await test.step("3 跨过原触发时间，重开后仍然只有一次", async () => {
    await expect.poll(() => {
      if (read() !== "pending\n" + mark + "\n") throw new Error("重复执行或改动文件");
      return Date.now() - created;
    }, { timeout: 65_000 }).toBeGreaterThan(2 * interval * 1000);
    await page.reload();
    await verify();
  });
});
