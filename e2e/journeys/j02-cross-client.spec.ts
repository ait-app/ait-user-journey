import { approval, checkConversation, checkDiff, checkFile, writeRequest } from "../support/approval";
import { expect, openDemo, startChat, test } from "../support/direct";

for (const [id, decision] of [["J02-A", "Allow once"], ["J02-B", "Deny"]] as const) {
  test(`${id} 三个独立客户端接力，窄屏端${decision === "Deny" ? "拒绝" : "批准"}后 Web 验收`, async ({ host }) => {
    const { demo } = host.user.demo();
    const mark = id + "-" + Date.now().toString(36);
    const allow = decision === "Allow once";
    const [owner, mobile, web] = await Promise.all([host.connect(), host.connect(), host.connect()]);
    const task = mobile.getByRole("button", { name: new RegExp(mark + ".*Waiting for input") });

    await test.step("1 从工作电脑发送唯一请求，保持待审批", async () => {
      await startChat(owner, demo, writeRequest(mark));
      await expect(approval(owner)).toBeVisible();
      checkFile(host, demo);
    });

    await test.step("2 从窄屏任务总览核对标记、工作区和待决操作", async () => {
      await mobile.setViewportSize({ width: 400, height: 860 });
      await mobile.getByRole("button", { name: "Open menu", exact: true }).click();
      await mobile.getByRole("button", { name: "Task overview" }).click();
      await expect(task).toHaveCount(1);
      await expect(task).toContainText("demo › main");
      await expect(task).toContainText("status.txt");
      await expect(approval(mobile)).toBeEnabled();
      await expect(approval(owner)).toBeEnabled();
      checkFile(host, demo);
    });
    await test.step("3 仅从窄屏端决定一次，工作电脑同步取消操作入口", async () => {
      await mobile.getByRole("button", { name: decision, exact: true }).click();
      await expect(task).toHaveCount(0);
      await expect(approval(mobile)).toHaveCount(0);
      await checkConversation(owner, mark, allow);
    });
    await test.step("4 第三端独立查看会话、文件和完整 Git Diff", async () => {
      await openDemo(web);
      await checkConversation(web, mark, allow);
      await checkDiff(web, allow ? mark : undefined);
      checkFile(host, demo, allow ? mark : undefined);
    });
    await test.step("5 刷新后原审批不再出现，三端没有重复任务", async () => {
      await web.reload();
      await web.getByRole("button", { name: writeRequest(mark), exact: true }).click();
      await checkConversation(web, mark, allow);
      await mobile.reload();
      await expect(mobile.getByRole("tab", { name: "Needs attention 0" })).toBeVisible();
      await expect(task).toHaveCount(0);
      await expect(approval(mobile)).toHaveCount(0);
      await checkConversation(owner, mark, allow);
      checkFile(host, demo, allow ? mark : undefined);
    });
  });
}
