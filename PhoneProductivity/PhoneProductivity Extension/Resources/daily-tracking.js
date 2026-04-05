(() => {
const STORAGE_KEY = "ytExtDailyTrackingState";
const DEFAULT_PLATFORM_ID = "youtube";
const FIRST_TIME_TRIGGER_SECONDS = 30 * 60;
const TIME_RETRIGGER_SECONDS = 15 * 60;
const FIRST_SHORT_FORM_TRIGGER_COUNT = 1;
const SHORT_FORM_RETRIGGER_COUNT = 10;
const SHORT_FORM_VIOLATION_TYPE = "shorts";

function normalizePlatformId(value) {
  const normalizedValue = String(value || "").trim().toLowerCase();
  return normalizedValue || DEFAULT_PLATFORM_ID;
}

function buildStorageKey(platformId = DEFAULT_PLATFORM_ID) {
  return `${STORAGE_KEY}:${normalizePlatformId(platformId)}`;
}

function createDefaultPolicy() {
  return {
    firstTimeTriggerSeconds: FIRST_TIME_TRIGGER_SECONDS,
    timeRetriggerSeconds: TIME_RETRIGGER_SECONDS,
    firstShortFormTriggerCount: FIRST_SHORT_FORM_TRIGGER_COUNT,
    shortFormRetriggerCount: SHORT_FORM_RETRIGGER_COUNT
  };
}

function normalizePolicy(policy = null) {
  const defaults = createDefaultPolicy();
  const input = policy && typeof policy === "object" ? policy : {};

  return {
    firstTimeTriggerSeconds: Math.max(
      1,
      clampNonNegativeInteger(input.firstTimeTriggerSeconds, defaults.firstTimeTriggerSeconds)
    ),
    timeRetriggerSeconds: Math.max(
      1,
      clampNonNegativeInteger(input.timeRetriggerSeconds, defaults.timeRetriggerSeconds)
    ),
    firstShortFormTriggerCount: Math.max(
      1,
      clampNonNegativeInteger(input.firstShortFormTriggerCount, defaults.firstShortFormTriggerCount)
    ),
    shortFormRetriggerCount: Math.max(
      1,
      clampNonNegativeInteger(input.shortFormRetriggerCount, defaults.shortFormRetriggerCount)
    )
  };
}

function normalizeShortFormTriggerCount(value, policy = null) {
  const normalizedPolicy = normalizePolicy(policy);
  const normalizedValue = Math.max(
    normalizedPolicy.firstShortFormTriggerCount,
    clampNonNegativeInteger(value, normalizedPolicy.firstShortFormTriggerCount)
  );
  if (normalizedValue === normalizedPolicy.firstShortFormTriggerCount) {
    return normalizedPolicy.firstShortFormTriggerCount;
  }

  const offset = normalizedValue - normalizedPolicy.firstShortFormTriggerCount;
  const remainder = offset % normalizedPolicy.shortFormRetriggerCount;
  if (remainder === 0) {
    return normalizedValue;
  }

  return normalizedValue + (normalizedPolicy.shortFormRetriggerCount - remainder);
}

function clampNonNegativeInteger(value, fallback = 0) {
  const normalizedValue = Number(value);
  if (!Number.isFinite(normalizedValue)) {
    return fallback;
  }

  return Math.max(0, Math.floor(normalizedValue));
}

function normalizeCountedShortFormKeys(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set();
  const normalizedKeys = [];
  for (const entry of value) {
    const normalizedEntry = String(entry || "").trim();
    if (!normalizedEntry || seen.has(normalizedEntry)) {
      continue;
    }

    seen.add(normalizedEntry);
    normalizedKeys.push(normalizedEntry);
  }

  return normalizedKeys;
}

function cloneJSON(value) {
  return JSON.parse(JSON.stringify(value));
}

function createDayKey(nowMs = Date.now()) {
  const date = new Date(nowMs);
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildViolationKey(violationType, triggerValue, dayKey) {
  return `${dayKey}:${violationType}:${triggerValue}`;
}

function buildWarningKey(reasons) {
  return reasons
    .map((reason) => reason.violationKey)
    .sort()
    .join("|");
}

function buildWarningFromReasons(reasons, options = {}, nowMs = Date.now()) {
  if (!Array.isArray(reasons) || reasons.length === 0) {
    return null;
  }

  return {
    warningKey: buildWarningKey(reasons),
    status: options.status === "actionable" ? "actionable" : "warning",
    triggeredAt: typeof options.triggeredAt === "string" && options.triggeredAt
      ? options.triggeredAt
      : new Date(nowMs).toISOString(),
    reasons: reasons.map((reason) => cloneJSON(reason))
  };
}

function createDefaultState(nowMs = Date.now(), policy = null) {
  const normalizedPolicy = normalizePolicy(policy);
  return {
    dayKey: createDayKey(nowMs),
    dailyUsageSeconds: 0,
    dailyShortFormCount: 0,
    countedShortFormKeys: [],
    nextTimeTriggerSeconds: normalizedPolicy.firstTimeTriggerSeconds,
    nextShortFormTriggerCount: normalizedPolicy.firstShortFormTriggerCount,
    activeWarning: null,
    lastNotifiedWarningKey: null
  };
}

function normalizeWarningReason(value, dayKey, policy = null) {
  if (!value || typeof value !== "object") {
    return null;
  }

  const violationType = value.violationType === "time" || value.violationType === SHORT_FORM_VIOLATION_TYPE
    ? value.violationType
    : null;
  const rawTriggerValue = clampNonNegativeInteger(value.triggerValue, 0);
  const triggerValue = violationType === SHORT_FORM_VIOLATION_TYPE
    ? normalizeShortFormTriggerCount(rawTriggerValue, policy)
    : rawTriggerValue;
  if (!violationType || triggerValue <= 0) {
    return null;
  }

  const expectedViolationKey = buildViolationKey(violationType, triggerValue, dayKey);

  return {
    violationType,
    triggerValue,
    violationKey: typeof value.violationKey === "string" && value.violationKey === expectedViolationKey
      ? value.violationKey
      : expectedViolationKey,
    context: value.context && typeof value.context === "object"
      ? cloneJSON(value.context)
      : null
  };
}

function normalizeActiveWarning(value, dayKey, nowMs = Date.now(), policy = null) {
  if (!value || typeof value !== "object") {
    return null;
  }

  const rawReasons = Array.isArray(value.reasons)
    ? value.reasons
    : [value];
  const reasons = rawReasons
    .map((reason) => normalizeWarningReason(reason, dayKey, policy))
    .filter(Boolean);

  if (reasons.length === 0) {
    return null;
  }

  return buildWarningFromReasons(reasons, value, nowMs);
}

function normalizeState(input, nowMs = Date.now(), policy = null) {
  const normalizedPolicy = normalizePolicy(policy);
  const defaults = createDefaultState(nowMs, normalizedPolicy);
  if (!input || typeof input !== "object" || input.dayKey !== defaults.dayKey) {
    return defaults;
  }

  const dailyUsageSeconds = input.dailyUsageSeconds ?? input.dailyYoutubeSeconds;
  const dailyShortFormCount = input.dailyShortFormCount ?? input.dailyShortsCount;
  const nextShortFormTriggerCount = input.nextShortFormTriggerCount ?? input.nextShortsTriggerCount;

  return {
    dayKey: defaults.dayKey,
    dailyUsageSeconds: clampNonNegativeInteger(dailyUsageSeconds, 0),
    dailyShortFormCount: clampNonNegativeInteger(dailyShortFormCount, 0),
    countedShortFormKeys: normalizeCountedShortFormKeys(input.countedShortFormKeys),
    nextTimeTriggerSeconds: Math.max(
      normalizedPolicy.firstTimeTriggerSeconds,
      clampNonNegativeInteger(input.nextTimeTriggerSeconds, normalizedPolicy.firstTimeTriggerSeconds)
    ),
    nextShortFormTriggerCount: Math.max(
      normalizedPolicy.firstShortFormTriggerCount,
      normalizeShortFormTriggerCount(nextShortFormTriggerCount, normalizedPolicy)
    ),
    activeWarning: normalizeActiveWarning(
      input.activeWarning || input.activeViolation,
      defaults.dayKey,
      nowMs,
      normalizedPolicy
    ),
    lastNotifiedWarningKey: typeof input.lastNotifiedWarningKey === "string" && input.lastNotifiedWarningKey
      ? input.lastNotifiedWarningKey
      : (typeof input.lastNotifiedViolationKey === "string" && input.lastNotifiedViolationKey
        ? input.lastNotifiedViolationKey
        : null)
  };
}

function cloneState(state, nowMs = Date.now(), policy = null) {
  return normalizeState(cloneJSON(state), nowMs, policy);
}

function createWarningReason(violationType, triggerValue, dayKey, context = null) {
  return {
    violationType,
    triggerValue,
    violationKey: buildViolationKey(violationType, triggerValue, dayKey),
    context: context && typeof context === "object" ? cloneJSON(context) : null
  };
}

function activateWarningReasonIfNeeded(state, violationType, triggerValue, nowMs = Date.now(), context = null) {
  const nextReason = createWarningReason(violationType, triggerValue, state.dayKey, context);
  const activeWarning = state.activeWarning;

  if (!activeWarning) {
    const nextWarning = buildWarningFromReasons([nextReason], {
      status: "warning"
    }, nowMs);

    return {
      state: {
        ...state,
        activeWarning: nextWarning
      },
      activatedWarning: nextWarning,
      activatedReason: nextReason
    };
  }

  if (activeWarning.status !== "warning") {
    return {
      state,
      activatedWarning: null,
      activatedReason: null
    };
  }

  if (activeWarning.reasons.some((reason) => reason.violationKey === nextReason.violationKey)) {
    return {
      state,
      activatedWarning: null,
      activatedReason: null
    };
  }

  const reasons = activeWarning.reasons.concat(nextReason);
  const nextWarning = buildWarningFromReasons(reasons, activeWarning, nowMs);

  return {
    state: {
      ...state,
      activeWarning: nextWarning
    },
    activatedWarning: nextWarning,
    activatedReason: nextReason
  };
}

function addUsageSeconds(stateInput, addedSeconds, nowMs = Date.now(), context = null, policy = null) {
  const state = cloneState(stateInput, nowMs, policy);
  state.dailyUsageSeconds += clampNonNegativeInteger(addedSeconds, 0);

  if (state.dailyUsageSeconds < state.nextTimeTriggerSeconds) {
    return {
      state,
      activatedWarning: null,
      activatedReason: null
    };
  }

  return activateWarningReasonIfNeeded(
    state,
    "time",
    state.nextTimeTriggerSeconds,
    nowMs,
    context
  );
}

function recordShortFormView(stateInput, nowMs = Date.now(), context = null, policy = null) {
  const state = cloneState(stateInput, nowMs, policy);
  state.dailyShortFormCount += 1;

  if (state.dailyShortFormCount < state.nextShortFormTriggerCount) {
    return {
      state,
      activatedWarning: null,
      activatedReason: null
    };
  }

  return activateWarningReasonIfNeeded(
    state,
    SHORT_FORM_VIOLATION_TYPE,
    state.nextShortFormTriggerCount,
    nowMs,
    context
  );
}

function clearActiveWarning(stateInput, nowMs = Date.now(), policy = null) {
  const state = cloneState(stateInput, nowMs, policy);
  state.activeWarning = null;
  return state;
}

function clearActiveWarningReasons(stateInput, reasonKeys = [], nowMs = Date.now(), policy = null) {
  const state = cloneState(stateInput, nowMs, policy);
  const activeWarning = state.activeWarning;
  const reasonKeySet = new Set(Array.isArray(reasonKeys) ? reasonKeys : []);

  if (!activeWarning || reasonKeySet.size === 0) {
    return {
      state,
      clearedWarning: null,
      remainingWarning: activeWarning ? cloneJSON(activeWarning) : null
    };
  }

  const clearedReasons = activeWarning.reasons.filter((reason) => reasonKeySet.has(reason.violationKey));
  if (clearedReasons.length === 0) {
    return {
      state,
      clearedWarning: null,
      remainingWarning: cloneJSON(activeWarning)
    };
  }

  const remainingReasons = activeWarning.reasons.filter((reason) => !reasonKeySet.has(reason.violationKey));
  const clearedWarning = buildWarningFromReasons(clearedReasons, activeWarning, nowMs);
  const remainingWarning = buildWarningFromReasons(remainingReasons, {
    triggeredAt: activeWarning.triggeredAt,
    status: "warning"
  }, nowMs);

  state.activeWarning = remainingWarning;

  return {
    state,
    clearedWarning,
    remainingWarning
  };
}

function markActiveWarningActionable(stateInput, nowMs = Date.now(), policy = null) {
  const state = cloneState(stateInput, nowMs, policy);
  if (!state.activeWarning) {
    return {
      state,
      actionableWarning: null
    };
  }

  const actionableWarning = {
    ...state.activeWarning,
    status: "actionable"
  };
  state.activeWarning = actionableWarning;

  return {
    state,
    actionableWarning
  };
}

function resolveActiveWarningAsNotified(stateInput, nowMs = Date.now(), policy = null) {
  const normalizedPolicy = normalizePolicy(policy);
  const state = cloneState(stateInput, nowMs, normalizedPolicy);
  if (!state.activeWarning) {
    return {
      state,
      resolvedWarning: null
    };
  }

  const resolvedWarning = cloneJSON(state.activeWarning);
  for (const reason of resolvedWarning.reasons) {
    if (reason.violationType === "time") {
      state.nextTimeTriggerSeconds = Math.max(
        state.nextTimeTriggerSeconds,
        reason.triggerValue + normalizedPolicy.timeRetriggerSeconds
      );
      continue;
    }

    state.nextShortFormTriggerCount = Math.max(
      state.nextShortFormTriggerCount,
      reason.triggerValue + normalizedPolicy.shortFormRetriggerCount
    );
  }

  state.lastNotifiedWarningKey = resolvedWarning.warningKey;
  state.activeWarning = null;

  return {
    state,
    resolvedWarning
  };
}

function resolveWarningReasonsAsNotified(stateInput, reasonKeys = [], nowMs = Date.now(), policy = null) {
  const normalizedPolicy = normalizePolicy(policy);
  const cleared = clearActiveWarningReasons(stateInput, reasonKeys, nowMs, normalizedPolicy);
  const state = cleared.state;
  const resolvedWarning = cleared.clearedWarning;

  if (!resolvedWarning) {
    return {
      state,
      resolvedWarning: null,
      remainingWarning: cleared.remainingWarning
    };
  }

  for (const reason of resolvedWarning.reasons) {
    if (reason.violationType === "time") {
      state.nextTimeTriggerSeconds = Math.max(
        state.nextTimeTriggerSeconds,
        reason.triggerValue + normalizedPolicy.timeRetriggerSeconds
      );
      continue;
    }

    state.nextShortFormTriggerCount = Math.max(
      state.nextShortFormTriggerCount,
      reason.triggerValue + normalizedPolicy.shortFormRetriggerCount
    );
  }

  state.lastNotifiedWarningKey = resolvedWarning.warningKey;

  return {
    state,
    resolvedWarning,
    remainingWarning: cleared.remainingWarning
  };
}

globalThis.YTExtDailyTracking = {
  STORAGE_KEY,
  DEFAULT_PLATFORM_ID,
  FIRST_TIME_TRIGGER_SECONDS,
  TIME_RETRIGGER_SECONDS,
  FIRST_SHORT_FORM_TRIGGER_COUNT,
  SHORT_FORM_RETRIGGER_COUNT,
  SHORT_FORM_VIOLATION_TYPE,
  createDefaultPolicy,
  FIRST_SHORTS_TRIGGER_COUNT: FIRST_SHORT_FORM_TRIGGER_COUNT,
  normalizePolicy,
  SHORTS_RETRIGGER_COUNT: SHORT_FORM_RETRIGGER_COUNT,
  addUsageSeconds,
  buildStorageKey,
  buildWarningFromReasons,
  buildViolationKey,
  buildWarningKey,
  clearActiveWarning,
  clearActiveWarningReasons,
  clearActiveViolation: clearActiveWarning,
  cloneState,
  createDayKey,
  createDefaultState,
  markActiveWarningActionable,
  markActiveViolationActionable: markActiveWarningActionable,
  normalizeState,
  recordShortFormView,
  recordShortsView: recordShortFormView,
  resolveWarningReasonsAsNotified,
  resolveActiveWarningAsNotified,
  resolveActiveViolationAsNotified: resolveActiveWarningAsNotified
};
})();
