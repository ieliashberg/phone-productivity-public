import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createBrowserRuntimeStub } from "./fake-browser-runtime.mjs";
import { createFetchStub } from "./fake-fetch.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BACKGROUND_SCRIPT_PATH = path.join(
  ROOT_DIR,
  "PhoneProductivity/PhoneProductivity Extension/Resources/background.js"
);

function createConsoleSink(entries) {
  return {
    log: (...args) => entries.push(args),
    warn: (...args) => entries.push(args),
    error: (...args) => entries.push(args)
  };
}

export async function createBackgroundTestEnvironment({
  runtimeStub = null,
  fetchStub = null,
  initialStorage = {}
} = {}) {
  const stub = runtimeStub ?? createBrowserRuntimeStub({
    initialStorage
  });
  const fetchHarness = fetchStub ?? createFetchStub();
  const logs = [];
  const scriptSource = await fs.readFile(BACKGROUND_SCRIPT_PATH, "utf8");
  const context = vm.createContext({});

  context.URL = URL;
  context.JSON = JSON;
  context.console = createConsoleSink(logs);
  context.fetch = fetchHarness.fetch;
  context.setTimeout = setTimeout;
  context.clearTimeout = clearTimeout;
  context.navigator = {
    userAgent: "node-test"
  };
  context.browser = stub.browser;
  context.chrome = stub.browser;
  context.globalThis = context;

  new vm.Script(scriptSource, {
    filename: BACKGROUND_SCRIPT_PATH
  }).runInContext(context);

  return {
    context,
    dispatchMessage(message, sender = {}) {
      return stub.dispatchToListener(message, sender);
    },
    fetchHarness,
    logs,
    runtimeStub: stub
  };
}
