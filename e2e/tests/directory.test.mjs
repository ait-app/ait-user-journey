import assert from "node:assert/strict";
import test from "node:test";
import { directoryButtonName } from "../support/actions.ts";

test("selects the exact indexed path even when Open this path is absent (Journeys #12)", () => {
  const path = "/tmp/ait-direct-nLCHZf/ait-journey-y2p89u35/demo";
  const option = directoryButtonName(path);
  assert.match(path, option);
  assert.match(path + " Open this path", option);
  assert.doesNotMatch(path + "-other", option);
  assert.doesNotMatch("/tmp/another/demo Open this path", option);
});

test("recognizes a shortened home path and treats path punctuation literally", () => {
  for (const home of ["/Users/tester", "/home/runner"]) {
    const suffix = "/work dir/a+b[0].git";
    const option = directoryButtonName(home + suffix);
    assert.match("~" + suffix + " " + home + suffix, option);
    assert.match("~" + suffix + " Open this path", option);
    assert.doesNotMatch("~" + suffix + " /home/other" + suffix, option);
  }
});
