import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createFetchStub } from "../helpers/fake-fetch.mjs";
import { handleRelayRequest } from "../../scripts/discord-relay-lib.mjs";

async function makeLogPath() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "discord-relay-test-"));
  return path.join(tempDir, "events.ndjson");
}

test("relay logs a raw Discord payload without forwarding when no Discord webhook is configured", async () => {
  const logPath = await makeLogPath();

  const response = await handleRelayRequest({
    method: "POST",
    pathname: "/discord-relay",
    rawBody: JSON.stringify({
      username: "Captain Consequences",
      content: "Captain Consequences test webhook from iPhone app"
    }),
    logPath,
    receivedAt: "2026-03-30T20:00:00.000Z"
  });

  assert.equal(response.statusCode, 200);

  const logLines = (await fs.readFile(logPath, "utf8")).trim().split("\n");
  assert.equal(logLines.length, 1);

  const event = JSON.parse(logLines[0]);
  assert.equal(event.kind, "raw-discord-payload");
  assert.equal(event.username, "Captain Consequences");
  assert.equal(event.content, "Captain Consequences test webhook from iPhone app");
});

test("relay forwards structured extension events to Discord when a forward webhook is configured", async () => {
  const logPath = await makeLogPath();
  const fetchHarness = createFetchStub({
    status: 204
  });

  const response = await handleRelayRequest({
    method: "POST",
    pathname: "/discord-relay",
    rawBody: JSON.stringify({
      relayVersion: 1,
      source: "phone-productivity-extension",
      violationType: "shorts",
      url: "https://m.youtube.com/shorts/abc123",
      occurredAt: "2026-03-30T20:01:00.000Z",
      details: {
        trigger: "warning-continue"
      },
      discordPayload: {
        username: "Captain Consequences",
        content: "Watched 1 Short today. An inspiring lack of restraint."
      }
    }),
    logPath,
    discordWebhookURL: "https://discord.com/api/webhooks/123/token",
    fetchImpl: fetchHarness.fetch,
    receivedAt: "2026-03-30T20:01:05.000Z"
  });

  assert.equal(response.statusCode, 200);
  assert.equal(fetchHarness.calls.length, 1);
  assert.equal(fetchHarness.calls[0].input, "https://discord.com/api/webhooks/123/token");

  const forwardedBody = JSON.parse(fetchHarness.calls[0].init.body);
  assert.equal(forwardedBody.username, "Captain Consequences");
  assert.equal(forwardedBody.content, "Watched 1 Short today. An inspiring lack of restraint.");

  const logLines = (await fs.readFile(logPath, "utf8")).trim().split("\n");
  const event = JSON.parse(logLines[0]);
  assert.equal(event.kind, "extension-violation");
  assert.equal(event.violationType, "shorts");
  assert.equal(event.details.trigger, "warning-continue");
});
