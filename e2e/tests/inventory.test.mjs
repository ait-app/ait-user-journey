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
const external = ["E01", "J15-A", "J15-B", "J17"];
// Count every independent case, including both group permission levels.
const lab = [...external, "J19", "J27", "J28", "J28"];

function collect(suite) {
  return [...suite.specs ?? [], ...(suite.suites ?? []).flatMap(collect)];
}

function list(source, center = false) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (name.startsWith("AIT_") || name.startsWith("PLAYWRIGHT_JSON_")) delete env[name];
  }
  if (source) env.AIT_SOURCE_DIR = path.join(root, "ait");
  if (center) env.AIT_JOURNEY_CENTER = "http://127.0.0.1:8080";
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
  // An extra lab-only case or a second UI must never displace a required CI case.
  const required = matrix.filter((id) => ![...external, "J19", "J28"].includes(id));
  assert.deepEqual(specs.filter((item) => !item.skipped).map((item) => item.id).sort(),
    [...required, "J02-A", "J02-B", "J16-B", "J21", "J26"].sort());
});

test("a local sharing service unlocks both group cases, sharing and peer delegation", () => {
  const specs = list(false, true);
  assert.deepEqual(specs.filter((item) => item.skipped).map((item) => item.id).sort(), [...external].sort());
  assert.equal(specs.filter((item) => item.id === "J28" && !item.skipped).length, 2);
});

test("release-only runs skip only lab cases and the source-built Web Console", () => {
  assert.deepEqual(list(false).filter((item) => item.skipped).map((item) => item.id).sort(),
    [...lab, "J04", "J12", "J20", "J26"].sort());
});
