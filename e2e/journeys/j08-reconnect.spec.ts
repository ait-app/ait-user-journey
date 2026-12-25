import { expect, openDemo, startChat, test } from "../support/direct";
import { approval, checkConversation, checkDiff, checkFile, writeRequest } from "../support/approval";

test("J08 断网期间另一端批准，恢复后原会话自动补齐一次", async ({ host, remote: link }) => {
  const { demo } = host.user.demo();
  const mark = "NET-" + Date.now().toString(36);
  const remote = link.page;
  const owner = await host.connect();
  await test.step("1 远端只发一条请求，两端看到同一待审批操作", async () => {
    await startChat(remote, demo, writeRequest(mark));
    await expect(approval(remote)).toBeVisible();
    await openDemo(owner);
    for (const page of [owner, remote]) {
      await expect(page.getByText(mark).first()).toBeVisible();
      await expect(approval(page)).toBeEnabled();
    }
    checkFile(host, demo);
  });

  try {
    await test.step("2 仅断开远端，保留原会话", async () => {
      link.setOffline(true);
      const offline = remote.getByText(/pending update|offline|disconnected|reconnect|connecting|not connected/i);
      await expect(offline.or(remote.getByRole("button", { name: "Allow once", disabled: true })).first())
        .toBeVisible({ timeout: 45_000 });
      await expect(approval(owner)).toBeEnabled();
    });
    await test.step("3 工作电脑批准，终端核对唯一写入，远端仍看不到结果", async () => {
      await approval(owner).click();
      await checkConversation(owner, mark, true);
      await checkDiff(owner, mark);
      checkFile(host, demo, mark);
      await expect(remote.getByText("末尾追加 " + mark)).toHaveCount(0);
    });
  } finally {
    link.setOffline(false);
  }
  await test.step("4 不刷新不重发，60 秒内原会话自动追上", async () => {
    await checkConversation(remote, mark, true);
  });
  await test.step("5 刷新后两端仍是同一条消息和一次改动", async () => {
    await remote.reload();
    await checkConversation(remote, mark, true);
    await checkDiff(remote, mark);
    await owner.getByRole("button", { name: writeRequest(mark), exact: true }).click();
    await checkConversation(owner, mark, true);
    checkFile(host, demo, mark);
  });
});
