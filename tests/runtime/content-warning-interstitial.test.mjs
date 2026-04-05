import test from "node:test";
import assert from "node:assert/strict";
import { createBrowserRuntimeStub } from "../helpers/fake-browser-runtime.mjs";
import { createContentTestEnvironment, flushDom } from "../helpers/dom-test-env.mjs";

const FIRST_TIME_TRIGGER_SECONDS = 30 * 60;
const SECOND_TIME_TRIGGER_SECONDS = 45 * 60;

function getReportViolationMessages(runtimeStub) {
  return runtimeStub.sentMessages.filter((message) => message.command === "reportViolation");
}

function createCombinedWarning(dayKey) {
  return {
    warningKey: `${dayKey}:shorts:1|${dayKey}:time:${FIRST_TIME_TRIGGER_SECONDS}`,
    status: "warning",
    triggeredAt: `${dayKey}T10:02:00.000Z`,
    reasons: [
      {
        violationType: "time",
        triggerValue: FIRST_TIME_TRIGGER_SECONDS,
        violationKey: `${dayKey}:time:${FIRST_TIME_TRIGGER_SECONDS}`
      },
      {
        violationType: "shorts",
        triggerValue: 1,
        violationKey: `${dayKey}:shorts:1`
      }
    ]
  };
}

test("crossing a Shorts threshold renders the warning interstitial without notifying", async () => {
  const runtimeStub = createBrowserRuntimeStub();
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc123",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-warning-visible");
    await flushDom(environment.window);

    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();

    assert.equal(warningState.visible, true);
    assert.equal(warningState.domVisible, true);
    assert.equal(warningState.activeWarning?.reasons?.[0]?.violationType, "shorts");
    assert.equal(warningState.kickerText, "YouTube");
    assert.equal(warningState.titleText, "Time to stop");
    assert.equal(warningState.bodyText, "Are you sure you want to start watching shorts?");
    assert.equal(
      warningState.metaText,
      "Continue once. Next warning at 10 Shorts."
    );
    assert.equal(getReportViolationMessages(runtimeStub).length, 0);
  } finally {
    environment.cleanup();
  }
});

test("a visible Shorts warning pauses the Shorts video while the interstitial is up", async () => {
  const runtimeStub = createBrowserRuntimeStub();
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc123",
    runtimeStub,
    beforeEval(window) {
      const player = window.document.querySelector("ytm-reel-player-renderer");
      const video = window.document.createElement("video");
      let paused = false;
      let pauseCalls = 0;
      let playCalls = 0;

      Object.defineProperty(video, "paused", {
        configurable: true,
        get() {
          return paused;
        }
      });

      video.pause = () => {
        paused = true;
        pauseCalls += 1;
      };
      video.play = () => {
        paused = false;
        playCalls += 1;
        return Promise.resolve();
      };
      player?.appendChild(video);
      window.__warningVideoDebug = {
        get paused() {
          return paused;
        },
        get pauseCalls() {
          return pauseCalls;
        },
        get playCalls() {
          return playCalls;
        }
      };
    }
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-warning-pause");
    await flushDom(environment.window);

    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();

    assert.equal(warningState.visible, true);
    assert.equal(environment.window.__warningVideoDebug.paused, true);
    assert.equal(environment.window.__warningVideoDebug.pauseCalls >= 1, true);
  } finally {
    environment.cleanup();
  }
});

test("a visible Shorts warning re-pauses the same video if YouTube resumes it", async () => {
  const runtimeStub = createBrowserRuntimeStub();
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc123",
    runtimeStub,
    beforeEval(window) {
      const player = window.document.querySelector("ytm-reel-player-renderer");
      const video = window.document.createElement("video");
      let paused = false;
      let pauseCalls = 0;

      Object.defineProperty(video, "paused", {
        configurable: true,
        get() {
          return paused;
        }
      });

      video.pause = () => {
        paused = true;
        pauseCalls += 1;
      };
      video.play = () => {
        paused = false;
        return Promise.resolve();
      };

      player?.appendChild(video);
      window.__warningRepauseDebug = {
        get paused() {
          return paused;
        },
        get pauseCalls() {
          return pauseCalls;
        },
        resume() {
          paused = false;
        }
      };
    }
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-warning-repause");
    await flushDom(environment.window);

    assert.equal(environment.window.__warningRepauseDebug.paused, true);
    const initialPauseCalls = environment.window.__warningRepauseDebug.pauseCalls;

    environment.window.__warningRepauseDebug.resume();
    await new Promise((resolve) => environment.window.setTimeout(resolve, 300));
    await flushDom(environment.window);

    assert.equal(environment.window.__warningRepauseDebug.paused, true);
    assert.equal(environment.window.__warningRepauseDebug.pauseCalls > initialPauseCalls, true);
  } finally {
    environment.cleanup();
  }
});

test("a visible Shorts warning keeps pausing videos that appear after the interstitial is shown", async () => {
  const runtimeStub = createBrowserRuntimeStub();
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc123",
    runtimeStub,
    beforeEval(window) {
      const player = window.document.querySelector("ytm-reel-player-renderer");
      window.__warningDynamicVideoDebug = {
        paused: false,
        pauseCalls: 0
      };
      window.__attachWarningVideo = () => {
        const video = window.document.createElement("video");
        let paused = false;
        let pauseCalls = 0;

        Object.defineProperty(video, "paused", {
          configurable: true,
          get() {
            return paused;
          }
        });

        video.pause = () => {
          paused = true;
          pauseCalls += 1;
          window.__warningDynamicVideoDebug.paused = paused;
          window.__warningDynamicVideoDebug.pauseCalls = pauseCalls;
        };
        video.play = () => {
          paused = false;
          window.__warningDynamicVideoDebug.paused = paused;
          return Promise.resolve();
        };

        player?.appendChild(video);
        window.__warningDynamicVideoDebug.paused = paused;
        window.__warningDynamicVideoDebug.pauseCalls = pauseCalls;
      };
    }
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-warning-pause-dynamic");
    await flushDom(environment.window);

    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();
    assert.equal(warningState.visible, true);

    environment.window.__attachWarningVideo();
    await new Promise((resolve) => environment.window.setTimeout(resolve, 300));
    await flushDom(environment.window);

    assert.equal(environment.window.__warningDynamicVideoDebug.paused, true);
    assert.equal(environment.window.__warningDynamicVideoDebug.pauseCalls >= 1, true);
  } finally {
    environment.cleanup();
  }
});

test("backing out requests navigation and does not send a notification", async () => {
  const runtimeStub = createBrowserRuntimeStub();
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc123",
    runtimeStub,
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
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-warning-back-out");
    await flushDom(environment.window);

    const response = await environment.window.__YT_EXT_DEBUG__.backOutWarning();
    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();

    assert.equal(response.ok, true);
    assert.equal(response.navigationRequested, true);
    assert.equal(response.strategy, "history-back");
    assert.equal(environment.window.__historyBackCount, 1);
    assert.equal(getReportViolationMessages(runtimeStub).length, 0);
    assert.equal(trackingState.activeWarning, null);
    assert.equal(trackingState.lastNotifiedWarningKey, null);
  } finally {
    environment.cleanup();
  }
});

test("backing out prefers a background tab close when available", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      if (message.command === "backOutWarning") {
        return {
          ok: true,
          navigationHandled: true,
          strategy: "close-tab",
          tabId: 91,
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
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc123",
    runtimeStub,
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
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-warning-back-out-background");
    await flushDom(environment.window);

    const response = await environment.window.__YT_EXT_DEBUG__.backOutWarning();
    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();

    assert.equal(response.ok, true);
    assert.equal(response.navigationRequested, true);
    assert.equal(response.strategy, "close-tab");
    assert.equal(environment.window.__historyBackCount, 0);
    assert.equal(
      runtimeStub.sentMessages.some((message) => message.command === "backOutWarning"),
      true
    );
    assert.equal(getReportViolationMessages(runtimeStub).length, 0);
    assert.equal(trackingState.activeWarning, null);
    assert.equal(trackingState.lastNotifiedWarningKey, null);
  } finally {
    environment.cleanup();
  }
});

test("continuing after a warning sends one notification and advances the next time trigger", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      return {
        ok: true,
        traceId: message.traceId
      };
    }
  });
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123",
    runtimeStub
  });

  try {
    const forced = await environment.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();
    const response = await environment.window.__YT_EXT_DEBUG__.continueWarning();
    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();
    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const reportMessages = getReportViolationMessages(runtimeStub);

    assert.equal(forced.activatedReason?.violationType, "time");
    assert.equal(response.ok, true);
    assert.equal(reportMessages.length, 1);
    assert.equal(reportMessages[0].details.trigger, "warning-continue");
    assert.deepEqual(
      JSON.parse(JSON.stringify(reportMessages[0].details.warningReasons)),
      [{
        violationType: "time",
        triggerValue: FIRST_TIME_TRIGGER_SECONDS,
        violationKey: `${trackingState.dayKey}:time:${FIRST_TIME_TRIGGER_SECONDS}`,
        context: {
          trigger: "manual-force-watch-time"
        }
      }]
    );
    assert.equal(trackingState.activeWarning, null);
    assert.equal(trackingState.lastNotifiedWarningKey, `${trackingState.dayKey}:time:${FIRST_TIME_TRIGGER_SECONDS}`);
    assert.equal(trackingState.nextTimeTriggerSeconds, SECOND_TIME_TRIGGER_SECONDS);
    assert.equal(warningState.visible, false);
    assert.equal(warningState.domVisible, false);
  } finally {
    environment.cleanup();
  }
});

test("continuing after a warning falls back to the native bridge when background webhook validation fails", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      if (message.command === "reportViolation") {
        return {
          ok: false,
          error: "Webhook URL must look like https://discord.com/api/webhooks/<id>/<token>.",
          traceId: message.traceId
        };
      }

      return {
        ok: true,
        traceId: message.traceId
      };
    },
    onSendNativeMessage(application, message) {
      assert.equal(application, null);
      assert.equal(message.command, "reportViolation");
      return {
        ok: true,
        statusCode: 204,
        traceId: message.traceId
      };
    }
  });
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();
    const response = await environment.window.__YT_EXT_DEBUG__.continueWarning();
    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();
    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();

    assert.equal(response.ok, true);
    assert.equal(trackingState.activeWarning, null);
    assert.equal(trackingState.nextTimeTriggerSeconds, SECOND_TIME_TRIGGER_SECONDS);
    assert.equal(warningState.visible, false);
    const nativeViolationMessages = runtimeStub.sentNativeMessages
      .filter((entry) => entry.message.command === "reportViolation");
    assert.equal(nativeViolationMessages.length, 1);
    assert.equal(nativeViolationMessages[0].message.command, "reportViolation");
  } finally {
    environment.cleanup();
  }
});

test("persisted Shorts-only warnings stay hidden on non-Shorts pages", async () => {
  const dayKey = new Date().toLocaleDateString("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123",
    runtimeStub: createBrowserRuntimeStub({
      initialStorage: {
        ytExtDailyTrackingState: {
          dayKey,
          dailyYoutubeSeconds: 0,
          dailyShortsCount: 1,
          nextTimeTriggerSeconds: FIRST_TIME_TRIGGER_SECONDS,
          nextShortsTriggerCount: 1,
          activeWarning: {
            warningKey: `${dayKey}:shorts:1`,
            status: "warning",
            triggeredAt: `${dayKey}T10:31:00.000Z`,
            reasons: [
              {
                violationType: "shorts",
                triggerValue: 1,
                violationKey: `${dayKey}:shorts:1`
              }
            ]
          }
        }
      }
    })
  });

  try {
    await flushDom(environment.window);

    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();

    assert.equal(warningState.visible, false);
    assert.equal(warningState.domVisible, false);
    assert.equal(warningState.activeWarning, null);
    assert.equal(warningState.storedActiveWarning?.warningKey, `${dayKey}:shorts:1`);
  } finally {
    environment.cleanup();
  }
});

test("combined warnings on non-Shorts pages mention only the time reason", async () => {
  const runtimeStub = createBrowserRuntimeStub();
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123",
    runtimeStub
  });

  try {
    const dayKey = (await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState()).dayKey;
    await environment.window.__YT_EXT_DEBUG__.setDailyTrackingState({
      activeWarning: createCombinedWarning(dayKey)
    });
    await flushDom(environment.window);

    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();

    assert.equal(warningState.visible, true);
    assert.equal(warningState.activeWarning?.warningKey, `${dayKey}:time:${FIRST_TIME_TRIGGER_SECONDS}`);
    assert.equal(warningState.titleText, "Time to stop");
    assert.equal(warningState.bodyText, "30 min on YouTube today.");
    assert.doesNotMatch(warningState.bodyText, /start watching shorts/i);
  } finally {
    environment.cleanup();
  }
});

test("combined warnings on Shorts pages mention both time and Shorts reasons", async () => {
  const runtimeStub = createBrowserRuntimeStub();
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc123",
    runtimeStub
  });

  try {
    const dayKey = (await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState()).dayKey;
    await environment.window.__YT_EXT_DEBUG__.setDailyTrackingState({
      activeWarning: createCombinedWarning(dayKey)
    });
    await flushDom(environment.window);

    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();

    assert.equal(warningState.visible, true);
    assert.equal(warningState.titleText, "Time to stop");
    assert.equal(
      warningState.bodyText,
      "30 min on YouTube today.\nAre you sure you want to start watching shorts?"
    );
  } finally {
    environment.cleanup();
  }
});

test("continuing from a non-Shorts page resolves only the time reason from a combined warning", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      return {
        ok: true,
        traceId: message.traceId
      };
    }
  });
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123",
    runtimeStub
  });

  try {
    const dayKey = (await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState()).dayKey;
    await environment.window.__YT_EXT_DEBUG__.setDailyTrackingState({
      dailyYoutubeSeconds: FIRST_TIME_TRIGGER_SECONDS,
      dailyShortsCount: 1,
      activeWarning: createCombinedWarning(dayKey)
    });
    await flushDom(environment.window);

    const response = await environment.window.__YT_EXT_DEBUG__.continueWarning();
    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();
    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const reportMessages = getReportViolationMessages(runtimeStub);

    assert.equal(response.ok, true);
    assert.equal(reportMessages.length, 1);
    assert.equal(reportMessages[0].details.warningKey, `${dayKey}:time:${FIRST_TIME_TRIGGER_SECONDS}`);
    assert.deepEqual(
      JSON.parse(JSON.stringify(reportMessages[0].details.warningReasons)),
      [{
        violationType: "time",
        triggerValue: FIRST_TIME_TRIGGER_SECONDS,
        violationKey: `${dayKey}:time:${FIRST_TIME_TRIGGER_SECONDS}`,
        context: null
      }]
    );
    assert.equal(trackingState.nextTimeTriggerSeconds, SECOND_TIME_TRIGGER_SECONDS);
    assert.equal(trackingState.nextShortsTriggerCount, 1);
    assert.equal(trackingState.lastNotifiedWarningKey, `${dayKey}:time:${FIRST_TIME_TRIGGER_SECONDS}`);
    assert.deepEqual(
      JSON.parse(JSON.stringify(trackingState.activeWarning?.reasons.map((reason) => reason.violationType))),
      ["shorts"]
    );
    assert.equal(warningState.visible, false);
    assert.equal(warningState.storedActiveWarning?.warningKey, `${dayKey}:shorts:1`);
  } finally {
    environment.cleanup();
  }
});

test("backing out from a non-Shorts page clears only the time reason from a combined warning", async () => {
  const runtimeStub = createBrowserRuntimeStub();
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123",
    runtimeStub,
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
    const dayKey = (await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState()).dayKey;
    await environment.window.__YT_EXT_DEBUG__.setDailyTrackingState({
      dailyYoutubeSeconds: FIRST_TIME_TRIGGER_SECONDS,
      dailyShortsCount: 1,
      activeWarning: createCombinedWarning(dayKey)
    });
    await flushDom(environment.window);

    const response = await environment.window.__YT_EXT_DEBUG__.backOutWarning();
    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();
    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();

    assert.equal(response.ok, true);
    assert.equal(response.navigationRequested, true);
    assert.equal(response.strategy, "history-back");
    assert.equal(environment.window.__historyBackCount, 1);
    assert.equal(getReportViolationMessages(runtimeStub).length, 0);
    assert.equal(trackingState.nextTimeTriggerSeconds, FIRST_TIME_TRIGGER_SECONDS);
    assert.equal(trackingState.nextShortsTriggerCount, 1);
    assert.equal(trackingState.lastNotifiedWarningKey, null);
    assert.deepEqual(
      JSON.parse(JSON.stringify(trackingState.activeWarning?.reasons.map((reason) => reason.violationType))),
      ["shorts"]
    );
    assert.equal(warningState.visible, false);
    assert.equal(warningState.storedActiveWarning?.warningKey, `${dayKey}:shorts:1`);
  } finally {
    environment.cleanup();
  }
});

test("continuing after a warning shows the resolved endpoint in warning debug text when reporting fails", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      if (message.command === "debugTransport") {
        return {
          ok: true,
          hasWebhookURL: true,
          webhookURL: "https://notify.example.com/violations",
          resolvedWebhookURL: "https://notify.example.com/violations",
          nativeReadOk: false,
          nativeReadError: "native messaging unavailable",
          nativeWebhookURL: "",
          transport: "backend",
          source: "native",
          normalized: false,
          normalizedFromSuffix: null,
          validationError: null,
          traceId: message.traceId
        };
      }

      if (message.command === "reportViolation") {
        return {
          ok: false,
          error: "Notification endpoint returned HTTP 500",
          statusCode: 500,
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
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();
    const response = await environment.window.__YT_EXT_DEBUG__.continueWarning();
    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();

    assert.equal(response.ok, false);
    assert.equal(warningState.visible, true);
    assert.match(warningState.actionError, /HTTP 500/);
    assert.match(warningState.actionDebugText, /https:\/\/notify\.example\.com\/violations/);
    assert.match(warningState.actionDebugText, /native messaging unavailable/);
    assert.equal(
      runtimeStub.sentMessages.some((message) => message.command === "debugTransport"),
      true
    );
  } finally {
    environment.cleanup();
  }
});

test("warning debug text stays hidden in the interstitial UI even when reporting fails", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      if (message.command === "debugTransport") {
        return {
          ok: true,
          hasWebhookURL: true,
          resolvedWebhookURL: "https://notify.example.com/violations",
          nativeReadOk: false,
          nativeReadError: "native messaging unavailable",
          nativeWebhookURL: "",
          source: "storage",
          transport: null,
          normalized: false,
          normalizedFromSuffix: null,
          validationError: null,
          traceId: message.traceId
        };
      }

      if (message.command === "reportViolation") {
        return {
          ok: false,
          error: "Notification endpoint returned HTTP 500",
          statusCode: 500,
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
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();
    await environment.window.__YT_EXT_DEBUG__.continueWarning();
    await flushDom(environment.window);

    const debugNode = environment.document.getElementById("yt-ext-warning-debug");
    assert.equal(Boolean(debugNode), true);
    assert.equal(debugNode.hidden, true);
    assert.equal(debugNode.textContent, "");
  } finally {
    environment.cleanup();
  }
});

test("continuing after a warning does not surface transient diagnostics failures when reporting succeeds", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      if (message.command === "debugTransport") {
        return {
          ok: false,
          error: "background diagnostics unavailable",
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
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();
    const response = await environment.window.__YT_EXT_DEBUG__.continueWarning();
    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();

    assert.equal(response.ok, true);
    assert.equal(warningState.visible, false);
    assert.equal(warningState.actionError, null);
    assert.equal(warningState.actionDebugText, "");
    assert.equal(
      runtimeStub.sentMessages.some((message) => message.command === "debugTransport"),
      true
    );
  } finally {
    environment.cleanup();
  }
});

test("duplicate continue clicks are deduplicated while a notification is already in flight", async () => {
  let resolveNotification;
  const notificationPromise = new Promise((resolve) => {
    resolveNotification = resolve;
  });
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      if (message.command !== "reportViolation") {
        return {
          ok: true,
          traceId: message.traceId
        };
      }

      return notificationPromise.then(() => ({
        ok: true,
        traceId: message.traceId
      }));
    }
  });
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();

    const firstContinue = environment.window.__YT_EXT_DEBUG__.continueWarning();
    const secondContinue = environment.window.__YT_EXT_DEBUG__.continueWarning();
    await flushDom(environment.window);
    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();

    assert.equal(getReportViolationMessages(runtimeStub).length, 1);
    assert.equal(warningState.visible, true);
    assert.equal(warningState.actionInFlight, true);
    assert.equal(warningState.actionDebugText, "");
    assert.equal(warningState.metaText, "Continuing sends a notification.");

    resolveNotification();
    const [firstResult, secondResult] = await Promise.all([firstContinue, secondContinue]);

    assert.equal(firstResult.ok, true);
    assert.equal(secondResult.ok, false);
    assert.equal(secondResult.reason, "in-flight");
    assert.equal(getReportViolationMessages(runtimeStub).length, 1);
  } finally {
    environment.cleanup();
  }
});
