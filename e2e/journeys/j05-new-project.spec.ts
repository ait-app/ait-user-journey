import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "../support/ait";
import { launchTerminalWorkspace, openTerminalTab, runInTerminal } from "../support/actions";

// journeys/J05-new-project.md: create an empty directory as a project; a taken name is refused,
// and the workspace really uses the new directory.
test("J05 从零创建 Project", async ({ user }) => {
  const { parent } = user.demo();
  const name = `demo-${Date.now().toString(36)}`;
  const created = path.join(parent, name);
  const window = await user.launch();
  const dialog = window.getByRole("dialog");

  await test.step("1 添加项目 → 新建目录，选中临时父目录", async () => {
    await window.getByRole("button", { name: "Add project", exact: true }).first().click();
    await dialog.getByRole("button", { name: /^New directory/ }).click();
    await dialog.getByRole("textbox", { name: /Search parent directories/ }).fill(parent);
    const use = dialog.getByRole("button", { name: /Use this parent$/ });
    await expect(use).toContainText(path.basename(parent));
    await use.click();
  });

  const nameBox = dialog.getByRole("textbox", { name: "Directory name" });

  await test.step("2 输入已存在的 demo，提示重名，不打开已有目录", async () => {
    await nameBox.fill("demo");
    await nameBox.press("Enter");
    await expect(dialog).toContainText(/already exists/i);
    await expect(window.getByRole("group", { name: "demo" })).toHaveCount(0);
  });

  await test.step("3 改名并核对预览路径，进入新建工作区页面", async () => {
    await nameBox.fill(name);
    await expect(dialog).toContainText(`${path.basename(parent)}/${name}`);
    await nameBox.press("Enter");
    await expect(window.getByRole("button", { name: "Workspace project" })).toContainText(name);
  });

  await test.step("4 用现有目录启动终端，pwd 与预览一致", async () => {
    await launchTerminalWorkspace(window);
    const { output } = await runInTerminal(window, "pwd");
    expect(output).toBe(created);
  });

  await test.step("5 在终端写入 proof.txt，文件在新项目根目录", async () => {
    const { code } = await runInTerminal(window, "printf 'created\\n' > proof.txt");
    expect(code).toBe(0);
    expect(readFileSync(path.join(created, "proof.txt"), "utf8")).toBe("created\n");
  });

  await test.step("6 重启后只有一个新项目，文件仍在，旁边的 demo 未变", async () => {
    const reopened = await user.relaunch();
    await expect(reopened.getByRole("group", { name })).toHaveCount(1, { timeout: 60_000 });
    await reopened.getByRole("group", { name }).getByRole("button").nth(1).click();
    // Terminals end with the host, so the user opens a new one in the reopened workspace.
    await openTerminalTab(reopened);
    const { output } = await runInTerminal(reopened, "cat proof.txt; cat ../demo/keep.txt");
    expect(output.split("\n").map((line) => line.trim())).toEqual(["created", "original"]);

  });
});
