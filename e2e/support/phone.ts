import { expect } from "@playwright/test";

export type Device = {
  platform: "android" | "ios";
  sessionUrl: string;
  appId: string;
  // Native system UI varies by OS, locale and device. These are XPath selectors
  // for the actual Settings switch, lock screen and the Ait approval notification.
  permission: string;
  lockScreen: string;
  notification: string;
  // Visible navigation controls from Ait's notification page to the control workspace.
  backToControl?: string[];
  control: string;
  target: string;
  host: string;
};

const elementKey = "element-6066-11e4-a52e-4f735466cecf";

export function nativeText(text: string) {
  if (!text || text.includes('"')) throw new Error("Use a nonempty screen label without double quotes");
  return `//*[contains(@label,"${text}") or contains(@text,"${text}") or contains(@content-desc,"${text}")]`;
}

export function nativeAction(label: string) {
  if (!label || label.includes('"')) throw new Error("Use a nonempty screen label without double quotes");
  return `//*[@label="${label}" or @text="${label}" or @content-desc="${label}"]`;
}

// Attach to an explicitly prepared real-device Appium session. Do not create a
// simulator, send a local notification, inspect a push queue or change permissions.
export class Phone {
  private readonly device: Device;

  constructor(device: Device) {
    if (!/^http:\/\/127\.0\.0\.1:\d+\/(?:wd\/hub\/)?session\/[\w-]+$/.test(device.sessionUrl)) {
      throw new Error("Use an existing Appium session on the loopback interface");
    }
    if (!["android", "ios"].includes(device.platform) || !device.appId || !device.host ||
        !device.target || !device.control || device.control === device.target ||
        !device.notification || !device.permission || !device.lockScreen ||
        (device.backToControl !== undefined && (!Array.isArray(device.backToControl) ||
          !device.backToControl.length || device.backToControl.some((label) => !label || typeof label !== "string")))) {
      throw new Error("Incomplete phone setup or identical target and control workspaces");
    }
    this.device = device;
  }

  private async command<T>(route: string, data?: unknown): Promise<T> {
    const response = await fetch(this.device.sessionUrl + route, {
      method: data ? "POST" : "GET",
      headers: { "Content-Type": "application/json" },
      body: data ? JSON.stringify(data) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error("Appium command failed, HTTP " + response.status);
    return (await response.json() as { value: T }).value;
  }

  private mobile<T>(command: string, args: Record<string, unknown> = {}) {
    return this.command<T>("/execute/sync", { script: "mobile: " + command, args: [args] });
  }

  private async visible(selector: string) {
    const matches = await this.command<Record<string, string>[]>("/elements", { using: "xpath", value: selector });
    const visible: string[] = [];
    for (const match of matches) {
      const id = match[elementKey];
      if (!id) throw new Error("Appium did not return a W3C element");
      const path = "/element/" + encodeURIComponent(id);
      if (await this.command<boolean>(path + "/displayed")) visible.push(path);
    }
    return visible;
  }

  async waitFor(selector: string) {
    await expect.poll(async () => (await this.visible(selector)).length).toBeGreaterThan(0);
  }

  async tap(selector: string) {
    await this.waitFor(selector);
    const elements = await this.visible(selector);
    expect(elements, "操作目标必须唯一").toHaveLength(1);
    await this.command(elements[0] + "/click", {});
  }

  async verifyPermission(enabled: boolean) {
    await this.waitFor(nativeText("Ait"));
    const permission = await this.visible(this.device.permission);
    expect(permission, "系统通知设置中应只有一个 Ait 通知总开关").toHaveLength(1);
    const attribute = this.device.platform === "ios" ? "value" : "checked";
    const value = await this.command<unknown>(permission[0] + "/attribute/" + attribute);
    expect(enabled ? ["true", "1"] : ["false", "0"]).toContain(String(value));
  }

  async activate() {
    const id = this.device.appId;
    await this.mobile("activateApp", this.device.platform === "ios" ? { bundleId: id } : { appId: id });
  }

  async checkInApp(enabled: boolean) {
    await this.waitFor(nativeText("Notification permission"));
    if (enabled) {
      await this.waitFor(nativeText("Notifications are allowed by the OS."));
      await this.waitFor(nativeAction("Granted"));
    } else {
      // Until the OS responds the page shows a disabled request button as well.
      // Check the loaded state without requesting permission or sending a test push.
      await expect.poll(async () => {
        const actions = await this.visible(nativeAction("Open Settings") + " | " + nativeAction("Request"));
        return actions.length === 1 && await this.command<boolean>(actions[0] + "/enabled");
      }).toBe(true);
      await this.waitFor(nativeText("Allow notification access before testing"));
    }
    for (const label of this.device.backToControl ?? ["Back"]) await this.tap(nativeAction(label));
    await this.waitFor(nativeText(this.device.control));
  }

  isLocked() { return this.mobile<boolean>("isLocked"); }

  async lock() {
    await this.mobile("lock", { seconds: 0 });
    await expect.poll(() => this.isLocked()).toBe(true);
    await this.verifyLockScreen();
    expect(await this.visible(this.device.notification), "测试前已有旧审批通知").toHaveLength(0);
  }

  async unlock() {
    if (await this.isLocked()) await this.mobile("unlock");
    await expect.poll(() => this.isLocked()).toBe(false);
  }

  private async verifyLockScreen() {
    if (this.device.platform === "android") await this.mobile("pressKey", { keycode: 224 }); // KEYCODE_WAKEUP
    if (!await this.isLocked() || !(await this.visible(this.device.lockScreen)).length) {
      throw new Error("无法持续确认锁屏界面，不能以未看到通知判定通过");
    }
  }

  async observeNotification(start: number, enabled: boolean) {
    // Read only the matching notification on the lock screen. In particular, a
    // missing or unreachable device must never satisfy the denied-permission case.
    await expect.poll(async () => {
      await this.verifyLockScreen();
      const items = await this.visible(this.device.notification);
      const elapsed = Date.now() - start;
      if (!enabled && items.length) throw new Error("禁用通知后仍收到了审批推送");
      if (enabled && elapsed > 90_000) throw new Error("审批通知未在 90 秒内送达");
      if (items.length > 1) throw new Error("同一审批出现多条系统通知");
      return enabled ? items.length === 1 : elapsed >= 90_000;
    }, { timeout: 100_000, intervals: [750, 1000] }).toBe(true);
    if (enabled) await this.tap(this.device.notification);
  }
}
