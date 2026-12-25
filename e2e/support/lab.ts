import type { Device } from "./phone";
import { readFileSync } from "node:fs";
import { expect, test as base, type Page } from "@playwright/test";

// Only supply disposable lab accounts. Playwright loads the login state as a fixture.
// All assertions are against the user interface and the shared sample directory.
type Client = { url: string; state: string };
type Lab = {
  J15: Partial<Record<"A" | "B", { owner: Client; demo: string; device: Device }>>;
  J17: {
    owner: Client; demo: string; bot: string; displayName: string;
    x: { state: string; label: string; last: string };
    y: { state: string; label: string; last: string };
  };
  J27: {
    source: Client & { alias: string; demo: string };
    target: Client & { alias: string; demo: string };
  };
  J28: {
    admin: Client; owner: Client; leaving: Client; staying: Client;
    provider: string; model: string;
    group: string; member: string; remaining: string; demo: string;
  };
  E01: {
    local: Client; remote: Client; demo: string;
    history: string; expires: string; expired: string; restores: string;
  };
};

const file = process.env.AIT_JOURNEY_LAB;
export const lab: Partial<Lab> = file ? JSON.parse(readFileSync(file, "utf8")) : {};

export function labOrigin(raw: string) {
  const url = new URL(raw);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!(loopback || url.hostname.endsWith(".test")) || url.username || url.password ||
      !(url.protocol === "https:" || (loopback && url.protocol === "http:"))) {
    throw new Error("Use an isolated HTTPS .test site or a loopback lab");
  }
  return url.origin;
}

export const test = base.extend<{ visit: (client: Client) => Promise<Page> }>({
  visit: async ({ browser }, use) => {
    const pages: Page[] = [];
    try {
      await use(async ({ url, state }) => {
        const origin = labOrigin(url);
        const page = await browser.newPage({ storageState: state, locale: "en-US", viewport: { width: 1440, height: 930 } });
        pages.push(page);
        await page.goto(url);
        expect(new URL(page.url()).origin).toBe(origin);
        return page;
      });
    } finally {
      await Promise.all(pages.map((page) => page.context().close()));
    }
  },
});
