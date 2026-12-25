import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import SummaryReporter from "../support/summary-reporter.ts";

function report(t) {
  const id = "report-test-" + randomUUID();
  const file = path.resolve(import.meta.dirname, "../../runs/journeys-" + id + ".md");
  process.env.AIT_RELEASE_VERSION = id;
  process.env.AIT_JOURNEY_REQUIRE_RUN = "1";
  t.after(() => rmSync(file, { force: true }));
  return { reporter: new SummaryReporter(), text: () => readFileSync(file, "utf8") };
}

const required = { title: "J01 example", expectedStatus: "passed", annotations: [] };
const skipped = { status: "skipped", duration: 0, errors: [], steps: [] };

test("CI fails closed if a required case is skipped during execution", async (t) => {
  const { reporter, text } = report(t);
  reporter.onBegin({}, { allTests: () => [required] });
  reporter.onTestEnd(required, skipped);
  assert.deepEqual(await reporter.onEnd({ status: "passed" }), { status: "failed" });
  assert.match(text(), /应执行却被跳过/);
});

test("declared lab skips are reported as NOT_RUN with the prerequisite", async (t) => {
  const { reporter, text } = report(t);
  const optional = { title: "J15-A example", expectedStatus: "skipped", annotations: [{ type: "skip", description: "device required" }] };
  reporter.onBegin({}, { allTests: () => [optional] });
  reporter.onTestEnd(optional, skipped);
  assert.equal(await reporter.onEnd({ status: "passed" }), undefined);
  assert.match(text(), /NOT_RUN .*device required/);
});

test("a lab setup failure names the step without leaking private action arguments", async (t) => {
  process.env.AIT_JOURNEY_CENTER = "http://127.0.0.1:8080";
  const { reporter, text } = report(t);
  const error = { message: "private-example" };
  reporter.onBegin({}, { allTests: () => [required] });
  reporter.onTestEnd(required, {
    status: "failed", duration: 20, errors: [error],
    steps: [{ category: "fixture", title: "fixture", steps: [{
      category: "test.step", title: "准备群组", error, steps: [
        { category: "pw:api", title: "private-example", error, steps: [] },
      ],
    }] }],
  });
  await reporter.onEnd({ status: "failed" });
  assert.match(text(), /FAIL .*准备群组/);
  assert.doesNotMatch(text(), /private-example/);
});
