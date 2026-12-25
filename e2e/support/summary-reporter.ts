import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from "@playwright/test/reporter";

const STATUS: Record<string, string> = {
  passed: "PASS",
  failed: "FAIL",
  timedOut: "TIMEOUT",
  skipped: "NOT_RUN",
  interrupted: "INCONCLUSIVE",
};

function firstLine(text: string | undefined) {
  // Playwright messages carry terminal colours; the summary is plain Markdown.
  return (text ?? "").replace(/\u001b\[[0-9;]*m/g, "").split("\n").find((line) => line.trim())?.trim() ?? "";
}

// A lab may fail during a test.step nested inside a Playwright fixture. Only
// use authored step names, never a locator, secret-bearing URL or API argument.
function firstFailedStep(steps: TestResult["steps"]): string | undefined {
  for (const step of steps) {
    if (step.category === "test.step" && step.error) return step.title;
    const nested = firstFailedStep(step.steps);
    if (nested) return nested;
  }
}

/** Writes runs/journeys-<version>.md: one row per journey, with failures and observations. */
export default class SummaryReporter implements Reporter {
  private rows: string[] = [];
  private findings: string[] = [];
  private lab = Boolean(process.env.AIT_JOURNEY_LAB || process.env.AIT_JOURNEY_CENTER);
  private required = new Set<string>();

  printsToStdio() { return true; }

  onBegin(_config: FullConfig, suite: Suite) {
    if (process.env.AIT_JOURNEY_REQUIRE_RUN === "1") {
      for (const test of suite.allTests()) {
        if (test.expectedStatus !== "skipped") this.required.add(test.title);
      }
    }
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const status = STATUS[result.status] ?? result.status;
    if (result.status !== "skipped") this.required.delete(test.title);
    const detail = result.status === "skipped"
      ? test.annotations.find((entry) => entry.type === "skip")?.description
      : firstFailedStep(result.steps);
    this.rows.push(`| ${test.title} | ${status} | ${detail ?? ""} | ${Math.round(result.duration / 1000)}s |`);
    if (this.lab) console.log(`[${status}] ${test.title} ${detail ?? ""}`);
    for (const error of result.errors) {
      this.findings.push(`- **${test.title}**（FAIL） ${this.lab ? detail ?? "专用环境，省略私密信息" : firstLine(error.message)}`);
    }
    for (const note of test.annotations.filter((entry) => entry.type === "observation")) {
      this.findings.push(`- **${test.title}**（观察）：${note.description}`);
    }
  }

  async onEnd(result: FullResult) {
    const incomplete = result.status === "passed" && this.required.size > 0;
    if (incomplete) {
      for (const title of this.required) this.findings.push(`- **${title}** 应执行却被跳过`);
      console.error("Required journeys were skipped", [...this.required]);
    }
    const version = process.env.AIT_RELEASE_VERSION ?? "unknown";
    const output = path.resolve(import.meta.dirname, "../../runs", `journeys-${version}.md`);
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(
      output,
      [
        `# 用户旅程自动运行 · ${version}`,
        "",
        `运行时间 ${new Date().toISOString()}，总体结果 ${incomplete ? "failed" : result.status}。桌面测试使用${
          process.env.AIT_JOURNEY_REAL_AGENT === "1" ? "真实 CLI" : "脚本替身（e2e/agent/codex）"
        }。直连测试使用脚本替身，在线测试使用测试环境配置的 Agent。`,
        "",
        "| 旅程 | 状态 | 最早偏离步骤或未执行原因 | 用时 |",
        "| --- | --- | --- | --- |",
        ...this.rows,
        "",
        "## 发现",
        "",
        ...(this.findings.length ? this.findings : ["无。"]),
        "",
      ].join("\n"),
    );
    console.log(`[summary] ${output}`);
    if (incomplete) return { status: "failed" as const };
  }
}
