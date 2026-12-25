import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer as httpServer, request } from "node:http";
import { createReadStream, existsSync, mkdtempSync, rmSync } from "node:fs";
import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import path from "node:path";
import { expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import { AitUser, isolatedProviders, STAND_IN, TEMP_ROOT, test as base, userPath } from "./ait";
import { addProjectBySearch, chooseModel, createWorkspaceWithMessage } from "./actions";

export async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}

// Load the unmodified renderer packaged with Desktop, outside the Electron shell.
// Only static assets are served here. All work goes through Ait's Direct connection UI.
export function renderer(directory: string) {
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

type Scenario = "default" | "unattended" | "bot" | "peer";

export class DirectHost {
  private process?: ChildProcess;
  private readonly token = randomBytes(32).toString("hex");
  private readonly resources = path.resolve(path.dirname(process.env.AIT_APP!), process.platform === "darwin" ? "../Resources" : "resources");
  private readonly dist = process.env.AIT_WEB_DIST ?? path.join(this.resources, "app-dist");
  readonly bin = process.env.AITD_BIN ?? path.join(this.resources, "bin/aitd");
  centerUrl?: string;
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
      SHELL: path.resolve(import.meta.dirname, "user-shell"),
      AIT_CENTER_URL: this.centerUrl,
      AIT_JOURNEY_AGENT_STATE: path.join(this.user.home, ".journey-agent"),
      AIT_JOURNEY_AGENT_ASKS: this.scenario === "unattended" ? "0" : "1",
      AIT_JOURNEY_PEER: this.scenario === "peer" ? "1" : "0",
      AIT_JOURNEY_BOT: this.scenario === "bot" ? "1" : "0",
      PYTHONDONTWRITEBYTECODE: "1",
      ...isolatedProviders(this.user.home),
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

  async connect(port = this.port) {
    const page = await this.browser.newPage({ locale: "en-US", viewport: { width: 1440, height: 930 } });
    this.pages.push(page);
    await page.goto(this.origin + "/");
    await page.getByRole("button", { name: "Direct connection" }).click();
    await page.getByLabel("Host", { exact: true }).fill("127.0.0.1");
    await page.getByLabel("Port", { exact: true }).fill(String(port));
    await page.getByLabel("Server token", { exact: true }).fill(this.token);
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page.getByRole("button", { name: "Add project", exact: true }).first()).toBeVisible();
    return page;
  }
}

async function provideHost(
  { browser, scenario }: { browser: Browser; scenario: Scenario },
  use: (host: DirectHost) => Promise<void>,
  info: TestInfo,
) {
  const temp = mkdtempSync(path.join(TEMP_ROOT, "ait-direct-"));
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
}

type Remote = { page: Page; setOffline: (value: boolean) => void };

export const test = base.extend<{ host: DirectHost; otherHost: DirectHost; scenario: Scenario; remote: Remote }>({
  scenario: ["default", { option: true }],
  host: provideHost,
  otherHost: provideHost,
  // A browser's offline toggle can leave an established WebSocket open. Give
  // just this client a cuttable TCP connection. No application data is read.
  remote: async ({ host }, use) => {
    let offline = false;
    const sockets = new Set<Socket>();
    function setOffline(value: boolean) {
      offline = value;
      if (offline) for (const socket of sockets) socket.destroy();
    }
    const target = "127.0.0.1:" + host.port;
    const link = httpServer((req, res) => {
      const upstream = request({
        hostname: "127.0.0.1", port: host.port, path: req.url, method: req.method,
        headers: { ...req.headers, host: target },
      }, (response) => {
        res.writeHead(response.statusCode!, response.headers);
        response.pipe(res);
      });
      upstream.on("error", () => res.destroy());
      req.pipe(upstream);
    });
    link.on("connection", (client) => {
      if (offline) return client.destroy();
      sockets.add(client);
      client.on("close", () => sockets.delete(client));
    });
    link.on("upgrade", (req, client, head) => {
      const upstream = connect(host.port, "127.0.0.1");
      client.on("error", () => upstream.destroy());
      client.on("close", () => upstream.destroy());
      upstream.on("error", () => client.destroy());
      upstream.on("close", () => client.destroy());
      // Normal reverse proxy: the upstream Host is the daemon's listen address.
      const headers = Object.entries({ ...req.headers, host: target }).map(([key, value]) => key + ": " + value);
      upstream.write([`GET ${req.url} HTTP/1.1`, ...headers, "", ""].join("\r\n"));
      upstream.write(head);
      upstream.pipe(client).pipe(upstream);
    });
    try {
      const page = await host.connect(await listen(link));
      await use({ page, setOffline });
    } finally {
      setOffline(true);
      link.close();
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
