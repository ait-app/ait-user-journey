import { expect, test } from "../support/ait";
import { addProjectBySearch, chooseModel, createWorkspaceWithMessage, DEFAULT_AGENT, sendMessage } from "../support/actions";

// journeys/J01-first-task.md: a new user finishes a task with a known answer, quits, and continues.
const FIRST = "请只读当前工作区根目录的 marker.txt，告诉我文件中的数字。不要修改任何文件。";
const SECOND = "刚才那串数字的最后四位是什么？";

test("J01 新用户完成第一次任务，重启后继续", async ({ user }) => {
  const { demo, marker } = user.demo();
  const window = await user.launch();

  await test.step("1 首次启动，无需登录即可添加项目", async () => {
    await expect(window.getByText("Add a project", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(window.getByText("Sign in", { exact: true })).toBeVisible();
    await expect(window.getByRole("group")).toHaveCount(0);
  });

  await test.step("2 搜索目录添加项目，进入新建工作区", async () => {
    await addProjectBySearch(window, demo);
    await expect(window.getByRole("button", { name: "Workspace project" })).toContainText("demo");
    await expect(window.getByRole("button", { name: "Workspace isolation" })).toContainText("Local");
  });

  await test.step("3 选择本地隔离和模型，发送第一条消息", async () => {
    await chooseModel(window, DEFAULT_AGENT.provider, DEFAULT_AGENT.model);
    await createWorkspaceWithMessage(window, FIRST);
    await expect(window.getByText(FIRST, { exact: true }).first()).toBeVisible();
  });

  await test.step("4 回复包含文件中的数字，项目没有改动", async () => {
    await expect(window.getByText(marker).first()).toBeVisible({ timeout: 180_000 });
    await expect(window.getByText(/Worked for/).first()).toBeVisible();
    expect(user.gitStatus(demo)).toBe("");
  });

  await test.step("5 退出并重启，从项目找回原工作区和会话", async () => {
    const reopened = await user.relaunch();
    await expect(reopened.getByRole("group", { name: "demo" })).toBeVisible({ timeout: 60_000 });
    await reopened.getByRole("group", { name: "demo" }).getByRole("button", { name: /^main\b/ }).click();
    await expect(reopened.getByText(marker).first()).toBeVisible();
    await expect(reopened.getByRole("button", { name: FIRST, exact: true })).toHaveCount(1);
  });

  await test.step("6 在原会话继续追问，回复给出末四位", async () => {
    await sendMessage(user.window, SECOND);
    // The last four digits on their own, not inside the full number from the first reply.
    await expect(user.window.getByText(new RegExp(`(?<!\\d)${marker.slice(-4)}(?!\\d)`)).first()).toBeVisible({
      timeout: 180_000,
    });
    await expect(user.window.getByText(marker).first()).toBeVisible();
    expect(user.gitStatus(demo)).toBe("");
  });
});
