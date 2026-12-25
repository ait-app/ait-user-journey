import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
const cwd = path.resolve(import.meta.dirname, "..");
const root = path.dirname(cwd);
const matrix = [...readFileSync(path.join(root, "README.md"), "utf8")
  .matchAll(/^\| \[(J\d+(?:-[AB])?)\]\(journeys\//gm)].map((match) => match[1]);
const documents = readdirSync(path.join(root, "journeys"))
  .flatMap((file) => /^([JE]\d+)-.*\.md$/.exec(file)?.[1] ?? []);
const unique = (values) => [...new Set(values)].sort();
const lab = ["E01", "J15-A", "J15-B", "J17", "J19", "J27", "J28"];

function collect(suite) {
  return [...suite.specs ?? [], ...(suite.suites ?? []).flatMap(collect)];
}

function list(source) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (name.startsWith("AIT_") || name.startsWith("PLAYWRIGHT_JSON_")) delete env[name];
  }
  if (source) env.AIT_SOURCE_DIR = path.join(root, "ait");
  // Listing registers tests without installing a release, starting users or contacting a service.
  const report = JSON.parse(execFileSync(process.execPath,
    [cli, "test", "--list", "--forbid-only", "--reporter=json"], { cwd, env, encoding: "utf8" }));
  assert.deepEqual(report.errors, []);
  return collect(report).map(({ file, title, tests }) => {
    const id = /^([JE]\d+(?:-[AB])?)\s/.exec(title)?.[1];
    assert.ok(id, `Test title must start with a journey ID: ${title}`);
    assert.ok(file.startsWith(id.split("-")[0].toLowerCase() + "-"), file);
    const [entry] = tests;
    assert.ok(["passed", "skipped"].includes(entry.expectedStatus), title);
    if (entry.expectedStatus === "skipped") {
      assert.ok(entry.annotations.some((a) => a.type === "skip" && a.description), title);
    }
    return { id, title, skipped: entry.expectedStatus === "skipped" };
  });
}

test("every documented journey and matrix branch has a Playwright test", () => {
  const specs = list(true);
  assert.deepEqual(unique([...matrix.map((id) => id.split("-")[0]), "E01"]), documents.sort());
  assert.deepEqual(unique(specs.map((item) => item.id)), [...matrix, "E01"].sort());
  assert.equal(unique(specs.map((item) => item.title)).length, specs.length, "test titles must be unique");
  assert.deepEqual(specs.filter((item) => item.skipped).map((item) => item.id).sort(), [...lab].sort());
  // J27 runs its reversible settings check even without the second host.
  assert.ok(specs.some((item) => item.id === "J27" && !item.skipped));
});

test("release-only runs skip only lab cases and the source-built Web Console", () => {
  assert.deepEqual(list(false).filter((item) => item.skipped).map((item) => item.id).sort(),
    [...lab, "J04", "J12", "J20", "J26"].sort());
});
