import assert from "node:assert/strict";
import test from "node:test";

import {
  isTrustedRendererNavigation,
  shouldPreventRendererNavigation,
} from "./renderer-navigation.ts";

const remote = "https://release-v4-4-2-mi-18.launcher.example/";
const file =
  "file:///C:/Program%20Files/Hydra/resources/app.asar/out/renderer/index.html";

test("allows same-origin remote navigation and rejects other origins", () => {
  assert.equal(
    isTrustedRendererNavigation(remote, `${remote}#/settings/plugins`),
    true
  );
  assert.equal(
    isTrustedRendererNavigation(remote, "https://launcher.example/"),
    false
  );
  assert.equal(
    isTrustedRendererNavigation(remote, "https://evil.example/"),
    false
  );
});

test("allows only the loaded file itself and ignores Windows path casing", () => {
  assert.equal(
    isTrustedRendererNavigation(
      file,
      file.replace("/Hydra/", "/hydra/"),
      "win32"
    ),
    true
  );
  assert.equal(isTrustedRendererNavigation(file, file, "linux"), true);
  assert.equal(
    isTrustedRendererNavigation(
      file,
      file.replace("index.html", "other.html"),
      "win32"
    ),
    false
  );
  assert.equal(
    isTrustedRendererNavigation(file, "https://evil.example/", "win32"),
    false
  );
});

test("allows redirects during the initial load only", () => {
  assert.equal(
    shouldPreventRendererNavigation(
      "https://release.launcher.example/",
      "https://cdn.launcher.example/",
      true
    ),
    false
  );
  assert.equal(
    shouldPreventRendererNavigation(
      "https://release.launcher.example/",
      "https://cdn.launcher.example/",
      false
    ),
    true
  );
});

test("rejects a malformed navigation target", () => {
  assert.equal(isTrustedRendererNavigation(remote, "not a url"), false);
  assert.equal(isTrustedRendererNavigation("", remote), false);
});
