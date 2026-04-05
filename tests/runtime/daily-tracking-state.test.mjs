import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";

const helperPath = path.resolve(
  "PhoneProductivity/PhoneProductivity Extension/Resources/daily-tracking.js"
);
const FIRST_TIME_TRIGGER_SECONDS = 30 * 60;
const SECOND_TIME_TRIGGER_SECONDS = 45 * 60;

async function loadDailyTrackingHelper() {
  const source = await fs.readFile(helperPath, "utf8");
  const context = vm.createContext({
    Date,
    JSON,
    Math,
    globalThis: {}
  });
  context.globalThis = context;
  new vm.Script(source, {
    filename: helperPath
  }).runInContext(context);
  return context.YTExtDailyTracking;
}

test("daily tracking resets stale state on a new local day", async () => {
  const helper = await loadDailyTrackingHelper();
  const staleState = {
    dayKey: "2026-03-28",
    dailyUsageSeconds: 2400,
    dailyShortFormCount: 7,
    nextTimeTriggerSeconds: 2700,
    nextShortFormTriggerCount: 6,
    activeViolation: {
      violationType: "time",
      triggerValue: 1800,
      violationKey: "2026-03-28:time:1800",
      status: "warning",
      triggeredAt: "2026-03-28T19:00:00.000Z"
    },
    lastNotifiedViolationKey: "2026-03-28:time:1800"
  };

  const normalized = helper.normalizeState(
    staleState,
    Date.parse("2026-03-30T10:00:00.000-07:00")
  );

  assert.deepEqual(JSON.parse(JSON.stringify(normalized)), {
    dayKey: "2026-03-30",
    dailyUsageSeconds: 0,
    dailyShortFormCount: 0,
    countedShortFormKeys: [],
    nextTimeTriggerSeconds: FIRST_TIME_TRIGGER_SECONDS,
    nextShortFormTriggerCount: 1,
    activeWarning: null,
    lastNotifiedWarningKey: null
  });
});

test("daily tracking normalizes legacy YouTube field names onto the generic state shape", async () => {
  const helper = await loadDailyTrackingHelper();
  const normalized = helper.normalizeState({
    dayKey: "2026-03-30",
    dailyYoutubeSeconds: 125,
    dailyShortsCount: 2,
    nextTimeTriggerSeconds: FIRST_TIME_TRIGGER_SECONDS,
    nextShortsTriggerCount: 11
  }, Date.parse("2026-03-30T10:00:00.000-07:00"));

  assert.equal(normalized.dailyUsageSeconds, 125);
  assert.equal(normalized.dailyShortFormCount, 2);
  assert.equal(normalized.nextShortFormTriggerCount, 11);
  assert.equal(helper.buildStorageKey("instagram"), "ytExtDailyTrackingState:instagram");
});

test("daily tracking supports per-platform threshold policies", async () => {
  const helper = await loadDailyTrackingHelper();
  const instagramPolicy = helper.normalizePolicy({
    firstTimeTriggerSeconds: 60,
    firstShortFormTriggerCount: 1,
    shortFormRetriggerCount: 10
  });
  const state = helper.createDefaultState(
    Date.parse("2026-03-30T10:00:00.000-07:00"),
    instagramPolicy
  );

  assert.equal(state.nextTimeTriggerSeconds, 60);
  assert.equal(state.nextShortFormTriggerCount, 1);

  const normalized = helper.normalizeState(
    {
      dayKey: "2026-03-30",
      dailyUsageSeconds: 30,
      dailyShortFormCount: 0,
      nextTimeTriggerSeconds: 45,
      nextShortFormTriggerCount: 1
    },
    Date.parse("2026-03-30T10:00:00.000-07:00"),
    instagramPolicy
  );

  assert.equal(normalized.nextTimeTriggerSeconds, 60);

  const firstReel = helper.recordShortFormView(
    state,
    Date.parse("2026-03-30T10:01:00.000-07:00"),
    { trigger: "test-instagram-reel" },
    instagramPolicy
  );
  const resolved = helper.resolveActiveWarningAsNotified(
    firstReel.state,
    Date.parse("2026-03-30T10:02:00.000-07:00"),
    instagramPolicy
  );

  assert.equal(resolved.state.nextShortFormTriggerCount, 11);
});

test("daily tracking activates the first time warning at 30 minutes without advancing the next trigger", async () => {
  const helper = await loadDailyTrackingHelper();
  const startState = helper.createDefaultState(Date.parse("2026-03-30T10:00:00.000-07:00"));

  const result = helper.addUsageSeconds(
    {
      ...startState,
      dailyUsageSeconds: FIRST_TIME_TRIGGER_SECONDS - 10
    },
    10,
    Date.parse("2026-03-30T10:01:00.000-07:00"),
    { trigger: "test-threshold" }
  );

  assert.equal(result.state.dailyUsageSeconds, FIRST_TIME_TRIGGER_SECONDS);
  assert.equal(result.state.nextTimeTriggerSeconds, FIRST_TIME_TRIGGER_SECONDS);
  assert.equal(result.activatedReason?.violationType, "time");
  assert.equal(result.activatedReason?.triggerValue, FIRST_TIME_TRIGGER_SECONDS);
  assert.equal(result.state.activeWarning?.status, "warning");
});

test("daily tracking resolves a notified Shorts warning by advancing the retrigger count by ten", async () => {
  const helper = await loadDailyTrackingHelper();
  const initial = helper.createDefaultState(Date.parse("2026-03-30T10:00:00.000-07:00"));
  const firstShort = helper.recordShortFormView(
    initial,
    Date.parse("2026-03-30T10:02:00.000-07:00"),
    { trigger: "test-shorts" }
  );
  const resolved = helper.resolveActiveWarningAsNotified(
    firstShort.state,
    Date.parse("2026-03-30T10:03:00.000-07:00")
  );

  assert.equal(firstShort.state.dailyShortFormCount, 1);
  assert.equal(firstShort.activatedReason?.violationType, "shorts");
  assert.equal(resolved.state.nextShortFormTriggerCount, 11);
  assert.equal(resolved.state.lastNotifiedWarningKey, "2026-03-30:shorts:1");
  assert.equal(resolved.state.activeWarning, null);
});

test("daily tracking normalizes stale Shorts trigger counts onto the 1,11,21 ladder", async () => {
  const helper = await loadDailyTrackingHelper();

  const normalized = helper.normalizeState({
    dayKey: "2026-03-30",
    dailyUsageSeconds: 0,
    dailyShortFormCount: 9,
    nextTimeTriggerSeconds: FIRST_TIME_TRIGGER_SECONDS,
    nextShortFormTriggerCount: 10,
    activeWarning: {
      warningKey: "2026-03-30:shorts:10",
      status: "warning",
      triggeredAt: "2026-03-30T10:31:00.000Z",
      reasons: [
        {
          violationType: "shorts",
          triggerValue: 10,
          violationKey: "2026-03-30:shorts:10"
        }
      ]
    }
  }, Date.parse("2026-03-30T10:31:00.000-07:00"));

  assert.equal(normalized.nextShortFormTriggerCount, 11);
  assert.equal(normalized.activeWarning?.warningKey, "2026-03-30:shorts:11");
  assert.equal(normalized.activeWarning?.reasons?.[0]?.triggerValue, 11);
  assert.equal(normalized.activeWarning?.reasons?.[0]?.violationKey, "2026-03-30:shorts:11");
});

test("daily tracking can mark an active warning as actionable without advancing the trigger", async () => {
  const helper = await loadDailyTrackingHelper();
  const initial = helper.createDefaultState(Date.parse("2026-03-30T10:00:00.000-07:00"));
  const firstTimeTrigger = helper.addUsageSeconds(
    initial,
    FIRST_TIME_TRIGGER_SECONDS,
    Date.parse("2026-03-30T10:01:00.000-07:00"),
    { trigger: "test-actionable" }
  );
  const actionable = helper.markActiveWarningActionable(
    firstTimeTrigger.state,
    Date.parse("2026-03-30T10:02:00.000-07:00")
  );

  assert.equal(firstTimeTrigger.state.activeWarning?.status, "warning");
  assert.equal(actionable.actionableWarning?.status, "actionable");
  assert.equal(actionable.state.activeWarning?.status, "actionable");
  assert.equal(actionable.state.nextTimeTriggerSeconds, FIRST_TIME_TRIGGER_SECONDS);
  assert.equal(actionable.state.lastNotifiedWarningKey, null);
});

test("daily tracking combines time and Shorts reasons into one active warning", async () => {
  const helper = await loadDailyTrackingHelper();
  const initial = helper.createDefaultState(Date.parse("2026-03-30T10:00:00.000-07:00"));
  const timeTriggered = helper.addUsageSeconds(
    initial,
    FIRST_TIME_TRIGGER_SECONDS,
    Date.parse("2026-03-30T10:01:00.000-07:00"),
    { trigger: "test-combined-time" }
  );
  const combined = helper.recordShortFormView(
    timeTriggered.state,
    Date.parse("2026-03-30T10:02:00.000-07:00"),
    { trigger: "test-combined-shorts" }
  );

  assert.equal(combined.state.activeWarning?.status, "warning");
  assert.equal(combined.activatedReason?.violationType, "shorts");
  assert.deepEqual(
    combined.state.activeWarning?.reasons.map((reason) => reason.violationType).sort(),
    ["shorts", "time"]
  );
  assert.equal(
    combined.state.activeWarning?.warningKey,
    `2026-03-30:shorts:1|2026-03-30:time:${FIRST_TIME_TRIGGER_SECONDS}`
  );
});

test("daily tracking can resolve only the time reason from a combined warning", async () => {
  const helper = await loadDailyTrackingHelper();
  const combinedState = helper.normalizeState({
    dayKey: "2026-03-30",
    dailyUsageSeconds: FIRST_TIME_TRIGGER_SECONDS,
    dailyShortFormCount: 1,
    nextTimeTriggerSeconds: FIRST_TIME_TRIGGER_SECONDS,
    nextShortFormTriggerCount: 1,
    activeWarning: {
      warningKey: `2026-03-30:shorts:1|2026-03-30:time:${FIRST_TIME_TRIGGER_SECONDS}`,
      status: "warning",
      triggeredAt: "2026-03-30T10:02:00.000Z",
      reasons: [
        {
          violationType: "time",
          triggerValue: FIRST_TIME_TRIGGER_SECONDS,
          violationKey: `2026-03-30:time:${FIRST_TIME_TRIGGER_SECONDS}`
        },
        {
          violationType: "shorts",
          triggerValue: 1,
          violationKey: "2026-03-30:shorts:1"
        }
      ]
    }
  }, Date.parse("2026-03-30T10:02:00.000-07:00"));

  const resolved = helper.resolveWarningReasonsAsNotified(
    combinedState,
    [`2026-03-30:time:${FIRST_TIME_TRIGGER_SECONDS}`],
    Date.parse("2026-03-30T10:03:00.000-07:00")
  );

  assert.equal(resolved.state.nextTimeTriggerSeconds, SECOND_TIME_TRIGGER_SECONDS);
  assert.equal(resolved.state.nextShortFormTriggerCount, 1);
  assert.equal(resolved.state.lastNotifiedWarningKey, `2026-03-30:time:${FIRST_TIME_TRIGGER_SECONDS}`);
  assert.equal(resolved.resolvedWarning?.warningKey, `2026-03-30:time:${FIRST_TIME_TRIGGER_SECONDS}`);
  assert.equal(resolved.remainingWarning?.warningKey, "2026-03-30:shorts:1");
  assert.deepEqual(
    resolved.state.activeWarning?.reasons.map((reason) => reason.violationType),
    ["shorts"]
  );
});

test("daily tracking can clear only the time reason from a combined warning", async () => {
  const helper = await loadDailyTrackingHelper();
  const combinedState = helper.normalizeState({
    dayKey: "2026-03-30",
    dailyUsageSeconds: FIRST_TIME_TRIGGER_SECONDS,
    dailyShortFormCount: 1,
    nextTimeTriggerSeconds: FIRST_TIME_TRIGGER_SECONDS,
    nextShortFormTriggerCount: 1,
    activeWarning: {
      warningKey: `2026-03-30:shorts:1|2026-03-30:time:${FIRST_TIME_TRIGGER_SECONDS}`,
      status: "warning",
      triggeredAt: "2026-03-30T10:02:00.000Z",
      reasons: [
        {
          violationType: "time",
          triggerValue: FIRST_TIME_TRIGGER_SECONDS,
          violationKey: `2026-03-30:time:${FIRST_TIME_TRIGGER_SECONDS}`
        },
        {
          violationType: "shorts",
          triggerValue: 1,
          violationKey: "2026-03-30:shorts:1"
        }
      ]
    }
  }, Date.parse("2026-03-30T10:02:00.000-07:00"));

  const cleared = helper.clearActiveWarningReasons(
    combinedState,
    [`2026-03-30:time:${FIRST_TIME_TRIGGER_SECONDS}`],
    Date.parse("2026-03-30T10:03:00.000-07:00")
  );

  assert.equal(cleared.clearedWarning?.warningKey, `2026-03-30:time:${FIRST_TIME_TRIGGER_SECONDS}`);
  assert.equal(cleared.remainingWarning?.warningKey, "2026-03-30:shorts:1");
  assert.equal(cleared.state.nextTimeTriggerSeconds, FIRST_TIME_TRIGGER_SECONDS);
  assert.equal(cleared.state.nextShortFormTriggerCount, 1);
  assert.equal(cleared.state.lastNotifiedWarningKey, null);
  assert.deepEqual(
    cleared.state.activeWarning?.reasons.map((reason) => reason.violationType),
    ["shorts"]
  );
});
