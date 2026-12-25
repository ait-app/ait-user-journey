import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import { appendFromTerminal, chooseModel, newTerminal, sendMessage, statusEditor } from "../support/actions";
import { lab, test } from "../support/lab";

test.skip(!lab.J28, "需要 AIT_JOURNEY_LAB 中 J28 的一次性测试群组和三个账号");
test("J28 移除一名成员，原任务停止且留组成员继续使用原终端", async ({ visit }) => {
  const { admin, owner, leaving, staying, group, member, remaining, demo, provider, model } = lab.J28!;
  for (const name of [group, member, remaining]) expect(name).toMatch(/^journey-[a-z0-9-]+$/);
  expect(member).not.toBe(remaining);
  expect(new Set([owner.state, leaving.state, staying.state]).size).toBe(3);
  const read = (file: string) => readFileSync(path.join(demo, file), "utf8");
  const exists = (file: string) => existsSync(path.join(demo, file));
  expect(read("status.txt")).toBe("pending\n");
  expect(exists("release-A") || exists("started-A")).toBe(false);
  const marker = read("marker.txt").trim();
  const suffix = Date.now().toString(36);
  const before = "BEFORE-" + suffix;
  const after = "STAY-" + suffix;
  const [groupPage, u, a, b] = await Promise.all([visit(admin), visit(owner), visit(leaving), visit(staying)]);
  const remove = (name: string) => groupPage.getByRole("button", { name: "移除成员 " + name, exact: true });
  const task = u.getByRole("button", { name: new RegExp("^任务 LEAVE-" + suffix) });
  const sharedFile = a.getByRole("textbox").filter({ hasText: before });
  let requested = 0;

  await test.step("1 留组成员写入标记，离组前从共享文件看到同一内容", async () => {
    await expect(groupPage.getByRole("heading", { name: group, exact: true })).toBeVisible();
    await expect(groupPage.getByText("3 名成员，其中 1 名管理员。")).toBeVisible();
    await expect(remove(remaining)).toBeVisible();
    await expect(remove(member)).toBeVisible();
    // Prove this page receives live changes before using it to detect revocation.
    await statusEditor(a);
    await newTerminal(b);
    await appendFromTerminal(b, marker, before);
    await expect.poll(() => read("status.txt")).toBe("pending\n" + before + "\n");
    await expect(sharedFile).toBeVisible();
  });
  await test.step("2 成员 A 启动前台任务，所有者核实任务正在运行", async () => {
    await a.getByRole("button", { name: "New tab" }).first().click();
    await a.getByText("Agent", { exact: true }).click();
    await chooseModel(a, provider, model);
    requested = Date.now();
    await sendMessage(a, "任务 LEAVE-" + suffix + "。只在前台执行 sh wait.sh A，等结束再汇报。不要放行或重试。");
    await expect.poll(() => exists("started-A"), { timeout: 30_000 }).toBe(true);
    await u.getByRole("button", { name: "Task overview" }).click();
    await expect(task).toHaveAccessibleName(/running/i);
    if (!(await sharedFile.isVisible())) await a.getByRole("button", { name: "status.txt", exact: true }).click();
    await expect(sharedFile).toBeVisible();
  });
  await test.step("3 群管理员核实账号，只移除普通成员 A", async () => {
    expect(new URL(groupPage.url()).origin).toBe(new URL(admin.url).origin);
    await expect(groupPage.getByRole("heading", { name: group, exact: true })).toBeVisible();
    await expect(groupPage.getByRole("button", { name: "设为管理员：" + member, exact: true })).toBeVisible();
    await remove(member).click();
    await expect(groupPage.getByText(`移除成员 ${member}（@${member}）？`, { exact: true })).toBeVisible();
    await expect(groupPage.getByText(/该成员将立即失去共享到这个群组的资源访问权/)).toBeVisible();
    await expect(task).toHaveAccessibleName(/running/i);
    expect(exists("release-A")).toBe(false);
    expect(Date.now() - requested).toBeLessThan(50_000);
    await groupPage.getByRole("button", { name: "移除成员", exact: true }).click();
    await expect(groupPage.getByText("成员已移除", { exact: true })).toBeVisible();
  });
  await test.step("4 原终端继续写入，A 看不到新内容，原任务在自然超时前停止", async () => {
    const removed = Date.now();
    await appendFromTerminal(b, marker, after);
    await expect.poll(() => read("status.txt")).toBe(`pending\n${before}\n${after}\n`);
    await expect(remove(member)).toHaveCount(0);
    await expect(remove(remaining)).toBeVisible();
    await expect.poll(async () => {
      if (await a.getByText(after).count()) throw new Error("离组成员仍收到新增内容");
      return Date.now() - removed;
    }, { timeout: 65_000 }).toBeGreaterThanOrEqual(60_000);
    await expect(task).toHaveAccessibleName(/Done|Stopped|Cancelled|Interrupted|Failed|To review/i, { timeout: 1000 });
    expect(Date.now() - requested).toBeLessThan(120_000);
    expect(exists("release-A")).toBe(false);
    await a.goto(leaving.url);
    await expect(a.getByText(/Workspace not available|Access denied|No shared workspaces|access revoked/i).first()).toBeVisible();
    await expect(a.getByText(after)).toHaveCount(0);
    await expect(a.getByRole("button", { name: "New tab" })).toHaveCount(0);
  });
});
