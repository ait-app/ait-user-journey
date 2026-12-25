import path from "node:path";
import { directoryButtonName } from "../support/actions";
import { expect, observe, test } from "../support/ait";

// journeys/J10-existing-project.md: a mistyped path can be corrected, and adding the same
// directory again keeps one project.
test("J10 修正无效路径并重复添加已有目录", async ({ user }, testInfo) => {
  const { parent, demo } = user.demo();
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
    await window.waitForTimeout(1_000);
    const open = dialog.getByRole("button", { name: directoryButtonName(missing) });
    if (await open.count()) {
      await open.click();
      await window.waitForTimeout(2_000);
      await testInfo.attach("missing-path", { body: await window.screenshot(), contentType: "image/png" });
      await expect(window.getByRole("group", { name: "missing" })).toHaveCount(0);
    }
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

  await test.step("4 再次添加同一路径，仍只有一个项目", async () => {
    await window.getByRole("button", { name: "Add project", exact: true }).first().click();
    await dialog.getByRole("button", { name: /^Search for directory/ }).click();
    await search.fill(demo);
    await dialog.getByRole("button", { name: directoryButtonName(demo) }).click();
    await expect(window.getByRole("group", { name: "demo" })).toHaveCount(1);
  });

  await test.step("5 重启后仍只有一个 demo 项目，内容未改动", async () => {
    const reopened = await user.relaunch();
    await expect(reopened.getByRole("group", { name: "demo" })).toHaveCount(1, { timeout: 60_000 });
    expect(user.gitStatus(demo)).toBe("");
  });
});
