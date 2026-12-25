import { expect, type Page } from "@playwright/test";
import type { AitUser } from "./ait";

type Button = "Cancel" | "Archive" | "Cancel task";
export type Confirm = (trigger: () => Promise<void>, button: Button, verify: (text: string) => void) => Promise<void>;

/** Playwright receives the real browser dialog. Never accept a mismatched prompt. */
export function browserConfirmation(page: Page): Confirm {
  return async (trigger, button, verify) => {
    const answer = page.waitForEvent("dialog", { timeout: 15_000 }).then(async (dialog) => {
      try {
        expect(dialog.type()).toBe("confirm");
        verify(dialog.message());
      } catch (error) {
        await dialog.dismiss();
        throw error;
      }
      if (button === "Cancel") await dialog.dismiss();
      else await dialog.accept();
    });
    await Promise.all([answer, trigger()]);
  };
}

/** Electron's system dialog is not a DOM element. Observe only the labels
 * submitted to the OS, and reply by label. The Web run covers browser UI. */
export async function desktopConfirmation(user: AitUser): Promise<Confirm> {
  await user.observeNativeDialogs();
  return async (trigger, button, verify) => {
    await trigger();
    await expect.poll(() => user.nativeDialogs().then((boxes) => boxes.length), {
      timeout: 15_000, message: "操作前弹出唯一的确认框",
    }).toBe(1);
    const [dialog] = await user.nativeDialogs();
    verify([dialog.title, dialog.message, dialog.detail].filter(Boolean).join("\n"));
    await user.answerNativeDialog(button);
    await expect.poll(() => user.nativeDialogs()).toHaveLength(0);
  };
}
