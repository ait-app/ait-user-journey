import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { _electron, test as base, type ElectronApplication, type Page, type TestInfo } from "@playwright/test";

const REPO = path.resolve(import.meta.dirname, "../..");
export const STAND_IN = path.resolve(import.meta.dirname, "../agent");
// macOS's per-user TMPDIR can wrap a single worktree path over two terminal
// rows. Use the canonical, short temporary directory and a private mkdtemp.
export const TEMP_ROOT = process.platform === "darwin" ? "/private/tmp" : tmpdir();

// Agent CLIs a developer machine or runner may have installed. A journey's user has only the
// Agent the journey gives them, so these directories are left off the app's PATH.
const AGENT_CLIS = ["claude", "codex", "opencode", "gemini", "agy", "pi", "qwen", "kimi", "omp", "mcode", "dsh"];

// Several providers also search absolute install locations, e.g. Homebrew's
// agy. A fresh user's empty bin directory keeps that discovery isolated too.
export function isolatedProviders(home: string) {
  const bin = path.join(home, ".local/bin");
  return {
    AIT_SERVER_ANTIGRAVITY_BIN: path.join(bin, "agy"),
    AIT_SERVER_CLAUDE_BIN: path.join(bin, "claude"),
    AIT_SERVER_DEEPSEEK_HARNESS_BIN: path.join(bin, "dsh"),
    AIT_SERVER_MINIMAX_CODE_BIN: path.join(bin, "mcode"),
    AIT_SERVER_OMP_BIN: path.join(bin, "omp"),
    AIT_SERVER_OPENCODE_BIN: path.join(bin, "opencode"),
    AIT_SERVER_PI_BIN: path.join(bin, "pi"),
  };
}

// System directories hold the tools the app and the stand-in need (python3, git, sh), so they
// are always kept, even where a runner image also installs an Agent CLI there.
const SYSTEM_DIRS = new Set(["/usr/bin", "/bin", "/usr/sbin", "/sbin"]);

export function userPath(realAgent: boolean, standIn: boolean) {
  const entries = (process.env.PATH ?? "").split(path.delimiter);
  const kept = entries.filter(
    (entry) => realAgent || SYSTEM_DIRS.has(entry) || !AGENT_CLIS.some((name) => existsSync(path.join(entry, name))),
  );
  const dropped = entries.filter((entry) => !kept.includes(entry));
  if (dropped.length) console.log(`[user] PATH without Agent CLI directories: ${dropped.join(", ")}`);
  return (realAgent || !standIn ? kept : [STAND_IN, ...kept]).join(path.delimiter);
}

export type Demo = { parent: string; demo: string; marker: string };

/** A brand-new desktop user: their own home directory, and the app as they would start it. */
export class AitUser {
  app: ElectronApplication | undefined;
  window!: Page;
  private launches = 0;
  private agent = true;
  private agentAsks = true;

  constructor(
    readonly home: string,
    private readonly output: string,
    private readonly sampleRoot?: string,
  ) {
    mkdirSync(home, { recursive: true });
  }

  /**
   * Starts the app. `agent: false` starts it for a user who has not installed any Agent CLI yet;
   * `installAgent()` installs one later. `agentAsks: false` makes the stand-in apply writes its
   * sandbox allows without asking, as Codex does; by default it asks before every write.
   */
  async launch({ agent = this.agent, agentAsks = this.agentAsks }: { agent?: boolean; agentAsks?: boolean } = {}) {
    this.launches += 1;
    this.agent = agent;
    this.agentAsks = agentAsks;
    const realAgent = process.env.AIT_JOURNEY_REAL_AGENT === "1";
    this.app = await _electron.launch({
      executablePath: process.env.AIT_APP!,
      args: [
        "--lang=en-US",
        ...(process.platform === "darwin" ? ["--use-mock-keychain"] : []),
        ...(process.env.CI || process.getuid?.() === 0 ? ["--no-sandbox"] : []),
      ],
      env: {
        ...process.env,
        // Use xterm's text renderer on GPU-equipped Macs, as on the Linux runner.
        ...(process.platform === "darwin" && { AIT_ELECTRON_FLAGS: "--disable-gpu --disable-webgl --disable-webgl2 --disable-software-rasterizer" }),
        HOME: this.home,
        AIT_ELECTRON_USER_DATA_DIR: path.join(this.home, "electron"),
        AIT_SERVER_DATA_DIR: path.join(this.home, "host"),
        AIT_TEST_APP_NAME: "Ait Journeys",
        XDG_CONFIG_HOME: path.join(this.home, ".config"),
        XDG_DATA_HOME: path.join(this.home, ".local/share"),
        XDG_STATE_HOME: path.join(this.home, ".local/state"),
        XDG_CACHE_HOME: path.join(this.home, ".cache"),
        // Desktop sessions run with a UTF-8 locale; without one, Chromium cannot open its storage
        // under a home path with non-ASCII characters (such as these test names) and forgets projects.
        LANG: process.env.AIT_JOURNEY_LANG ?? "C.UTF-8",
        LC_ALL: process.env.AIT_JOURNEY_LANG ?? "C.UTF-8",
        // The scripted stand-in plays the user's Codex CLI unless a real Agent is requested.
        // ~/.local/bin is where the user installs command-line tools themselves.
        PATH: [path.join(this.home, ".local/bin"), userPath(realAgent, agent)].join(path.delimiter),
        ...(!realAgent && {
          ...isolatedProviders(this.home),
          AIT_SERVER_CODEX_BIN: agent ? path.join(STAND_IN, "codex") : path.join(this.home, ".local/bin/codex"),
        }),
        SHELL: path.resolve(import.meta.dirname, "user-shell"),
        AIT_JOURNEY_AGENT_ASKS: this.agentAsks ? "1" : "0",
        AIT_JOURNEY_AGENT_STATE: path.join(this.home, ".journey-agent"),
      },
      timeout: 90_000,
    });
    const log = createWriteStream(path.join(this.output, `app-${this.launches}.log`));
    this.app.process().stdout?.pipe(log);
    this.app.process().stderr?.pipe(log);
    this.window = await this.app.firstWindow();
    return this.window;
  }

  /** Opt in only for the two desktop journeys that answer an OS-owned prompt. */
  async observeNativeDialogs() {
    await this.app!.evaluate(({ dialog }) => {
      // Native message boxes are drawn by the OS, outside the page. They are held open here, as a
      // user would leave them on screen, until the journey reads and answers them.
      type Box = { title?: string; message: string; detail?: string; buttons: string[]; response?: number };
      const open: Box[] = [];
      (globalThis as { journeyDialogs?: Box[] }).journeyDialogs = open;
      dialog.showMessageBox = (async (first: unknown, second?: unknown) => {
        const options = (second ?? first) as { title?: string; message: string; detail?: string; buttons?: string[] };
        const box: Box = {
          title: options.title,
          message: options.message,
          detail: options.detail,
          buttons: options.buttons ?? ["OK"],
        };
        open.push(box);
        while (box.response === undefined) await new Promise((resolve) => setTimeout(resolve, 100));
        open.splice(open.indexOf(box), 1);
        return { response: box.response, checkboxChecked: false };
      }) as typeof dialog.showMessageBox;
    });
  }

  /** The native message boxes on screen, oldest first, as their text and button labels. */
  async nativeDialogs() {
    return this.app!.evaluate(() =>
      ((globalThis as { journeyDialogs?: { title?: string; message: string; detail?: string; buttons: string[] }[] })
        .journeyDialogs ?? []).map(({ title, message, detail, buttons }) => ({ title, message, detail, buttons })),
    );
  }

  /** Clicks a button of the oldest native message box. */
  async answerNativeDialog(button: string) {
    const clicked = await this.app!.evaluate((_electron, label) => {
      const box = (globalThis as { journeyDialogs?: { buttons: string[]; response?: number }[] }).journeyDialogs?.[0];
      const index = box?.buttons.indexOf(label) ?? -1;
      if (box && index >= 0) box.response = index;
      return index >= 0;
    }, button);
    if (!clicked) throw new Error(`no native dialog with a "${button}" button: ${JSON.stringify(await this.nativeDialogs())}`);
  }

  /** Quits the app as a user does from the window, then waits for it to exit. */
  async quit() {
    if (!this.app) return;
    const app = this.app;
    this.app = undefined;
    // Quit the way the user does, then wait for the app's own process to end. A host the user
    // keeps running after quit can hold the app's output open, so the end of the output is not
    // the end of the app.
    const child = app.process();
    if (child.exitCode !== null) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    await app.evaluate(({ app }) => app.quit()).catch(() => undefined);
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    await Promise.race([exited, wait(30_000)]);
    // Let Playwright release the app too; with a kept host its output never ends, so don't wait on it.
    await Promise.race([app.close().catch(() => undefined), wait(child.exitCode === null ? 60_000 : 5_000)]);
    // The next launch shares this user's profile: start it only once the old app is really gone.
    const alive = () => {
      try {
        process.kill(child.pid!, 0);
        return true;
      } catch {
        return false;
      }
    };
    for (let i = 0; i < 100 && alive(); i++) await wait(100);
    await wait(1_000);
  }

  async relaunch() {
    await this.quit();
    return this.launch();
  }

  /** Installs the scripted Codex CLI in the user's ~/.local/bin, as the user would install it. */
  installAgent() {
    const bin = path.join(this.home, ".local/bin");
    mkdirSync(bin, { recursive: true });
    copyFileSync(path.join(STAND_IN, "codex"), path.join(bin, "codex"));
    chmodSync(path.join(bin, "codex"), 0o755);
  }

  /** `git status --short` of a project, as the user would check it in a terminal. */
  gitStatus(directory: string) {
    return execFileSync("git", ["status", "--short"], { cwd: directory }).toString().trim();
  }

  /**
   * A fresh Git sample project from the repository's fixture tool. It lives in the system's
   * temporary directory, outside this checkout, so it is not inside another Git repository.
   */
  demo(): Demo {
    const root = this.sampleRoot ?? mkdtempSync(path.join(TEMP_ROOT, "ait-journey-"));
    const parent = execFileSync("python3", [path.join(REPO, "tools/prepare.py"), "fixture", "--parent", root])
      .toString()
      .trim()
      .split("\n")
      .at(-1)!;
    const demo = path.join(parent, "demo");
    return { parent, demo, marker: readFileSync(path.join(demo, "marker.txt"), "utf8").trim() };
  }
}

export const test = base.extend<{ user: AitUser }>({
  user: async ({}, use, testInfo) => {
    // A short home keeps paths such as worktrees on one terminal line, as on a real machine.
    const user = new AitUser(path.join(mkdtempSync(path.join(TEMP_ROOT, "ait-journey-home-")), "home"), testInfo.outputPath());
    await use(user);
    if (user.app && testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach("last-screen", {
        body: await user.window.screenshot(),
        contentType: "image/png",
      });
    }
    await user.quit().catch(() => undefined);
    // The host the app starts can outlive the window; stop only this user's processes.
    try {
      execFileSync("pkill", ["-f", user.home]);
    } catch {}
  },
});

/**
 * Notes a user-experience issue that the journey does not treat as a failure. Observations are
 * listed in the run report for a person to triage.
 */
export function observe(testInfo: TestInfo, description: string) {
  testInfo.annotations.push({ type: "observation", description });
  console.log(`[observation] ${testInfo.title}: ${description}`);
}

export { expect } from "@playwright/test";
