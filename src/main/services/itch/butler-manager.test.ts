import assert from "node:assert/strict";
import test from "node:test";

import { getButlerChannel, getButlerExecutableName } from "./butler-channel.ts";

test("selects the official Butler channel for each platform", () => {
  assert.equal(getButlerChannel("win32", "x64"), "windows-amd64");
  assert.equal(getButlerChannel("linux", "x64"), "linux-amd64");
  assert.equal(getButlerChannel("linux", "arm64"), "linux-arm64");
  assert.equal(getButlerChannel("darwin", "arm64"), "darwin-arm64");
  assert.equal(getButlerChannel("freebsd", "x64"), "linux-amd64");
});

test("uses the Windows executable suffix only where needed", () => {
  assert.equal(getButlerExecutableName("win32"), "butler.exe");
  assert.equal(getButlerExecutableName("linux"), "butler");
  assert.equal(getButlerExecutableName("darwin"), "butler");
});
