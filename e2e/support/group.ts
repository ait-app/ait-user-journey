import type { Page } from "@playwright/test";
import { workspaceRow } from "./actions";
import { account, authorize, expect, fullService, localChat, onHost, signIn, test as hosted } from "./hosted";

export type Group = {
  admin: Page; owner: Page; leaving: Page; staying: Page;
  group: string; member: string; remaining: string; handle: string;
  demo: string; provider: string; model: string;
};

// All three accounts and the group are unique to this run. Only the loopback
// dev-login service exposes the test administrator checkbox used for creation.
export const test = hosted.extend<{ groupSetup: Group; groupRole: "Viewer" | "Collaborator" }>({
  groupRole: ["Collaborator", { option: true }],
  groupSetup: async ({ origin, browser, page: owner, host, groupRole }, use) => {
    if (!fullService || origin !== fullService) throw new Error("A disposable local service is required");
    const group = account("journey-team").name;
    const admin = await owner.context().newPage();
    const leaving = await (await browser.newContext({ locale: "en-US" })).newPage();
    const staying = await (await browser.newContext({ locale: "en-US" })).newPage();
    const leader = account("journey-u");
    const a = account("journey-a");
    const b = account("journey-b");
    const { demo, marker } = host.user.demo();
    const dialog = owner.getByRole("dialog");
    const enabled = dialog.getByRole("switch", { name: group, exact: true });
    const shared = (client: Page) => client.getByRole("button", { name: /^Shared(?:\s*1)?$/ });
    const share = async () => {
      await onHost(owner, "Office").click({ button: "right" });
      await owner.getByText("Share…", { exact: true }).click();
      await expect(dialog).toContainText("Only this workspace");
      await expect(enabled).toBeVisible();
    };

    async function join(page: Page, user: typeof a) {
      await page.goto(origin);
      await signIn(page, user);
      await expect(page.getByText("Welcome to Ait")).toBeVisible({ timeout: 60_000 });
      await expect(shared(page)).toHaveCount(0);
      await expect(workspaceRow(page, "main")).toHaveCount(0);
      await admin.getByRole("button", { name: "邀请成员", exact: true }).click();
      await admin.getByLabel("邀请对象（可选）").fill(user.email);
      await admin.getByRole("button", { name: "生成邀请链接" }).click();
      const raw = await admin.getByText(/\/dash\/invite#/).innerText();
      const invite = new URL(raw.split(/\s/)[0]);
      if (invite.origin !== origin || invite.pathname !== "/dash/invite" || !invite.hash) {
        throw new Error("Expected a group invitation on the isolated test service");
      }
      await admin.getByRole("button", { name: "关闭", exact: true }).last().click();
      const invitation = await page.context().newPage();
      await invitation.goto(invite.href);
      await expect(invitation.getByText(group, { exact: true })).toBeVisible();
      await invitation.getByRole("button", { name: "接受邀请", exact: true }).click();
      await invitation.waitForURL(admin.url());
      await invitation.close();
      await admin.reload();
      await expect(admin.getByRole("button", { name: "移除成员 " + user.name, exact: true })).toBeVisible();
    }

    let sharing = false;
    try {
      await test.step("准备 隔离控制台创建临时群组，A、B 分别接受实名邀请", async () => {
        await owner.goto(origin);
        await expect(owner).toHaveURL(origin + "/login?client=1", { timeout: 60_000 });
        await owner.getByRole("checkbox", { name: "平台管理员" }).check();
        await signIn(owner, leader);
        await admin.goto(origin + "/dash/groups");
        await admin.getByRole("button", { name: "新建群组" }).first().click();
        await admin.getByLabel(/群组名称/).fill(group);
        await admin.getByRole("button", { name: "创建群组", exact: true }).click();
        await expect(admin.getByRole("heading", { name: group, exact: true })).toBeVisible();
        await join(leaving, a);
        await join(staying, b);
      });
      await test.step("准备 只把这一份工作区分享给临时群组，核对两位成员入口", async () => {
        await localChat(host, demo, "只读 marker.txt", marker);
        await authorize(owner, host, "Office");
        await onHost(owner, "Office").click({ timeout: 60_000 });
        await share();
        await expect(enabled).not.toBeChecked();
        const row = dialog.getByText(group, { exact: true }).locator("xpath=../..");
        if (groupRole === "Collaborator") {
          await row.getByRole("button", { name: "Viewer (Viewer)" }).click();
          await owner.getByText("Collaborator", { exact: true }).last().click();
        }
        const role = row.getByRole("button", { name: groupRole + " (" + groupRole + ")", exact: true });
        await expect(role).toBeVisible();
        await enabled.click();
        sharing = true;
        await expect(enabled).toBeChecked();
        await dialog.getByRole("button", { name: "Close", exact: true }).click();
        // Reopening the share sheet refreshes the service's acknowledgement.
        await expect(async () => {
          await share();
          try {
            await expect(row.getByText("Shared", { exact: true })).toBeVisible({ timeout: 2_000 });
            await expect(role).toBeVisible();
          } finally {
            await dialog.getByRole("button", { name: "Close", exact: true }).click();
          }
        }).toPass({ timeout: 60_000 });
        for (const client of [leaving, staying]) {
          await shared(client).click({ timeout: 60_000 });
          await expect(client.getByText("Shared with me (1)")).toBeVisible({ timeout: 60_000 });
          await expect(workspaceRow(client, "main")).toHaveAccessibleName(/Office/);
          await workspaceRow(client, "main").click();
        }
      });
      await use({ admin, owner, leaving, staying, group, member: a.name, remaining: b.name,
        handle: a.email, demo, provider: "Codex", model: "Journey model" });
    } finally {
      try {
        if (sharing) {
          if (!await enabled.isVisible()) await share();
          if (await enabled.isChecked()) await enabled.click();
          await expect(enabled).not.toBeChecked();
        }
      } finally {
        await Promise.all([leaving.context().close(), staying.context().close()]);
      }
    }
  },
});

// Both group journeys must identify the exact disposable group and both
// ordinary members before attempting the one irreversible action.
export function membership({ admin, group, member, remaining, handle }: Group) {
  for (const name of [group, member, remaining]) expect(name).toMatch(/^journey-[a-z0-9-]+$/);
  expect(member).not.toBe(remaining);
  const page = admin.url();
  const remove = (name: string) => admin.getByRole("button", { name: "移除成员 " + name, exact: true });
  const check = async () => {
    expect(admin.url()).toBe(page);
    await expect(admin.getByRole("heading", { name: group, exact: true })).toBeVisible();
    await expect(admin.getByText("3 名成员，其中 1 名管理员。")).toBeVisible();
    await expect(remove(remaining)).toBeVisible();
    await expect(remove(member)).toBeVisible();
  };
  return {
    check,
    async revoke(beforeConfirm?: () => Promise<void>) {
      await check();
      await expect(admin.getByRole("button", { name: "设为管理员：" + member, exact: true })).toBeVisible();
      await remove(member).click();
      await expect(admin.getByText(`移除成员 ${member}（${handle}）？`, { exact: true })).toBeVisible();
      await expect(admin.getByText(/该成员将立即失去共享到这个群组的资源访问权/)).toBeVisible();
      if (beforeConfirm) await beforeConfirm();
      await admin.getByRole("button", { name: "移除成员", exact: true }).click();
      await expect(admin.getByText("成员已移除", { exact: true })).toBeVisible();
      return Date.now();
    },
    async checkRemaining() {
      await expect(remove(member)).toHaveCount(0);
      await expect(remove(remaining)).toBeVisible();
      await expect(admin.getByText("2 名成员，其中 1 名管理员。")).toBeVisible();
    },
  };
}

export async function checkRevocation(guest: Page, removed: number, message: string) {
  await expect.poll(async () => {
    if (await guest.getByText(message).count()) throw new Error("离组成员仍收到新增内容");
    return Date.now() - removed;
  }, { timeout: 65_000 }).toBeGreaterThanOrEqual(60_000);
  await expect(workspaceRow(guest, "main")).toHaveCount(0);
}

export async function reopenRevoked(guest: Page, entry: string, after: string) {
  await guest.goto(entry);
  await expect(guest.getByText(/Welcome to Ait|Workspace not available|Access denied|Nothing shared with you yet|access revoked/i).first())
    .toBeVisible({ timeout: 60_000 });
  await expect(workspaceRow(guest, "main")).toHaveCount(0);
  await expect(guest.getByText(after)).toHaveCount(0);
  await expect(guest.getByRole("button", { name: "New tab" })).toHaveCount(0);
}
