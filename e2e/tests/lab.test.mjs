import assert from "node:assert/strict";
import test from "node:test";
import { labOrigin } from "../support/lab.ts";

test("prepared login states are limited to disposable origins", () => {
  assert.equal(labOrigin("http://127.0.0.1:8321/session"), "http://127.0.0.1:8321");
  assert.equal(labOrigin("https://hub.ait.test/dash/groups/team"), "https://hub.ait.test");
  for (const url of ["http://app.ait.test", "https://app.ait.test.example.org", "https://example.com",
    "https://name@hub.ait.test", "http://localhost.example.org", "file:///tmp/login.html"]) {
    assert.throws(() => labOrigin(url), /isolated/);
  }
});
