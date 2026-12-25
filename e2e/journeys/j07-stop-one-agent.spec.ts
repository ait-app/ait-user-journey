import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test } from "../support/ait";
import { addProjectBySearch, chooseModel, composer, createWorkspaceWithMessage, DEFAULT_AGENT, openTerminalTab, runInTerminal, workspaceRow } from "../support/actions";

// journeys/J07-stop-one-agent.md: two agents run in one workspace; stopping A leaves B running.
test("J07 并行时只停止一个 Agent", async ({ user }, testInfo) => {
  const { demo, marker } = user.demo();
  const mark = Date.now().toString(36);
  const task = (x: string) => `任务 ${x}-${mark}。只在工作区前台执行 sh wait.sh ${x}，等它结束后报告实际输出。不要创建 release 文件，也不要重试。`;
  const file = (name: string) => existsSync(path.join(demo, name));
  expect(["started-A", "started-B", "release-A", "release-B"].some(file)).toBe(false);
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
    await openTerminalTab(window);
    expect(await runInTerminal(window, "ls -1 started-*")).toEqual({ code: 0, output: "started-A\nstarted-B" });
  });

  const overviewTask = (x: string) => window.getByRole("button", { name: new RegExp(`^任务 ${x}-${mark}`) });

  await test.step("2 在任务总览只停止 A，B 仍在运行", async () => {
    await window.getByRole("button", { name: "Task overview" }).click();
    await expect(overviewTask("A")).toHaveCount(1);
    await expect(overviewTask("B")).toHaveCount(1);
    // A fresh desktop user has one host. The project option includes its host.
    await window.getByRole("button", { name: /, Filters$/ }).click();
    await window.getByRole("button", { name: /^Project \(All projects/ }).click();
    await window.getByRole("dialog").getByRole("button", { name: /^demo/ }).last().click();
    await window.getByRole("button", { name: "Show 2 tasks", exact: true }).click();
    for (const id of ["A", "B"]) {
      await expect(overviewTask(id)).toHaveAccessibleName(/running/i);
      await expect(overviewTask(id)).toContainText("demo › main");
    }
    await testInfo.attach("before-stop", { body: await window.screenshot(), contentType: "image/png" });
    await overviewTask("A").locator("xpath=..").getByRole("button", { name: "Stop", exact: true }).click();
    await expect(window.getByRole("button", { name: "1 task running" })).toBeVisible({ timeout: 60_000 });
    await expect(overviewTask("B")).toHaveAccessibleName(/running/i);
    await expect(overviewTask("A")).not.toHaveAccessibleName(/running/i);
    // A stopped Agent counts as done (the owner's decision).
    await expect(overviewTask("A")).toHaveAccessibleName(/, Done$/);
    await testInfo.attach("after-stop", { body: await window.screenshot(), contentType: "image/png" });
  });

  await test.step("3 放行 B，B 输出 DONE-B，A 没有重新开始", async () => {
    await workspaceRow(window, "main").click();
    await window.getByRole("button", { name: "Terminal 1", exact: true }).click();
    expect(await runInTerminal(window, "touch release-B")).toEqual({ code: 0, output: "" });
    await window.getByRole("button", { name: "Task overview" }).click();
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
    await expect(window.getByText("DONE-A")).toHaveCount(0);
    await composer(window).fill("请只读 marker.txt 并返回数字");
    await composer(window).press("Enter");
    await expect(window.getByText(marker).first()).toBeVisible({ timeout: 180_000 });
    await window.getByRole("button", { name: "Task overview" }).click();
    await overviewTask("B").click();
    await window.getByRole("button", { name: "Open conversation" }).click();
    await expect(window.getByText(task("B"), { exact: true }).first()).toBeVisible();
    await expect(window.getByText("DONE-B").first()).toBeVisible();
    await expect(window.getByText("请只读 marker.txt 并返回数字", { exact: true }).filter({ visible: true })).toHaveCount(0);
    await expect(window.getByText(marker).filter({ visible: true })).toHaveCount(0);
    expect(file("release-A")).toBe(false);
  });
});
