import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { loadFixture } from "./fixture-loader.mjs";
import { createBrowserRuntimeStub } from "./fake-browser-runtime.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const EXTENSION_RESOURCES_DIR = path.join(
  ROOT_DIR,
  "PhoneProductivity/PhoneProductivity Extension/Resources"
);
const MANIFEST_PATH = path.join(EXTENSION_RESOURCES_DIR, "manifest.json");

function createConsoleSink(entries) {
  return {
    log: (...args) => entries.push(args),
    warn: (...args) => entries.push(args),
    error: (...args) => entries.push(args)
  };
}

export async function flushDom(window, cycles = 3) {
  for (let index = 0; index < cycles; index += 1) {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  }
}

export async function createContentTestEnvironment({
  fixture = ["youtube", "m-home-shorts-nav.html"],
  url = "https://m.youtube.com/",
  runtimeStub = null,
  debug = true,
  beforeEval = null
} = {}) {
  const html = await loadFixture(...fixture);
  const dom = new JSDOM(html, {
    pretendToBeVisual: true,
    runScripts: "outside-only",
    url
  });
  const manifest = JSON.parse(await fs.readFile(MANIFEST_PATH, "utf8"));
  const scriptSources = await Promise.all(
    manifest.content_scripts[0].js.map((scriptName) =>
      fs.readFile(path.join(EXTENSION_RESOURCES_DIR, scriptName), "utf8")
    )
  );
  const logs = [];
  const { window } = dom;
  const stub = runtimeStub ?? createBrowserRuntimeStub();

  Object.defineProperty(window.document, "visibilityState", {
    configurable: true,
    get() {
      return "visible";
    }
  });

  window.console = createConsoleSink(logs);
  window.browser = stub.browser;
  window.chrome = stub.browser;
  window.__YT_EXT_ENABLE_DEBUG__ = Boolean(debug);
  window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(Date.now()), 0);
  window.cancelAnimationFrame = (timerId) => window.clearTimeout(timerId);

  if (beforeEval) {
    await beforeEval(window);
  }

  for (const scriptSource of scriptSources) {
    window.eval(scriptSource);
  }
  await flushDom(window);

  return {
    cleanup() {
      window.close();
    },
    document: window.document,
    logs,
    runtimeStub: stub,
    window
  };
}
