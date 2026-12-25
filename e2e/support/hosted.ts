import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Page } from "@playwright/test";
import { type DirectHost, expect, listen, renderer, startChat, test as base } from "./direct";

type Center = { origin: string; close(): Promise<void> };
const source = process.env.AIT_SOURCE_DIR;
export const fullService = process.env.AIT_JOURNEY_CENTER;
if (fullService && !/^http:\/\/127\.0\.0\.1:\d+$/.test(fullService)) {
  throw new Error("AIT_JOURNEY_CENTER must be a disposable test service on http://127.0.0.1:<port>");
}
export const noConsole = !source && !fullService;
export const consoleReason = "需要 AIT_SOURCE_DIR 与同版本的 Web Console 构建";

export const test = base.extend<{ origin: string }>({
  origin: async ({}, use) => {
    if (fullService) return use(fullService);
    // The standalone service fixture supplied by Ait owns signup, device approval and
    // relay traffic. Only its public origin is passed to our users and the real daemon.
    const mobile = path.resolve(source!, "apps/mobile");
    const dist = path.join(mobile, "web-console/dist");
    if (!existsSync(path.join(dist, "index.html"))) throw new Error("Missing Web Console. Build @ait/mobile build:web-console first.");
    const fixture = pathToFileURL(path.join(mobile, "e2e/onboarding/support/test-center.ts"));
    const { startTestCenter } = await import(fixture.href);
    const files = renderer(dist);
    let service: Center | undefined;
    try {
      const metroPort = await listen(files);
      service = await startTestCenter({ metroPort }) as Center;
      await use(service.origin);
    } finally {
      files.close();
      files.closeAllConnections();
      await service?.close();
    }
  },
});

export function account(prefix: string) {
  const name = prefix + "-" + randomBytes(4).toString("hex");
  return { name, email: name.toLowerCase() + "@example.test", password: randomBytes(18).toString("hex") };
}

export async function signIn(page: Page, user: ReturnType<typeof account>, register = true) {
  if (fullService) {
    await expect(page).toHaveURL(fullService + "/login?client=1", { timeout: 60_000 });
    await page.getByLabel("邮箱", { exact: true }).fill(user.email);
    await page.getByLabel("显示名（可选）").fill(user.name);
    await page.getByRole("button", { name: "测试登录" }).click();
    await expect(page).not.toHaveURL(/\/login\b/);
    // Test login ends in the account dashboard. Return to the client on the same origin.
    await page.goto(fullService);
    return;
  }
  if (register) {
    await page.getByLabel("Name", { exact: true }).fill(user.name);
    await page.getByLabel("New account email").fill(user.email);
    await page.getByLabel("New account password").fill(user.password);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("status")).toContainText(user.email);
  }
  await page.getByLabel("Email", { exact: true }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login\b/);
}

export async function authorize(page: Page, host: DirectHost, name: string) {
  await host.stop();
  const origin = new URL(page.url()).origin;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error("Expected isolated loopback service");
  host.centerUrl = origin + "/api";
  const tab = await page.context().newPage();
  const child = spawn(host.bin, ["--data-dir", path.join(host.user.home, "data"), "login", "--name", name], {
    cwd: host.user.home, env: host.agentEnv, stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  const read = (chunk: Buffer) => { output += chunk.toString("utf8"); };
  child.stdout.on("data", read);
  child.stderr.on("data", read);
  const exit = once(child, "exit");
  try {
    // Read only the interactive CLI prompt. Never attach codes, session data or daemon logs.
    const prompt = /^Enter code: (\S+)/m;
    await expect.poll(() => {
      if (child.exitCode !== null) throw new Error("aitd login exited before showing the device code");
      return prompt.test(output);
    }).toBe(true);
    await tab.goto(origin + "/auth/device");
    await tab.getByLabel(fullService ? "终端验证码" : "Code", { exact: true }).fill(prompt.exec(output)![1]);
    await tab.getByRole("button", { name: fullService ? "查看授权请求" : "Continue" }).click();
    await expect(tab.getByText(name, { exact: true })).toBeVisible();
    if (fullService) await tab.getByRole("checkbox", { name: /我已核对终端验证码/ }).check();
    await tab.getByRole("button", { name: fullService ? "允许持续接入" : "Authorize", exact: true }).click();
    await expect(tab.getByText(fullService ? /已授权/ : /Authorized\./)).toBeVisible();
    await expect.poll(() => child.exitCode, { timeout: 45_000 }).toBe(0);
  } finally {
    if (child.exitCode === null) child.kill();
    await exit;
    await tab.close();
  }
  await host.start();
}

export { expect };

/** Prepare the pre-existing work on the host before enabling account synchronization. */
export async function localChat(host: DirectHost, directory: string, request: string, answer: string) {
  const local = await host.connect();
  try {
    await startChat(local, directory, request);
    await expect(local.getByText(answer).first()).toBeVisible();
  } finally {
    await local.close();
  }
}

export function onHost(page: Page, alias: string, project = "demo") {
  return page.getByRole("group", { name: project, exact: true })
    .getByRole("button", { name: new RegExp("^main, " + alias + "(,|$)") });
}
