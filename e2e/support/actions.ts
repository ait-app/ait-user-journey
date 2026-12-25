import { expect, type Page } from "@playwright/test";

// User actions, named and located the way a user sees them: visible labels and roles only.

// The picker drops the "Open this path" subtitle when the exact directory is
// already a search result. A shortened suggestion shows the full path below it.
export function directoryButtonName(directory: string) {
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const full = escape(directory);
  const short = escape(directory.replace(/^\/(?:Users|home)\/[^/]+/, "~"));
  return new RegExp(`^(?:${full}|${short}\\s*(?:Open this path|${full}))$`);
}

export async function addProjectBySearch(window: Page, directory: string) {
  await window.getByRole("button", { name: "Add project", exact: true }).first().click();
  const dialog = window.getByRole("dialog");
  await dialog.getByRole("button", { name: /^Search for directory/ }).click();
  await dialog.getByRole("textbox", { name: /Search directories/ }).fill(directory);
  // The path may be shown relative to the account's home (~/...).
  const option = dialog.getByRole("button", { name: directoryButtonName(directory) });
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
  // Paste the line as a unit, then submit it. Avoid flooding a remote connection with per-key events.
  await window.keyboard.insertText(`echo BEGIN-${id}; ${command}; echo END-${id}-$?`);
  await window.keyboard.press("Enter");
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
  // The Explorer sidebar can have its own New tab button after the main workspace.
  await window.getByRole("button", { name: "New tab", expanded: false }).first().click();
  await window.getByRole("menuitem", { name: /^Terminal\b/ }).click();
  await expect(terminalScreen(window)).toBeVisible({ timeout: 60_000 });
}

/** Settings → About: turns on "Experimental features", which shows Bots. */
export async function enableExperimentalFeatures(window: Page) {
  await window.getByRole("button", { name: "Settings", exact: true }).click();
  await window.getByText("About", { exact: true }).first().click();
  const toggle = window.getByRole("switch", { name: /Experimental/i });
  if ((await toggle.getAttribute("aria-checked")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await window.getByText("Back", { exact: true }).click();
}

/** Opens the current workspace's settings from its New tab menu. */
export async function openWorkspaceSettings(window: Page) {
  // The workspace has one settings tab; the menu offers it only while it is closed.
  const tab = window.getByRole("button", { name: "Workspace settings", exact: true });
  if (await tab.isVisible()) return tab.click();
  // The Explorer sidebar can have its own New tab button after the main workspace.
  await window.getByRole("button", { name: "New tab", expanded: false }).first().click();
  await window.getByRole("menuitem", { name: /^Workspace settings/ }).click();
}

/** A select in a settings form: opens it and picks an option, which may be offscreen in its list. */
async function pick(window: Page, field: RegExp | string, option: RegExp) {
  await window.getByRole("button", { name: field }).last().click();
  await window.getByRole("dialog").getByRole("button", { name: option }).last().dispatchEvent("click");
}

/**
 * Workspace settings → Enable Bot, with the journey model, and one Agent the Bot may start
 * (the same model, in the given permission mode). Ends on the Bot's conversation.
 */
export async function setUpBot(window: Page, permissionMode: RegExp = /^Auto-review/) {
  await openWorkspaceSettings(window);
  await window.getByRole("switch", { name: "Enable Bot" }).click();
  await pick(window, /^Model \(/, new RegExp(`^${DEFAULT_AGENT.model}`));
  await window.getByRole("button", { name: "Add agent" }).click();
  await pick(window, "Provider (Select)", new RegExp(`^${DEFAULT_AGENT.provider}`));
  await pick(window, "Model (Select)", new RegExp(`^${DEFAULT_AGENT.model}`));
  await pick(window, "Reasoning (Select)", /^Medium/);
  await pick(window, "Permission mode (Select)", permissionMode);
  await window.getByRole("button", { name: "Add agent", disabled: false }).last().click();
  await window.getByRole("button", { name: "Set up Bot" }).click();
  await expect(botComposer(window)).toBeVisible({ timeout: 30_000 });
}

export function botComposer(window: Page) {
  return window.getByRole("textbox", { name: "Message agent..." }).filter({ visible: true }).last();
}

export async function sendToBot(window: Page, message: string) {
  await botComposer(window).fill(message);
  await botComposer(window).press("Enter");
}

/** The sidebar row of a workspace in a project. */
export function workspaceRow(window: Page, name: string, project = "demo") {
  return window.getByRole("group", { name: project }).getByRole("button", { name: new RegExp(`^${name}\\b`) });
}

/** Opens the Bot's own settings from its conversation, and returns to the conversation. */
export async function openBotSettings(window: Page) {
  await window.getByRole("button", { name: "Settings" }).last().click();
  await expect(window.getByRole("switch", { name: "Enable Bot" })).toBeVisible();
}

export async function openBotConversation(window: Page) {
  await window.getByRole("button", { name: "Bot", exact: true }).click();
  await expect(botComposer(window)).toBeVisible();
}

/** The row of a Bot task in its task list, by the task's title. */
export function botTaskRow(window: Page, title: string) {
  return window.getByRole("button", { name: new RegExp(`^${title}, `) });
}

/** Opens the Bot's task list with the recently closed tasks shown. Escape closes it. */
export async function openBotTasks(window: Page) {
  const chip = window.getByRole("button", { name: /^Bot tasks:/ });
  // The list ends with a toggle for the recently closed tasks, which stays as last left. The
  // chip re-renders as tasks change, which can close the list under a click: retry until shown.
  const show = window.getByText("Show recently closed");
  const hide = window.getByText("Hide closed tasks");
  await expect(async () => {
    if ((await chip.getAttribute("aria-expanded")) !== "true") await chip.click();
    await show.or(hide).first().waitFor({ timeout: 5_000 });
    if (await show.isVisible()) await show.click();
    await hide.waitFor({ timeout: 5_000 });
    await window.getByText("Recently closed", { exact: true }).waitFor({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
}

/** How many tasks, open or recently closed, the Bot lists under this title. */
export async function countBotTasks(window: Page, title: string) {
  await openBotTasks(window);
  await window.waitForTimeout(1_000); // let both halves of the list load before counting
  const count = await botTaskRow(window, title).count();
  await window.keyboard.press("Escape");
  return count;
}

export async function newTerminal(page: Page) {
  await page.getByRole("button", { name: "New tab" }).click();
  await page.getByText("Terminal", { exact: true }).last().click();
  await expect(page.getByRole("textbox", { name: "Terminal input" })).toBeFocused();
}

export async function appendFromTerminal(page: Page, marker: string, line: string) {
  expect(marker).toMatch(/^\d{8}$/);
  expect(line).toMatch(/^[a-zA-Z0-9-]+$/);
  const terminal = page.getByRole("textbox", { name: "Terminal input" });
  await terminal.pressSequentially(`test "$(cat marker.txt)" = ${marker} && echo ${line} >> status.txt`);
  await terminal.press("Enter");
}

export async function fileEditor(page: Page, name: string, content: string) {
  const show = page.getByRole("button", { name: "Open Explorer sidebar" });
  const files = page.getByRole("button", { name: "Browse workspace files" });
  await expect(show.or(files).first()).toBeVisible();
  if (await show.isVisible()) await show.click();
  await files.click();
  // The tree follows the conversation, which can also link to the file.
  await expect(page.getByRole("button", { name: "Refresh files", exact: true })).toBeVisible();
  await page.getByText(name, { exact: true }).filter({ visible: true }).last().click();
  const editor = page.getByRole("textbox").filter({ hasText: content });
  await expect(editor).toBeVisible();
  return editor;
}

export function statusEditor(page: Page) {
  return fileEditor(page, "status.txt", "pending");
}
