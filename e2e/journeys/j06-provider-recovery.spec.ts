import { expect, test } from "../support/ait";
import { addProjectBySearch, chooseLaunch, chooseModel, DEFAULT_AGENT, launchTerminalWorkspace, newWorkspace, runInTerminal } from "../support/actions";

const REQUEST = "只读取当前目录的 marker.txt 并告诉我其中的数字，不改文件。";

// journeys/J06-provider-recovery.md: a host with no Agent CLI says so, and after the user installs
// one and refreshes it, the same project continues.
test("J06 配好缺失的 Provider 后继续", async ({ user }) => {
  test.skip(process.env.AIT_JOURNEY_REAL_AGENT === "1", "starts from a host without any Agent CLI");
  const { demo, marker } = user.demo();
  const window = await user.launch({ agent: false });
  await addProjectBySearch(window, demo);

  await test.step("1 终端能读到样例，主机已连接", async () => {
    await launchTerminalWorkspace(window);
    const { output } = await runInTerminal(window, "cat marker.txt");
    expect(output).toBe(marker);
  });

  await test.step("2 打开模型选择，没有可用 Provider 时说明原因和去处", async () => {
    await newWorkspace(window);
    await chooseLaunch(window, "Chat");
    await window.getByRole("button", { name: /^Select model/ }).click();
    const picker = window.getByRole("dialog");
    await expect(picker).toBeVisible();
    await expect.soft(picker, "说明这台主机没有可用的 Agent").toContainText(/no agent|not installed|没有可用/i);
    await expect.soft(picker, "指向 Provider 设置").toContainText(/Providers/);
    await window.keyboard.press("Escape");
  });

  await test.step("3 安装 CLI，在 设置 → Providers 刷新后出现模型，项目仍在", async () => {
    user.installAgent();
    await window.getByRole("button", { name: "Settings", exact: true }).click();
    await window.getByText("Providers", { exact: true }).first().click();
    await window.getByText(DEFAULT_AGENT.provider, { exact: true }).first().click();
    const details = window.getByRole("dialog");
    await details.getByRole("button", { name: "Refresh" }).click();
    await expect(details).toContainText(DEFAULT_AGENT.model, { timeout: 60_000 });
    await details.getByRole("button", { name: "Close" }).first().click().catch(() => window.keyboard.press("Escape"));
    await window.getByText("Back", { exact: true }).click();
    await expect(window.getByRole("group", { name: "demo" })).toHaveCount(1);
  });

  await test.step("4 回到项目发出请求，数字正确，请求只出现一次，重开后仍只有一个项目", async () => {
    await newWorkspace(window);
    await chooseLaunch(window, "Chat");
    await chooseModel(window, DEFAULT_AGENT.provider, DEFAULT_AGENT.model);
    await window.getByRole("textbox", { name: "Message agent..." }).fill(REQUEST);
    await window.getByRole("button", { name: "Create", exact: true }).click();
    // The marker is also in the first workspace's terminal, which is hidden now.
    await expect(window.getByText(marker).filter({ visible: true }).first()).toBeVisible({ timeout: 180_000 });
    // One user message in the conversation, each of which has its own "Rewind to this message".
    await expect(window.getByRole("button", { name: "Rewind to this message" })).toHaveCount(1);
    const reopened = await user.relaunch();
    await expect(reopened.getByRole("group", { name: "demo" })).toHaveCount(1, { timeout: 60_000 });
    expect(user.gitStatus(demo)).toBe("");
  });
});
