import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { handleRelayRequest } from "../../scripts/discord-relay-lib.mjs";
import { createBackgroundTestEnvironment } from "../helpers/background-test-env.mjs";
import { createContentTestEnvironment } from "../helpers/dom-test-env.mjs";
import { createBrowserRuntimeStub } from "../helpers/fake-browser-runtime.mjs";

async function createRelayFetch(logPath) {
  const events = [];

  return {
    events,
    fetch: async (input, init = {}) => {
      const response = await handleRelayRequest({
        method: init.method || "POST",
        pathname: new URL(String(input)).pathname,
        rawBody: String(init.body || ""),
        logPath,
        receivedAt: "2026-03-30T20:30:00.000Z"
      });
      const responseBody = response.body;
      const parsedBody = JSON.parse(responseBody);
      if (parsedBody.logged) {
        const logLines = (await fs.readFile(logPath, "utf8")).trim().split("\n");
        events.splice(0, events.length, ...logLines.filter(Boolean).map((line) => JSON.parse(line)));
      }

      return {
        ok: response.statusCode >= 200 && response.statusCode < 300,
        status: response.statusCode,
        async json() {
          return parsedBody;
        },
        async text() {
          return responseBody;
        },
        headers: {
          get() {
            return null;
          }
        }
      };
    }
  };
}

test("content warning continue flow reaches the Discord relay handler end to end", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "discord-relay-smoke-"));
  const logPath = path.join(tempDir, "relay.jsonl");
  const relayFetch = await createRelayFetch(logPath);
  const relayURL = "http://127.0.0.1:8787/discord-relay";
  const runtimeStub = createBrowserRuntimeStub({
    initialStorage: {
      discordWebhookURL: relayURL
    }
  });
  await createBackgroundTestEnvironment({
    runtimeStub,
    fetchStub: relayFetch
  });
  const content = await createContentTestEnvironment({
    runtimeStub,
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123"
  });

  try {
    const diagnostics = await content.window.__YT_EXT_DEBUG__.getBackgroundDiagnostics();
    const forced = await content.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();
    const continueResponse = await content.window.__YT_EXT_DEBUG__.continueWarning();

    assert.equal(diagnostics.ok, true);
    assert.equal(diagnostics.transport, "relay");
    assert.equal(forced.activatedReason?.violationType, "time");
    assert.equal(continueResponse.ok, true);
    assert.equal(relayFetch.events.length, 1);
    assert.equal(relayFetch.events[0].details.trigger, "warning-continue");
    assert.equal(relayFetch.events[0].url, "https://m.youtube.com/watch?v=abc123");

    const logText = await fs.readFile(logPath, "utf8");
    assert.match(logText, /warning-continue/);
  } finally {
    content.cleanup();
  }
});
