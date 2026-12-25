import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, TEMP_ROOT, test } from "../support/ait";
import { launchTerminalWorkspace, runInTerminal } from "../support/actions";

// A public repository the journeys can always read. Its expected branch, commit and file are
// read from the remote when the journey starts, so new commits do not break the journey.
const REPOSITORY = process.env.AIT_JOURNEY_CLONE_REPO ?? "https://github.com/ait-app/ait-user-journey.git";
const NAME = path.basename(REPOSITORY, ".git");

function remoteFacts() {
  const reference = mkdtempSync(path.join(TEMP_ROOT, "ait-journey-reference-"));
  execFileSync("git", ["clone", "--quiet", "--depth", "1", REPOSITORY, reference]);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: reference }).toString().trim();
  return {
    branch: git("branch", "--show-current"),
    head: git("rev-parse", "HEAD"),
    readme: readFileSync(path.join(reference, "README.md"), "utf8").split("\n")[0].trim(),
  };
}

// journeys/J11-clone.md: the user sees where a clone goes, a taken target is not overwritten, and
// the clone lands once at the chosen place.
test("J11 从 GitHub 克隆并避开已有目录", async ({ user }) => {
  const expected = remoteFacts();
  const root = mkdtempSync(path.join(TEMP_ROOT, "ait-journey-clone-"));
  const P = path.join(root, "P");
  const Q = path.join(root, "Q");
  mkdirSync(path.join(P, NAME), { recursive: true });
  writeFileSync(path.join(P, NAME, "keep.txt"), "original\n");
  mkdirSync(Q);
  const window = await user.launch();
  const dialog = window.getByRole("dialog");

  await test.step("1 添加项目 → 从 GitHub 克隆，输入 HTTPS 地址，看到仓库名和目标位置选择", async () => {
    await window.getByRole("button", { name: "Add project", exact: true }).first().click();
    await dialog.getByRole("button", { name: /^Clone from GitHub/ }).click();
    const url = dialog.getByRole("textbox");
    await url.fill(REPOSITORY);
    await expect(url).toHaveValue(REPOSITORY);
    await dialog.getByRole("button", { name: /Clone this repository URL$/ }).click();
    await expect(dialog).toContainText("Choose destination");
    await expect(dialog.getByRole("button", { name: new RegExp(`/${NAME} Parent directory`) }).first()).toBeVisible();
    await expect(window.getByRole("group")).toHaveCount(0);
  });

  const target = dialog.getByRole("textbox", { name: /Search parent directories/ });

  await test.step("2 选择已有同名目录的 P，被明确阻止，没有新增项目", async () => {
    await target.fill(P);
    await dialog.getByRole("button", { name: new RegExp(`^${P}/${NAME} Parent directory`) }).click();
    await expect(dialog).toContainText(/already exists/i);
    await expect(window.getByRole("group")).toHaveCount(0);
    expect(readFileSync(path.join(P, NAME, "keep.txt"), "utf8")).toBe("original\n");
  });

  await test.step("3 改选 Q，确认完整目标路径后提交一次，新建工作区指向 Q", async () => {
    await target.fill(Q);
    const option = dialog.getByRole("button", { name: new RegExp(`^${Q}/${NAME} Parent directory`) });
    await expect(option).toHaveCount(1);
    await option.click();
    await expect(window.getByRole("button", { name: "Workspace project" })).toContainText(NAME, { timeout: 120_000 });
  });

  await test.step("4 用原目录启动终端，目录、分支、提交和文件都符合预期", async () => {
    await launchTerminalWorkspace(window);
    const { output } = await runInTerminal(window, "pwd; git branch --show-current; git rev-parse HEAD; head -n 1 README.md");
    expect(output.split("\n").map((line) => line.trim())).toEqual([
      path.join(Q, NAME),
      expected.branch,
      expected.head,
      expected.readme,
    ]);
  });

  await test.step("5 P 下原文件仍为 original，只新增一个项目", async () => {
    expect(readFileSync(path.join(P, NAME, "keep.txt"), "utf8")).toBe("original\n");
    await expect(window.getByRole("group")).toHaveCount(1);
    await expect(window.getByRole("group", { name: NAME })).toHaveCount(1);
  });
});
