import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, startChat, test } from "../support/direct";
import { composer } from "../support/actions";

test("J22 修改下一条排队指令，保留未发送草稿", async ({ host }) => {
  const { demo, marker } = host.user.demo();
  const page = await host.connect();
  const input = composer(page);
  const mark = Date.now().toString(36);
  const old = "在 status.txt 末尾追加一行 OLD-" + mark;
  const draft = "DRAFT-" + mark;
  const next = "NEW-" + mark + " 只读 marker.txt 并返回数字";
  const edit = page.getByRole("button", { name: "Edit queued message" });
  await test.step("1 让当前轮次在脚本中等待", async () => {
    await startChat(page, demo, "只执行 sh wait.sh A，等结束后报告输出");
    await expect.poll(() => existsSync(path.join(demo, "started-A")), { timeout: 60_000 }).toBe(true);
  });
  await test.step("2 排队写入，再输入另一份草稿", async () => {
    await input.fill(old);
    await input.press("Control+Enter");
    await expect(edit).toBeVisible();
    await input.fill(draft);
  });
  await test.step("3 把排队消息改成只读，不误发旧指令或草稿", async () => {
    await edit.click();
    const save = page.getByRole("button", { name: "Save queued message" });
    if (await save.isVisible()) {
      const field = page.getByRole("textbox", { name: "", exact: true });
      await expect(field).toHaveValue(old);
      await field.fill(next);
      await save.click();
      await expect(input).toHaveValue(draft);
    } else {
      await expect(input).toHaveValue(new RegExp("OLD-" + mark));
      await expect(input).toHaveValue(new RegExp(draft));
      await input.fill(next);
      await input.press("Control+Enter");
    }
    await expect(edit).toHaveCount(1);
    await expect(page.getByText(next, { exact: true })).toBeVisible();
    await expect(page.getByText(old, { exact: true })).toHaveCount(0);
  });
  await test.step("4 放行后仅有新版请求，文件未写入", async () => {
    writeFileSync(path.join(demo, "release-A"), "");
    await expect(page.getByText("DONE-A").first()).toBeVisible();
    await expect(page.getByText(marker).first()).toBeVisible();
    await expect(edit).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(next, { exact: true })).toHaveCount(1);
    await expect(page.getByText(marker).first()).toBeVisible();
    await expect(page.getByRole("tab", { name: /of 2:/ })).toHaveCount(2);
    await expect(page.getByRole("tab", { name: /OLD-|DRAFT-/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Allow once" })).toHaveCount(0);
    expect(readFileSync(path.join(demo, "status.txt"), "utf8")).toBe("pending\n");
    expect(host.user.gitStatus(demo)).toBe("?? release-A\n?? started-A");
  });
});
