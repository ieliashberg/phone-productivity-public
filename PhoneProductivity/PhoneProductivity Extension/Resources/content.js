(() => {
function hasDebugQueryFlag(locationObject) {
  try {
    const searchParams = new URLSearchParams(locationObject?.search || "");
    return searchParams.get("yt-ext-debug") === "1";
  } catch (_) {
    return false;
  }
}

const DEBUG = Boolean(globalThis.__YT_EXT_ENABLE_DEBUG__) || hasDebugQueryFlag(globalThis.location);

if (window.__YT_EXT_SCRIPT_ACTIVE__) {
  const existingInstanceId = window.__YT_EXT_SCRIPT_ACTIVE__.instanceId || "unknown";
  window.__YT_EXT_SCRIPT_ACTIVE__.duplicateInjectionCount = (window.__YT_EXT_SCRIPT_ACTIVE__.duplicateInjectionCount || 0) + 1;
  if (DEBUG) {
    console.log("[yt-ext] duplicate content script injection skipped", {
      existingInstanceId,
      duplicateInjectionCount: window.__YT_EXT_SCRIPT_ACTIVE__.duplicateInjectionCount
    });
  }
  return;
}

const SHOW_MARKER = DEBUG;
const LOG_PREFIX = "[yt-ext]";
const MARKER_ID = "yt-ext-debug-marker";
const STYLE_ID = "yt-ext-style";
const WARNING_INTERSTITIAL_ID = "yt-ext-warning-interstitial";
const WARNING_TITLE_ID = "yt-ext-warning-title";
const WARNING_BODY_ID = "yt-ext-warning-body";
const WARNING_META_ID = "yt-ext-warning-meta";
const WARNING_ERROR_ID = "yt-ext-warning-error";
const WARNING_DEBUG_ID = "yt-ext-warning-debug";
const WARNING_BACK_BUTTON_ID = "yt-ext-warning-back-button";
const WARNING_CONTINUE_BUTTON_ID = "yt-ext-warning-continue-button";
const WARNING_ACTIVE_ATTR = "data-yt-ext-warning-active";
const HIDDEN_ATTR = "data-yt-ext-hidden";
const HIDE_REASON_ATTR = "data-yt-ext-hide-reason";
const HOME_BLOCK_ATTR = "data-yt-ext-home-block";
const WATCH_BLOCK_ATTR = "data-yt-ext-watch-block";
const WATCH_AD_BLOCK_ATTR = "data-yt-ext-watch-ad-block";
const YOUTUBE_SHORTS_SPACING_ATTR = "data-yt-ext-shorts-spacing";
const INSTAGRAM_REELS_SPACING_ATTR = "data-yt-ext-instagram-spacing";
const MARKER_HIDE_DELAY_MS = 2200;
const VIOLATION_TICK_MS = 10 * 1000;
const VIOLATION_RETRY_BACKOFF_MS = 60 * 1000;
const RUNTIME_COMMAND_TIMEOUT_MS = 5000;
const CONTENT_DEBUG_LOG_LIMIT = 400;
const INSTAGRAM_NAV_DEBUG_LIMIT = 8;
const CONTENT_INSTANCE_ID = `content-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const CONTENT_BOOTED_AT = new Date().toISOString();
const PAGE_DEBUG_STATE_ID = "yt-ext-page-debug-state";
const PAGE_DEBUG_LOGS_ID = "yt-ext-page-debug-logs";
const PAGE_DEBUG_INJECTED_ATTR = "data-yt-ext-injected";
const PAGE_DEBUG_STATUS_ATTR = "data-yt-ext-status";
const PAGE_DEBUG_PLATFORM_ATTR = "data-yt-ext-platform";
const PAGE_DEBUG_INSTANCE_ATTR = "data-yt-ext-instance-id";
const DailyTracking = globalThis.YTExtDailyTracking;
const SHORT_FORM_VISIBILITY_STORAGE_KEY = "ytExtShortFormVisibilityConfig";
const TRACKING_HISTORY_STORAGE_KEY = "ytExtDailyTrackingHistory";
const APP_DASHBOARD_LABEL = "All media";
const APP_DASHBOARD_SHORT_FORM_LABEL_SINGULAR = "Short-form view";
const APP_DASHBOARD_SHORT_FORM_LABEL_PLURAL = "Short-form views";
const APP_DASHBOARD_WINDOW_DAYS = 7;
const TRACKING_HISTORY_RETENTION_DAYS = 30;

if (DEBUG && document.documentElement) {
  document.documentElement.setAttribute(PAGE_DEBUG_INJECTED_ATTR, "1");
  document.documentElement.setAttribute(PAGE_DEBUG_STATUS_ATTR, "loading");
  document.documentElement.setAttribute(PAGE_DEBUG_INSTANCE_ATTR, CONTENT_INSTANCE_ID);
}

if (!DailyTracking) {
  throw new Error("[yt-ext] daily tracking helper missing");
}

const SHORT_FORM_VIOLATION_TYPE = DailyTracking.SHORT_FORM_VIOLATION_TYPE || "shorts";
const FIRST_SHORT_FORM_TRIGGER_COUNT = DailyTracking.FIRST_SHORT_FORM_TRIGGER_COUNT
  || DailyTracking.FIRST_SHORTS_TRIGGER_COUNT
  || 1;
const SHORT_FORM_RETRIGGER_COUNT = DailyTracking.SHORT_FORM_RETRIGGER_COUNT
  || DailyTracking.SHORTS_RETRIGGER_COUNT
  || 10;

function matchesYouTubeHost(hostname) {
  return /(^|\.)youtube\.com$/i.test(hostname);
}

function matchesInstagramHost(hostname) {
  return /(^|\.)instagram\.com$/i.test(hostname);
}

const PLATFORM_CONFIGS = {
  youtube: {
    id: "youtube",
    matchHost: matchesYouTubeHost,
    displayName: "YouTube",
    trackingPolicy: {
      firstTimeTriggerSeconds: DailyTracking.FIRST_TIME_TRIGGER_SECONDS || 30 * 60,
      firstShortFormTriggerCount: FIRST_SHORT_FORM_TRIGGER_COUNT,
      shortFormRetriggerCount: SHORT_FORM_RETRIGGER_COUNT
    },
    warningKicker: "YouTube Limit Reached",
    shortFormLabelSingular: "Short",
    shortFormLabelPlural: "Shorts",
    shortFormLabelLowerPlural: "shorts",
    firstShortFormWarningBody: "Are you sure you want to start watching shorts?",
    getShortFormDetectionState() {
      return {
        pathMatch: window.location.pathname.startsWith("/shorts"),
        reelPlayerCount: document.querySelectorAll("ytm-reel-player-renderer, ytm-reel-player-overlay-renderer").length
      };
    },
    isShortFormPage() {
      const state = this.getShortFormDetectionState();
      return state.pathMatch || state.reelPlayerCount > 0;
    },
    getCurrentShortFormKey() {
      const shortFormIdMatch = window.location.pathname.match(/^\/shorts\/([^/?#]+)/);
      if (shortFormIdMatch?.[1]) {
        return `shorts:${shortFormIdMatch[1]}`;
      }

      if (window.location.pathname.startsWith("/shorts")) {
        return `shorts-path:${window.location.pathname}`;
      }

      return `shorts-url:${window.location.pathname}`;
    },
    shouldCountUsageTime() {
      return isTrackedYouTubeUsageSurface();
    },
    getShortFormMediaElements() {
      return Array.from(document.querySelectorAll("video"))
        .filter((element) => typeof element.pause === "function");
    }
  },
  instagram: {
    id: "instagram",
    matchHost: matchesInstagramHost,
    displayName: "Instagram",
    trackingPolicy: {
      firstTimeTriggerSeconds: DailyTracking.FIRST_TIME_TRIGGER_SECONDS || 30 * 60,
      firstShortFormTriggerCount: 1,
      shortFormRetriggerCount: SHORT_FORM_RETRIGGER_COUNT
    },
    warningKicker: "Instagram Limit Reached",
    shortFormLabelSingular: "Reel",
    shortFormLabelPlural: "Reels",
    shortFormLabelLowerPlural: "reels",
    firstShortFormWarningBody: "Are you sure you want to start watching reels?",
    getShortFormDetectionState() {
      return {
        reelPathMatch: /^\/reel\/[^/?#]+\/?$/i.test(window.location.pathname),
        reelsPathMatch: /^\/reels(\/|$)/i.test(window.location.pathname)
      };
    },
    isShortFormPage() {
      const state = this.getShortFormDetectionState();
      return state.reelPathMatch || state.reelsPathMatch;
    },
    getCurrentShortFormKey() {
      const reelIdMatch = window.location.pathname.match(/^\/reel\/([^/?#]+)/i);
      if (reelIdMatch?.[1]) {
        return `reel:${reelIdMatch[1]}`;
      }

      if (/^\/reels(\/|$)/i.test(window.location.pathname)) {
        return `reels-path:${window.location.pathname}`;
      }

      return `reels-url:${window.location.pathname}`;
    },
    shouldCountUsageTime() {
      return isTrackedInstagramUsageSurface();
    },
    getShortFormMediaElements() {
      return Array.from(document.querySelectorAll("video"))
        .filter((element) => typeof element.pause === "function");
    }
  }
};

const DASHBOARD_PLATFORM_IDS = Object.keys(PLATFORM_CONFIGS);

window.__YT_EXT_SCRIPT_ACTIVE__ = {
  instanceId: CONTENT_INSTANCE_ID,
  bootedAt: CONTENT_BOOTED_AT,
  duplicateInjectionCount: 0
};

let observerStarted = false;
let lastState = "boot";
let markerHideTimeoutId = null;
let hideScheduled = false;
let violationIntervalId = null;
let usageStartedAtMs = null;
const reportedShortFormViolationKeys = new Set();
let trackingState = createDefaultTrackingState(Date.now());
let trackingHistory = {};
let trackingStateReadyPromise = null;
let shortFormVisibilityConfig = createDefaultShortFormVisibilityConfig();
let warningActionInFlight = false;
let warningActionError = null;
let warningActionDebugText = "";
const warningPausedMedia = new Map();
let warningPlaybackEnforcementIntervalId = null;
const violationRetryState = new Map();
const contentDebugLogBuffer = [];
let nextRuntimeTraceId = 1;
let lastInstagramNavDiagnostics = null;

function getCurrentPlatformConfig() {
  const hostname = window.location.hostname;
  return Object.values(PLATFORM_CONFIGS).find((platform) => platform.matchHost(hostname)) || null;
}

function getCurrentPlatformId() {
  return getCurrentPlatformConfig()?.id || DailyTracking.DEFAULT_PLATFORM_ID || "youtube";
}

function getCurrentTrackingPolicy() {
  const rawPolicy = getCurrentPlatformConfig()?.trackingPolicy || null;
  if (typeof DailyTracking.normalizePolicy === "function") {
    return DailyTracking.normalizePolicy(rawPolicy);
  }

  return rawPolicy;
}

function isCurrentPlatform(platformId) {
  return getCurrentPlatformId() === platformId;
}

function getTrackingStorageKeyForPlatform(platformId) {
  if (typeof DailyTracking.buildStorageKey === "function") {
    return DailyTracking.buildStorageKey(platformId);
  }

  return DailyTracking.STORAGE_KEY;
}

function getCurrentTrackingStorageKey() {
  return getTrackingStorageKeyForPlatform(getCurrentPlatformId());
}

function getTrackingHistoryStorageKeyForPlatform(platformId = DailyTracking.DEFAULT_PLATFORM_ID || "youtube") {
  const normalizedPlatformId = String(platformId || DailyTracking.DEFAULT_PLATFORM_ID || "youtube")
    .trim()
    .toLowerCase();
  return `${TRACKING_HISTORY_STORAGE_KEY}:${normalizedPlatformId || "youtube"}`;
}

function getCurrentTrackingHistoryStorageKey() {
  return getTrackingHistoryStorageKeyForPlatform(getCurrentPlatformId());
}

function normalizeBooleanFlag(value, fallback = false) {
  return typeof value === "boolean"
    ? value
    : fallback;
}

function createDefaultShortFormVisibilityConfig() {
  return {
    hideYouTubeShorts: true,
    hideInstagramReels: true
  };
}

function normalizeShortFormVisibilityConfig(config) {
  const fallback = createDefaultShortFormVisibilityConfig();
  return {
    hideYouTubeShorts: normalizeBooleanFlag(config?.hideYouTubeShorts, fallback.hideYouTubeShorts),
    hideInstagramReels: normalizeBooleanFlag(config?.hideInstagramReels, fallback.hideInstagramReels)
  };
}

function shortFormVisibilityConfigsEqual(leftConfig, rightConfig) {
  const left = normalizeShortFormVisibilityConfig(leftConfig);
  const right = normalizeShortFormVisibilityConfig(rightConfig);
  return left.hideYouTubeShorts === right.hideYouTubeShorts
    && left.hideInstagramReels === right.hideInstagramReels;
}

function setShortFormVisibilityConfig(config, source = "unknown") {
  const normalizedConfig = normalizeShortFormVisibilityConfig(config);
  const changed = !shortFormVisibilityConfigsEqual(shortFormVisibilityConfig, normalizedConfig);
  shortFormVisibilityConfig = normalizedConfig;
  if (changed) {
    log("short form visibility config applied", {
      source,
      hideYouTubeShorts: normalizedConfig.hideYouTubeShorts,
      hideInstagramReels: normalizedConfig.hideInstagramReels
    });
  }

  return changed;
}

function shouldHideShortFormSurface(platformId = getCurrentPlatformId()) {
  if (platformId === "youtube") {
    return shortFormVisibilityConfig.hideYouTubeShorts;
  }

  if (platformId === "instagram") {
    return shortFormVisibilityConfig.hideInstagramReels;
  }

  return true;
}

function createDefaultTrackingState(nowMs = Date.now()) {
  return DailyTracking.createDefaultState(nowMs, getCurrentTrackingPolicy());
}

function normalizeTrackingState(state, nowMs = Date.now()) {
  return DailyTracking.normalizeState(state, nowMs, getCurrentTrackingPolicy());
}

function cloneTrackingState(state, nowMs = Date.now()) {
  return DailyTracking.cloneState(state, nowMs, getCurrentTrackingPolicy());
}

function getPersistedCountedShortFormKeys(state = trackingState) {
  return Array.isArray(state?.countedShortFormKeys)
    ? state.countedShortFormKeys.filter((entry) => typeof entry === "string" && entry)
    : [];
}

function syncReportedShortFormViolationKeys(state = trackingState) {
  reportedShortFormViolationKeys.clear();
  for (const key of getPersistedCountedShortFormKeys(state)) {
    reportedShortFormViolationKeys.add(key);
  }
}

function withLegacyTrackingAliases(state) {
  if (!state || typeof state !== "object") {
    return state;
  }

  return {
    ...state,
    dailyYoutubeSeconds: state.dailyUsageSeconds,
    dailyShortsCount: state.dailyShortFormCount,
    nextShortsTriggerCount: state.nextShortFormTriggerCount
  };
}

function normalizeTrackingStatePatch(partialState = {}) {
  if (!partialState || typeof partialState !== "object") {
    return {};
  }

  const normalizedPatch = {
    ...partialState
  };

  if (!("dailyUsageSeconds" in normalizedPatch) && "dailyYoutubeSeconds" in normalizedPatch) {
    normalizedPatch.dailyUsageSeconds = normalizedPatch.dailyYoutubeSeconds;
  }
  if (!("dailyShortFormCount" in normalizedPatch) && "dailyShortsCount" in normalizedPatch) {
    normalizedPatch.dailyShortFormCount = normalizedPatch.dailyShortsCount;
  }
  if (!("nextShortFormTriggerCount" in normalizedPatch) && "nextShortsTriggerCount" in normalizedPatch) {
    normalizedPatch.nextShortFormTriggerCount = normalizedPatch.nextShortsTriggerCount;
  }

  return normalizedPatch;
}

function cloneForLog(value) {
  if (value === undefined) {
    return undefined;
  }

  try {
    return JSON.parse(JSON.stringify(value));
  } catch (_) {
    return {
      serializationError: true,
      stringValue: String(value)
    };
  }
}

function normalizeNonNegativeInteger(value, fallback = 0) {
  const normalizedValue = Number(value);
  if (!Number.isFinite(normalizedValue)) {
    return fallback;
  }

  return Math.max(0, Math.floor(normalizedValue));
}

function listRecentDayKeys(dayCount = APP_DASHBOARD_WINDOW_DAYS, nowMs = Date.now()) {
  const anchor = new Date(nowMs);
  anchor.setHours(12, 0, 0, 0);

  const dayKeys = [];
  for (let offset = dayCount - 1; offset >= 0; offset -= 1) {
    const day = new Date(anchor);
    day.setDate(anchor.getDate() - offset);
    dayKeys.push(DailyTracking.createDayKey(day.getTime()));
  }

  return dayKeys;
}

function createHistoryRetentionKeySet(nowMs = Date.now(), retentionDays = TRACKING_HISTORY_RETENTION_DAYS) {
  return new Set(listRecentDayKeys(retentionDays, nowMs));
}

function normalizeTrackingHistoryEntry(value) {
  if (!value || typeof value !== "object") {
    return {
      usageSeconds: 0,
      shortFormCount: 0
    };
  }

  return {
    usageSeconds: normalizeNonNegativeInteger(value.usageSeconds ?? value.dailyUsageSeconds, 0),
    shortFormCount: normalizeNonNegativeInteger(
      value.shortFormCount ?? value.dailyShortFormCount ?? value.dailyShortsCount,
      0
    )
  };
}

function normalizeTrackingHistory(value, nowMs = Date.now()) {
  const input = value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
  const allowedDayKeys = createHistoryRetentionKeySet(nowMs);
  const normalizedHistory = {};

  for (const dayKey of Object.keys(input).sort()) {
    if (!allowedDayKeys.has(dayKey)) {
      continue;
    }

    normalizedHistory[dayKey] = normalizeTrackingHistoryEntry(input[dayKey]);
  }

  return normalizedHistory;
}

function cloneTrackingHistory(value, nowMs = Date.now()) {
  return normalizeTrackingHistory(cloneForLog(value), nowMs);
}

function setTrackingHistory(nextHistory, reason, now = Date.now()) {
  trackingHistory = normalizeTrackingHistory(nextHistory, now);
  if (!isRoutineUsagePersistenceReason(reason)) {
    log("tracking history updated", {
      reason,
      platformId: getCurrentPlatformId(),
      historyStorageKey: getCurrentTrackingHistoryStorageKey(),
      dayCount: Object.keys(trackingHistory).length
    });
  }
  return trackingHistory;
}

function mergeHistoryEntry(historyInput, dailySnapshot, nowMs = Date.now()) {
  const nextHistory = cloneTrackingHistory(historyInput, nowMs);
  nextHistory[dailySnapshot.dayKey] = normalizeTrackingHistoryEntry({
    usageSeconds: dailySnapshot.dailyUsageSeconds,
    shortFormCount: dailySnapshot.dailyShortFormCount
  });
  return normalizeTrackingHistory(nextHistory, nowMs);
}

function formatRoundedMinutes(totalSeconds) {
  if (totalSeconds <= 0) {
    return 0;
  }

  return Math.max(1, Math.round(totalSeconds / 60));
}

function shouldSyncAppDashboard() {
  return true;
}

function buildEmptyDashboardDays(now = Date.now()) {
  const dayKeys = listRecentDayKeys(APP_DASHBOARD_WINDOW_DAYS, now);
  return dayKeys.map((dayKey) => ({
    dayKey,
    usageSeconds: 0,
    usageMinutes: 0,
    shortFormCount: 0,
    isToday: dayKey === DailyTracking.createDayKey(now)
  }));
}

function buildDashboardSlice(now = Date.now(), historyCollection = {}, options = {}) {
  const days = buildEmptyDashboardDays(now);
  const dayIndex = new Map(days.map((day, index) => [day.dayKey, index]));

  for (const platformHistory of Object.values(historyCollection || {})) {
    const normalizedHistory = normalizeTrackingHistory(platformHistory, now);
    for (const [dayKey, entryValue] of Object.entries(normalizedHistory)) {
      const index = dayIndex.get(dayKey);
      if (index === undefined) {
        continue;
      }

      const entry = normalizeTrackingHistoryEntry(entryValue);
      days[index].usageSeconds += entry.usageSeconds;
      days[index].shortFormCount += entry.shortFormCount;
    }
  }

  for (const day of days) {
    day.usageMinutes = formatRoundedMinutes(day.usageSeconds);
  }

  const totalUsageSeconds = days.reduce((sum, day) => sum + day.usageSeconds, 0);
  const totalShortFormCount = days.reduce((sum, day) => sum + day.shortFormCount, 0);
  const chartMaxUsageSeconds = Math.max(
    1,
    ...days.map((day) => day.usageSeconds)
  );

  return {
    schemaVersion: 2,
    platformId: options.platformId || "all-media",
    platformDisplayName: options.platformDisplayName || APP_DASHBOARD_LABEL,
    shortFormLabelSingular: options.shortFormLabelSingular || APP_DASHBOARD_SHORT_FORM_LABEL_SINGULAR,
    shortFormLabelPlural: options.shortFormLabelPlural || APP_DASHBOARD_SHORT_FORM_LABEL_PLURAL,
    updatedAt: new Date(now).toISOString(),
    dayWindow: APP_DASHBOARD_WINDOW_DAYS,
    hasData: days.some((day) => day.usageSeconds > 0 || day.shortFormCount > 0),
    chartMaxUsageSeconds,
    days,
    week: {
      totalUsageSeconds,
      totalUsageMinutes: formatRoundedMinutes(totalUsageSeconds),
      averageDailyUsageSeconds: Math.round(totalUsageSeconds / APP_DASHBOARD_WINDOW_DAYS),
      averageDailyUsageMinutes: formatRoundedMinutes(totalUsageSeconds / APP_DASHBOARD_WINDOW_DAYS),
      totalShortFormCount
    }
  };
}

function buildDashboardSnapshot(now = Date.now(), historyCollection = {}) {
  const aggregateSnapshot = buildDashboardSlice(now, historyCollection, {
    platformId: "all-media",
    platformDisplayName: APP_DASHBOARD_LABEL,
    shortFormLabelSingular: APP_DASHBOARD_SHORT_FORM_LABEL_SINGULAR,
    shortFormLabelPlural: APP_DASHBOARD_SHORT_FORM_LABEL_PLURAL
  });
  const platforms = {};

  for (const platformId of DASHBOARD_PLATFORM_IDS) {
    const platform = PLATFORM_CONFIGS[platformId];
    platforms[platformId] = buildDashboardSlice(now, {
      [platformId]: historyCollection?.[platformId] || {}
    }, {
      platformId,
      platformDisplayName: platform?.displayName || platformId,
      shortFormLabelSingular: platform?.shortFormLabelSingular || APP_DASHBOARD_SHORT_FORM_LABEL_SINGULAR,
      shortFormLabelPlural: platform?.shortFormLabelPlural || APP_DASHBOARD_SHORT_FORM_LABEL_PLURAL
    });
  }

  return {
    ...aggregateSnapshot,
    platforms
  };
}

async function getStoredTrackingHistoryCollection(now = Date.now()) {
  const storage = getStorageArea();
  if (!storage) {
    return {};
  }

  let values = {};
  if (typeof browser !== "undefined" && browser.storage?.local === storage) {
    values = await storage.get(null);
  } else {
    values = await new Promise((resolve) => {
      storage.get(null, (result) => {
        resolve(result || {});
      });
    });
  }

  const historyCollection = {};
  for (const [storageKey, history] of Object.entries(values || {})) {
    if (!storageKey.startsWith(`${TRACKING_HISTORY_STORAGE_KEY}:`)) {
      continue;
    }

    const platformId = storageKey.slice(TRACKING_HISTORY_STORAGE_KEY.length + 1).trim().toLowerCase();
    if (!platformId) {
      continue;
    }

    historyCollection[platformId] = normalizeTrackingHistory(history, now);
  }

  return historyCollection;
}

async function syncAppDashboardSnapshot(reason, now = Date.now()) {
  if (!shouldSyncAppDashboard()) {
    return {
      ok: true,
      skipped: true,
      reason: "platform-not-dashboard-target"
    };
  }

  const historyCollection = await getStoredTrackingHistoryCollection(now);
  historyCollection[getCurrentPlatformId()] = cloneTrackingHistory(trackingHistory, now);
  const snapshot = buildDashboardSnapshot(now, historyCollection);
  let transport = "runtime";
  let response = await sendRuntimeCommand("saveDashboardSnapshot", {
    snapshot
  }, "dashboard snapshot");

  if (response?.ok !== true) {
    transport = "native-fallback";
    response = await sendNativeCommand("saveDashboardSnapshot", {
      snapshot
    }, "dashboard snapshot");
  }

  if (shouldLogDashboardSnapshotSync(reason, response)) {
    log("dashboard snapshot sync attempted", {
      reason,
      transport,
      ok: response?.ok === true,
      error: response?.ok === true ? null : response?.error || null,
      updatedAt: snapshot.updatedAt,
      hasData: snapshot.hasData,
      dayWindow: snapshot.dayWindow
    });
  }

  return response;
}

function setPageDebugAttribute(name, value) {
  if (!DEBUG) return;

  const root = document.documentElement;
  if (!root) return;

  if (value === null || value === undefined || value === "") {
    root.removeAttribute(name);
    return;
  }

  root.setAttribute(name, String(value));
}

function ensurePageDebugNode(id) {
  if (!DEBUG) return null;

  const parent = document.documentElement || document.head || document.body;
  if (!parent) return null;

  let node = document.getElementById(id);
  if (!node) {
    node = document.createElement("script");
    node.id = id;
    node.type = "application/json";
    node.setAttribute("data-yt-ext-debug-node", "1");
    parent.appendChild(node);
  }

  return node;
}

function setPageDebugJson(id, value) {
  const node = ensurePageDebugNode(id);
  if (!node) return;

  const nextText = JSON.stringify(cloneForLog(value));
  if (node.textContent !== nextText) {
    node.textContent = nextText;
  }
}

function log(message, details) {
  if (!DEBUG) return;
  contentDebugLogBuffer.push({
    at: new Date().toISOString(),
    instanceId: CONTENT_INSTANCE_ID,
    message,
    details: cloneForLog(details)
  });

  if (contentDebugLogBuffer.length > CONTENT_DEBUG_LOG_LIMIT) {
    contentDebugLogBuffer.splice(0, contentDebugLogBuffer.length - CONTENT_DEBUG_LOG_LIMIT);
  }

  syncPageDebugMirrors();

  if (details === undefined) {
    console.log(`${LOG_PREFIX} ${message}`);
    return;
  }
  console.log(`${LOG_PREFIX} ${message}`, details);
}

function isRoutineUsagePersistenceReason(reason) {
  const normalizedReason = String(reason || "");
  return normalizedReason === "usage-checkpoint"
    || normalizedReason === "usage-pause"
    || normalizedReason === "persist:usage-checkpoint"
    || normalizedReason === "persist:usage-pause";
}

function shouldLogTrackingPersistence(reason, details = {}) {
  if (!isRoutineUsagePersistenceReason(reason)) {
    return true;
  }

  return Boolean(details?.activatedReason || details?.activeWarning);
}

function shouldLogDashboardSnapshotSync(reason, response) {
  if (!isRoutineUsagePersistenceReason(reason)) {
    return true;
  }

  return response?.ok !== true && response?.skipped !== true;
}

function shouldLogRuntimeTransportLifecycle(command) {
  return command !== "saveDashboardSnapshot";
}

function summarizeInstagramNavNode(node) {
  if (!node) return null;

  return {
    ...summarizeElement(node),
    href: node.getAttribute?.("href") || "",
    role: node.getAttribute?.("role") || "",
    ariaLabel: node.getAttribute?.("aria-label") || "",
    title: node.getAttribute?.("title") || "",
    dataHideReason: node.getAttribute?.(HIDE_REASON_ATTR) || "",
    hiddenByExtension: node.getAttribute?.(HIDDEN_ATTR) === "1"
  };
}

function setInstagramNavDiagnostics(diagnostics) {
  lastInstagramNavDiagnostics = cloneForLog(diagnostics);
  syncPageDebugMirrors();
  return lastInstagramNavDiagnostics;
}

function createRuntimeTraceId(command) {
  const traceId = `${command}-${Date.now().toString(36)}-${nextRuntimeTraceId}`;
  nextRuntimeTraceId += 1;
  return traceId;
}

function summarizeRuntimePayload(payload) {
  return {
    keys: Object.keys(payload || {}),
    hasDetails: Boolean(payload?.details),
    url: payload?.url || null,
    violationType: payload?.violationType || null
  };
}

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    [${HIDDEN_ATTR}="1"] {
      display: none !important;
    }

    html[${HOME_BLOCK_ATTR}="1"] ytm-browse,
    html[${HOME_BLOCK_ATTR}="1"] ytm-page-manager > ytm-browse,
    html[${HOME_BLOCK_ATTR}="1"] ytm-browse ytm-single-column-browse-results-renderer,
    html[${HOME_BLOCK_ATTR}="1"] ytm-browse ytm-section-list-renderer,
    html[${HOME_BLOCK_ATTR}="1"] ytm-browse ytm-rich-grid-renderer,
    html[${HOME_BLOCK_ATTR}="1"] ytm-browse ytm-rich-item-renderer,
    html[${HOME_BLOCK_ATTR}="1"] ytm-browse ytm-rich-section-renderer,
    html[${HOME_BLOCK_ATTR}="1"] ytm-browse ytm-item-section-renderer,
    html[${HOME_BLOCK_ATTR}="1"] ytm-browse ytm-video-with-context-renderer,
    html[${HOME_BLOCK_ATTR}="1"] ytm-browse ytm-compact-video-renderer,
    html[${HOME_BLOCK_ATTR}="1"] ytm-browse ytm-reel-shelf-renderer,
    html[${HOME_BLOCK_ATTR}="1"] ytm-browse #contents,
    html[${HOME_BLOCK_ATTR}="1"] ytm-browse .tab-content {
      display: none !important;
    }

    html[${WATCH_BLOCK_ATTR}="1"] ytm-watch ytm-watch-next-secondary-results-renderer,
    html[${WATCH_BLOCK_ATTR}="1"] ytm-watch ytm-item-section-renderer[data-content-type="related"],
    html[${WATCH_BLOCK_ATTR}="1"] ytm-watch ytm-item-section-renderer[section-identifier="related-items"],
    html[${WATCH_BLOCK_ATTR}="1"] ytm-watch a.ytm-suggestion-set.ytm-videowall-still {
      display: none !important;
    }

    html[${WATCH_AD_BLOCK_ATTR}="1"] ytm-watch ytm-ad-slot-renderer,
    html[${WATCH_AD_BLOCK_ATTR}="1"] ytm-watch ytm-companion-slot-renderer,
    html[${WATCH_AD_BLOCK_ATTR}="1"] ytm-watch ytm-display-ad-renderer,
    html[${WATCH_AD_BLOCK_ATTR}="1"] ytm-watch ytm-promoted-sparkles-web-renderer,
    html[${WATCH_AD_BLOCK_ATTR}="1"] ytm-watch ytm-promoted-video-renderer {
      display: none !important;
    }

    #${WARNING_INTERSTITIAL_ID} {
      position: fixed;
      inset: 0;
      z-index: 2147483646;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: rgba(10, 10, 12, 0.56);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
    }

    #${WARNING_INTERSTITIAL_ID}[data-visible="1"] {
      display: flex;
    }

    html[${WARNING_ACTIVE_ATTR}="1"] ytm-reel-player-renderer,
    html[${WARNING_ACTIVE_ATTR}="1"] ytm-reel-player-overlay-renderer,
    html[${WARNING_ACTIVE_ATTR}="1"] video {
      pointer-events: none !important;
    }

    #${WARNING_INTERSTITIAL_ID} [data-yt-ext-warning-card="1"] {
      width: min(100%, 360px);
      padding: 24px 20px 18px;
      border: 1px solid rgba(17, 24, 39, 0.08);
      border-radius: 24px;
      background: rgba(255, 255, 255, 0.97);
      color: #111827;
      box-shadow: 0 22px 50px rgba(15, 23, 42, 0.24);
      font: 15px/1.45 -apple-system, BlinkMacSystemFont, sans-serif;
      pointer-events: auto;
    }

    #${WARNING_INTERSTITIAL_ID} [data-yt-ext-warning-kicker="1"] {
      margin: 0 0 8px;
      color: #6b7280;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }

    #${WARNING_TITLE_ID} {
      margin: 0;
      color: #111827;
      font-size: 30px;
      line-height: 1.02;
      font-weight: 700;
      letter-spacing: -0.04em;
    }

    #${WARNING_BODY_ID} {
      margin: 14px 0 0;
      color: #111827;
      font-size: 17px;
      font-weight: 600;
      line-height: 1.35;
      white-space: pre-line;
    }

    #${WARNING_META_ID} {
      margin: 10px 0 0;
      color: #6b7280;
      font-size: 13px;
      line-height: 1.35;
    }

    #${WARNING_ERROR_ID} {
      margin: 12px 0 0;
      padding: 10px 12px;
      border-radius: 14px;
      background: rgba(185, 28, 28, 0.08);
      color: #991b1b;
      font-size: 13px;
    }

    #${WARNING_DEBUG_ID} {
      margin: 10px 0 0;
      color: #6b7280;
      font-size: 12px;
      font-family: ui-monospace, "SF Mono", monospace;
      white-space: pre-wrap;
      word-break: break-word;
    }

    #${WARNING_INTERSTITIAL_ID} [data-yt-ext-warning-actions="1"] {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin-top: 18px;
    }

    #${WARNING_INTERSTITIAL_ID} button {
      appearance: none;
      border: 1px solid transparent;
      border-radius: 16px;
      min-height: 50px;
      padding: 0 16px;
      font: inherit;
      font-weight: 700;
      letter-spacing: -0.01em;
    }

    #${WARNING_BACK_BUTTON_ID} {
      background: #111827;
      color: #ffffff;
    }

    #${WARNING_CONTINUE_BUTTON_ID} {
      border-color: rgba(185, 28, 28, 0.18);
      background: rgba(185, 28, 28, 0.06);
      color: #991b1b;
    }

    #${WARNING_INTERSTITIAL_ID} button[disabled] {
      opacity: 0.6;
      box-shadow: none;
    }

    #${MARKER_ID} {
      position: fixed;
      right: 12px;
      bottom: 12px;
      z-index: 2147483647;
      padding: 6px 9px;
      border-radius: 999px;
      background: rgba(15, 15, 15, 0.92);
      color: #fff;
      font: 11px/1.2 -apple-system, BlinkMacSystemFont, sans-serif;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
      pointer-events: none;
    }
  `;

  (document.head || document.documentElement).appendChild(style);
}

function ensureMarker() {
  let marker = document.getElementById(MARKER_ID);
  if (!marker) {
    marker = document.createElement("div");
    marker.id = MARKER_ID;
    document.documentElement.appendChild(marker);
  }
  return marker;
}

function ensureWarningInterstitial() {
  let root = document.getElementById(WARNING_INTERSTITIAL_ID);
  if (root) {
    return root;
  }

  root = document.createElement("div");
  root.id = WARNING_INTERSTITIAL_ID;
  root.setAttribute("data-visible", "0");
  root.hidden = true;
  root.innerHTML = `
    <div data-yt-ext-warning-card="1" role="alertdialog" aria-modal="true" aria-labelledby="${WARNING_TITLE_ID}">
      <p data-yt-ext-warning-kicker="1"></p>
      <h1 id="${WARNING_TITLE_ID}"></h1>
      <p id="${WARNING_BODY_ID}"></p>
      <p id="${WARNING_META_ID}"></p>
      <p id="${WARNING_ERROR_ID}" hidden></p>
      <p id="${WARNING_DEBUG_ID}" hidden></p>
      <div data-yt-ext-warning-actions="1">
        <button id="${WARNING_BACK_BUTTON_ID}" type="button">Leave</button>
        <button id="${WARNING_CONTINUE_BUTTON_ID}" type="button">Continue</button>
      </div>
    </div>
  `;

  const backButton = root.querySelector(`#${WARNING_BACK_BUTTON_ID}`);
  const continueButton = root.querySelector(`#${WARNING_CONTINUE_BUTTON_ID}`);
  backButton?.addEventListener("click", () => {
    void backOutOfActiveWarning();
  });
  continueButton?.addEventListener("click", () => {
    void continueActiveWarning();
  });

  (document.body || document.documentElement).appendChild(root);
  return root;
}

function setTextIfChanged(node, nextText) {
  if (!node) return;
  if (node.textContent !== nextText) {
    node.textContent = nextText;
  }
}

function setNodeHidden(node, hidden) {
  if (!node) return;
  if (node.hidden !== hidden) {
    node.hidden = hidden;
  }
}

function setDisabledState(node, disabled) {
  if (!node) return;
  if (node.disabled !== disabled) {
    node.disabled = disabled;
  }
}

function formatCompactDurationLabel(totalSeconds) {
  const minutes = Math.max(1, Math.round(totalSeconds / 60));
  if (minutes < 60) {
    return `${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;

  if (remainingMinutes === 0) {
    return `${hours} hr`;
  }

  return `${hours} hr ${remainingMinutes} min`;
}

function formatShortFormCountSummary(shortFormCount, platform = getCurrentPlatformConfig()) {
  const trackingPolicy = getCurrentTrackingPolicy();
  const shortFormLabelSingular = platform?.shortFormLabelSingular || "Short-form video";
  const shortFormLabelPlural = platform?.shortFormLabelPlural || `${shortFormLabelSingular}s`;
  const shortFormLabelLowerSingular = shortFormLabelSingular.toLowerCase();
  const shortFormLabelLowerPlural = platform?.shortFormLabelLowerPlural || shortFormLabelPlural.toLowerCase();

  if (shortFormCount <= trackingPolicy.firstShortFormTriggerCount) {
    return platform?.firstShortFormWarningBody
      || `Are you sure you want to start watching ${shortFormLabelLowerPlural}?`;
  }

  const alreadyWatchedCount = Math.max(1, shortFormCount - 1);

  return `You have already watched ${alreadyWatchedCount} ${
    alreadyWatchedCount === 1 ? shortFormLabelLowerSingular : shortFormLabelLowerPlural
  } today.`;
}

function formatTimeSpentSummary(totalSeconds, platformDisplayName) {
  return `${formatCompactDurationLabel(totalSeconds)} on ${platformDisplayName} today.`;
}

function getWarningReasons(activeWarning) {
  return Array.isArray(activeWarning?.reasons) ? activeWarning.reasons : [];
}

function getWarningReason(activeWarning, violationType) {
  return getWarningReasons(activeWarning).find((reason) => reason.violationType === violationType) || null;
}

function getWarningViolationType(activeWarning) {
  const reasons = getWarningReasons(activeWarning);
  if (reasons.length === 0) {
    return "unknown";
  }

  if (reasons.length === 1) {
    return reasons[0].violationType;
  }

  return "combined";
}

function shouldPresentWarningReason(reason) {
  if (!reason) {
    return false;
  }

  if (reason.violationType === SHORT_FORM_VIOLATION_TYPE) {
    return isShortFormPage();
  }

  return true;
}

function buildPresentedWarning(activeWarning) {
  const reasons = getWarningReasons(activeWarning);
  if (reasons.length === 0) {
    return null;
  }

  const presentedReasons = reasons.filter((reason) => shouldPresentWarningReason(reason));
  if (presentedReasons.length === 0) {
    return null;
  }

  if (presentedReasons.length === reasons.length) {
    return activeWarning;
  }

  return DailyTracking.buildWarningFromReasons(presentedReasons, {
    status: activeWarning.status,
    triggeredAt: activeWarning.triggeredAt
  });
}

function getPresentedActiveWarning(snapshot = getCurrentDailyTrackingState()) {
  return buildPresentedWarning(snapshot?.activeWarning || null);
}

function getWarningReasonKeys(activeWarning) {
  return getWarningReasons(activeWarning).map((reason) => reason.violationKey);
}

function isFirstShortsWarningReason(reason) {
  const trackingPolicy = getCurrentTrackingPolicy();
  return reason?.violationType === SHORT_FORM_VIOLATION_TYPE
    && reason.triggerValue === trackingPolicy.firstShortFormTriggerCount;
}

function isFirstShortsLocalPassWarning(activeWarning) {
  const reasons = getWarningReasons(activeWarning);
  return reasons.length === 1 && isFirstShortsWarningReason(reasons[0]);
}

function buildWarningCopy(activeWarning) {
  if (!activeWarning) {
    return {
      kicker: "",
      title: "",
      body: "",
      meta: ""
    };
  }

  const platform = getCurrentPlatformConfig();
  const trackingPolicy = getCurrentTrackingPolicy();
  const platformDisplayName = platform?.displayName || "This site";
  const shortFormLabelPlural = platform?.shortFormLabelPlural || "Short-form videos";
  const timeReason = getWarningReason(activeWarning, "time");
  const shortFormReason = getWarningReason(activeWarning, SHORT_FORM_VIOLATION_TYPE);
  const defaultMeta = "Continuing sends a notification.";
  const firstShortsLocalPassMeta = `Continue once. Next warning at ${
    trackingPolicy.shortFormRetriggerCount
  } ${shortFormLabelPlural}.`;
  const title = "Time to stop";

  if (timeReason && !shortFormReason) {
    return {
      kicker: platformDisplayName,
      title,
      body: formatTimeSpentSummary(timeReason.triggerValue, platformDisplayName),
      meta: defaultMeta
    };
  }

  if (shortFormReason && !timeReason) {
    const shortFormCount = shortFormReason.triggerValue;
    return {
      kicker: platformDisplayName,
      title,
      body: formatShortFormCountSummary(shortFormCount, platform),
      meta: isFirstShortsLocalPassWarning(activeWarning)
        ? firstShortsLocalPassMeta
        : defaultMeta
    };
  }

  const reasons = [];
  if (timeReason) {
    reasons.push(formatTimeSpentSummary(timeReason.triggerValue, platformDisplayName));
  }
  if (shortFormReason) {
    reasons.push(formatShortFormCountSummary(shortFormReason.triggerValue, platform));
  }

  return {
    kicker: platformDisplayName,
    title,
    body: reasons.join("\n"),
    meta: defaultMeta
  };
}

function getWarningState() {
  const snapshot = getCurrentDailyTrackingState();
  const storedActiveWarning = snapshot.activeWarning;
  const activeWarning = getPresentedActiveWarning(snapshot);
  const root = document.getElementById(WARNING_INTERSTITIAL_ID);
  const copy = buildWarningCopy(activeWarning);

  return {
    visible: Boolean(activeWarning),
    actionInFlight: warningActionInFlight,
    actionError: warningActionError,
    actionDebugText: DEBUG && warningActionError ? warningActionDebugText : "",
    activeWarning: summarizeActiveWarning(activeWarning),
    storedActiveWarning: summarizeActiveWarning(storedActiveWarning),
    lastNotifiedWarningKey: snapshot.lastNotifiedWarningKey,
    kickerText: copy.kicker,
    titleText: copy.title,
    bodyText: copy.body,
    metaText: copy.meta,
    domVisible: root ? root.getAttribute("data-visible") === "1" : false
  };
}

function buildViolationStateSnapshot(now = Date.now()) {
  const snapshot = getCurrentDailyTrackingState(now);

  return {
    platformId: getCurrentPlatformId(),
    trackingStorageKey: getCurrentTrackingStorageKey(),
    trackingPolicy: cloneForLog(getCurrentTrackingPolicy()),
    usageMinutes: Math.floor(snapshot.dailyUsageSeconds / 60),
    dailyUsageSeconds: snapshot.dailyUsageSeconds,
    dailyShortFormCount: snapshot.dailyShortFormCount,
    dailyYoutubeSeconds: snapshot.dailyYoutubeSeconds,
    dailyShortsCount: snapshot.dailyShortsCount,
    nextTimeTriggerSeconds: snapshot.nextTimeTriggerSeconds,
    nextShortFormTriggerCount: snapshot.nextShortFormTriggerCount,
    nextShortsTriggerCount: snapshot.nextShortsTriggerCount,
    activeWarning: cloneForLog(snapshot.activeWarning),
    lastNotifiedWarningKey: snapshot.lastNotifiedWarningKey,
    isShortFormPage: isShortFormPage(),
    isShortsPage: isShortsPage(),
    violationRetryBackoffs: getViolationRetrySnapshot(),
    countedShortFormPageKeys: getPersistedCountedShortFormKeys(snapshot),
    countedShortsPageKeys: getPersistedCountedShortFormKeys(snapshot)
  };
}

function buildPageDebugSnapshot(now = Date.now()) {
  return {
    ok: true,
    status: "ready",
    instanceId: CONTENT_INSTANCE_ID,
    bootedAt: CONTENT_BOOTED_AT,
    lastState,
    url: window.location.href,
    platformId: getCurrentPlatformId(),
    trackingStorageKey: getCurrentTrackingStorageKey(),
    trackingPolicy: cloneForLog(getCurrentTrackingPolicy()),
    instagramNavDiagnostics: cloneForLog(lastInstagramNavDiagnostics),
    violationState: buildViolationStateSnapshot(now),
    warningState: cloneForLog(getWarningState()),
    logsCount: contentDebugLogBuffer.length
  };
}

function syncPageDebugMirrors(now = Date.now()) {
  if (!DEBUG) return;

  setPageDebugAttribute(PAGE_DEBUG_INJECTED_ATTR, "1");
  setPageDebugAttribute(PAGE_DEBUG_STATUS_ATTR, "ready");
  setPageDebugAttribute(PAGE_DEBUG_PLATFORM_ATTR, getCurrentPlatformId());
  setPageDebugAttribute(PAGE_DEBUG_INSTANCE_ATTR, CONTENT_INSTANCE_ID);
  setPageDebugJson(PAGE_DEBUG_STATE_ID, buildPageDebugSnapshot(now));
  setPageDebugJson(PAGE_DEBUG_LOGS_ID, {
    ok: true,
    logs: contentDebugLogBuffer.slice()
  });
}

function renderWarningInterstitial() {
  ensureStyles();
  const root = ensureWarningInterstitial();
  const kicker = root.querySelector('[data-yt-ext-warning-kicker="1"]');
  const title = root.querySelector(`#${WARNING_TITLE_ID}`);
  const body = root.querySelector(`#${WARNING_BODY_ID}`);
  const meta = root.querySelector(`#${WARNING_META_ID}`);
  const error = root.querySelector(`#${WARNING_ERROR_ID}`);
  const debug = root.querySelector(`#${WARNING_DEBUG_ID}`);
  const continueButton = root.querySelector(`#${WARNING_CONTINUE_BUTTON_ID}`);

  const warningState = getWarningState();
  const visible = warningState.visible;
  syncWarningPlaybackState(visible);

  if (!visible) {
    if (root.getAttribute("data-visible") !== "0") {
      root.setAttribute("data-visible", "0");
    }
    setNodeHidden(root, true);
    setTextIfChanged(kicker, "");
    setTextIfChanged(title, "");
    setTextIfChanged(body, "");
    setTextIfChanged(meta, "");
    setTextIfChanged(error, "");
    setTextIfChanged(debug, "");
    setNodeHidden(error, true);
    setNodeHidden(debug, true);
    setDisabledState(continueButton, false);
    syncPageDebugMirrors();
    return;
  }

  setTextIfChanged(kicker, warningState.kickerText);
  setTextIfChanged(title, warningState.titleText);
  setTextIfChanged(body, warningState.bodyText);
  setTextIfChanged(meta, warningState.metaText);
  setTextIfChanged(error, warningState.actionError || "");
  setTextIfChanged(debug, "");
  setNodeHidden(kicker, !warningState.kickerText);
  setNodeHidden(body, !warningState.bodyText);
  setNodeHidden(meta, !warningState.metaText);
  setNodeHidden(error, !warningState.actionError);
  setNodeHidden(debug, true);
  setDisabledState(continueButton, warningState.actionInFlight);

  if (root.getAttribute("data-visible") !== "1") {
    root.setAttribute("data-visible", "1");
  }
  setNodeHidden(root, false);
  syncPageDebugMirrors();
}

function setWarningActionDebug(stage, details = {}, options = {}) {
  const suffix = Object.keys(details).length > 0
    ? ` ${JSON.stringify(details)}`
    : "";
  if (options.surface === true) {
    warningActionDebugText = `debug: ${stage}${suffix}`;
  }
  log("warning action debug", {
    stage,
    details
  });
  if (options.surface === true) {
    renderWarningInterstitial();
  }
}

function buildWarningTransportDebugDetails(diagnostics) {
  return {
    hasWebhookURL: Boolean(diagnostics?.hasWebhookURL),
    resolvedWebhookURL: diagnostics?.resolvedWebhookURL || "",
    nativeReadOk: Boolean(diagnostics?.nativeReadOk),
    nativeReadError: diagnostics?.nativeReadError || null,
    nativeWebhookURL: diagnostics?.nativeWebhookURL || "",
    transport: diagnostics?.transport || null,
    source: diagnostics?.source || null,
    normalized: Boolean(diagnostics?.normalized),
    normalizedFromSuffix: diagnostics?.normalizedFromSuffix || null,
    validationError: diagnostics?.validationError || null
  };
}

async function captureWarningTransportDiagnostics(stage) {
  if (!DEBUG) {
    return null;
  }

  const diagnostics = await getBackgroundTransportDiagnostics();
  if (diagnostics?.ok !== true) {
    log("warning transport diagnostics unavailable", {
      stage,
      diagnostics: cloneForLog(diagnostics)
    });
    return diagnostics;
  }

  return diagnostics;
}

function getShortsMediaElements() {
  const platform = getCurrentPlatformConfig();
  if (!platform?.isShortFormPage()) {
    return [];
  }

  return platform.getShortFormMediaElements();
}

function pauseShortsPlaybackForWarning() {
  const mediaElements = getShortsMediaElements();
  for (const mediaElement of mediaElements) {
    if (!warningPausedMedia.has(mediaElement)) {
      const wasPlaying = typeof mediaElement.paused === "boolean"
        ? mediaElement.paused === false
        : true;
      warningPausedMedia.set(mediaElement, {
        shouldResume: wasPlaying
      });
    }

    const isPlaying = typeof mediaElement.paused === "boolean"
      ? mediaElement.paused === false
      : true;
    if (isPlaying) {
      try {
        mediaElement.pause();
      } catch (_) {}
    }
  }
}

function resumeShortsPlaybackAfterWarning() {
  for (const [mediaElement, entry] of warningPausedMedia.entries()) {
    if (entry?.shouldResume && mediaElement?.isConnected && typeof mediaElement.play === "function") {
      try {
        const playResult = mediaElement.play();
        if (playResult && typeof playResult.catch === "function") {
          playResult.catch(() => {});
        }
      } catch (_) {}
    }
  }

  warningPausedMedia.clear();
}

function startWarningPlaybackEnforcement() {
  if (warningPlaybackEnforcementIntervalId === null) {
    warningPlaybackEnforcementIntervalId = window.setInterval(() => {
      pauseShortsPlaybackForWarning();
    }, 250);
  }

  document.documentElement?.setAttribute(WARNING_ACTIVE_ATTR, "1");
  pauseShortsPlaybackForWarning();
}

function stopWarningPlaybackEnforcement() {
  if (warningPlaybackEnforcementIntervalId !== null) {
    window.clearInterval(warningPlaybackEnforcementIntervalId);
    warningPlaybackEnforcementIntervalId = null;
  }

  document.documentElement?.removeAttribute(WARNING_ACTIVE_ATTR);
  if (warningPausedMedia.size > 0) {
    resumeShortsPlaybackAfterWarning();
  }
}

function syncWarningPlaybackState(visible) {
  if (visible && isShortFormPage()) {
    startWarningPlaybackEnforcement();
    return;
  }

  stopWarningPlaybackEnforcement();
}

function setMarker(state, extra) {
  const previousState = lastState;
  lastState = state;
  if (DEBUG && previousState !== state) {
    log("state", extra ? { state, extra } : { state });
  }
  if (!DEBUG || !SHOW_MARKER) return;

  const marker = ensureMarker();
  marker.textContent = extra ? `yt-ext: ${state} (${extra})` : `yt-ext: ${state}`;
  marker.hidden = false;

  if (markerHideTimeoutId) {
    window.clearTimeout(markerHideTimeoutId);
  }

  markerHideTimeoutId = window.setTimeout(() => {
    marker.hidden = true;
  }, MARKER_HIDE_DELAY_MS);
}

function normalizeText(value) {
  return (value || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function textIncludesLabel(node, label) {
  return normalizeText(node?.textContent).includes(normalizeText(label));
}

function textIncludesShorts(node) {
  return textIncludesLabel(node, "shorts");
}

function textIncludesReels(node) {
  return textIncludesLabel(node, "reels");
}

function attributeIncludesLabel(node, attributeName, label) {
  return normalizeText(node?.getAttribute?.(attributeName)).includes(normalizeText(label));
}

function getInstagramNavigationRoot(node) {
  return node?.closest?.('nav, [role="navigation"], [role="tablist"], header, footer') || null;
}

function getInstagramInteractiveSurface(node) {
  return node?.closest?.('a[href], button, [role="link"], [role="tab"]') || node || null;
}

function hrefTargetsInstagramReels(node) {
  const href = node?.getAttribute?.("href") || "";
  return /(^|\/)reels(\/|$|\?)/i.test(href);
}

function isInstagramReelsNavCandidate(node) {
  return hrefTargetsInstagramReels(node)
    || attributeIncludesLabel(node, "aria-label", "reels")
    || attributeIncludesLabel(node, "title", "reels")
    || textIncludesReels(node);
}

function getInstagramReelsMatchSignals(node) {
  return {
    href: hrefTargetsInstagramReels(node),
    ariaLabel: attributeIncludesLabel(node, "aria-label", "reels"),
    title: attributeIncludesLabel(node, "title", "reels"),
    text: textIncludesReels(node)
  };
}

function collectInstagramInteractiveCandidates(root = document) {
  return Array.from(
    root.querySelectorAll('a[href], button, [role="link"], [role="tab"], [aria-label], [title], svg[aria-label]')
  );
}

function isInstagramLayoutContainer(node) {
  const childElements = Array.from(node?.children || []);
  const interactiveChildCount = childElements.filter((child) =>
    child.querySelector?.('a[href], button, [role="link"], [role="tab"], svg[aria-label]')
  ).length;

  return childElements.length >= 3 && interactiveChildCount >= 2;
}

function findInstagramLayoutContainer(node) {
  let current = node?.parentElement || null;

  while (current && current !== document.body) {
    if (isInstagramLayoutContainer(current)) {
      return current;
    }

    current = current.parentElement;
  }

  return null;
}

function getInstagramContainerChild(node, container) {
  let current = node;

  while (current.parentElement && current.parentElement !== container) {
    current = current.parentElement;
  }

  return current;
}

function isVisibleInstagramCandidate(node) {
  const target = getInstagramInteractiveSurface(node);
  if (!target || !target.isConnected) {
    return false;
  }

  const style = window.getComputedStyle(target);
  return style.display !== "none" && style.visibility !== "hidden";
}

function buildInstagramReelsSurfaceResult(candidate, source) {
  if (!candidate) {
    return null;
  }

  return {
    candidate,
    node: getInstagramNavItemContainer(candidate),
    reason: hrefTargetsInstagramReels(candidate)
      ? `${source}-link`
      : `${source}-text`,
    source
  };
}

function findInstagramReelsCandidate(candidates, source) {
  for (const candidate of candidates) {
    if (!isVisibleInstagramCandidate(candidate)) continue;
    if (!isInstagramReelsNavCandidate(candidate)) continue;
    return buildInstagramReelsSurfaceResult(candidate, source);
  }

  return null;
}

function getInstagramNavItemContainer(node) {
  const interactiveSurface = getInstagramInteractiveSurface(node);
  const navRoot = getInstagramNavigationRoot(interactiveSurface);
  if (navRoot) {
    return getInstagramContainerChild(interactiveSurface, navRoot);
  }

  const layoutContainer = findInstagramLayoutContainer(interactiveSurface);
  if (layoutContainer) {
    return getInstagramContainerChild(interactiveSurface, layoutContainer);
  }

  return interactiveSurface;
}

function collectCandidates() {
  const navItems = Array.from(document.querySelectorAll("ytm-pivot-bar-item-renderer"));
  const navLinks = Array.from(document.querySelectorAll('ytm-pivot-bar-renderer a[href*="/shorts"], a[aria-label*="Shorts"], a[title*="Shorts"]'));

  return {
    navItems,
    navLinks
  };
}

function findShortsSurface() {
  const { navItems, navLinks } = collectCandidates();

  for (const item of navItems) {
    if (!textIncludesShorts(item)) continue;
    return {
      node: item,
      reason: "bottom-nav-text"
    };
  }

  for (const link of navLinks) {
    if (window.location.hostname !== "m.youtube.com" && !link.closest("ytm-pivot-bar-renderer")) {
      continue;
    }

    const container = link.closest("ytm-pivot-bar-item-renderer, a");
    if (container) {
      return {
        node: container,
        reason: "bottom-nav-link"
      };
    }
    return {
      node: link,
      reason: "bottom-nav-link-self"
    };
  }

  return null;
}

function findInstagramReelsSurface() {
  const navRoots = Array.from(document.querySelectorAll('nav, [role="navigation"], [role="tablist"], header, footer'));
  const navCandidates = navRoots.flatMap((root) => collectInstagramInteractiveCandidates(root));
  const navCandidateSet = new Set(navCandidates);
  const documentCandidates = collectInstagramInteractiveCandidates(document)
    .filter((candidate) => !navCandidateSet.has(candidate));
  const result = findInstagramReelsCandidate(navCandidates, "instagram-nav")
    || findInstagramReelsCandidate(documentCandidates, "instagram-page");

  setInstagramNavDiagnostics({
    at: new Date().toISOString(),
    hostname: window.location.hostname,
    path: window.location.pathname,
    url: window.location.href,
    found: Boolean(result),
    navRootCount: navRoots.length,
    navRoots: navRoots.slice(0, INSTAGRAM_NAV_DEBUG_LIMIT).map((root) => summarizeInstagramNavNode(root)),
    navRootOverflowCount: Math.max(0, navRoots.length - INSTAGRAM_NAV_DEBUG_LIMIT),
    candidateCount: navCandidates.length,
    candidates: navCandidates.slice(0, INSTAGRAM_NAV_DEBUG_LIMIT).map((candidate) => ({
      summary: summarizeInstagramNavNode(candidate),
      matches: getInstagramReelsMatchSignals(candidate)
    })),
    candidateOverflowCount: Math.max(0, navCandidates.length - INSTAGRAM_NAV_DEBUG_LIMIT),
    documentCandidateCount: documentCandidates.length,
    documentCandidates: documentCandidates.slice(0, INSTAGRAM_NAV_DEBUG_LIMIT).map((candidate) => ({
      summary: summarizeInstagramNavNode(candidate),
      matches: getInstagramReelsMatchSignals(candidate)
    })),
    documentCandidateOverflowCount: Math.max(0, documentCandidates.length - INSTAGRAM_NAV_DEBUG_LIMIT),
    matchedCandidate: summarizeInstagramNavNode(result?.candidate || null),
    matchedContainer: summarizeInstagramNavNode(result?.node || null),
    matchedReason: result?.reason || null,
    matchedSource: result?.source || null
  });

  if (!result) {
    return null;
  }

  return {
    node: result.node,
    reason: result.reason
  };
}

function isMobileHomePage() {
  if (window.location.hostname !== "m.youtube.com") return false;
  return window.location.pathname === "/";
}

function isTrackedYouTubeUsageSurface() {
  return matchesYouTubeHost(window.location.hostname);
}

function isTrackedInstagramUsageSurface() {
  return matchesInstagramHost(window.location.hostname);
}

function collectHomepageFeedTargets() {
  const feedSelectors = [
    "ytm-browse",
    "ytm-browse ytm-single-column-browse-results-renderer",
    "ytm-browse ytm-section-list-renderer",
    "ytm-browse #contents",
    "ytm-browse .tab-content"
  ];

  const itemSelectors = [
    "ytm-browse ytm-rich-item-renderer",
    "ytm-browse ytm-rich-section-renderer",
    "ytm-browse ytm-item-section-renderer",
    "ytm-browse ytm-video-with-context-renderer",
    "ytm-browse ytm-compact-video-renderer",
    "ytm-browse ytm-reel-shelf-renderer"
  ];

  const matchedFeedNode = feedSelectors
    .map((selector) => ({
      selector,
      node: document.querySelector(selector)
    }))
    .find((entry) => entry.node);

  const matchedItems = Array.from(
    document.querySelectorAll(itemSelectors.join(", "))
  );

  return {
    matchedFeedNode,
    matchedItems
  };
}

function clearHomepageBlankAnnotations() {
  const nodes = Array.from(document.querySelectorAll(`[${HIDE_REASON_ATTR}^="home-feed"]`));
  nodes.forEach((node) => {
    node.removeAttribute(HIDDEN_ATTR);
    node.removeAttribute(HIDE_REASON_ATTR);
  });

  return nodes.length;
}

function applyHomepageBlankState(trigger) {
  const enabled = isMobileHomePage();
  if (enabled) {
    document.documentElement.setAttribute(HOME_BLOCK_ATTR, "1");
  } else {
    document.documentElement.removeAttribute(HOME_BLOCK_ATTR);
  }

  clearHomepageBlankAnnotations();

  if (!enabled) {
    return false;
  }

  const { matchedFeedNode, matchedItems } = collectHomepageFeedTargets();

  if (matchedFeedNode) {
    return true;
  }

  if (matchedItems.length > 0) {
    matchedItems.forEach((node) => {
      node.setAttribute(HIDDEN_ATTR, "1");
      node.setAttribute(HIDE_REASON_ATTR, "home-feed-fallback-item");
    });
    return true;
  }

  return true;
}

function isMobileWatchPage() {
  if (window.location.hostname !== "m.youtube.com") return false;
  return window.location.pathname === "/watch";
}

function collectWatchRecommendationTargets() {
  const containerSelectors = [
    "ytm-watch ytm-watch-next-secondary-results-renderer",
    'ytm-watch ytm-item-section-renderer[data-content-type="related"]',
    'ytm-watch ytm-item-section-renderer[section-identifier="related-items"]'
  ];

  const fallbackItemSelectors = [
    'ytm-watch ytm-item-section-renderer[data-content-type="related"] ytm-compact-video-renderer',
    'ytm-watch ytm-item-section-renderer[section-identifier="related-items"] ytm-compact-video-renderer',
    "ytm-watch ytm-watch-next-secondary-results-renderer ytm-compact-video-renderer",
    "ytm-watch a.ytm-suggestion-set.ytm-videowall-still"
  ];

  const matchedContainer = containerSelectors
    .map((selector) => ({
      selector,
      node: document.querySelector(selector)
    }))
    .find((entry) => entry.node);

  const matchedItems = Array.from(
    document.querySelectorAll(fallbackItemSelectors.join(", "))
  );

  return {
    matchedContainer,
    matchedItems
  };
}

function clearWatchRecommendationAnnotations() {
  const nodes = Array.from(document.querySelectorAll(`[${HIDE_REASON_ATTR}^="watch-feed"]`));
  nodes.forEach((node) => {
    node.removeAttribute(HIDDEN_ATTR);
    node.removeAttribute(HIDE_REASON_ATTR);
  });

  return nodes.length;
}

function applyWatchRecommendationBlockState(trigger) {
  const enabled = isMobileWatchPage();
  if (enabled) {
    document.documentElement.setAttribute(WATCH_BLOCK_ATTR, "1");
  } else {
    document.documentElement.removeAttribute(WATCH_BLOCK_ATTR);
  }

  clearWatchRecommendationAnnotations();

  if (!enabled) {
    return false;
  }

  const { matchedContainer, matchedItems } = collectWatchRecommendationTargets();

  if (matchedContainer) {
    return true;
  }

  if (matchedItems.length > 0) {
    matchedItems.forEach((node) => {
      node.setAttribute(HIDDEN_ATTR, "1");
      node.setAttribute(HIDE_REASON_ATTR, "watch-feed-fallback-item");
    });
    return true;
  }

  return true;
}

function collectWatchAdTargets() {
  const containerSelectors = [
    "ytm-watch ytm-ad-slot-renderer",
    "ytm-watch ytm-companion-slot-renderer",
    "ytm-watch ytm-display-ad-renderer",
    "ytm-watch ytm-promoted-sparkles-web-renderer",
    "ytm-watch ytm-promoted-video-renderer"
  ];

  const matchedContainer = containerSelectors
    .map((selector) => ({
      selector,
      node: document.querySelector(selector)
    }))
    .find((entry) => entry.node);

  const fallbackSections = Array.from(
    document.querySelectorAll("ytm-watch ytm-item-section-renderer")
  ).filter((section) => {
    const adSpecificDescendant = section.querySelector(
      "ytm-ad-slot-renderer, ytm-companion-slot-renderer, ytm-display-ad-renderer, ytm-promoted-sparkles-web-renderer, ytm-promoted-video-renderer"
    );
    if (adSpecificDescendant) return true;

    return Array.from(section.querySelectorAll("*")).some((node) => {
      const tagName = node.tagName?.toLowerCase?.() || "";
      return tagName.includes("-ad-") || tagName.includes("promoted");
    });
  });

  return {
    matchedContainer,
    fallbackSections
  };
}

function clearWatchAdAnnotations() {
  const nodes = Array.from(document.querySelectorAll(`[${HIDE_REASON_ATTR}^="watch-ad"]`));
  nodes.forEach((node) => {
    node.removeAttribute(HIDDEN_ATTR);
    node.removeAttribute(HIDE_REASON_ATTR);
  });

  return nodes.length;
}

function applyWatchAdBlockState(trigger) {
  const enabled = isMobileWatchPage();
  if (enabled) {
    document.documentElement.setAttribute(WATCH_AD_BLOCK_ATTR, "1");
  } else {
    document.documentElement.removeAttribute(WATCH_AD_BLOCK_ATTR);
  }

  clearWatchAdAnnotations();

  if (!enabled) {
    return false;
  }

  const { matchedContainer, fallbackSections } = collectWatchAdTargets();

  if (matchedContainer) {
    return true;
  }

  if (fallbackSections.length > 0) {
    fallbackSections.forEach((node) => {
      node.setAttribute(HIDDEN_ATTR, "1");
      node.setAttribute(HIDE_REASON_ATTR, "watch-ad-fallback-section");
    });
    return true;
  }

  return true;
}

function isYouTubePage() {
  return matchesYouTubeHost(window.location.hostname);
}

function getShortFormDetectionState() {
  return getCurrentPlatformConfig()?.getShortFormDetectionState?.() || {};
}

function getShortsDetectionState() {
  return getShortFormDetectionState();
}

function getCurrentShortFormKey() {
  return getCurrentPlatformConfig()?.getCurrentShortFormKey?.() || `${getCurrentPlatformId()}:${window.location.pathname}`;
}

function getCurrentShortsKey() {
  return getCurrentShortFormKey();
}

function isShortFormPage() {
  return Boolean(getCurrentPlatformConfig()?.isShortFormPage?.());
}

function isShortsPage() {
  return isShortFormPage();
}

function shouldCountUsageTime() {
  if (document.visibilityState !== "visible") return false;

  const platform = getCurrentPlatformConfig();
  if (!platform) {
    return false;
  }

  return platform.shouldCountUsageTime();
}

function getRuntime() {
  if (typeof browser !== "undefined" && browser.runtime) {
    return browser.runtime;
  }

  if (typeof chrome !== "undefined" && chrome.runtime) {
    return chrome.runtime;
  }

  return null;
}

function getStorageArea() {
  if (typeof browser !== "undefined" && browser.storage?.local) {
    return browser.storage.local;
  }

  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    return chrome.storage.local;
  }

  return null;
}

function summarizeWarningReason(reason) {
  if (!reason) {
    return null;
  }

  return {
    violationType: reason.violationType,
    triggerValue: reason.triggerValue,
    violationKey: reason.violationKey
  };
}

function summarizeActiveWarning(activeWarning) {
  if (!activeWarning) {
    return null;
  }

  return {
    warningKey: activeWarning.warningKey,
    status: activeWarning.status,
    reasons: getWarningReasons(activeWarning).map((reason) => summarizeWarningReason(reason))
  };
}

function setTrackingState(nextState, reason, now = Date.now()) {
  const previousDayKey = trackingState?.dayKey || null;
  trackingState = normalizeTrackingState(nextState, now);
  syncReportedShortFormViolationKeys(trackingState);

  if (previousDayKey && previousDayKey !== trackingState.dayKey) {
    usageStartedAtMs = null;
    warningActionError = null;
    warningActionInFlight = false;
    log("daily tracking reset for new day", {
      reason,
      previousDayKey,
      dayKey: trackingState.dayKey
    });
  }

  renderWarningInterstitial();
  syncPageDebugMirrors(now);
  return trackingState;
}

function getCurrentDailyTrackingState(now = Date.now()) {
  const snapshot = cloneTrackingState(trackingState, now);
  if (usageStartedAtMs !== null && shouldCountUsageTime()) {
    snapshot.dailyUsageSeconds += Math.max(0, Math.floor((now - usageStartedAtMs) / 1000));
  }

  return withLegacyTrackingAliases(snapshot);
}

function getTrackingStateLogPayload(now = Date.now()) {
  const snapshot = getCurrentDailyTrackingState(now);
  return {
    platformId: getCurrentPlatformId(),
    dayKey: snapshot.dayKey,
    dailyUsageSeconds: snapshot.dailyUsageSeconds,
    dailyShortFormCount: snapshot.dailyShortFormCount,
    countedShortFormKeyCount: getPersistedCountedShortFormKeys(snapshot).length,
    nextTimeTriggerSeconds: snapshot.nextTimeTriggerSeconds,
    nextShortFormTriggerCount: snapshot.nextShortFormTriggerCount,
    activeWarning: summarizeActiveWarning(snapshot.activeWarning),
    lastNotifiedWarningKey: snapshot.lastNotifiedWarningKey
  };
}

async function getStoredTrackingState() {
  const storage = getStorageArea();
  if (!storage) {
    log("tracking storage unavailable, using in-memory defaults", {
      platformId: getCurrentPlatformId(),
      trackingStorageKey: getCurrentTrackingStorageKey(),
      trackingPolicy: getCurrentTrackingPolicy()
    });
    return createDefaultTrackingState(Date.now());
  }

  const storageKey = getCurrentTrackingStorageKey();
  const legacyStorageKey = DailyTracking.STORAGE_KEY;
  if (typeof browser !== "undefined" && browser.storage?.local === storage) {
    const values = await storage.get([storageKey, legacyStorageKey]);
    const rawState = values?.[storageKey] ?? (
      isCurrentPlatform("youtube")
        ? values?.[legacyStorageKey]
        : null
    );
    log("tracking storage read", {
      platformId: getCurrentPlatformId(),
      trackingStorageKey: storageKey,
      usedLegacyStorageKey: rawState === values?.[legacyStorageKey] && rawState !== undefined,
      trackingPolicy: getCurrentTrackingPolicy()
    });
    return normalizeTrackingState(rawState, Date.now());
  }

  return new Promise((resolve) => {
    storage.get([storageKey, legacyStorageKey], (values) => {
      const rawState = values?.[storageKey] ?? (
        isCurrentPlatform("youtube")
          ? values?.[legacyStorageKey]
          : null
      );
      log("tracking storage read", {
        platformId: getCurrentPlatformId(),
        trackingStorageKey: storageKey,
        usedLegacyStorageKey: rawState === values?.[legacyStorageKey] && rawState !== undefined,
        trackingPolicy: getCurrentTrackingPolicy()
      });
      resolve(normalizeTrackingState(rawState, Date.now()));
    });
  });
}

async function getStoredTrackingHistory() {
  const storage = getStorageArea();
  if (!storage) {
    log("tracking history storage unavailable, using in-memory defaults", {
      platformId: getCurrentPlatformId(),
      historyStorageKey: getCurrentTrackingHistoryStorageKey()
    });
    return {};
  }

  const storageKey = getCurrentTrackingHistoryStorageKey();
  if (typeof browser !== "undefined" && browser.storage?.local === storage) {
    const values = await storage.get(storageKey);
    log("tracking history read", {
      platformId: getCurrentPlatformId(),
      historyStorageKey: storageKey
    });
    return normalizeTrackingHistory(values?.[storageKey], Date.now());
  }

  return new Promise((resolve) => {
    storage.get([storageKey], (values) => {
      log("tracking history read", {
        platformId: getCurrentPlatformId(),
        historyStorageKey: storageKey
      });
      resolve(normalizeTrackingHistory(values?.[storageKey], Date.now()));
    });
  });
}

async function setStoredTrackingState(state) {
  const storage = getStorageArea();
  if (!storage) {
    return false;
  }

  const normalizedState = cloneTrackingState(state, Date.now());
  const storageKey = getCurrentTrackingStorageKey();
  const payload = {
    [storageKey]: normalizedState
  };
  if (isCurrentPlatform("youtube")) {
    payload[DailyTracking.STORAGE_KEY] = null;
  }

  if (typeof browser !== "undefined" && browser.storage?.local === storage) {
    await storage.set(payload);
    return true;
  }

  return new Promise((resolve) => {
    storage.set(payload, () => {
      resolve(!chrome.runtime?.lastError);
    });
  });
}

async function setStoredTrackingHistory(history) {
  const storage = getStorageArea();
  if (!storage) {
    return false;
  }

  const normalizedHistory = cloneTrackingHistory(history, Date.now());
  const storageKey = getCurrentTrackingHistoryStorageKey();
  const payload = {
    [storageKey]: normalizedHistory
  };

  if (typeof browser !== "undefined" && browser.storage?.local === storage) {
    await storage.set(payload);
    return true;
  }

  return new Promise((resolve) => {
    storage.set(payload, () => {
      resolve(!chrome.runtime?.lastError);
    });
  });
}

async function getStoredShortFormVisibilityConfig() {
  const storage = getStorageArea();
  if (!storage) {
    return createDefaultShortFormVisibilityConfig();
  }

  if (typeof browser !== "undefined" && browser.storage?.local === storage) {
    const values = await storage.get(SHORT_FORM_VISIBILITY_STORAGE_KEY);
    return normalizeShortFormVisibilityConfig(values?.[SHORT_FORM_VISIBILITY_STORAGE_KEY]);
  }

  return new Promise((resolve) => {
    storage.get([SHORT_FORM_VISIBILITY_STORAGE_KEY], (values) => {
      resolve(normalizeShortFormVisibilityConfig(values?.[SHORT_FORM_VISIBILITY_STORAGE_KEY]));
    });
  });
}

async function setStoredShortFormVisibilityConfig(config) {
  const storage = getStorageArea();
  if (!storage) {
    return false;
  }

  const normalizedConfig = normalizeShortFormVisibilityConfig(config);
  const payload = {
    [SHORT_FORM_VISIBILITY_STORAGE_KEY]: normalizedConfig
  };

  if (typeof browser !== "undefined" && browser.storage?.local === storage) {
    await storage.set(payload);
    return true;
  }

  return new Promise((resolve) => {
    storage.set(payload, () => {
      resolve(!chrome.runtime?.lastError);
    });
  });
}

async function ensureTrackingStateReady(trigger = "unknown") {
  if (!trackingStateReadyPromise) {
    trackingStateReadyPromise = (async () => {
      const resetResponse = await sendRuntimeCommand(
        "prepareTrackingStateForCurrentBuild",
        {},
        "tracking reset"
      );
      if (resetResponse?.ok === true && resetResponse.didResetTracking) {
        usageStartedAtMs = null;
        reportedShortFormViolationKeys.clear();
        warningActionError = null;
        warningActionInFlight = false;
        warningActionDebugText = "";
        log("daily tracking state reset for current build", {
          trigger,
          trackingResetToken: resetResponse.trackingResetToken || null,
          previousTrackingResetToken: resetResponse.previousTrackingResetToken || null
        });
      } else if (resetResponse?.error) {
        log("tracking reset unavailable", {
          trigger,
          error: resetResponse.error,
          traceId: resetResponse.traceId || null
        });
      }

      const storedState = await getStoredTrackingState();
      const storedHistory = await getStoredTrackingHistory();
      setTrackingState(storedState, `load:${trigger}`);
      const hydratedHistory = mergeHistoryEntry(storedHistory, getCurrentDailyTrackingState(), Date.now());
      setTrackingHistory(hydratedHistory, `load:${trigger}`);
      await setStoredTrackingHistory(trackingHistory);
      if (shouldSyncAppDashboard()) {
        await syncAppDashboardSnapshot(`load:${trigger}`);
      }
      log("daily tracking state loaded", {
        trigger,
        platformId: getCurrentPlatformId(),
        trackingStorageKey: getCurrentTrackingStorageKey(),
        historyStorageKey: getCurrentTrackingHistoryStorageKey(),
        trackingPolicy: getCurrentTrackingPolicy(),
        historyDayCount: Object.keys(trackingHistory).length,
        state: getTrackingStateLogPayload()
      });
      return trackingState;
    })();
  }

  return trackingStateReadyPromise;
}

async function persistTrackingState(reason, details = {}) {
  const now = Date.now();
  setTrackingHistory(
    mergeHistoryEntry(trackingHistory, getCurrentDailyTrackingState(now), now),
    `persist:${reason}`,
    now
  );
  const saved = await setStoredTrackingState(trackingState);
  const historySaved = await setStoredTrackingHistory(trackingHistory);
  let dashboardSync = null;
  if (shouldSyncAppDashboard()) {
    dashboardSync = await syncAppDashboardSnapshot(reason, now);
  }
  if (shouldLogTrackingPersistence(reason, details)) {
    log("daily tracking state saved", {
      reason,
      saved,
      historySaved,
      dashboardSyncOk: dashboardSync?.ok === true,
      dashboardSyncSkipped: Boolean(dashboardSync?.skipped),
      dashboardSyncError: dashboardSync?.ok === true || dashboardSync?.skipped
        ? null
        : dashboardSync?.error || null,
      ...details,
      historyDayCount: Object.keys(trackingHistory).length,
      state: getTrackingStateLogPayload()
    });
  }
  return saved && historySaved;
}

async function syncUsageClock(trigger) {
  await ensureTrackingStateReady(trigger);
  const now = Date.now();
  const shouldCount = shouldCountUsageTime();
  let activatedReason = null;

  setTrackingState(trackingState, `sync:${trigger}`, now);

  if (usageStartedAtMs !== null) {
    const elapsedMs = Math.max(0, now - usageStartedAtMs);
    const elapsedSeconds = Math.floor(elapsedMs / 1000);
    const remainderMs = Math.max(0, elapsedMs - (elapsedSeconds * 1000));
    if (elapsedSeconds > 0) {
      const result = DailyTracking.addUsageSeconds(trackingState, elapsedSeconds, now, {
        trigger,
        path: window.location.pathname
      }, getCurrentTrackingPolicy());
      setTrackingState(result.state, `usage:${trigger}`, now);
      activatedReason = result.activatedReason;
      await persistTrackingState(shouldCount ? "usage-checkpoint" : "usage-pause", {
        trigger,
        elapsedSeconds,
        activatedReason: activatedReason?.violationKey || null,
        activeWarning: result.activatedWarning?.warningKey || null
      });
    }

    if (shouldCount) {
      usageStartedAtMs = now - remainderMs;
    } else {
      usageStartedAtMs = null;
    }

    return {
      dailyUsageSeconds: trackingState.dailyUsageSeconds,
      activatedReason
    };
  }

  if (shouldCount) {
    usageStartedAtMs = now;
    log("usage clock started", {
      trigger,
      path: window.location.pathname,
      visibility: document.visibilityState
    });
  }

  return {
    dailyUsageSeconds: trackingState.dailyUsageSeconds,
    activatedReason
  };
}

async function sendRuntimeCommand(command, payload = {}, logLabel = command) {
  const runtime = getRuntime();
  const traceId = payload.traceId || createRuntimeTraceId(command);
  if (!runtime?.sendMessage) {
    log(`${logLabel} transport unavailable`, {
      traceId,
      command
    });
    return {
      ok: false,
      error: `${logLabel} transport unavailable`,
      traceId
    };
  }

  try {
    const startedAt = Date.now();
    if (shouldLogRuntimeTransportLifecycle(command)) {
      log(`${logLabel} request started`, {
        traceId,
        command,
        timeoutMs: RUNTIME_COMMAND_TIMEOUT_MS,
        visibility: document.visibilityState,
        payload: summarizeRuntimePayload(payload)
      });
    }

    const response = await Promise.race([
      runtime.sendMessage({
        command,
        ...payload,
        traceId
      }),
      new Promise((resolve) => {
        window.setTimeout(() => {
          resolve({
            ok: false,
            error: `${logLabel} timed out after ${RUNTIME_COMMAND_TIMEOUT_MS}ms`,
            timedOut: true,
            command,
            traceId
          });
        }, RUNTIME_COMMAND_TIMEOUT_MS);
      })
    ]);

    if (response === undefined) {
      log(`${logLabel} response missing`, {
        traceId,
        command,
        durationMs: Date.now() - startedAt
      });
      return {
        ok: false,
        error: `${logLabel} response missing`,
        responseMissing: true,
        traceId
      };
    }

    if (response?.timedOut) {
      log(`${logLabel} timed out`, {
        traceId,
        command,
        timeoutMs: RUNTIME_COMMAND_TIMEOUT_MS,
        visibility: document.visibilityState
      });
      return response;
    }

    if (shouldLogRuntimeTransportLifecycle(command)) {
      log(`${logLabel} response received`, {
        traceId,
        command,
        durationMs: Date.now() - startedAt,
        ok: response?.ok,
        timedOut: Boolean(response?.timedOut),
        error: response?.error || null
      });
    }
    return response;
  } catch (error) {
    const message = error?.message || String(error);
    log(`${logLabel} request failed`, {
      traceId,
      command,
      error: message
    });
    return {
      ok: false,
      error: message,
      traceId
    };
  }
}

async function sendNativeCommand(command, payload = {}, logLabel = command) {
  const runtime = getRuntime();
  const traceId = payload.traceId || createRuntimeTraceId(`native-${command}`);
  if (!runtime?.sendNativeMessage) {
    log(`${logLabel} native transport unavailable`, {
      traceId,
      command
    });
    return {
      ok: false,
      error: `${logLabel} native transport unavailable`,
      traceId
    };
  }

  try {
    const startedAt = Date.now();
    if (shouldLogRuntimeTransportLifecycle(command)) {
      log(`${logLabel} native request started`, {
        traceId,
        command,
        timeoutMs: RUNTIME_COMMAND_TIMEOUT_MS,
        visibility: document.visibilityState,
        payload: summarizeRuntimePayload(payload)
      });
    }

    const nativeMessage = {
      command,
      ...payload,
      traceId
    };
    const nativeResponsePromise = (async () => {
      try {
        return await runtime.sendNativeMessage(nativeMessage);
      } catch (_) {
        return runtime.sendNativeMessage(null, nativeMessage);
      }
    })();

    const response = await Promise.race([
      nativeResponsePromise,
      new Promise((resolve) => {
        window.setTimeout(() => {
          resolve({
            ok: false,
            error: `${logLabel} native timed out after ${RUNTIME_COMMAND_TIMEOUT_MS}ms`,
            timedOut: true,
            command,
            traceId
          });
        }, RUNTIME_COMMAND_TIMEOUT_MS);
      })
    ]);

    if (response === undefined) {
      log(`${logLabel} native response missing`, {
        traceId,
        command,
        durationMs: Date.now() - startedAt
      });
      return {
        ok: false,
        error: `${logLabel} native response missing`,
        responseMissing: true,
        traceId
      };
    }

    if (response?.timedOut) {
      log(`${logLabel} native timed out`, {
        traceId,
        command,
        timeoutMs: RUNTIME_COMMAND_TIMEOUT_MS
      });
      return response;
    }

    if (shouldLogRuntimeTransportLifecycle(command)) {
      log(`${logLabel} native response received`, {
        traceId,
        command,
        durationMs: Date.now() - startedAt,
        ok: response?.ok,
        timedOut: Boolean(response?.timedOut),
        error: response?.error || null
      });
    }
    return response;
  } catch (error) {
    const message = error?.message || String(error);
    log(`${logLabel} native request failed`, {
      traceId,
      command,
      error: message
    });
    return {
      ok: false,
      error: message,
      traceId
    };
  }
}

async function sendViolationCommand(violationType, details = {}) {
  const payload = {
    violationType,
    url: window.location.href,
    title: document.title,
    occurredAt: new Date().toISOString(),
    details
  };

  return sendRuntimeCommand("reportViolation", payload, "violation transport");
}

async function sendNativeViolationCommand(violationType, details = {}) {
  const payload = {
    violationType,
    url: window.location.href,
    title: document.title,
    occurredAt: new Date().toISOString(),
    details
  };

  return sendNativeCommand("reportViolation", payload, "native violation transport");
}

async function deliverViolation(violationType, details = {}) {
  const response = await sendViolationCommand(violationType, details);
  if (response?.ok !== true) {
    log("violation delivery rejected", {
      violationType,
      response
    });
    return response;
  }

  log("violation delivered", {
    violationType,
    response
  });
  return response;
}

async function reportViolation(violationType, details = {}) {
  const response = await deliverViolation(violationType, details);
  return response?.ok === true;
}

function shouldAttemptNativeViolationFallback(response) {
  const error = String(response?.error || "").toLowerCase();
  if (response?.ok === true || response?.statusCode || response?.timedOut) {
    return false;
  }

  return error.includes("webhook url must look like")
    || error.includes("discord webhook url must use https")
    || error.includes("notification endpoint url is not configured")
    || error.includes("notification endpoint url is invalid")
    || error.includes("invalid notification endpoint");
}

function buildWarningNotificationDetails(activeWarning, snapshot, trigger) {
  const platform = getCurrentPlatformConfig();
  return {
    platformId: platform?.id || null,
    platformDisplayName: platform?.displayName || null,
    shortFormLabelSingular: platform?.shortFormLabelSingular || null,
    shortFormLabelPlural: platform?.shortFormLabelPlural || null,
    trigger,
    warningKey: activeWarning.warningKey,
    warningStatus: activeWarning.status,
    warningReasons: getWarningReasons(activeWarning).map((reason) => ({
      violationType: reason.violationType,
      triggerValue: reason.triggerValue,
      violationKey: reason.violationKey,
      context: reason.context || null
    })),
    dayKey: snapshot.dayKey,
    dailyUsageSeconds: snapshot.dailyUsageSeconds,
    dailyShortFormCount: snapshot.dailyShortFormCount,
    dailyYoutubeSeconds: snapshot.dailyUsageSeconds,
    dailyShortsCount: snapshot.dailyShortFormCount
  };
}

function buildWarningBackOutCommandPayload(activeWarning) {
  const primaryReason = getWarningReasons(activeWarning)[0] || null;
  return {
    url: window.location.href,
    title: document.title,
    violationType: primaryReason?.violationType || null,
    warningKey: activeWarning?.warningKey || null,
    reasonKeys: getWarningReasons(activeWarning).map((reason) => reason.violationKey)
  };
}

function requestLocalWarningBackOutFallback() {
  try {
    window.history.back();
    return {
      ok: true,
      navigationRequested: true,
      strategy: "history-back"
    };
  } catch (error) {
    const message = error?.message || String(error);
    log("warning back out local fallback failed", {
      error: message
    });
    return {
      ok: false,
      navigationRequested: false,
      strategy: "history-back",
      error: message
    };
  }
}

async function backOutOfActiveWarning() {
  await ensureTrackingStateReady("warning-back-out");
  const snapshot = getCurrentDailyTrackingState();
  const activeWarning = getPresentedActiveWarning(snapshot);

  warningActionError = null;
  warningActionDebugText = "";
  renderWarningInterstitial();

  log("warning back out requested", {
    activeWarning: summarizeActiveWarning(activeWarning),
    url: window.location.href
  });

  if (!activeWarning) {
    return {
      ok: false,
      reason: "no-active-warning",
      state: cloneForLog(snapshot)
    };
  }

  const backgroundResponse = await sendRuntimeCommand(
    "backOutWarning",
    buildWarningBackOutCommandPayload(activeWarning),
    "warning back out"
  );

  const clearActiveWarningState = async (reason, details = {}) => {
    const cleared = DailyTracking.clearActiveWarningReasons(
      trackingState,
      getWarningReasonKeys(activeWarning),
      Date.now()
    );
    setTrackingState(cleared.state, reason);
    await persistTrackingState(reason, {
      ...details,
      clearedWarning: cleared.clearedWarning?.warningKey || null,
      remainingWarning: cleared.remainingWarning?.warningKey || null
    });
  };

  if (backgroundResponse?.ok === true && backgroundResponse.navigationHandled) {
    await clearActiveWarningState("warning-back-out-cleared", {
      strategy: backgroundResponse.strategy || "background",
      warningKey: activeWarning.warningKey
    });
    log("warning back out handled by background", {
      strategy: backgroundResponse.strategy,
      tabId: backgroundResponse.tabId || null
    });
    return {
      ok: true,
      navigationRequested: true,
      strategy: backgroundResponse.strategy || "background",
      backgroundResponse: cloneForLog(backgroundResponse),
      state: cloneForLog(getCurrentDailyTrackingState())
    };
  }

  const fallbackResult = requestLocalWarningBackOutFallback();
  if (fallbackResult.ok) {
    await clearActiveWarningState("warning-back-out-cleared", {
      strategy: fallbackResult.strategy,
      warningKey: activeWarning.warningKey
    });
    log("warning back out fell back locally", {
      backgroundError: backgroundResponse?.error || null,
      strategy: fallbackResult.strategy
    });
    return {
      ok: true,
      navigationRequested: true,
      strategy: fallbackResult.strategy,
      backgroundResponse: cloneForLog(backgroundResponse),
      state: cloneForLog(getCurrentDailyTrackingState())
    };
  }

  warningActionError = backgroundResponse?.error || fallbackResult.error || "Unable to leave this page automatically.";
  renderWarningInterstitial();
  log("warning back out failed", {
    backgroundError: backgroundResponse?.error || null,
    error: warningActionError
  });
  return {
    ok: false,
    navigationRequested: false,
    error: warningActionError,
    backgroundResponse: cloneForLog(backgroundResponse),
    state: cloneForLog(getCurrentDailyTrackingState())
  };
}

async function continueActiveWarning() {
  await ensureTrackingStateReady("warning-continue");
  if (warningActionInFlight) {
    setWarningActionDebug("continue-in-flight");
    return {
      ok: false,
      reason: "in-flight",
      state: cloneForLog(getCurrentDailyTrackingState())
    };
  }

  const snapshot = getCurrentDailyTrackingState();
  const activeWarning = getPresentedActiveWarning(snapshot);
  if (!activeWarning) {
    setWarningActionDebug("continue-no-active-warning");
    return {
      ok: false,
      reason: "no-active-warning",
      state: cloneForLog(snapshot)
    };
  }

  const activeReasonKeys = getWarningReasonKeys(activeWarning);
  if (snapshot.lastNotifiedWarningKey === activeWarning.warningKey) {
    setWarningActionDebug("continue-already-notified", {
      warningKey: activeWarning.warningKey
    });
    return {
      ok: true,
      alreadyNotified: true,
      state: cloneForLog(snapshot)
    };
  }

  warningActionInFlight = true;
  warningActionError = null;
  warningActionDebugText = "";
  const suppressNotification = isFirstShortsLocalPassWarning(activeWarning);
  setWarningActionDebug("continue-clicked", {
    warningKey: activeWarning.warningKey,
    suppressNotification
  });
  renderWarningInterstitial();

  try {
    const actionableSnapshot = getCurrentDailyTrackingState();
    if (suppressNotification) {
      const resolved = DailyTracking.resolveWarningReasonsAsNotified(
        trackingState,
        activeReasonKeys,
        Date.now(),
        getCurrentTrackingPolicy()
      );
      resolved.state.lastNotifiedWarningKey = actionableSnapshot.lastNotifiedWarningKey || null;
      setTrackingState(resolved.state, "warning-continue-local-pass");
      await persistTrackingState("warning-continue-local-pass", {
        resolvedWarning: resolved.resolvedWarning?.warningKey || null,
        remainingWarning: resolved.remainingWarning?.warningKey || null,
        notificationSuppressed: true
      });
      warningActionError = null;
      setWarningActionDebug("continue-report-suppressed", {
        warningKey: activeWarning.warningKey,
        nextShortFormTriggerCount: resolved.state.nextShortFormTriggerCount
      });
      renderWarningInterstitial();
      return {
        ok: true,
        notificationSuppressed: true,
        resolvedWarning: cloneForLog(resolved.resolvedWarning),
        state: cloneForLog(getCurrentDailyTrackingState())
      };
    }

    const transportDiagnostics = await captureWarningTransportDiagnostics("continue-config");
    const warningViolationType = getWarningViolationType(activeWarning);
    setWarningActionDebug("continue-reporting", {
      violationType: warningViolationType,
      warningKey: activeWarning.warningKey,
      reasonCount: getWarningReasons(activeWarning).length
    });
    let response = await deliverViolation(
      warningViolationType,
      buildWarningNotificationDetails(activeWarning, actionableSnapshot, "warning-continue")
    );

    if (response?.ok !== true && shouldAttemptNativeViolationFallback(response)) {
      setWarningActionDebug("continue-background-report-failed", {
        ...buildWarningTransportDebugDetails(transportDiagnostics),
        error: response?.error || null,
        traceId: response?.traceId || null
      });
      const nativeResponse = await sendNativeViolationCommand(
        warningViolationType,
        buildWarningNotificationDetails(activeWarning, actionableSnapshot, "warning-continue-native-fallback")
      );

      if (nativeResponse?.ok === true) {
        response = nativeResponse;
        setWarningActionDebug("continue-native-fallback-succeeded", {
          ...buildWarningTransportDebugDetails(transportDiagnostics),
          traceId: nativeResponse?.traceId || null,
          statusCode: nativeResponse?.statusCode || null
        });
      } else {
        setWarningActionDebug("continue-native-fallback-failed", {
          ...buildWarningTransportDebugDetails(transportDiagnostics),
          error: nativeResponse?.error || null,
          traceId: nativeResponse?.traceId || null,
          timedOut: Boolean(nativeResponse?.timedOut)
        });
      }
    }

    if (response?.ok !== true) {
      warningActionError = response?.error || "Notification attempt failed.";
      setWarningActionDebug("continue-report-failed", {
        ...buildWarningTransportDebugDetails(transportDiagnostics),
        error: response?.error || null,
        statusCode: response?.statusCode || null,
        traceId: response?.traceId || null,
        timedOut: Boolean(response?.timedOut)
      }, {
        surface: true
      });
      renderWarningInterstitial();
      return {
        ok: false,
        error: warningActionError,
        state: cloneForLog(getCurrentDailyTrackingState()),
        response: cloneForLog(response)
      };
    }

    const resolved = DailyTracking.resolveWarningReasonsAsNotified(
      trackingState,
      activeReasonKeys,
      Date.now(),
      getCurrentTrackingPolicy()
    );
    setTrackingState(resolved.state, "warning-continue-notified");
    await persistTrackingState("warning-continue-notified", {
      resolvedWarning: resolved.resolvedWarning?.warningKey || null,
      remainingWarning: resolved.remainingWarning?.warningKey || null
    });
    warningActionError = null;
    setWarningActionDebug("continue-report-succeeded", {
      ...buildWarningTransportDebugDetails(transportDiagnostics),
      traceId: response?.traceId || null,
      statusCode: response?.statusCode || null
    });
    renderWarningInterstitial();
    return {
      ok: true,
      resolvedWarning: cloneForLog(resolved.resolvedWarning),
      state: cloneForLog(getCurrentDailyTrackingState()),
      response: cloneForLog(response)
    };
  } finally {
    warningActionInFlight = false;
    if (!getCurrentDailyTrackingState().activeWarning) {
      warningActionDebugText = "";
    }
    renderWarningInterstitial();
  }
}

function getViolationRetryKey(violationType, key) {
  return `${violationType}:${key}`;
}

function getViolationRetrySnapshot(now = Date.now()) {
  return Array.from(violationRetryState.entries()).map(([retryKey, entry]) => ({
    retryKey,
    violationType: entry.violationType,
    nextRetryInMs: Math.max(0, entry.nextAllowedAtMs - now),
    lastError: entry.lastError,
    lastStatusCode: entry.lastStatusCode
  }));
}

function canRetryViolation(retryKey, now = Date.now()) {
  const entry = violationRetryState.get(retryKey);
  return !entry || entry.nextAllowedAtMs <= now;
}

function recordViolationRetryFailure(retryKey, violationType, response, now = Date.now()) {
  const entry = {
    violationType,
    nextAllowedAtMs: now + VIOLATION_RETRY_BACKOFF_MS,
    lastError: response?.error || "violation delivery failed",
    lastStatusCode: response?.statusCode || null
  };

  violationRetryState.set(retryKey, entry);
  log("violation retry backoff started", {
    retryKey,
    violationType,
    nextRetryInSeconds: Math.ceil(VIOLATION_RETRY_BACKOFF_MS / 1000),
    lastError: entry.lastError,
    lastStatusCode: entry.lastStatusCode
  });
}

function clearViolationRetryFailure(retryKey) {
  violationRetryState.delete(retryKey);
}

async function reportViolationWithBackoff(violationType, retryKey, details = {}) {
  if (!canRetryViolation(retryKey)) {
    return false;
  }

  const response = await deliverViolation(violationType, details);
  if (response?.ok === true) {
    clearViolationRetryFailure(retryKey);
    return true;
  }

  recordViolationRetryFailure(retryKey, violationType, response);
  return false;
}

async function setExtensionWebhookConfig(webhookURL) {
  const response = await sendRuntimeCommand("setWebhookConfig", {
    webhookURL: (webhookURL || "").trim()
  }, "webhook config");
  log("webhook config saved", response);
  return response;
}

async function getExtensionWebhookConfig() {
  const response = await sendRuntimeCommand("getWebhookConfig", {}, "webhook config");
  log("webhook config loaded", response);
  return response;
}

async function getExtensionShortFormVisibilityConfig() {
  const response = await sendRuntimeCommand(
    "getShortFormVisibilityConfig",
    {},
    "short form visibility config"
  );
  log("short form visibility config loaded", response);
  return response;
}

async function hydrateShortFormVisibilityConfig(source = "boot") {
  const storedConfig = await getStoredShortFormVisibilityConfig();
  const changed = setShortFormVisibilityConfig(storedConfig, `${source}:storage`);
  if (changed) {
    runPass(`short-form-visibility-cache:${source}`);
  }

  return {
    ok: true,
    changed,
    config: cloneForLog(shortFormVisibilityConfig)
  };
}

async function refreshShortFormVisibilityConfig(source = "manual") {
  const response = await getExtensionShortFormVisibilityConfig();
  if (response?.ok !== true) {
    log("short form visibility config refresh failed", {
      source,
      error: response?.error || null,
      traceId: response?.traceId || null
    });
    return {
      ok: false,
      changed: false,
      error: response?.error || "short form visibility config unavailable"
    };
  }

  const changed = setShortFormVisibilityConfig(response, `${source}:${response.source || "runtime"}`);
  await setStoredShortFormVisibilityConfig(shortFormVisibilityConfig);
  if (changed) {
    runPass(`short-form-visibility:${source}`);
  }

  return {
    ok: true,
    changed,
    source: response.source || "runtime",
    config: cloneForLog(shortFormVisibilityConfig)
  };
}

async function getBackgroundTransportDiagnostics() {
  const response = await sendRuntimeCommand("debugTransport", {}, "background diagnostics");
  log("background diagnostics loaded", response);
  return response;
}

async function pingBackground() {
  const response = await sendRuntimeCommand("ping", {}, "background ping");
  log("background ping loaded", response);
  return response;
}

async function getBackgroundLogs() {
  const response = await sendRuntimeCommand("getBackgroundLogs", {}, "background logs");
  log("background logs loaded", {
    ok: response?.ok,
    logCount: Array.isArray(response?.logs) ? response.logs.length : 0
  });
  return response;
}

async function evaluateWatchTimeViolation(trigger) {
  const { activatedReason } = await syncUsageClock(`watch-time:${trigger}`);
  return activatedReason?.violationType === "time";
}

async function evaluateShortsViolation(trigger) {
  await ensureTrackingStateReady(`shorts:${trigger}`);

  if (!isShortFormPage()) {
    return false;
  }

  const countedShortFormKey = getCurrentShortFormKey();
  if (reportedShortFormViolationKeys.has(countedShortFormKey)) {
    return false;
  }

  reportedShortFormViolationKeys.add(countedShortFormKey);
  const nextTrackingStateInput = {
    ...trackingState,
    countedShortFormKeys: Array.from(reportedShortFormViolationKeys.values())
  };
  const result = DailyTracking.recordShortFormView(nextTrackingStateInput, Date.now(), {
    trigger,
    shortFormPath: window.location.pathname,
    platformId: getCurrentPlatformId()
  }, getCurrentTrackingPolicy());
  setTrackingState(result.state, `shorts:${trigger}`);
  await persistTrackingState("shorts-count", {
    trigger,
    countedShortFormKey,
    activatedReason: result.activatedReason?.violationKey || null,
    activeWarning: result.activatedWarning?.warningKey || null
  });
  log("shorts daily tracking updated", {
    trigger,
    countedShortFormKey,
    state: getTrackingStateLogPayload()
  });
  return result.activatedReason?.violationType === SHORT_FORM_VIOLATION_TYPE;
}

async function runViolationPass(trigger) {
  const watchTimeTriggered = await evaluateWatchTimeViolation(trigger);
  const shortsTriggered = await evaluateShortsViolation(trigger);

  if (watchTimeTriggered || shortsTriggered) {
    log("violation pass result", {
      trigger,
      watchTimeTriggered,
      shortsTriggered,
      trackingState: getTrackingStateLogPayload()
    });
  }

  return {
    watchTimeTriggered,
    shortsTriggered,
    trackingState: getCurrentDailyTrackingState()
  };
}

function startViolationTracking() {
  if (violationIntervalId !== null) return;

  void ensureTrackingStateReady("boot");
  void syncUsageClock("boot");
  violationIntervalId = window.setInterval(() => {
    void runViolationPass("interval");
  }, VIOLATION_TICK_MS);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void refreshShortFormVisibilityConfig("visibilitychange");
    }
    void runViolationPass("visibilitychange");
  });

  window.addEventListener("pageshow", () => {
    void refreshShortFormVisibilityConfig("pageshow");
  });

  window.addEventListener("pagehide", () => {
    void syncUsageClock("pagehide");
  });
}

function nodeMentionsAutoplay(node) {
  const values = [
    node.getAttribute?.("aria-label"),
    node.getAttribute?.("title"),
    node.getAttribute?.("name"),
    node.textContent
  ];

  return values.some((value) => normalizeText(value).includes("autoplay"));
}

function describeAutoplayToggle(node) {
  const controls = [
    node,
    node.querySelector?.('button, [role="switch"], input[type="checkbox"]')
  ].filter(Boolean);

  for (const control of controls) {
    if (control.matches?.('input[type="checkbox"]')) {
      return {
        control,
        state: control.checked ? "on" : "off"
      };
    }

    const ariaPressed = control.getAttribute?.("aria-pressed");
    if (ariaPressed === "true" || ariaPressed === "false") {
      return {
        control,
        state: ariaPressed === "true" ? "on" : "off"
      };
    }

    const ariaChecked = control.getAttribute?.("aria-checked");
    if (ariaChecked === "true" || ariaChecked === "false") {
      return {
        control,
        state: ariaChecked === "true" ? "on" : "off"
      };
    }

    if (control.hasAttribute?.("checked")) {
      return {
        control,
        state: "on"
      };
    }
  }

  return {
    control: controls[0] || node,
    state: "unknown"
  };
}

function disableAutoplay(trigger) {
  if (!isMobileWatchPage()) {
    return false;
  }

  const candidates = Array.from(
    document.querySelectorAll(
      'ytm-watch ytm-autonav-toggle-button-renderer, ytm-watch button, ytm-watch [role="switch"], ytm-watch input[type="checkbox"]'
    )
  ).filter((node) => nodeMentionsAutoplay(node));

  for (const node of candidates) {
    const { control, state } = describeAutoplayToggle(node);
    if (state !== "on") {
      continue;
    }

    control.click();
    return true;
  }

  if (candidates.length > 0) {
    return true;
  }

  return false;
}

function summarizeElement(element) {
  if (!element) return null;

  const computed = window.getComputedStyle(element);
  return {
    tag: element.tagName.toLowerCase(),
    className: element.className || "",
    childCount: element.children.length,
    text: (element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60),
    display: computed.display,
    width: computed.width,
    flex: computed.flex,
    gridTemplateColumns: computed.gridTemplateColumns,
    justifyContent: computed.justifyContent,
    gap: computed.gap
  };
}

function getVisibleNavItems(nav) {
  return Array.from(
    nav.querySelectorAll(`ytm-pivot-bar-item-renderer:not([${HIDDEN_ATTR}="1"])`)
  );
}

function getVisibleInstagramNavItems(container) {
  return Array.from(container?.children || []).filter((item) =>
    item.getAttribute?.(HIDDEN_ATTR) !== "1"
  );
}

function findInstagramSpacingContainer(hiddenNode) {
  return findInstagramLayoutContainer(hiddenNode);
}

function clearInstagramNavSpacing() {
  const containers = Array.from(
    document.querySelectorAll(`[${INSTAGRAM_REELS_SPACING_ATTR}="1"]`)
  );
  let didReset = false;

  containers.forEach((rowContainer) => {
    rowContainer.removeAttribute(INSTAGRAM_REELS_SPACING_ATTR);

    [
      "display",
      "width",
      "justify-content",
      "align-items",
      "gap"
    ].forEach((propertyName) => {
      if (rowContainer.style.getPropertyValue(propertyName)) {
        didReset = true;
        rowContainer.style.removeProperty(propertyName);
      }
    });

    Array.from(rowContainer.children || []).forEach((item) => {
      [
        "display",
        "flex",
        "width",
        "max-width",
        "min-width",
        "justify-content"
      ].forEach((propertyName) => {
        if (item.style.getPropertyValue(propertyName)) {
          didReset = true;
          item.style.removeProperty(propertyName);
        }
      });
    });
  });

  return didReset;
}

function updateInstagramNavSpacing(hiddenNode) {
  const rowContainer = findInstagramSpacingContainer(hiddenNode);
  if (!rowContainer) return false;

  const visibleItems = getVisibleInstagramNavItems(rowContainer);
  if (visibleItems.length < 2) return false;

  rowContainer.setAttribute(INSTAGRAM_REELS_SPACING_ATTR, "1");
  rowContainer.style.setProperty("display", "flex", "important");
  rowContainer.style.setProperty("width", "100%", "important");
  rowContainer.style.setProperty("justify-content", "space-evenly", "important");
  rowContainer.style.setProperty("align-items", "stretch", "important");
  rowContainer.style.setProperty("gap", "0", "important");

  visibleItems.forEach((item) => {
    item.style.setProperty("display", "flex", "important");
    item.style.setProperty("flex", "1 1 0", "important");
    item.style.setProperty("width", "0", "important");
    item.style.setProperty("max-width", "none", "important");
    item.style.setProperty("min-width", "0", "important");
    item.style.setProperty("justify-content", "center", "important");
  });

  return true;
}

function updateBottomNavSpacing() {
  const nav = document.querySelector("ytm-pivot-bar-renderer");
  if (!nav) return false;

  const visibleItems = getVisibleNavItems(nav);
  if (visibleItems.length !== 2) {
    clearBottomNavSpacing();
    return false;
  }

  const navWidth = nav.getBoundingClientRect().width;
  if (!navWidth) return false;

  // Keep YouTube's native 3-slot layout, but nudge the two visible item boxes
  // inward so their centers line up like adjacent slots in the original rhythm.
  const shift = navWidth / 12;
  nav.setAttribute(YOUTUBE_SHORTS_SPACING_ATTR, "1");

  visibleItems.forEach((item, index) => {
    item.style.removeProperty("flex");
    item.style.removeProperty("width");
    item.style.removeProperty("max-width");
    item.style.removeProperty("min-width");
    item.style.removeProperty("margin");
    item.style.setProperty(
      "transform",
      `translateX(${index === 0 ? shift : -shift}px)`,
      "important"
    );
  });

  return true;
}

function clearBottomNavSpacing() {
  const nav = document.querySelector("ytm-pivot-bar-renderer");
  if (!nav) return false;

  nav.removeAttribute(YOUTUBE_SHORTS_SPACING_ATTR);
  let didReset = false;
  Array.from(nav.querySelectorAll("ytm-pivot-bar-item-renderer")).forEach((item) => {
    [
      "transform",
      "flex",
      "width",
      "max-width",
      "min-width",
      "margin"
    ].forEach((propertyName) => {
      if (item.style.getPropertyValue(propertyName)) {
        didReset = true;
        item.style.removeProperty(propertyName);
      }
    });
  });

  return didReset;
}

function clearShortsSurfaceAnnotations() {
  const nodes = Array.from(document.querySelectorAll(`[${HIDE_REASON_ATTR}^="bottom-nav"]`));
  nodes.forEach((node) => {
    node.removeAttribute(HIDDEN_ATTR);
    node.removeAttribute(HIDE_REASON_ATTR);
  });

  return nodes.length;
}

function clearInstagramReelsAnnotations() {
  const nodes = Array.from(document.querySelectorAll(`[${HIDE_REASON_ATTR}^="instagram-"]`));
  nodes.forEach((node) => {
    node.removeAttribute(HIDDEN_ATTR);
    node.removeAttribute(HIDE_REASON_ATTR);
  });

  return nodes.length;
}

function showShortsSurface() {
  const clearedNodeCount = clearShortsSurfaceAnnotations();
  const spacingReset = clearBottomNavSpacing();
  if (clearedNodeCount > 0 || spacingReset) {
    setMarker("surface-restored", "youtube-shorts-visible");
    return true;
  }

  return false;
}

function showInstagramReelsSurface() {
  const clearedNodeCount = clearInstagramReelsAnnotations();
  const spacingReset = clearInstagramNavSpacing();
  if (clearedNodeCount > 0 || spacingReset) {
    setMarker("surface-restored", "instagram-reels-visible");
    return true;
  }

  return false;
}

function hideShortsSurface() {
  ensureStyles();

  const result = findShortsSurface();
  if (!result) {
    setMarker("surface-missing");
    return false;
  }

  result.node.setAttribute(HIDDEN_ATTR, "1");
  result.node.setAttribute(HIDE_REASON_ATTR, result.reason);
  updateBottomNavSpacing();
  setMarker("surface-hidden", result.reason);
  return true;
}

function hideInstagramReelsSurface() {
  ensureStyles();

  const result = findInstagramReelsSurface();
  if (!result) {
    setMarker("surface-missing");
    return false;
  }

  result.node.setAttribute(HIDDEN_ATTR, "1");
  result.node.setAttribute(HIDE_REASON_ATTR, result.reason);
  updateInstagramNavSpacing(result.node);
  setMarker("surface-hidden", result.reason);
  return true;
}

function applyShortFormSurfacePolicy(trigger, platform = getCurrentPlatformConfig()) {
  if (platform?.id === "youtube") {
    if (shouldHideShortFormSurface(platform.id)) {
      const hidden = hideShortsSurface();
      if (!hidden) {
        updateBottomNavSpacing();
        setMarker("surface-missing", trigger);
      }
      return hidden;
    }

    return showShortsSurface();
  }

  if (platform?.id === "instagram") {
    if (shouldHideShortFormSurface(platform.id)) {
      const hidden = hideInstagramReelsSurface();
      if (!hidden) {
        setMarker("surface-missing", trigger);
      }
      return hidden;
    }

    return showInstagramReelsSurface();
  }

  return false;
}

function runPass(trigger) {
  setMarker("loaded", trigger);
  const platform = getCurrentPlatformConfig();
  log("run pass", {
    trigger,
    platformId: platform?.id || null,
    hideShortFormSurface: shouldHideShortFormSurface(platform?.id),
    readyState: document.readyState,
    hostname: window.location.hostname,
    url: window.location.href
  });

  if (platform?.id === "youtube") {
    applyShortFormSurfacePolicy(trigger, platform);
    applyHomepageBlankState(trigger);
    applyWatchRecommendationBlockState(trigger);
    applyWatchAdBlockState(trigger);
    disableAutoplay(trigger);
  } else if (platform?.id === "instagram") {
    applyShortFormSurfacePolicy(trigger, platform);
  }

  void runViolationPass(trigger);
}

function startObserver() {
  if (observerStarted) return;
  observerStarted = true;

  const observer = new MutationObserver(() => {
    if (hideScheduled) return;
    hideScheduled = true;
    window.requestAnimationFrame(() => {
      hideScheduled = false;
      if (isCurrentPlatform("youtube")) {
        applyShortFormSurfacePolicy("observer");
        applyHomepageBlankState("observer");
        applyWatchRecommendationBlockState("observer");
        applyWatchAdBlockState("observer");
        disableAutoplay("observer");
      } else if (isCurrentPlatform("instagram")) {
        applyShortFormSurfacePolicy("observer");
      }
      void runViolationPass("observer");
    });
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true
  });
}

function boot() {
  log("content script boot", {
    instanceId: CONTENT_INSTANCE_ID,
    bootedAt: CONTENT_BOOTED_AT,
    platformId: getCurrentPlatformId(),
    shortFormVisibilityConfig: cloneForLog(shortFormVisibilityConfig),
    trackingStorageKey: getCurrentTrackingStorageKey(),
    trackingPolicy: getCurrentTrackingPolicy(),
    url: window.location.href
  });
  ensureStyles();
  void hydrateShortFormVisibilityConfig("boot");
  void refreshShortFormVisibilityConfig("boot");
  startObserver();
  startViolationTracking();
  runPass("boot");

  if (DEBUG) {
    window.__YT_EXT_DEBUG__ = {
      getState: () => ({
        lastState,
        url: window.location.href,
        instanceId: CONTENT_INSTANCE_ID,
        bootedAt: CONTENT_BOOTED_AT
      }),
      getContentLogs: () => ({
        ok: true,
        logs: contentDebugLogBuffer.slice()
      }),
      getViolationState: () => buildViolationStateSnapshot(),
      getDailyTrackingState: async () => {
        await ensureTrackingStateReady("debug-get");
        return cloneForLog(getCurrentDailyTrackingState());
      },
      getDashboardSnapshot: async () => {
        await ensureTrackingStateReady("debug-dashboard");
        const now = Date.now();
        const historyCollection = await getStoredTrackingHistoryCollection(now);
        historyCollection[getCurrentPlatformId()] = cloneTrackingHistory(trackingHistory, now);
        return cloneForLog(buildDashboardSnapshot(now, historyCollection));
      },
      getWarningState: () => getWarningState(),
      setDailyTrackingState: async (partialState = {}) => {
        await ensureTrackingStateReady("debug-set");
        const normalizedPatch = normalizeTrackingStatePatch(partialState);
        setTrackingState({
          ...trackingState,
          ...normalizedPatch
        }, "debug-set");
        await persistTrackingState("debug-set");
        return cloneForLog(getCurrentDailyTrackingState());
      },
      clearActiveWarning: async () => {
        await ensureTrackingStateReady("debug-clear");
        setTrackingState(
          DailyTracking.clearActiveWarning(trackingState, Date.now(), getCurrentTrackingPolicy()),
          "debug-clear"
        );
        await persistTrackingState("debug-clear");
        return cloneForLog(getCurrentDailyTrackingState());
      },
      clearActiveViolation: async () => {
        await ensureTrackingStateReady("debug-clear-legacy");
        setTrackingState(
          DailyTracking.clearActiveWarning(trackingState, Date.now(), getCurrentTrackingPolicy()),
          "debug-clear-legacy"
        );
        await persistTrackingState("debug-clear-legacy");
        return cloneForLog(getCurrentDailyTrackingState());
      },
      resetDailyTrackingState: async (nowMs = Date.now()) => {
        const nextState = createDefaultTrackingState(nowMs);
        setTrackingState(nextState, "debug-reset", nowMs);
        usageStartedAtMs = null;
        reportedShortFormViolationKeys.clear();
        trackingStateReadyPromise = Promise.resolve(trackingState);
        await persistTrackingState("debug-reset");
        return cloneForLog(getCurrentDailyTrackingState(nowMs));
      },
      runPass: (trigger = "manual") => runPass(trigger),
      runViolationPass: (trigger = "manual") => runViolationPass(trigger),
      getShortFormVisibilityConfig: () => cloneForLog(shortFormVisibilityConfig),
      refreshShortFormVisibilityConfig: (source = "debug") => refreshShortFormVisibilityConfig(source),
      getInstagramNavDiagnostics: () => cloneForLog(lastInstagramNavDiagnostics),
      inspectInstagramReelsSurface: () => {
        const result = findInstagramReelsSurface();
        return {
          found: Boolean(result),
          result: result ? {
            reason: result.reason,
            node: summarizeInstagramNavNode(result.node)
          } : null,
          diagnostics: cloneForLog(lastInstagramNavDiagnostics)
        };
      },
      backOutWarning: () => backOutOfActiveWarning(),
      continueWarning: () => continueActiveWarning(),
      pingBackground: () => pingBackground(),
      getWebhookConfig: () => getExtensionWebhookConfig(),
      getBackgroundDiagnostics: () => getBackgroundTransportDiagnostics(),
      getBackgroundLogs: () => getBackgroundLogs(),
      setWebhookConfig: (webhookURL) => setExtensionWebhookConfig(webhookURL),
      forceViolationDetailed: (violationType = "manual-test", details = {}) => sendViolationCommand(violationType, {
        trigger: "manual-force",
        ...details
      }),
      forceViolation: (violationType = "manual-test", details = {}) => reportViolation(violationType, {
        trigger: "manual-force",
        ...details
      }),
      forceWatchTimeViolation: async () => {
        await ensureTrackingStateReady("manual-force-watch-time");
        const deltaSeconds = Math.max(
          1,
          trackingState.nextTimeTriggerSeconds - trackingState.dailyUsageSeconds
        );
        const result = DailyTracking.addUsageSeconds(trackingState, deltaSeconds, Date.now(), {
          trigger: "manual-force-watch-time"
        }, getCurrentTrackingPolicy());
        setTrackingState(result.state, "manual-force-watch-time");
        usageStartedAtMs = null;
        await persistTrackingState("manual-force-watch-time", {
          activatedReason: result.activatedReason?.violationKey || null,
          activeWarning: result.activatedWarning?.warningKey || null
        });
        return {
          activatedReason: cloneForLog(result.activatedReason),
          activatedWarning: cloneForLog(result.activatedWarning),
          state: cloneForLog(getCurrentDailyTrackingState())
        };
      },
      forceShortsViolation: async () => {
        await ensureTrackingStateReady("manual-force-shorts");
        const viewsNeeded = Math.max(
          1,
          trackingState.nextShortFormTriggerCount - trackingState.dailyShortFormCount
        );
        let result = null;

        for (let index = 0; index < viewsNeeded; index += 1) {
          result = DailyTracking.recordShortFormView(trackingState, Date.now(), {
            trigger: "manual-force-shorts",
            forced: true
          }, getCurrentTrackingPolicy());
          setTrackingState(result.state, "manual-force-shorts");
        }

        await persistTrackingState("manual-force-shorts", {
          activatedReason: result?.activatedReason?.violationKey || null,
          activeWarning: result?.activatedWarning?.warningKey || null
        });
        return {
          activatedReason: cloneForLog(result?.activatedReason || null),
          activatedWarning: cloneForLog(result?.activatedWarning || null),
          state: cloneForLog(getCurrentDailyTrackingState())
        };
      },
      resolveActiveWarningAsNotified: async () => {
        await ensureTrackingStateReady("debug-resolve-notified");
        const result = DailyTracking.resolveActiveWarningAsNotified(
          trackingState,
          Date.now(),
          getCurrentTrackingPolicy()
        );
        setTrackingState(result.state, "debug-resolve-notified");
        await persistTrackingState("debug-resolve-notified", {
          resolvedWarning: result.resolvedWarning?.warningKey || null
        });
        return {
          resolvedWarning: cloneForLog(result.resolvedWarning),
          state: cloneForLog(getCurrentDailyTrackingState())
        };
      },
      resolveActiveViolationAsNotified: async () => {
        await ensureTrackingStateReady("debug-resolve-notified-legacy");
        const result = DailyTracking.resolveActiveWarningAsNotified(
          trackingState,
          Date.now(),
          getCurrentTrackingPolicy()
        );
        setTrackingState(result.state, "debug-resolve-notified-legacy");
        await persistTrackingState("debug-resolve-notified-legacy", {
          resolvedWarning: result.resolvedWarning?.warningKey || null
        });
        return {
          resolvedWarning: cloneForLog(result.resolvedWarning),
          state: cloneForLog(getCurrentDailyTrackingState())
        };
      },
      findShortsSurface,
      findInstagramReelsSurface,
      applyHomepageBlankState,
      applyWatchRecommendationBlockState,
      applyWatchAdBlockState,
      disableAutoplay
    };
    syncPageDebugMirrors();
  }

  window.addEventListener("yt-navigate-finish", () => {
    runPass("yt-navigate-finish");
  });

  window.addEventListener("popstate", () => {
    runPass("popstate");
  });
}

try {
  boot();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      runPass("domcontentloaded");
    }, { once: true });
  }
} catch (error) {
  if (DEBUG) {
    setPageDebugAttribute(PAGE_DEBUG_STATUS_ATTR, "error");
    setPageDebugJson(PAGE_DEBUG_STATE_ID, {
      ok: false,
      status: "error",
      instanceId: CONTENT_INSTANCE_ID,
      bootedAt: CONTENT_BOOTED_AT,
      url: window.location.href,
      error: {
        message: error?.message || String(error),
        stack: error?.stack || null
      }
    });
    setPageDebugJson(PAGE_DEBUG_LOGS_ID, {
      ok: true,
      logs: contentDebugLogBuffer.slice()
    });
  }

  console.error(`${LOG_PREFIX} boot failed`, error);
  throw error;
}
})();
