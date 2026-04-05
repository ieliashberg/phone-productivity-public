import test from "node:test";
import assert from "node:assert/strict";
import { createBrowserRuntimeStub } from "../helpers/fake-browser-runtime.mjs";
import { createBackgroundTestEnvironment } from "../helpers/background-test-env.mjs";
import { createContentTestEnvironment, flushDom } from "../helpers/dom-test-env.mjs";

const FIRST_TIME_TRIGGER_SECONDS = 30 * 60;
const SECOND_TIME_TRIGGER_SECONDS = 45 * 60;
const YOUTUBE_TRACKING_STORAGE_KEY = "ytExtDailyTrackingState:youtube";
const YOUTUBE_HISTORY_STORAGE_KEY = "ytExtDailyTrackingHistory:youtube";
const INSTAGRAM_TRACKING_STORAGE_KEY = "ytExtDailyTrackingState:instagram";

test("daily tracking state persists through content-script reloads", async () => {
  const runtimeStub = createBrowserRuntimeStub();
  const firstEnvironment = await createContentTestEnvironment({
    runtimeStub
  });

  try {
    await firstEnvironment.window.__YT_EXT_DEBUG__.setDailyTrackingState({
      dailyYoutubeSeconds: 125,
      dailyShortsCount: 3
    });
  } finally {
    firstEnvironment.cleanup();
  }

  const secondEnvironment = await createContentTestEnvironment({
    runtimeStub
  });

  try {
    const trackingState = await secondEnvironment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const stored = await runtimeStub.browser.storage.local.get(YOUTUBE_HISTORY_STORAGE_KEY);

    assert.equal(trackingState.dailyYoutubeSeconds, 125);
    assert.equal(trackingState.dailyShortsCount, 3);
    assert.equal(trackingState.nextTimeTriggerSeconds, FIRST_TIME_TRIGGER_SECONDS);
    assert.equal(trackingState.nextShortsTriggerCount, 1);
    assert.equal(
      Object.values(stored[YOUTUBE_HISTORY_STORAGE_KEY] || {}).some((entry) => entry.usageSeconds === 125),
      true
    );
  } finally {
    secondEnvironment.cleanup();
  }
});

test("content mirrors a compact dashboard snapshot into native shared storage for the app UI", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendNativeMessage(_application, message) {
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
  const environment = await createContentTestEnvironment({
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.setDailyTrackingState({
      dailyUsageSeconds: 1560,
      dailyShortFormCount: 2,
      nextTimeTriggerSeconds: 2700,
      nextShortFormTriggerCount: 11
    });

    const dashboardSnapshot = await environment.window.__YT_EXT_DEBUG__.getDashboardSnapshot();
    const savedSnapshotMessage = runtimeStub.sentNativeMessages
      .map((entry) => entry.message)
      .filter((message) => message.command === "saveDashboardSnapshot")
      .at(-1);

    const todaySnapshot = savedSnapshotMessage?.snapshot?.days?.find((day) => day.isToday);
    const youtubePlatformSnapshot = savedSnapshotMessage?.snapshot?.platforms?.youtube;
    const youtubePlatformTodaySnapshot = youtubePlatformSnapshot?.days?.find((day) => day.isToday);

    assert.equal(savedSnapshotMessage?.snapshot?.platformId, "all-media");
    assert.equal(savedSnapshotMessage?.snapshot?.dayWindow, 7);
    assert.equal(savedSnapshotMessage?.snapshot?.schemaVersion, 2);
    assert.equal(todaySnapshot?.usageSeconds, 1560);
    assert.equal(todaySnapshot?.shortFormCount, 2);
    assert.equal(youtubePlatformSnapshot?.platformId, "youtube");
    assert.equal(youtubePlatformTodaySnapshot?.usageSeconds, 1560);
    assert.equal(youtubePlatformTodaySnapshot?.shortFormCount, 2);
    assert.equal(dashboardSnapshot.week.totalUsageSeconds >= 1560, true);
    assert.equal(dashboardSnapshot.days.length, 7);
  } finally {
    environment.cleanup();
  }
});

test("dashboard snapshot aggregates tracked media across platforms", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendNativeMessage(_application, message) {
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
  const youtubeEnvironment = await createContentTestEnvironment({
    runtimeStub
  });

  try {
    await youtubeEnvironment.window.__YT_EXT_DEBUG__.setDailyTrackingState({
      dailyUsageSeconds: 900,
      dailyShortFormCount: 2
    });
  } finally {
    youtubeEnvironment.cleanup();
  }

  const instagramEnvironment = await createContentTestEnvironment({
    fixture: ["instagram", "home.html"],
    url: "https://www.instagram.com/",
    runtimeStub
  });

  try {
    await instagramEnvironment.window.__YT_EXT_DEBUG__.setDailyTrackingState({
      dailyUsageSeconds: 300,
      dailyShortFormCount: 1
    });
  } finally {
    instagramEnvironment.cleanup();
  }

  const dashboardEnvironment = await createContentTestEnvironment({
    runtimeStub
  });

  try {
    const dashboardSnapshot = await dashboardEnvironment.window.__YT_EXT_DEBUG__.getDashboardSnapshot();
    const todaySnapshot = dashboardSnapshot.days.find((day) => day.isToday);
    const youtubeTodaySnapshot = dashboardSnapshot.platforms.youtube.days.find((day) => day.isToday);
    const instagramTodaySnapshot = dashboardSnapshot.platforms.instagram.days.find((day) => day.isToday);

    assert.equal(dashboardSnapshot.platformId, "all-media");
    assert.equal(todaySnapshot?.usageSeconds, 1200);
    assert.equal(todaySnapshot?.shortFormCount, 3);
    assert.equal(youtubeTodaySnapshot?.usageSeconds, 900);
    assert.equal(youtubeTodaySnapshot?.shortFormCount, 2);
    assert.equal(instagramTodaySnapshot?.usageSeconds, 300);
    assert.equal(instagramTodaySnapshot?.shortFormCount, 1);
  } finally {
    dashboardEnvironment.cleanup();
  }
});

test("daily tracking state stays isolated per platform", async () => {
  const runtimeStub = createBrowserRuntimeStub();
  const youtubeEnvironment = await createContentTestEnvironment({
    runtimeStub
  });

  try {
    await youtubeEnvironment.window.__YT_EXT_DEBUG__.setDailyTrackingState({
      dailyUsageSeconds: 125,
      dailyShortFormCount: 3
    });
  } finally {
    youtubeEnvironment.cleanup();
  }

  const instagramEnvironment = await createContentTestEnvironment({
    fixture: ["instagram", "home.html"],
    url: "https://www.instagram.com/",
    runtimeStub
  });

  try {
    const instagramState = await instagramEnvironment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    assert.equal(instagramState.dailyUsageSeconds, 0);
    assert.equal(instagramState.dailyShortFormCount, 0);
    assert.equal(instagramState.nextTimeTriggerSeconds, FIRST_TIME_TRIGGER_SECONDS);
    assert.equal(instagramState.nextShortFormTriggerCount, 1);

    await instagramEnvironment.window.__YT_EXT_DEBUG__.setDailyTrackingState({
      dailyUsageSeconds: 45,
      dailyShortFormCount: 1
    });
  } finally {
    instagramEnvironment.cleanup();
  }

  const youtubeReloadEnvironment = await createContentTestEnvironment({
    runtimeStub
  });

  try {
    const youtubeState = await youtubeReloadEnvironment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    assert.equal(youtubeState.dailyUsageSeconds, 125);
    assert.equal(youtubeState.dailyShortFormCount, 3);

    const stored = await runtimeStub.browser.storage.local.get([
      YOUTUBE_TRACKING_STORAGE_KEY,
      INSTAGRAM_TRACKING_STORAGE_KEY
    ]);
    assert.equal(stored[YOUTUBE_TRACKING_STORAGE_KEY]?.dailyUsageSeconds, 125);
    assert.equal(stored[INSTAGRAM_TRACKING_STORAGE_KEY]?.dailyUsageSeconds, 45);
  } finally {
    youtubeReloadEnvironment.cleanup();
  }
});

test("dashboard snapshot keeps per-platform slices even when only one platform has data", async () => {
  const environment = await createContentTestEnvironment();

  try {
    await environment.window.__YT_EXT_DEBUG__.setDailyTrackingState({
      dailyUsageSeconds: 420,
      dailyShortFormCount: 2
    });

    const snapshot = await environment.window.__YT_EXT_DEBUG__.getDashboardSnapshot();
    const youtubeToday = snapshot.platforms.youtube.days.find((day) => day.isToday);
    const instagramToday = snapshot.platforms.instagram.days.find((day) => day.isToday);

    assert.equal(snapshot.platforms.youtube.platformDisplayName, "YouTube");
    assert.equal(snapshot.platforms.instagram.platformDisplayName, "Instagram");
    assert.equal(youtubeToday?.usageSeconds, 420);
    assert.equal(youtubeToday?.shortFormCount, 2);
    assert.equal(instagramToday?.usageSeconds, 0);
    assert.equal(instagramToday?.shortFormCount, 0);
  } finally {
    environment.cleanup();
  }
});

test("content boot resets stale tracking counters when the installed build token changes", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    initialStorage: {
      discordWebhookURL: "https://discord.com/api/webhooks/123/token",
      [YOUTUBE_TRACKING_STORAGE_KEY]: {
        dayKey: new Date().toLocaleDateString("en-CA", {
          year: "numeric",
          month: "2-digit",
          day: "2-digit"
        }),
        dailyYoutubeSeconds: 960,
        dailyShortsCount: 14,
        nextTimeTriggerSeconds: 960,
        nextShortsTriggerCount: 21,
        activeWarning: null,
        lastNotifiedWarningKey: null
      },
      ytExtTrackingResetTokenApplied: "build-token-old"
    },
    onSendNativeMessage(_application, message) {
      if (message.command === "getTrackingResetConfig") {
        return {
          ok: true,
          trackingResetToken: "build-token-new"
        };
      }

      return {
        ok: false,
        error: `unexpected native command: ${message.command}`
      };
    }
  });
  await createBackgroundTestEnvironment({
    runtimeStub
  });
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123",
    runtimeStub
  });

  try {
    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const stored = await runtimeStub.browser.storage.local.get([
      "discordWebhookURL",
      YOUTUBE_TRACKING_STORAGE_KEY,
      "ytExtTrackingResetTokenApplied"
    ]);

    assert.equal(trackingState.dailyYoutubeSeconds, 0);
    assert.equal(trackingState.dailyShortsCount, 0);
    assert.equal(trackingState.nextTimeTriggerSeconds, FIRST_TIME_TRIGGER_SECONDS);
    assert.equal(trackingState.nextShortsTriggerCount, 1);
    assert.equal(stored.discordWebhookURL, "https://discord.com/api/webhooks/123/token");
    assert.equal(stored.ytExtTrackingResetTokenApplied, "build-token-new");
    assert.equal(stored[YOUTUBE_TRACKING_STORAGE_KEY], null);
  } finally {
    environment.cleanup();
  }
});

test("the same Short is not counted again after a content-script reload on the same day", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      return {
        ok: true,
        traceId: message.traceId
      };
    }
  });

  const firstEnvironment = await createContentTestEnvironment({
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc123",
    runtimeStub
  });

  try {
    await firstEnvironment.window.__YT_EXT_DEBUG__.runViolationPass("test-short-first-load");
    await flushDom(firstEnvironment.window);
    const trackingState = await firstEnvironment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    assert.equal(trackingState.dailyShortsCount, 1);
  } finally {
    firstEnvironment.cleanup();
  }

  const secondEnvironment = await createContentTestEnvironment({
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc123",
    runtimeStub
  });

  try {
    await secondEnvironment.window.__YT_EXT_DEBUG__.runViolationPass("test-short-second-load");
    await flushDom(secondEnvironment.window);

    const trackingState = await secondEnvironment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    assert.equal(trackingState.dailyShortsCount, 1);
  } finally {
    secondEnvironment.cleanup();
  }
});

test("non-Shorts YouTube pages accumulate watch-time usage and sync dashboard snapshots", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendNativeMessage(_application, message) {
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
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-home-shorts-nav.html"],
    url: "https://m.youtube.com/",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.resetDailyTrackingState();
    await flushDom(environment.window, 6);
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-youtube-home-start");
    await flushDom(environment.window, 6);
    await new Promise((resolve) => environment.window.setTimeout(resolve, 1200));
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-youtube-home-end");

    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const savedSnapshotMessage = runtimeStub.sentNativeMessages
      .map((entry) => entry.message)
      .filter((message) => message.command === "saveDashboardSnapshot")
      .at(-1);
    const youtubeTodaySnapshot = savedSnapshotMessage?.snapshot?.platforms?.youtube?.days
      ?.find((day) => day.isToday);

    assert.equal(trackingState.dailyUsageSeconds >= 1, true);
    assert.equal(youtubeTodaySnapshot?.usageSeconds >= 1, true);
  } finally {
    environment.cleanup();
  }
});

test("Instagram profile pages accumulate watch-time usage and sync dashboard snapshots", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendNativeMessage(_application, message) {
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
  const environment = await createContentTestEnvironment({
    fixture: ["instagram", "home.html"],
    url: "https://www.instagram.com/profile/",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.resetDailyTrackingState();
    await flushDom(environment.window, 6);
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-instagram-profile-start");
    await flushDom(environment.window, 6);
    await new Promise((resolve) => environment.window.setTimeout(resolve, 1200));
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-instagram-profile-end");

    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const savedSnapshotMessage = runtimeStub.sentNativeMessages
      .map((entry) => entry.message)
      .filter((message) => message.command === "saveDashboardSnapshot")
      .at(-1);
    const instagramTodaySnapshot = savedSnapshotMessage?.snapshot?.platforms?.instagram?.days
      ?.find((day) => day.isToday);

    assert.equal(trackingState.dailyUsageSeconds >= 1, true);
    assert.equal(instagramTodaySnapshot?.usageSeconds >= 1, true);
  } finally {
    environment.cleanup();
  }
});

test("crossing the first Shorts threshold stages a local warning without sending a notification", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      return {
        ok: true,
        traceId: message.traceId
      };
    }
  });
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc123",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-shorts-threshold");
    await flushDom(environment.window);

    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();

    assert.equal(trackingState.dailyShortsCount, 1);
    assert.equal(trackingState.activeWarning?.reasons?.[0]?.violationType, "shorts");
    assert.equal(
      runtimeStub.sentMessages.some((message) => message.command === "reportViolation"),
      false
    );
  } finally {
    environment.cleanup();
  }
});

test("crossing the first Instagram Reel threshold stages a local warning without sending a notification", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      return {
        ok: true,
        traceId: message.traceId
      };
    }
  });
  const environment = await createContentTestEnvironment({
    fixture: ["instagram", "reel.html"],
    url: "https://www.instagram.com/reel/abc123/",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-instagram-reel-threshold");
    await flushDom(environment.window);

    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();

    assert.equal(trackingState.dailyShortFormCount, 1);
    assert.equal(trackingState.activeWarning?.reasons?.[0]?.violationType, "shorts");
    assert.equal(warningState.kickerText, "Instagram");
    assert.equal(warningState.titleText, "Time to stop");
    assert.equal(warningState.bodyText, "Are you sure you want to start watching reels?");
    assert.equal(
      runtimeStub.sentMessages.some((message) => message.command === "reportViolation"),
      false
    );
  } finally {
    environment.cleanup();
  }
});

test("after continuing the first Instagram Reel warning, the next Reel warning appears on the 11th total Reel", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      return {
        ok: true,
        traceId: message.traceId
      };
    }
  });
  const environment = await createContentTestEnvironment({
    fixture: ["instagram", "reel.html"],
    url: "https://www.instagram.com/reel/abc001/",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.resetDailyTrackingState();
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-first-instagram-reel");
    await flushDom(environment.window);

    const firstState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const firstWarningState = environment.window.__YT_EXT_DEBUG__.getWarningState();
    assert.equal(firstState.dailyShortFormCount, 1);
    assert.equal(firstState.activeWarning?.reasons?.[0]?.triggerValue, 1);
    assert.equal(firstWarningState.metaText, "Continue once. Next warning at 10 Reels.");

    const continueResponse = await environment.window.__YT_EXT_DEBUG__.continueWarning();
    assert.equal(continueResponse.ok, true);
    assert.equal(continueResponse.notificationSuppressed, true);

    for (let reelIndex = 2; reelIndex <= 10; reelIndex += 1) {
      environment.window.history.replaceState({}, "", `/reel/abc${String(reelIndex).padStart(3, "0")}/`);
      await environment.window.__YT_EXT_DEBUG__.runViolationPass(`test-instagram-reel-${reelIndex}`);
      await flushDom(environment.window);

      const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
      assert.equal(trackingState.dailyShortFormCount, reelIndex);
      assert.equal(trackingState.activeWarning, null);
      assert.equal(trackingState.nextShortFormTriggerCount, 11);
      assert.equal(trackingState.lastNotifiedWarningKey, null);
    }

    environment.window.history.replaceState({}, "", "/reel/abc011/");
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-instagram-reel-11");
    await flushDom(environment.window);

    const eleventhState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const eleventhWarningState = environment.window.__YT_EXT_DEBUG__.getWarningState();
    assert.equal(eleventhState.dailyShortFormCount, 11);
    assert.equal(eleventhState.activeWarning?.reasons?.[0]?.violationType, "shorts");
    assert.equal(eleventhState.activeWarning?.reasons?.[0]?.triggerValue, 11);
    assert.equal(eleventhWarningState.titleText, "Time to stop");
    assert.equal(eleventhWarningState.bodyText, "You have already watched 10 reels today.");
    assert.equal(
      runtimeStub.sentMessages.some((message) => message.command === "reportViolation"),
      false
    );
  } finally {
    environment.cleanup();
  }
});

test("forcing the first Instagram time threshold stages a 30-minute warning", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      return {
        ok: true,
        traceId: message.traceId
      };
    }
  });
  const environment = await createContentTestEnvironment({
    fixture: ["instagram", "home.html"],
    url: "https://www.instagram.com/",
    runtimeStub
  });

  try {
    const forceResult = await environment.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();
    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const warningState = environment.window.__YT_EXT_DEBUG__.getWarningState();

    assert.equal(forceResult.activatedReason?.violationType, "time");
    assert.equal(forceResult.activatedReason?.triggerValue, FIRST_TIME_TRIGGER_SECONDS);
    assert.equal(trackingState.nextTimeTriggerSeconds, FIRST_TIME_TRIGGER_SECONDS);
    assert.equal(warningState.titleText, "Time to stop");
    assert.equal(warningState.bodyText, "30 min on Instagram today.");
  } finally {
    environment.cleanup();
  }
});

test("forcing the first time threshold stages a local warning without sending a notification", async () => {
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
    const forceResult = await environment.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();
    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();

    assert.equal(forceResult.activatedReason?.violationType, "time");
    assert.equal(trackingState.activeWarning?.reasons?.[0]?.violationType, "time");
    assert.equal(trackingState.nextTimeTriggerSeconds, FIRST_TIME_TRIGGER_SECONDS);
    assert.equal(
      runtimeStub.sentMessages.some((message) => message.command === "reportViolation"),
      false
    );
  } finally {
    environment.cleanup();
  }
});

test("after continuing the first time warning, the next time warning appears after 15 additional minutes", async () => {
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
    await environment.window.__YT_EXT_DEBUG__.resetDailyTrackingState();
    const firstWarning = await environment.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();
    assert.equal(firstWarning.activatedReason?.triggerValue, FIRST_TIME_TRIGGER_SECONDS);

    const continueResponse = await environment.window.__YT_EXT_DEBUG__.continueWarning();
    assert.equal(continueResponse.ok, true);

    let trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    assert.equal(trackingState.nextTimeTriggerSeconds, SECOND_TIME_TRIGGER_SECONDS);
    assert.equal(trackingState.activeWarning, null);

    await environment.window.__YT_EXT_DEBUG__.setDailyTrackingState({
      dailyYoutubeSeconds: SECOND_TIME_TRIGGER_SECONDS - 5
    });
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-time-before-16-minute-threshold");
    await flushDom(environment.window);

    trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    assert.equal(trackingState.activeWarning, null);

    const secondWarning = await environment.window.__YT_EXT_DEBUG__.forceWatchTimeViolation();
    trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    assert.equal(secondWarning.activatedReason?.violationType, "time");
    assert.equal(secondWarning.activatedReason?.triggerValue, SECOND_TIME_TRIGGER_SECONDS);
    assert.equal(trackingState.activeWarning?.reasons?.[0]?.violationType, "time");
    assert.equal(trackingState.activeWarning?.reasons?.[0]?.triggerValue, SECOND_TIME_TRIGGER_SECONDS);
  } finally {
    environment.cleanup();
  }
});

test("forcing the first Shorts threshold stages a local warning without sending a notification", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      return {
        ok: true,
        traceId: message.traceId
      };
    }
  });
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-home-shorts-nav.html"],
    url: "https://m.youtube.com/",
    runtimeStub
  });

  try {
    const forceResult = await environment.window.__YT_EXT_DEBUG__.forceShortsViolation();
    const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();

    assert.equal(forceResult.activatedReason?.violationType, "shorts");
    assert.equal(trackingState.dailyShortsCount, 1);
    assert.equal(trackingState.activeWarning?.reasons?.[0]?.violationType, "shorts");
    assert.equal(trackingState.nextShortsTriggerCount, 1);
    assert.equal(
      runtimeStub.sentMessages.some((message) => message.command === "reportViolation"),
      false
    );
  } finally {
    environment.cleanup();
  }
});

test("after continuing the first Shorts warning, the next Shorts warning appears on the 11th total Short", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      return {
        ok: true,
        traceId: message.traceId
      };
    }
  });
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc001",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.resetDailyTrackingState();
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-first-short");
    await flushDom(environment.window);

    const firstState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const firstWarningState = environment.window.__YT_EXT_DEBUG__.getWarningState();
    assert.equal(firstState.dailyShortsCount, 1);
    assert.equal(firstState.activeWarning?.reasons?.[0]?.triggerValue, 1);
    assert.equal(firstWarningState.metaText, "Continue once. Next warning at 10 Shorts.");

    const continueResponse = await environment.window.__YT_EXT_DEBUG__.continueWarning();
    assert.equal(continueResponse.ok, true);
    assert.equal(continueResponse.notificationSuppressed, true);

    for (let shortIndex = 2; shortIndex <= 10; shortIndex += 1) {
      environment.window.history.replaceState({}, "", `/shorts/abc${String(shortIndex).padStart(3, "0")}`);
      await environment.window.__YT_EXT_DEBUG__.runViolationPass(`test-short-${shortIndex}`);
      await flushDom(environment.window);

      const trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
      assert.equal(trackingState.dailyShortsCount, shortIndex);
      assert.equal(trackingState.activeWarning, null);
      assert.equal(trackingState.nextShortsTriggerCount, 11);
      assert.equal(trackingState.lastNotifiedWarningKey, null);
    }

    environment.window.history.replaceState({}, "", "/shorts/abc011");
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-short-11");
    await flushDom(environment.window);

    const eleventhState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const eleventhWarningState = environment.window.__YT_EXT_DEBUG__.getWarningState();
    assert.equal(eleventhState.dailyShortsCount, 11);
    assert.equal(eleventhState.activeWarning?.reasons?.[0]?.violationType, "shorts");
    assert.equal(eleventhState.activeWarning?.reasons?.[0]?.triggerValue, 11);
    assert.equal(eleventhWarningState.titleText, "Time to stop");
    assert.equal(eleventhWarningState.bodyText, "You have already watched 10 shorts today.");
    assert.equal(
      runtimeStub.sentMessages.some((message) => message.command === "reportViolation"),
      false
    );

    const secondContinueResponse = await environment.window.__YT_EXT_DEBUG__.continueWarning();
    const resolvedState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    const reportMessages = runtimeStub.sentMessages.filter((message) => message.command === "reportViolation");

    assert.equal(secondContinueResponse.ok, true);
    assert.equal(secondContinueResponse.notificationSuppressed, undefined);
    assert.equal(reportMessages.length, 1);
    assert.equal(reportMessages[0].details.warningKey, `${resolvedState.dayKey}:shorts:11`);
    assert.equal(resolvedState.activeWarning, null);
    assert.equal(resolvedState.nextShortsTriggerCount, 21);
    assert.equal(resolvedState.lastNotifiedWarningKey, `${resolvedState.dayKey}:shorts:11`);
  } finally {
    environment.cleanup();
  }
});

test("the same Short is not double-counted when YouTube mutates the query string", async () => {
  const runtimeStub = createBrowserRuntimeStub({
    onSendMessage(message) {
      return {
        ok: true,
        traceId: message.traceId
      };
    }
  });
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-shorts-player.html"],
    url: "https://m.youtube.com/shorts/abc123?feature=share",
    runtimeStub
  });

  try {
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-short-query-initial");
    await flushDom(environment.window);

    let trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    assert.equal(trackingState.dailyShortsCount, 1);

    environment.window.history.replaceState({}, "", "/shorts/abc123?pp=ygUXc2FtZS1zaG9ydC1kaWZmZXJlbnQtcXVlcnk%3D");
    await environment.window.__YT_EXT_DEBUG__.runViolationPass("test-short-query-mutated");
    await flushDom(environment.window);

    trackingState = await environment.window.__YT_EXT_DEBUG__.getDailyTrackingState();
    assert.equal(trackingState.dailyShortsCount, 1);
  } finally {
    environment.cleanup();
  }
});
