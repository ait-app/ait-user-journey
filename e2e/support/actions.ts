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
