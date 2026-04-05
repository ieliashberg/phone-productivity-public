import test from "node:test";
import assert from "node:assert/strict";
import { createBackgroundTestEnvironment } from "../helpers/background-test-env.mjs";
import { createBrowserRuntimeStub } from "../helpers/fake-browser-runtime.mjs";

test("background ping returns a live instance marker", async () => {
  const environment = await createBackgroundTestEnvironment();

  const response = await environment.dispatchMessage({
    command: "ping",
    traceId: "trace-ping"
  });

  assert.equal(response.ok, true);
  assert.equal(response.traceId, "trace-ping");
  assert.match(response.instanceId, /^background-/);
  assert.match(response.bootedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test("background webhook config normalizes Discord compatibility suffixes", async () => {
  const environment = await createBackgroundTestEnvironment();

  const response = await environment.dispatchMessage({
    command: "setWebhookConfig",
    traceId: "trace-normalize",
    webhookURL: "https://discord.com/api/webhooks/123/token/slack"
  });

  assert.equal(response.ok, true);
  assert.equal(response.normalized, true);
  assert.equal(response.normalizedFromSuffix, "slack");
  assert.equal(response.webhookURL, "https://discord.com/api/webhooks/123/token");

  const stored = await environment.runtimeStub.browser.storage.local.get("discordWebhookURL");
  assert.equal(stored.discordWebhookURL, "https://discord.com/api/webhooks/123/token");
});

test("background returns short-form visibility config from native storage and caches it", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    initialStorage: {
      ytExtShortFormVisibilityConfig: {
        hideYouTubeShorts: true,
        hideInstagramReels: true
      }
    },
    onSendNativeMessage(application, message) {
      assert.equal(application, null);
      if (message.command === "getShortFormVisibilityConfig") {
        return {
          ok: true,
          hideYouTubeShorts: false,
          hideInstagramReels: true
        };
      }

      return {
        ok: false,
        error: `unexpected native command: ${message.command}`
      };
    }
  });
  const environment = await createBackgroundTestEnvironment({
    runtimeStub
  });

  const response = await environment.dispatchMessage({
    command: "getShortFormVisibilityConfig",
    traceId: "trace-short-form-visibility"
  });

  assert.equal(response.ok, true);
  assert.equal(response.traceId, "trace-short-form-visibility");
  assert.equal(response.hideYouTubeShorts, false);
  assert.equal(response.hideInstagramReels, true);
  assert.equal(response.source, "native");

  const stored = await environment.runtimeStub.browser.storage.local.get("ytExtShortFormVisibilityConfig");
  assert.deepEqual(stored.ytExtShortFormVisibilityConfig, {
    hideYouTubeShorts: false,
    hideInstagramReels: true
  });
});

test("background resets stored tracking state when the installed build token changes", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    initialStorage: {
      discordWebhookURL: "https://discord.com/api/webhooks/123/token",
      ytExtDailyTrackingState: {
        dayKey: "2026-03-31",
        dailyYoutubeSeconds: 960,
        dailyShortsCount: 4,
        nextTimeTriggerSeconds: 960,
        nextShortsTriggerCount: 11,
        activeWarning: null,
        lastNotifiedWarningKey: null
      },
      "ytExtDailyTrackingState:instagram": {
        dayKey: "2026-03-31",
        dailyUsageSeconds: 120,
        dailyShortFormCount: 1,
        nextTimeTriggerSeconds: 1800,
        nextShortFormTriggerCount: 1,
        activeWarning: null,
        lastNotifiedWarningKey: null
      },
      "ytExtDailyTrackingHistory:youtube": {
        "2026-03-31": {
          usageSeconds: 960,
          shortFormCount: 4
        }
      },
      ytExtTrackingResetTokenApplied: "build-token-old"
    },
    onSendNativeMessage(application, message) {
      assert.equal(application, null);
      if (message.command === "getTrackingResetConfig") {
        return {
          ok: true,
          trackingResetToken: "build-token-new"
        };
      }

      if (message.command === "clearDashboardSnapshot") {
        return {
          ok: true
        };
      }

      return {
        ok: false,
        error: `unexpected native command: ${message.command}`
      };
    }
  });
  const environment = await createBackgroundTestEnvironment({
    runtimeStub
  });

  const response = await environment.dispatchMessage({
    command: "prepareTrackingStateForCurrentBuild",
    traceId: "trace-tracking-reset"
  });

  assert.equal(response.ok, true);
  assert.equal(response.didResetTracking, true);
  assert.equal(response.previousTrackingResetToken, "build-token-old");
  assert.equal(response.trackingResetToken, "build-token-new");

  const stored = await environment.runtimeStub.browser.storage.local.get([
    "discordWebhookURL",
    "ytExtDailyTrackingState",
    "ytExtDailyTrackingState:instagram",
    "ytExtDailyTrackingHistory:youtube",
    "ytExtTrackingResetTokenApplied"
  ]);
  assert.equal(stored.discordWebhookURL, "https://discord.com/api/webhooks/123/token");
  assert.equal(stored.ytExtDailyTrackingState, null);
  assert.equal(stored["ytExtDailyTrackingState:instagram"], null);
  assert.equal(stored["ytExtDailyTrackingHistory:youtube"], null);
  assert.equal(stored.ytExtTrackingResetTokenApplied, "build-token-new");
  assert.equal(
    runtimeStub.sentNativeMessages.some((entry) => entry.message.command === "clearDashboardSnapshot"),
    true
  );
});

test("background relays dashboard snapshots into native shared storage", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendNativeMessage(application, message) {
      assert.equal(application, null);
      if (message.command === "saveDashboardSnapshot") {
        return {
          ok: true
        };
      }

      return {
        ok: false,
        error: `unexpected native command: ${message.command}`
      };
    }
  });
  const environment = await createBackgroundTestEnvironment({
    runtimeStub
  });

  const response = await environment.dispatchMessage({
    command: "saveDashboardSnapshot",
    traceId: "trace-dashboard-save",
    snapshot: {
      platformId: "all-media",
      dayWindow: 7,
      hasData: true,
      days: []
    }
  });

  assert.equal(response.ok, true);
  assert.equal(response.traceId, "trace-dashboard-save");
  assert.equal(
    runtimeStub.sentNativeMessages.some((entry) => entry.message.command === "saveDashboardSnapshot"),
    true
  );
});

test("background accepts a local relay endpoint and posts webhook payloads to it", async () => {
  const environment = await createBackgroundTestEnvironment();

  const setConfigResponse = await environment.dispatchMessage({
    command: "setWebhookConfig",
    traceId: "trace-relay-config",
    webhookURL: "http://127.0.0.1:8787/discord-relay"
  });

  assert.equal(setConfigResponse.ok, true);
  assert.equal(setConfigResponse.transport, "relay");
  assert.equal(setConfigResponse.validationError, null);

  const violationResponse = await environment.dispatchMessage({
    command: "reportViolation",
    traceId: "trace-relay-violation",
    violationType: "shorts",
    url: "https://m.youtube.com/shorts/abc123",
    occurredAt: "2026-03-30T19:00:00.000Z",
    details: {
      trigger: "warning-continue",
      dailyShortsCount: 1,
      warningReasons: [
        {
          violationType: "shorts",
          triggerValue: 1
        }
      ]
    }
  });

  assert.equal(violationResponse.ok, true);
  assert.equal(violationResponse.transport, "relay");
  assert.equal(environment.fetchHarness.calls.length, 1);
  assert.equal(environment.fetchHarness.calls[0].input, "http://127.0.0.1:8787/discord-relay");

  const relayBody = JSON.parse(environment.fetchHarness.calls[0].init.body);
  assert.equal(relayBody.relayVersion, 1);
  assert.equal(relayBody.violationType, "shorts");
  assert.equal(relayBody.discordPayload.username, "Captain Consequences");
  assert.equal(relayBody.discordPayload.content, "Watched 1 Short today. An inspiring lack of restraint.");
});

test("background prefixes relay notifications with the configured profile name", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendNativeMessage(_application, message) {
      if (message.command === "getWebhookConfig") {
        return {
          ok: true,
          webhookURL: "http://127.0.0.1:8787/discord-relay",
          profileName: "Taylor"
        };
      }

      if (message.command === "appendDebugLog") {
        return {
          ok: true
        };
      }

      return {
        ok: false,
        error: `unexpected native command: ${message.command}`
      };
    }
  });
  const environment = await createBackgroundTestEnvironment({
    runtimeStub
  });

  const violationResponse = await environment.dispatchMessage({
    command: "reportViolation",
    traceId: "trace-relay-profile-name",
    violationType: "shorts",
    url: "https://m.youtube.com/shorts/abc123",
    occurredAt: "2026-03-30T19:00:00.000Z",
    details: {
      trigger: "warning-continue",
      dailyShortsCount: 1,
      warningReasons: [
        {
          violationType: "shorts",
          triggerValue: 1
        }
      ]
    }
  });

  assert.equal(violationResponse.ok, true);
  assert.equal(violationResponse.transport, "relay");
  assert.equal(environment.fetchHarness.calls.length, 1);

  const relayBody = JSON.parse(environment.fetchHarness.calls[0].init.body);
  assert.equal(relayBody.discordPayload.content, "Taylor watched 1 Short today. An inspiring lack of restraint.");
  assert.equal(relayBody.details.profileName, "Taylor");
});

test("background formats Instagram reel violations using platform labels", async () => {
  const environment = await createBackgroundTestEnvironment({
    initialStorage: {
      discordWebhookURL: "https://discord.com/api/webhooks/123/token"
    }
  });

  const response = await environment.dispatchMessage({
    command: "reportViolation",
    traceId: "trace-instagram-reel",
    violationType: "shorts",
    url: "https://www.instagram.com/reel/abc123/",
    occurredAt: "2026-03-30T19:00:00.000Z",
    details: {
      platformId: "instagram",
      platformDisplayName: "Instagram",
      shortFormLabelSingular: "Reel",
      shortFormLabelPlural: "Reels",
      dailyShortFormCount: 1,
      warningReasons: [
        {
          violationType: "shorts",
          triggerValue: 1
        }
      ]
    }
  });

  assert.equal(response.ok, true);
  assert.equal(environment.fetchHarness.calls.length, 1);

  const body = JSON.parse(environment.fetchHarness.calls[0].init.body);
  assert.equal(body.content, "Watched 1 Reel today. An inspiring lack of restraint.");
});

test("background routes generic backend endpoints through native messaging instead of extension fetch", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendNativeMessage(application, message) {
      assert.equal(application, null);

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
  const environment = await createBackgroundTestEnvironment({
    runtimeStub
  });

  const violationResponse = await environment.dispatchMessage({
    command: "reportViolation",
    traceId: "trace-backend-native",
    violationType: "manual-test",
    url: "https://m.youtube.com/watch?v=abc123",
    occurredAt: "2026-03-30T19:00:00.000Z",
    details: {
      source: "background-backend-test"
    }
  });

  assert.equal(violationResponse.ok, true);
  assert.equal(violationResponse.transport, "backend");
  assert.equal(violationResponse.deliveryMethod, "native");
  assert.equal(environment.fetchHarness.calls.length, 0);
  assert.equal(
    runtimeStub.sentNativeMessages.some((entry) => entry.message.command === "reportViolation"),
    true
  );
});

test("background prefers the native app config and refreshes stale extension storage", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendNativeMessage(application, message) {
      assert.equal(application, null);
      assert.equal(message.command, "getWebhookConfig");
      return {
        ok: true,
        webhookURL: "http://127.0.0.1:8787/discord-relay"
      };
    }
  });
  const environment = await createBackgroundTestEnvironment({
    runtimeStub,
    initialStorage: {
      discordWebhookURL: "https://discord.com/api/webhooks/stale/token"
    }
  });

  const configResponse = await environment.dispatchMessage({
    command: "getWebhookConfig",
    traceId: "trace-native-config"
  });

  assert.equal(configResponse.ok, true);
  assert.equal(configResponse.transport, "relay");
  assert.equal(configResponse.source, "native");

  const stored = await environment.runtimeStub.browser.storage.local.get("discordWebhookURL");
  assert.equal(stored.discordWebhookURL, "http://127.0.0.1:8787/discord-relay");
  assert.equal(environment.runtimeStub.sentNativeMessages.length, 1);
});

test("background diagnostics expose the resolved endpoint for local debugging", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendNativeMessage(application, message) {
      assert.equal(application, null);
      assert.equal(message.command, "getWebhookConfig");
      return {
        ok: true,
        webhookURL: "https://notify.example.com/violations"
      };
    }
  });
  const environment = await createBackgroundTestEnvironment({
    runtimeStub
  });

  const response = await environment.dispatchMessage({
    command: "debugTransport",
    traceId: "trace-debug-transport"
  });

  assert.equal(response.ok, true);
  assert.equal(response.resolvedWebhookURL, "https://notify.example.com/violations");
  assert.equal(response.nativeReadOk, true);
  assert.equal(response.nativeWebhookURL, "https://notify.example.com/violations");
  assert.equal(response.nativeReadError, null);
  assert.equal(response.transport, "backend");
  assert.equal(response.source, "native");
  assert.equal(response.validationError, null);
});

test("background setWebhookConfig syncs the normalized webhook into the native app store", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendNativeMessage(application, message) {
      assert.equal(application, null);
      assert.equal(message.command, "saveWebhookConfig");
      assert.equal(message.webhookURL, "https://discord.com/api/webhooks/123/token");
      return {
        ok: true,
        webhookURL: message.webhookURL
      };
    }
  });
  const environment = await createBackgroundTestEnvironment({
    runtimeStub
  });

  const response = await environment.dispatchMessage({
    command: "setWebhookConfig",
    traceId: "trace-native-save",
    webhookURL: "https://discord.com/api/webhooks/123/token/slack"
  });

  assert.equal(response.ok, true);
  assert.equal(response.source, "native");
  assert.equal(response.webhookURL, "https://discord.com/api/webhooks/123/token");

  const stored = await environment.runtimeStub.browser.storage.local.get("discordWebhookURL");
  assert.equal(stored.discordWebhookURL, "https://discord.com/api/webhooks/123/token");
  assert.equal(environment.runtimeStub.sentNativeMessages.length, 1);
});

test("background records extension debug events for notification attempts", async () => {
  const debugEntries = [];
  const runtimeStub = createBrowserRuntimeStub({
    initialStorage: {
      discordWebhookURL: "https://discord.com/api/webhooks/123/token"
    },
    onSendNativeMessage(_application, message) {
      if (message.command === "getWebhookConfig") {
        return {
          ok: false,
          error: "native not configured"
        };
      }

      if (message.command === "appendDebugLog") {
        debugEntries.push(message.entry);
        return {
          ok: true
        };
      }

      return {
        ok: false,
        error: `unexpected native command: ${message.command}`
      };
    }
  });
  const environment = await createBackgroundTestEnvironment({
    runtimeStub
  });

  const response = await environment.dispatchMessage({
    command: "reportViolation",
    traceId: "trace-debug-log",
    violationType: "manual-test",
    url: "https://m.youtube.com/watch?v=abc123",
    title: "Fixture Video",
    occurredAt: "2026-03-30T19:00:00.000Z",
    details: {
      source: "background-debug-log-test"
    }
  });

  assert.equal(response.ok, true);
  assert.equal(debugEntries.some((entry) => entry.event === "notification-config-resolved"), true);
  assert.equal(debugEntries.some((entry) => entry.event === "notification-request-start"), true);
  assert.equal(debugEntries.some((entry) => entry.event === "notification-request-success"), true);
});

test("background prefixes direct Discord notifications with the configured profile name", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendNativeMessage(_application, message) {
      if (message.command === "getWebhookConfig") {
        return {
          ok: true,
          webhookURL: "https://discord.com/api/webhooks/123/token",
          profileName: "Taylor"
        };
      }

      if (message.command === "appendDebugLog") {
        return {
          ok: true
        };
      }

      return {
        ok: false,
        error: `unexpected native command: ${message.command}`
      };
    }
  });
  const environment = await createBackgroundTestEnvironment({
    runtimeStub
  });

  const response = await environment.dispatchMessage({
    command: "reportViolation",
    traceId: "trace-violation",
    violationType: "time",
    url: "https://m.youtube.com/watch?v=abc123",
    title: "Fixture Video",
    occurredAt: "2026-03-27T12:00:00.000Z",
    details: {
      trigger: "warning-continue",
      dailyYoutubeSeconds: 45 * 60,
      warningReasons: [
        {
          violationType: "time",
          triggerValue: 45 * 60
        }
      ]
    }
  });

  assert.equal(response.ok, true);
  assert.equal(response.statusCode, 204);
  assert.equal(environment.fetchHarness.calls.length, 1);

  const [fetchCall] = environment.fetchHarness.calls;
  assert.equal(fetchCall.input, "https://discord.com/api/webhooks/123/token");
  assert.equal(fetchCall.init.method, "POST");

  const body = JSON.parse(fetchCall.init.body);
  assert.equal(body.username, "Captain Consequences");
  assert.equal(body.content, "Taylor hit 45 minutes on YouTube today. Focus was declared missing at the scene.");
});

test("background warning back out closes the sender tab when tabs API is available", async () => {
  const removedTabs = [];
  const environment = await createBackgroundTestEnvironment({
    runtimeStub: createBrowserRuntimeStub({
      tabsApi: {
        async remove(tabId) {
          removedTabs.push(tabId);
        }
      }
    })
  });

  const response = await environment.dispatchMessage({
    command: "backOutWarning",
    traceId: "trace-back-out",
    url: "https://m.youtube.com/shorts/abc123"
  }, {
    tab: {
      id: 37
    }
  });

  assert.equal(response.ok, true);
  assert.equal(response.traceId, "trace-back-out");
  assert.equal(response.navigationHandled, true);
  assert.equal(response.strategy, "close-tab");
  assert.deepEqual(removedTabs, [37]);
});
