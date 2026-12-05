import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { createPluginBootstrap } from "./plugin-bootstrap.ts";

const createContext = () => {
  const calls: { method: string; params: unknown }[] = [];
  let nextResult: unknown = { ok: true };
  const context = vm.createContext(
    {
      __hydraInvoke: (
        method: string,
        paramsJson: string,
        resolve: (json: string) => void
      ) => {
        calls.push({ method, params: JSON.parse(paramsJson) });
        resolve(JSON.stringify(nextResult));
      },
      __hydraRegister: () => null,
      __hydraRegisterSave: () => null,
      __hydraLog: () => {},
    },
    { codeGeneration: { strings: false, wasm: false } }
  );
  new vm.Script(
    createPluginBootstrap("org.hydra.test", "1.2.3", "linux", "x64")
  ).runInContext(context);
  return {
    context,
    calls,
    setResult: (value: unknown) => (nextResult = value),
  };
};

test("publishes the plugin identity and bridge without host globals", () => {
  const { context } = createContext();
  assert.equal(vm.runInContext("hydra.id", context), "org.hydra.test");
  assert.equal(vm.runInContext("hydra.version", context), "1.2.3");
  assert.equal(vm.runInContext("hydra.platform", context), "linux");
  assert.equal(vm.runInContext("hydra.arch", context), "x64");
  assert.equal(vm.runInContext("typeof __hydraInvoke", context), "undefined");
  assert.equal(vm.runInContext("typeof __hydraRegister", context), "undefined");
  assert.equal(
    vm.runInContext("typeof __hydraRegisterSave", context),
    "undefined"
  );
  assert.equal(vm.runInContext("typeof __hydraLog", context), "undefined");
});

test("does not expose a host Function constructor through the bridge", () => {
  const { context } = createContext();
  assert.throws(
    () => vm.runInContext("hydra.log.constructor('return process')()", context),
    /code generation|not a function|undefined/i
  );
  assert.throws(
    () =>
      vm.runInContext(
        "hydra.storage.get.constructor('return process')()",
        context
      ),
    /code generation|not a function|undefined/i
  );
});

test("reads schema settings through the capability bridge", async () => {
  const { context, calls, setResult } = createContext();
  setResult({ region: "eu" });
  const result = await vm.runInContext("hydra.settings.get()", context);
  assert.deepEqual(calls, [{ method: "settings.get", params: {} }]);
  assert.equal(JSON.stringify(result), JSON.stringify({ region: "eu" }));
});

test("exposes job download and extraction through the capability bridge", async () => {
  const { context, calls, setResult } = createContext();
  setResult({ bytes: 12 });
  await vm.runInContext(
    "hydra.provider.jobs.download('job-1', { url: 'https://example.com/a.zip', path: 'a.zip' })",
    context
  );
  assert.deepEqual(calls, [
    {
      method: "provider.job.download",
      params: {
        jobId: "job-1",
        url: "https://example.com/a.zip",
        path: "a.zip",
      },
    },
  ]);
});

test("serializes capability calls as JSON primitives", async () => {
  const { context, calls, setResult } = createContext();
  setResult({ name: "test" });
  const result = await vm.runInContext("hydra.storage.get('key')", context);
  assert.deepEqual(calls, [{ method: "storage.get", params: { key: "key" } }]);
  assert.equal(JSON.stringify(result), '{"name":"test"}');
});
