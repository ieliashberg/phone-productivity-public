import test from "node:test";
import assert from "node:assert/strict";
import { createBackgroundTestEnvironment } from "../helpers/background-test-env.mjs";
import { createContentTestEnvironment } from "../helpers/dom-test-env.mjs";
import { createBrowserRuntimeStub } from "../helpers/fake-browser-runtime.mjs";

const SECOND_TIME_TRIGGER_SECONDS = 45 * 60;

test("content warning continue flow completes a mocked notification transport end to end", async () => {
  const runtimeStub = createBrowserRuntimeStub();
  const background = await createBackgroundTestEnvironment({
    runtimeStub
  });
  const content = await createContentTestEnvironment({
    runtimeStub,
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123"
  });

  try {
    const setConfigResponse = await content.window.__YT_EXT_DEBUG__.setWebhookConfig(
      "https://discord.com/api/webhooks/123/token"
    );
    assert.equal(setConfigResponse.ok, true);

    const forced = await content.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();
    const warningState = content.window.__YT_EXT_DEBUG__.getWarningState();
    const continueResponse = await content.window.__YT_EXT_DEBUG__.continueWarning();
    const trackingState = await content.window.__YT_EXT_DEBUG__.getDailyTrackingState();

    assert.equal(forced.activatedReason?.violationType, "time");
    assert.equal(warningState.visible, true);
    assert.equal(continueResponse.ok, true);
    assert.equal(background.fetchHarness.calls.length, 1);
    assert.equal(trackingState.activeWarning, null);
    assert.equal(trackingState.nextTimeTriggerSeconds, SECOND_TIME_TRIGGER_SECONDS);

    const [fetchCall] = background.fetchHarness.calls;
    const body = JSON.parse(fetchCall.init.body);

    assert.equal(body.username, "Captain Consequences");
    assert.equal(body.content, "Spent 30 minutes on YouTube today. Productivity was not selected.");
  } finally {
    content.cleanup();
  }
});

test("content warning back out flow closes the active tab through the background runtime", async () => {
  const removedTabs = [];
  const runtimeStub = createBrowserRuntimeStub({
    tabsApi: {
      async query() {
        return [{
          id: 91,
          active: true
        }];
      },
      async remove(tabId) {
        removedTabs.push(tabId);
      }
    }
  });
  const background = await createBackgroundTestEnvironment({
    runtimeStub
  });
  const content = await createContentTestEnvironment({
    runtimeStub,
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc123",
    beforeEval(window) {
      window.__historyBackCount = 0;
      Object.defineProperty(window.history, "back", {
        configurable: true,
        value() {
          window.__historyBackCount += 1;
        }
      });
    }
  });

  try {
    await content.window.__YT_EXT_DEBUG__.runViolationPass("smoke-back-out");
    const response = await content.window.__YT_EXT_DEBUG__.backOutWarning();
    const trackingState = await content.window.__YT_EXT_DEBUG__.getDailyTrackingState();

    assert.equal(response.ok, true);
    assert.equal(response.strategy, "close-tab");
    assert.deepEqual(removedTabs, [91]);
    assert.equal(content.window.__historyBackCount, 0);
    assert.equal(background.fetchHarness.calls.length, 0);
    assert.equal(trackingState.activeWarning, null);
  } finally {
    content.cleanup();
  }
});

test("content warning continue can use an app-backed backend endpoint through native messaging", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendNativeMessage(_application, message) {
      if (message.command === "getWebhookConfig") {
        return {
          ok: true,
          webhookURL: "https://notify.example.com/violations"
        };
      }

      if (message.command === "appendDebugLog") {
        return {
          ok: true
        };
      }

      if (message.command === "reportViolation") {
        return {
          ok: true,
          statusCode: 202
        };
      }

      return {
        ok: false,
        error: `unexpected native command: ${message.command}`
      };
    }
  });
  const background = await createBackgroundTestEnvironment({
    runtimeStub
  });
  const content = await createContentTestEnvironment({
    runtimeStub,
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123"
  });

  try {
    const forced = await content.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();
    const continueResponse = await content.window.__YT_EXT_DEBUG__.continueWarning();
    const trackingState = await content.window.__YT_EXT_DEBUG__.getDailyTrackingState();

    assert.equal(forced.activatedReason?.violationType, "time");
    assert.equal(continueResponse.ok, true);
    assert.equal(continueResponse.response?.transport, "backend");
    assert.equal(continueResponse.response?.deliveryMethod, "native");
    assert.equal(background.fetchHarness.calls.length, 0);
    assert.equal(trackingState.activeWarning, null);

    const nativeReport = runtimeStub.sentNativeMessages.find((entry) => entry.message.command === "reportViolation");
    assert.equal(Boolean(nativeReport), true);
    assert.equal(nativeReport?.message.violationType, "time");
    assert.equal(nativeReport?.message.details.trigger, "warning-continue");
  } finally {
    content.cleanup();
  }
});
