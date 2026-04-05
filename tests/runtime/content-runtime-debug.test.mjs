import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createBrowserRuntimeStub } from "../helpers/fake-browser-runtime.mjs";
import { createContentTestEnvironment } from "../helpers/dom-test-env.mjs";

const contentScriptPath = new URL("../../PhoneProductivity/PhoneProductivity Extension/Resources/content.js", import.meta.url);

test("content debug API is disabled by default", async () => {
  const environment = await createContentTestEnvironment({
    debug: false
  });

  try {
    assert.equal(environment.window.__YT_EXT_DEBUG__, undefined);
    assert.equal(environment.document.getElementById("yt-ext-page-debug-state"), null);
    assert.equal(environment.document.documentElement.hasAttribute("data-yt-ext-injected"), false);
  } finally {
    environment.cleanup();
  }
});

test("content debug API can ping and inspect the background transport", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      if (message.command === "ping") {
        return {
          ok: true,
          instanceId: "background-test",
          bootedAt: "2026-03-27T12:00:00.000Z",
          traceId: message.traceId
        };
      }

      if (message.command === "debugTransport") {
        return {
          ok: true,
          runtime: "browser",
          storage: "local",
          traceId: message.traceId
        };
      }

      return {
        ok: true,
        traceId: message.traceId
      };
    }
  });
  const environment = await createContentTestEnvironment({
    runtimeStub
  });

  try {
    assert.ok(environment.window.__YT_EXT_DEBUG__);

    const ping = await environment.window.__YT_EXT_DEBUG__.pingBackground();
    const diagnostics = await environment.window.__YT_EXT_DEBUG__.getBackgroundDiagnostics();
    const commands = runtimeStub.sentMessages.map((message) => message.command);

    assert.equal(ping.ok, true);
    assert.equal(diagnostics.ok, true);
    assert.deepEqual(commands.slice(-2), ["ping", "debugTransport"]);
  } finally {
    environment.cleanup();
  }
});

test("content script mirrors debug state into the page DOM for manual Safari inspection", async () => {
  const environment = await createContentTestEnvironment({
    fixture: ["instagram", "home-reels-nav.html"],
    url: "https://www.instagram.com/"
  });

  try {
    const root = environment.document.documentElement;
    const stateNode = environment.document.getElementById("yt-ext-page-debug-state");
    const logsNode = environment.document.getElementById("yt-ext-page-debug-logs");
    const stateSnapshot = JSON.parse(stateNode.textContent);
    const logSnapshot = JSON.parse(logsNode.textContent);

    assert.equal(root.getAttribute("data-yt-ext-injected"), "1");
    assert.equal(root.getAttribute("data-yt-ext-status"), "ready");
    assert.equal(root.getAttribute("data-yt-ext-platform"), "instagram");
    assert.ok(root.getAttribute("data-yt-ext-instance-id"));
    assert.equal(stateSnapshot.platformId, "instagram");
    assert.equal(stateSnapshot.violationState.platformId, "instagram");
    assert.equal(stateSnapshot.trackingPolicy.firstTimeTriggerSeconds, 30 * 60);
    assert.equal(stateSnapshot.instagramNavDiagnostics?.found, true);
    assert.equal(stateSnapshot.instagramNavDiagnostics?.matchedReason, "instagram-nav-link");
    assert.equal(logSnapshot.ok, true);
    assert.equal(
      logSnapshot.logs.some((entry) => entry.message === "content script boot"),
      true
    );
  } finally {
    environment.cleanup();
  }
});

test("content debug API exposes Instagram selector diagnostics for manual inspection", async () => {
  const environment = await createContentTestEnvironment({
    fixture: ["instagram", "home-reels-nav.html"],
    url: "https://www.instagram.com/"
  });

  try {
    const diagnostics = environment.window.__YT_EXT_DEBUG__.getInstagramNavDiagnostics();
    const inspection = environment.window.__YT_EXT_DEBUG__.inspectInstagramReelsSurface();

    assert.equal(diagnostics?.found, true);
    assert.equal(diagnostics?.matchedReason, "instagram-nav-link");
    assert.ok(Array.isArray(diagnostics?.candidates));
    assert.equal(inspection?.found, true);
    assert.equal(inspection?.diagnostics?.matchedReason, "instagram-nav-link");
  } finally {
    environment.cleanup();
  }
});

test("content script duplicate injection is skipped without replacing the debug API", async () => {
  const environment = await createContentTestEnvironment();

  try {
    const originalDebugAPI = environment.window.__YT_EXT_DEBUG__;
    const originalInstance = environment.window.__YT_EXT_DEBUG__.getState().instanceId;
    const scriptSource = await fs.readFile(contentScriptPath, "utf8");

    environment.window.eval(scriptSource);

    assert.equal(environment.window.__YT_EXT_DEBUG__, originalDebugAPI);
    assert.equal(environment.window.__YT_EXT_DEBUG__.getState().instanceId, originalInstance);
    assert.equal(environment.window.__YT_EXT_SCRIPT_ACTIVE__.duplicateInjectionCount, 1);

    const duplicateLog = environment.logs.find((entry) =>
      String(entry[0]).includes("duplicate content script injection skipped")
    );
    assert.ok(duplicateLog);
  } finally {
    environment.cleanup();
  }
});

test("content debug API can request a manual violation report through runtime messaging", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      return {
        ok: true,
        violationType: message.violationType,
        traceId: message.traceId
      };
    }
  });
  const environment = await createContentTestEnvironment({
    runtimeStub
  });

  try {
    const delivered = await environment.window.__YT_EXT_DEBUG__.forceViolation("manual-debug", {
      source: "content-runtime-test"
    });

    assert.equal(delivered, true);
    assert.equal(
      runtimeStub.sentMessages.some((message) => message.command === "reportViolation"),
      true
    );
  } finally {
    environment.cleanup();
  }
});
