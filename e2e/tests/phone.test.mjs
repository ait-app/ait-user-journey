import assert from "node:assert/strict";
import test from "node:test";
import { Phone, nativeText, nativeAction } from "../support/phone.ts";

const setup = {
  platform: "android", appId: "test.ait", sessionUrl: "http://127.0.0.1:4723/session/test-session",
  permission: "//switch", lockScreen: "//clock", notification: "//approval",
  control: "control", target: "target", host: "host",
};

test("device checks require a local session and distinct workspaces", () => {
  assert.doesNotThrow(() => new Phone(setup));
  for (const sessionUrl of ["https://other.test/session/1", "http://127.0.0.1:4723/session",
    setup.sessionUrl + "/actions", setup.sessionUrl + "?session=2"]) {
    assert.throws(() => new Phone({ ...setup, sessionUrl }), /loopback/);
  }
  for (const field of ["appId", "control", "host", "permission", "lockScreen", "notification"]) {
    assert.throws(() => new Phone({ ...setup, [field]: "" }), /Incomplete/);
  }
  assert.throws(() => new Phone({ ...setup, target: setup.control }), /identical/);
  assert.throws(() => nativeText('" or true()'), /screen label/);
  assert.throws(() => nativeAction('Deny" or true()'), /screen label/);
  assert.doesNotMatch(nativeAction("Deny"), /contains/);
  assert.throws(() => new Phone({ ...setup, backToControl: [] }), /Incomplete/);
});
