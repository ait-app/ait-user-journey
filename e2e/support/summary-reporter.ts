import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter";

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

/** Writes runs/journeys-<version>.md: one row per journey, with failures and observations. */
export default class SummaryReporter implements Reporter {
  private rows: string[] = [];
  private findings: string[] = [];

  onTestEnd(test: TestCase, result: TestResult) {
    const status = STATUS[result.status] ?? result.status;
    const detail = result.status === "skipped"
      ? test.annotations.find((entry) => entry.type === "skip")?.description
      : result.steps.find((step) => step.error)?.title;
    this.rows.push(`| ${test.title} | ${status} | ${detail ?? ""} | ${Math.round(result.duration / 1000)}s |`);
    for (const error of result.errors) {
      this.findings.push(`- **${test.title}**（FAIL）：${firstLine(error.message)}`);
    }
    for (const note of test.annotations.filter((entry) => entry.type === "observation")) {
      this.findings.push(`- **${test.title}**（观察）：${note.description}`);
    }
  }

  onEnd(result: FullResult) {
    const version = process.env.AIT_RELEASE_VERSION ?? "unknown";
    const output = path.resolve(import.meta.dirname, "../../runs", `journeys-${version}.md`);
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(
      output,
      [
        `# 用户旅程自动运行 · ${version}`,
        "",
        `运行时间 ${new Date().toISOString()}，总体结果 ${result.status}。桌面测试使用${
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
  }
}
