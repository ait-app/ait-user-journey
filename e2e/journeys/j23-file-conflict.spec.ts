import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { statusEditor } from "../support/actions";
import { expect, startChat, test } from "../support/direct";

test("J23 外部改动与编辑冲突，取消重载再合并", async ({ host }) => {
  const { demo, marker } = host.user.demo();
  const page = await host.connect();
  const file = path.join(demo, "status.txt");
  const mine = "MINE-" + Date.now().toString(36);
  const other = "pending\nOTHER-" + Date.now().toString(36) + "\n";
  await startChat(page, demo, "只读 marker.txt");
  await expect(page.getByText(marker).first()).toBeVisible();
  const editor = await statusEditor(page);
  const conflict = page.getByRole("alert").filter({ hasText: "Changed on disk" });
  const reload = conflict.getByRole("button", { name: "Reload" });

  await test.step("1 草稿尚未保存时，外部编辑者更新磁盘", async () => {
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText(mine);
    expect(readFileSync(file, "utf8")).toBe("pending\n");
    writeFileSync(file, other);
    await expect(conflict).toBeVisible();
    await expect(editor).toContainText(mine);
    expect(readFileSync(file, "utf8")).toBe(other);
  });
  for (const accept of [false, true]) {
    await test.step(accept ? "3 确认重载后取回另一份内容" : "2 取消重载，双方内容均保留", async () => {
      const dialog = page.waitForEvent("dialog");
      const click = reload.click();
      const prompt = await dialog;
      const message = prompt.message();
      await (accept ? prompt.accept() : prompt.dismiss());
      await click;
      expect(message).toMatch(/lost|reload/i);
      await expect(conflict).toHaveCount(accept ? 0 : 1);
      await expect(editor).toContainText(accept ? "OTHER-" : mine);
      expect(readFileSync(file, "utf8")).toBe(other);
    });
  }
  await test.step("4 在磁盘版本末尾保留自己的改动", async () => {
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText(mine + "\n");
    await expect.poll(() => readFileSync(file, "utf8")).toBe(other + mine + "\n");
    expect(host.user.gitStatus(demo)).toBe("M status.txt");
  });
});
