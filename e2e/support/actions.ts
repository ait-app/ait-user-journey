import { expect, type Page } from "@playwright/test";

// User actions, named and located the way a user sees them: visible labels and roles only.

export async function addProjectBySearch(window: Page, directory: string) {
  await window.getByRole("button", { name: "Add project", exact: true }).first().click();
  const dialog = window.getByRole("dialog");
  await dialog.getByRole("button", { name: /^Search for directory/ }).click();
  await dialog.getByRole("textbox", { name: /Search directories/ }).fill(directory);
  // The path may be shown relative to the account's home (~/...).
  const option = dialog.getByRole("button", { name: /Open this path$/ });
  await expect(option).toHaveCount(1);
  await expect(option).toContainText(directory.split("/").slice(-2).join("/"));
  await option.click();
  await expect(window.getByText("New workspace", { exact: true }).last()).toBeVisible();
}

export async function chooseModel(window: Page, provider: string, model: string) {
  await window.getByRole("button", { name: /^Select model/ }).click();
  const dialog = window.getByRole("dialog");
  const providerButton = dialog.getByRole("button", { name: new RegExp(`^${provider}\\b`) });
  const modelButton = dialog.getByRole("button", { name: new RegExp(`^${model}\\b`) });
  // With one provider installed, the picker opens straight on that provider's models.
  try {
    await providerButton.or(modelButton).first().waitFor({ timeout: 60_000 });
  } catch {
    // Say what the picker offered instead, so a missing Agent is diagnosable from the log.
    throw new Error(`model picker shows neither ${provider} nor ${model}: ${await dialog.innerText()}`);
  }
  if (!(await modelButton.isVisible())) await providerButton.click();
  await modelButton.click();
  await expect(window.getByRole("button", { name: `Select model (${model})` })).toBeVisible();
}

export function composer(window: Page) {
  return window.getByRole("textbox", { name: "Message agent..." });
}

export async function createWorkspaceWithMessage(window: Page, message: string) {
  await composer(window).fill(message);
  await window.getByRole("button", { name: "Create", exact: true }).click();
}

export async function sendMessage(window: Page, message: string) {
  await composer(window).fill(message);
  await composer(window).press("Enter");
}

export const DEFAULT_AGENT = {
  provider: process.env.AIT_JOURNEY_PROVIDER ?? "Codex",
  model: process.env.AIT_JOURNEY_MODEL ?? "Journey model",
};

/** Opens the "New workspace" page from the sidebar. */
export async function newWorkspace(window: Page) {
  await window.getByRole("button", { name: "New workspace", exact: true }).first().click();
  await expect(window.getByRole("button", { name: "Workspace isolation" })).toBeVisible();
}

/** On the "New workspace" page: switches what Create launches (Chat, Terminal, ...). */
export async function chooseLaunch(window: Page, kind: string) {
  const selector = window.getByRole("button", { name: "Choose what to launch" });
  if ((await selector.innerText()).trim() === kind) return;
  await selector.click();
  // The launch menu's items are not exposed as buttons, so they are found by their visible text.
  await window.getByText(kind, { exact: true }).last().click();
  await expect(selector).toContainText(kind);
}

/** On the "New workspace" page: picks the isolation (Local, New worktree, ...) and launches a terminal. */
export async function launchTerminalWorkspace(window: Page, isolation = "Local") {
  if (isolation !== "Local") {
    await window.getByRole("button", { name: "Workspace isolation" }).click();
    await window.getByText(isolation, { exact: true }).last().click();
    await expect(window.getByRole("button", { name: "Workspace isolation" })).toContainText(isolation);
  }
  await chooseLaunch(window, "Terminal");
  await window.getByRole("button", { name: "Launch", exact: true }).click();
  // A new worktree is set up before its terminal starts.
  await expect(terminalScreen(window)).toBeVisible({ timeout: 150_000 });
}

/** The visible terminal's screen, as rendered text. */
export function terminalScreen(window: Page) {
  return window.locator(".xterm-rows:visible").last();
}

let commands = 0;

/**
 * Types a command into the visible terminal, as a user would, and returns what it printed and
 * its exit code, read back from the screen.
 */
export async function runInTerminal(window: Page, command: string) {
  const id = `${Date.now().toString(36)}${(commands += 1)}`;
  const screen = terminalScreen(window);
  // Focus the terminal the way a user does, by clicking into it.
  await window.locator(".xterm:visible").last().click({ position: { x: 40, y: 20 } });
  await window.keyboard.type(`echo BEGIN-${id}; ${command}; echo END-${id}-$?\n`);
  const end = new RegExp(`\\nEND-${id}-(\\d+)`);
  let text = "";
  await expect
    .poll(async () => {
      text = await screen.innerText();
      return end.test(text);
    }, { timeout: 60_000, message: `terminal finished: ${command}` })
    .toBe(true);
  const begin = text.lastIndexOf(`\nBEGIN-${id}`);
  const match = text.slice(begin).match(end)!;
  const output = text
    .slice(begin + `\nBEGIN-${id}`.length, begin + match.index!)
    .replace(/\u00a0/g, " ")
    .trim();
  return { output, code: Number(match[1]) };
}

/** In an open workspace: New tab → Terminal. */
export async function openTerminalTab(window: Page) {
  // A restored tab can also be titled "New tab"; the menu button is the one that expands.
  await window.getByRole("button", { name: "New tab", expanded: false }).click();
  await window.getByRole("menuitem", { name: /^Terminal\b/ }).click();
  await expect(terminalScreen(window)).toBeVisible({ timeout: 60_000 });
}
