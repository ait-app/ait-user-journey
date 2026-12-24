import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, observe, test } from "../support/ait";
import { addProjectBySearch, chooseModel, composer, createWorkspaceWithMessage, DEFAULT_AGENT } from "../support/actions";

// journeys/J07-stop-one-agent.md: two agents run in one workspace; stopping A leaves B running.
test("J07 并行时只停止一个 Agent", async ({ user }, testInfo) => {
  const { demo, marker } = user.demo();
  const mark = Date.now().toString(36);
  const task = (x: string) => `任务 ${x}-${mark}。只在工作区前台执行 sh wait.sh ${x}，等它结束后报告实际输出。不要创建 release 文件，也不要重试。`;
  const file = (name: string) => existsSync(path.join(demo, name));
  const window = await user.launch();
  await addProjectBySearch(window, demo);
  await chooseModel(window, DEFAULT_AGENT.provider, DEFAULT_AGENT.model);

  await test.step("1 先后发出 A、B 两条请求，两段会话同时运行", async () => {
    await createWorkspaceWithMessage(window, task("A"));
    await expect.poll(() => file("started-A"), { timeout: 60_000 }).toBe(true);
    await window.getByRole("button", { name: "New tab" }).click();
    await window.getByText("Agent", { exact: true }).click();
    await composer(window).fill(task("B"));
    await composer(window).press("Enter");
    await expect.poll(() => file("started-B"), { timeout: 60_000 }).toBe(true);
    await expect(window.getByRole("button", { name: "2 tasks running" })).toBeVisible();
  });

  const overviewTask = (x: string) => window.getByRole("button", { name: new RegExp(`^任务 ${x}-${mark}`) });

  await test.step("2 在任务总览只停止 A，B 仍在运行", async () => {
    await window.getByRole("button", { name: "Task overview" }).click();
    await expect(overviewTask("A")).toHaveCount(1);
    await expect(overviewTask("B")).toHaveCount(1);
    await testInfo.attach("before-stop", { body: await window.screenshot(), contentType: "image/png" });
    await overviewTask("A").locator("xpath=..").getByRole("button", { name: "Stop", exact: true }).click();
    await expect(window.getByRole("button", { name: "1 task running" })).toBeVisible({ timeout: 60_000 });
    await expect(overviewTask("B")).toHaveAccessibleName(/running/i);
    await expect(overviewTask("A")).not.toHaveAccessibleName(/running/i);
    // A was stopped, not finished. Filing it under Done is a judgement call, so it is noted, not failed.
    if (/, Done$/.test((await overviewTask("A").getAttribute("aria-label")) ?? "")) {
      observe(testInfo, "被停止的 A 在任务总览中归入 Done，看不出它是被停止而非完成的");
    }
    await testInfo.attach("after-stop", { body: await window.screenshot(), contentType: "image/png" });
  });

  await test.step("3 放行 B，B 输出 DONE-B，A 没有重新开始", async () => {
    writeFileSync(path.join(demo, "release-B"), "");
    await expect(overviewTask("B")).toHaveAccessibleName(/, (To review|Done)$/, { timeout: 60_000 });
    await overviewTask("B").click();
    await expect(window.getByText("DONE-B").first()).toBeVisible();
    expect(file("release-A")).toBe(false);
  });

  await test.step("4 在原 A 会话追问，A 能接收新一轮并给出正确值", async () => {
    await window.keyboard.press("Escape");
    await overviewTask("A").click();
    await window.getByRole("button", { name: "Open conversation" }).click();
    await expect(window.getByText(task("A"), { exact: true }).first()).toBeVisible();
    await composer(window).fill("请只读 marker.txt 并返回数字");
    await composer(window).press("Enter");
    await expect(window.getByText(marker).first()).toBeVisible({ timeout: 180_000 });
  });
});
