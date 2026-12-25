import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "../support/ait";
import { addProjectBySearch, chooseModel, createWorkspaceWithMessage, DEFAULT_AGENT } from "../support/actions";

// journeys/J02-cross-device-approval.md, on one Desktop: the approval is decided from the task
// overview, then the conversation and the file are checked. Independent clients are covered by j02-cross-client.spec.ts.
for (const branch of [
  { id: "J02-A", decision: "Allow once", expected: (mark: string) => `pending\n${mark}\n` },
  { id: "J02-B", decision: "Deny", expected: () => "pending\n" },
]) {
  test(`${branch.id} 在任务总览${branch.decision === "Deny" ? "拒绝" : "允许"}写入`, async ({ user }, testInfo) => {
    const { demo } = user.demo();
    const mark = `R${Date.now().toString(36)}-${branch.id}`;
    const request = `仅在当前工作区的 status.txt 末尾追加一行 ${mark}，只追加一次。如果权限被拒绝，立即停止，不要重试或换其他方式写入。不要修改其他文件。`;
    const status = () => readFileSync(path.join(demo, "status.txt"), "utf8");
    const window = await user.launch();
    await addProjectBySearch(window, demo);
    await chooseModel(window, DEFAULT_AGENT.provider, DEFAULT_AGENT.model);

    await test.step("1 发送请求，等待写入审批，文件仍是原内容", async () => {
      await createWorkspaceWithMessage(window, request);
      await expect(window.getByRole("button", { name: "Allow once" })).toBeVisible({ timeout: 180_000 });
      expect(status()).toBe("pending\n");
    });

    await test.step("2 任务总览列出待处理项，看得出要改哪个文件", async () => {
      await window.getByRole("button", { name: "Task overview" }).click();
      const task = window.getByRole("button", { name: new RegExp(`${mark}.*Waiting for input`) });
      await expect(task).toHaveCount(1);
      await expect(task).toContainText("demo › main");
      // The user decides on what the request will change, not on internal identifiers.
      const details = window.getByRole("button", { name: "Task details" }).filter({ hasText: /\S/ });
      await expect.soft(details, "审批说明要改的文件").toContainText("status.txt");
      await expect.soft(details, "审批不显示内部 ID 或原始 JSON").not.toContainText(/threadId|turnId|itemId/);
      await testInfo.attach("task-overview-approval", { body: await window.screenshot(), contentType: "image/png" });
    });

    await test.step("3 作出决定，请求离开待处理状态", async () => {
      await window.getByRole("button", { name: branch.decision, exact: true }).click();
      await expect(window.getByRole("button", { name: "Allow once" })).toHaveCount(0);
      await expect(window.getByText(/^Needs attention/).locator("..")).not.toContainText(mark);
    });

    await test.step("4 回到会话，结果和文件相符，只有一条原始请求", async () => {
      await window.getByRole("group", { name: "demo" }).getByRole("button", { name: /^main\b/ }).click();
      await expect(window.getByRole("button", { name: request, exact: true })).toHaveCount(1);
      await expect(window.getByText(branch.decision === "Deny" ? /拒绝|denied|declined/i : new RegExp(`追加 ${mark}`)).first())
        .toBeVisible({ timeout: 180_000 });
      expect(status()).toBe(branch.expected(mark));
      expect(user.gitStatus(demo)).toBe(branch.decision === "Deny" ? "" : "M status.txt");
    });

    await test.step("5 重启后审批没有再次出现，文件不变", async () => {
      const reopened = await user.relaunch();
      await reopened.getByRole("group", { name: "demo" }).getByRole("button", { name: /^main\b/ }).click();
      await expect(reopened.getByRole("button", { name: request, exact: true })).toHaveCount(1);
      await expect(reopened.getByRole("button", { name: "Allow once" })).toHaveCount(0);
      expect(status()).toBe(branch.expected(mark));
    });
  });
}
