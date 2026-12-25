import path from "node:path";
import { directoryButtonName, fileEditor, launchTerminalWorkspace, runInTerminal, workspaceRow } from "../support/actions";
import { expect, observe, test } from "../support/ait";

// journeys/J10-existing-project.md: a mistyped path can be corrected, and adding the same
// directory again keeps one project.
test("J10 修正无效路径并重复添加已有目录", async ({ user }, testInfo) => {
  const { parent, demo, marker } = user.demo();
  const window = await user.launch();
  const dialog = window.getByRole("dialog");
  const search = dialog.getByRole("textbox", { name: /Search directories/ });

  await test.step("1 输入不存在的路径，不能当成功打开", async () => {
    await window.getByRole("button", { name: "Add project", exact: true }).first().click();
    if (process.platform === "linux" && /Finder/.test(await dialog.innerText())) {
      observe(testInfo, "Linux 上“添加项目”的 Browse 选项写着在 Finder 中选择目录（Finder 是 macOS 的）");
    }
    await dialog.getByRole("button", { name: /^Search for directory/ }).click();
    const missing = path.join(parent, "missing");
    await search.fill(missing);
    const open = dialog.getByRole("button", { name: directoryButtonName(missing) });
    await open.click();
    await expect(dialog).toContainText(/Directory not found|No such file or directory|does not exist/i);
    await testInfo.attach("missing-path", { body: await window.screenshot(), contentType: "image/png" });
    await expect(window.getByRole("group", { name: "missing" })).toHaveCount(0);
  });

  await test.step("2 改成真实路径，添加 demo", async () => {
    if (!(await search.isVisible())) {
      await window.getByRole("button", { name: "Add project", exact: true }).first().click();
      await dialog.getByRole("button", { name: /^Search for directory/ }).click();
    }
    await search.fill(demo);
    await dialog.getByRole("button", { name: directoryButtonName(demo) }).click();
    await expect(window.getByRole("group", { name: "demo" })).toHaveCount(1);
    await expect(window.getByRole("group", { name: "missing" })).toHaveCount(0);
  });

  await test.step("3 用原目录启动终端，路径和文件数字均匹配", async () => {
    await launchTerminalWorkspace(window);
    await expect(workspaceRow(window, "main")).toHaveCount(1);
    expect(await runInTerminal(window, "pwd")).toEqual({ output: demo, code: 0 });
    expect(await runInTerminal(window, "cat marker.txt")).toEqual({ output: marker, code: 0 });
  });

  await test.step("4 再次添加同一路径，仍只有一个项目", async () => {
    await window.getByRole("button", { name: "Add project", exact: true }).first().click();
    await dialog.getByRole("button", { name: /^Search for directory/ }).click();
    await search.fill(demo);
    await dialog.getByRole("button", { name: directoryButtonName(demo) }).click();
    await expect(dialog).toBeHidden();
    await expect(window.getByRole("group", { name: "demo" })).toHaveCount(1);
  });

  await test.step("5 重启后仍只有一个 demo 项目，内容未改动", async () => {
    const reopened = await user.relaunch();
    await expect(reopened.getByRole("group", { name: "demo" })).toHaveCount(1, { timeout: 60_000 });
    await workspaceRow(reopened, "main").click();
    await fileEditor(reopened, "marker.txt", marker);
    expect(user.gitStatus(demo)).toBe("");
  });
});
