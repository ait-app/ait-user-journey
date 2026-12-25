import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer as httpServer } from "node:http";
import { createReadStream, existsSync, mkdtempSync, rmSync } from "node:fs";
import { connect, createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, type Browser, type Page } from "@playwright/test";
import { AitUser, STAND_IN, test as base, userPath } from "./ait";
import { addProjectBySearch, chooseModel, createWorkspaceWithMessage } from "./actions";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}

// Load the unmodified renderer packaged with Desktop, outside the Electron shell.
// Only static assets are served here. All work goes through Ait's Direct connection UI.
function renderer(directory: string) {
  const types: Record<string, string> = {
    ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
    ".svg": "image/svg+xml", ".png": "image/png", ".wasm": "application/wasm",
  };
  return httpServer((request, response) => {
    const url = new URL(request.url!, "http://127.0.0.1");
    const file = path.join(directory, path.extname(url.pathname) ? url.pathname : "index.html");
    if (path.relative(directory, file).startsWith("..") || !existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    response.setHeader("Content-Type", types[path.extname(file)] ?? "application/octet-stream");
    createReadStream(file).on("error", () => response.destroy()).pipe(response);
  });
}

type Scenario = "default" | "schedule" | "bot";

class DirectHost {
  private process?: ChildProcess;
  private readonly token = randomBytes(32).toString("hex");
  private readonly resources = path.resolve(path.dirname(process.env.AIT_APP!), process.platform === "darwin" ? "../Resources" : "resources");
  private readonly dist = process.env.AIT_WEB_DIST ?? path.join(this.resources, "app-dist");
  private readonly bin = process.env.AITD_BIN ?? path.join(this.resources, "bin/aitd");
  readonly frontend = renderer(this.dist);
  private readonly pages: Page[] = [];

  async closePages() {
    await Promise.all(this.pages.map((page) => page.context().close()));
  }
  private get origin() { return "http://127.0.0.1:" + (this.frontend.address() as AddressInfo).port; }
  get agentEnv() {
    return {
      HOME: this.user.home,
      LANG: "C.UTF-8",
      PATH: userPath(false, true),
      AIT_JOURNEY_AGENT_STATE: path.join(this.user.home, ".journey-agent"),
      AIT_JOURNEY_AGENT_ASKS: this.scenario === "schedule" ? "0" : "1",
      AIT_JOURNEY_BOT: this.scenario === "bot" ? "1" : "0",
      PYTHONDONTWRITEBYTECODE: "1",
      AIT_SERVER_CODEX_BIN: path.join(STAND_IN, "codex"),
    };
  }

  constructor(
    readonly user: AitUser,
    readonly port: number,
    private browser: Browser,
    private scenario: Scenario,
  ) {}

  async start() {
    if (!existsSync(this.bin) || !existsSync(path.join(this.dist, "index.html"))) {
      throw new Error("Missing packaged aitd or app-dist. Set AITD_BIN and AIT_WEB_DIST.");
    }
    const proc = spawn(this.bin, ["run", "--data-dir", path.join(this.user.home, "data"),
      "--listen", "127.0.0.1:" + this.port, "--web-origin", this.origin], {
      cwd: this.user.home, env: { ...this.agentEnv, AIT_SERVER_TOKEN: this.token }, stdio: "ignore",
    });
    this.process = proc;
    await once(proc, "spawn");
    await expect.poll(async () => {
      if (proc.exitCode !== null || proc.signalCode !== null) throw new Error("aitd exited before listening");
      const socket = connect(this.port, "127.0.0.1");
      try {
        await once(socket, "connect");
        return true;
      } catch { return false; } finally { socket.destroy(); }
    }, { timeout: 30_000 }).toBe(true);
  }

  async stop() {
    const proc = this.process;
    if (!proc?.pid || proc.exitCode !== null || proc.signalCode !== null) return;
    const closed = once(proc, "exit");
    proc.kill("SIGINT");
    const timer = setTimeout(() => proc.kill("SIGKILL"), 10_000);
    try { await closed; } finally { clearTimeout(timer); }
  }

  async connect() {
    const page = await this.browser.newPage({ locale: "en-US", viewport: { width: 1440, height: 930 } });
    this.pages.push(page);
    await page.goto(this.origin + "/");
    await page.getByRole("button", { name: "Direct connection" }).click();
    await page.getByLabel("Host", { exact: true }).fill("127.0.0.1");
    await page.getByLabel("Port", { exact: true }).fill(String(this.port));
    await page.getByLabel("Server token", { exact: true }).fill(this.token);
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page.getByRole("button", { name: "Add project", exact: true }).first()).toBeVisible();
    return page;
  }
}

export const test = base.extend<{ host: DirectHost; scenario: Scenario }>({
  scenario: ["default", { option: true }],
  host: async ({ browser, scenario }, use, info) => {
    const temp = mkdtempSync(path.join(tmpdir(), "ait-direct-"));
    const reserve = createServer();
    const port = await listen(reserve);
    await new Promise<void>((resolve) => reserve.close(() => resolve()));
    const host = new DirectHost(new AitUser(temp, info.outputPath(), temp), port, browser, scenario);
    try {
      await listen(host.frontend);
      await host.start();
      await use(host);
    } finally {
      try {
        await host.closePages();
      } finally {
        host.frontend.close();
        host.frontend.closeAllConnections();
        await host.stop();
        rmSync(temp, { force: true, recursive: true });
      }
    }
  },
});

export async function startChat(page: Page, directory: string, message: string) {
  await addProjectBySearch(page, directory);
  await chooseModel(page, "Codex", "Journey model");
  await createWorkspaceWithMessage(page, message);
}

export async function openDemo(page: Page) {
  await page.getByRole("group", { name: "demo", exact: true }).getByRole("button", { name: /^main\b/ }).click();
}

export { expect };
