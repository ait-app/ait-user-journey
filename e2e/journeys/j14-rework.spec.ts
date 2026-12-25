import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "../support/ait";
import {
  addProjectBySearch,
  chooseModel,
  createWorkspaceWithMessage,
  DEFAULT_AGENT,
  openTerminalTab,
  runInTerminal,
  sendMessage,
} from "../support/actions";

const FIRST = "只把 status.txt 的全部内容替换成一行 draft，保留末尾换行，不要提交或改动其他文件。";
const SECOND = "我在终端运行 sh verify.sh 得到 FAIL，退出码 1。请只修正 status.txt，使它仅包含一行 ready 和末尾换行。保留测试脚本，不要提交。";

// journeys/J14-review-and-rework.md: the user checks the delivery with their own test run, and
// asks for rework in the same conversation.
test("J14 复核交付并带着失败结果要求返工", async ({ user }) => {
  const { demo } = user.demo();
  const verifyScript = readFileSync(path.join(demo, "verify.sh"), "utf8");
  const status = () => readFileSync(path.join(demo, "status.txt"), "utf8");
  const window = await user.launch();
  await addProjectBySearch(window, demo);
  await chooseModel(window, DEFAULT_AGENT.provider, DEFAULT_AGENT.model);
  const conversationTab = window.getByRole("button", { name: /status\.txt|替换/ }).first();

  await test.step("1 第一条消息，允许本次写入，文件只有 draft 一行", async () => {
    await createWorkspaceWithMessage(window, FIRST);
    await window.getByRole("button", { name: "Allow once" }).click({ timeout: 180_000 });
    await expect(window.getByText(/改为 draft/).first()).toBeVisible({ timeout: 180_000 });
    expect(status()).toBe("draft\n");
    expect(user.gitStatus(demo)).toBe("M status.txt");
  });

  await test.step("2 用户在终端亲自验证：FAIL，退出码 1", async () => {
    await openTerminalTab(window);
    const { output, code } = await runInTerminal(window, "sh verify.sh");
    expect(output).toBe("FAIL");
    expect(code).toBe(1);
  });

  await test.step("3 回到原会话发第二条消息，同一会话保留两轮", async () => {
    await conversationTab.click();
    await sendMessage(window, SECOND);
    await window.getByRole("button", { name: "Allow once" }).click({ timeout: 180_000 });
    await expect(window.getByText(/改为 ready/).first()).toBeVisible({ timeout: 180_000 });
    // Both user messages are in this one conversation, each with its own "Rewind to this message".
    await expect(window.getByText(SECOND, { exact: true })).toHaveCount(1);
    await expect(window.getByRole("button", { name: "Rewind to this message" })).toHaveCount(2);
    expect(status()).toBe("ready\n");
  });

  await test.step("4 再次验证：PASS，退出码 0，相对初始提交只有 status.txt 变化", async () => {
    await window.getByRole("button", { name: /^Terminal/ }).first().click();
    const { output, code } = await runInTerminal(window, "sh verify.sh");
    expect(output).toBe("PASS");
    expect(code).toBe(0);
    const { output: changed } = await runInTerminal(window, "git status --short");
    expect(changed).toBe("M status.txt");
    expect(readFileSync(path.join(demo, "verify.sh"), "utf8")).toBe(verifyScript);
  });
});
