const LOG_PREFIX = "[yt-ext-bg]";
const WEBHOOK_STORAGE_KEY = "discordWebhookURL";
const SHORT_FORM_VISIBILITY_STORAGE_KEY = "ytExtShortFormVisibilityConfig";
const TRACKING_STATE_STORAGE_KEY = "ytExtDailyTrackingState";
const TRACKING_HISTORY_STORAGE_KEY = "ytExtDailyTrackingHistory";
const TRACKING_RESET_TOKEN_STORAGE_KEY = "ytExtTrackingResetTokenApplied";
const RELAY_ENDPOINT_PATH = "/discord-relay";
const DEBUG_PREVIEW_LIMIT = 280;
const DEBUG_LOG_LIMIT = 400;
const debugLogBuffer = [];
const BACKGROUND_INSTANCE_ID = `background-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const BACKGROUND_BOOTED_AT = new Date().toISOString();
const VIOLATION_BOT_NAME = "Captain Consequences";
const SHORTS_RETRIGGER_COUNT = 10;
const FIRST_TIME_TRIGGER_MINUTES = 30;
const TIME_RETRIGGER_MINUTES = 15;
const SHORTS_VIOLATION_TEMPLATES = [
  (label) => `Watched ${label} today. An inspiring lack of restraint.`,
  (label) => `Hit ${label} today. The algorithm thanks you for your continued service.`,
  (label) => `Watched ${label} today. Self-control remains unavailable at this time.`,
  (label) => `Reached ${label} today. The group is impressed in the wrong way.`,
  (label) => `Logged ${label} today. Discipline was invited and did not attend.`
];
const TIME_VIOLATION_TEMPLATES = [
  (label, platformLabel) => `Spent ${label} on ${platformLabel} today. Productivity was not selected.`,
  (label, platformLabel) => `Hit ${label} on ${platformLabel} today. Focus was declared missing at the scene.`,
  (label, platformLabel) => `Spent ${label} on ${platformLabel} today. A bold choice with witnesses present.`,
  (label, platformLabel) => `Reached ${label} on ${platformLabel} today. The council notes this was entirely preventable.`,
  (label, platformLabel) => `Logged ${label} on ${platformLabel} today. The chat will remember this.`
];

function normalizeProfileName(profileName) {
  return typeof profileName === "string"
    ? profileName.trim()
    : "";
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

function buildNamedViolationSentence(profileName, sentence) {
  const normalizedProfileName = normalizeProfileName(profileName);
  if (!normalizedProfileName) {
    return sentence;
  }

  if (!sentence) {
    return normalizedProfileName;
  }

  return `${normalizedProfileName} ${sentence[0].toLowerCase()}${sentence.slice(1)}`;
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

function log(message, details) {
  debugLogBuffer.push({
    at: new Date().toISOString(),
    message,
    details: cloneForLog(details)
  });

  if (debugLogBuffer.length > DEBUG_LOG_LIMIT) {
    debugLogBuffer.splice(0, debugLogBuffer.length - DEBUG_LOG_LIMIT);
  }

  if (details === undefined) {
    console.log(`${LOG_PREFIX} ${message}`);
    return;
  }

  console.log(`${LOG_PREFIX} ${message}`, details);
}

function withTraceId(traceId, response = {}) {
  if (!traceId) {
    return response;
  }

  return {
    ...response,
    traceId
  };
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
  const runtime = getRuntime();
  if (typeof browser !== "undefined" && browser.storage?.local) {
    return browser.storage.local;
  }

  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    return chrome.storage.local;
  }

  if (runtime?.storage?.local) {
    return runtime.storage.local;
  }

  return null;
}

function getTabsApi() {
  if (typeof browser !== "undefined" && browser.tabs) {
    return browser.tabs;
  }

  if (typeof chrome !== "undefined" && chrome.tabs) {
    return chrome.tabs;
  }

  return null;
}

async function sendNativeCommand(command, payload = {}) {
  const runtime = getRuntime();
  if (!runtime?.sendNativeMessage) {
    return {
      ok: false,
      error: "native messaging unavailable"
    };
  }

  try {
    let response;
    try {
      response = await runtime.sendNativeMessage({
        command,
        ...payload
      });
    } catch (_) {
      response = await runtime.sendNativeMessage(null, {
        command,
        ...payload
      });
    }

    if (!response || typeof response !== "object") {
      return {
        ok: false,
        error: "native response missing"
      };
    }

    return response;
  } catch (error) {
    return {
      ok: false,
      error: error?.message || String(error)
    };
  }
}

function sanitizeWebhookURL(webhookURL) {
  try {
    const url = new URL(webhookURL);
    const segments = url.pathname.split("/").filter(Boolean);
    const redactedSegments = segments.map((segment, index) => {
      if (index < 2) {
        return segment;
      }

      if (segment.length <= 8) {
        return "***";
      }

      return `${segment.slice(0, 4)}...${segment.slice(-4)}`;
    });

    return `${url.origin}/${redactedSegments.join("/")}`;
  } catch (_) {
    return "[invalid-url]";
  }
}

function truncateDebugText(value, maxLength = DEBUG_PREVIEW_LIMIT) {
  const text = String(value || "");
  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, maxLength)}…`;
}

function getFetchDiagnostics(url, requestBody, transport = null) {
  return {
    runtime: typeof browser !== "undefined" && browser.runtime ? "browser" : (
      typeof chrome !== "undefined" && chrome.runtime ? "chrome" : "unknown"
    ),
    userAgent: globalThis.navigator?.userAgent || "unknown",
    webhookURL: sanitizeWebhookURL(url.toString()),
    transport,
    method: "POST",
    contentType: "application/json",
    bodyLength: requestBody.length
  };
}

function normalizeDiscordWebhookURL(url) {
  const normalizedURL = new URL(url.toString());
  const segments = normalizedURL.pathname.split("/").filter(Boolean);

  const hasRawWebhookPath = segments.length === 4
    && segments[0] === "api"
    && segments[1] === "webhooks"
    && segments[2].length > 0
    && segments[3].length > 0;

  if (hasRawWebhookPath) {
    return {
      ok: true,
      url: normalizedURL,
      normalized: false
    };
  }

  const hasCompatibilitySuffix = segments.length === 5
    && segments[0] === "api"
    && segments[1] === "webhooks"
    && segments[2].length > 0
    && segments[3].length > 0
    && (segments[4] === "slack" || segments[4] === "github");

  if (!hasCompatibilitySuffix) {
    return {
      ok: false,
      error: "webhook URL must look like https://discord.com/api/webhooks/<id>/<token>"
    };
  }

  normalizedURL.pathname = `/${segments.slice(0, 4).join("/")}`;
  normalizedURL.search = "";
  normalizedURL.hash = "";

  return {
    ok: true,
    url: normalizedURL,
    normalized: true,
    normalizedFromSuffix: segments[4]
  };
}

function isPrivateIPv4Hostname(hostname) {
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    return false;
  }

  const [first, second] = hostname.split(".").map((value) => Number(value));
  return first === 10
    || first === 127
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168);
}

function normalizeRelayURL(url) {
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const hostname = url.hostname.toLowerCase();
  const isLocalRelayHost = hostname === "localhost"
    || hostname.endsWith(".local")
    || isPrivateIPv4Hostname(hostname);

  const isRelayEndpoint = isLocalRelayHost && pathname === RELAY_ENDPOINT_PATH;
  if (!isRelayEndpoint) {
    return {
      ok: false
    };
  }

  return {
    ok: true,
    url,
    normalized: false,
    transport: "relay"
  };
}

function normalizeBackendURL(url) {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return {
      ok: false,
      error: "notification endpoint URL must use http or https"
    };
  }

  if (!url.host) {
    return {
      ok: false,
      error: "notification endpoint URL is invalid"
    };
  }

  return {
    ok: true,
    url,
    normalized: false,
    transport: "backend"
  };
}

function validateNotificationEndpointURL(webhookURL) {
  try {
    const url = new URL(webhookURL);
    const hostname = url.hostname.toLowerCase();

    const isDiscordHost = hostname === "discord.com"
      || hostname === "canary.discord.com"
      || hostname === "ptb.discord.com";

    if (!isDiscordHost) {
      const relayValidation = normalizeRelayURL(url);
      if (relayValidation.ok) {
        return relayValidation;
      }

      return normalizeBackendURL(url);
    }

    if (url.protocol !== "https:") {
      return {
        ok: false,
        error: "Discord webhook URL must use https"
      };
    }

    return {
      ...normalizeDiscordWebhookURL(url),
      transport: "discord"
    };
  } catch (_) {
    return {
      ok: false,
      error: "notification endpoint URL is invalid"
    };
  }
}

async function getStoredWebhookURL() {
  const storage = getStorageArea();
  if (!storage) {
    return null;
  }

  if (typeof browser !== "undefined" && browser.storage?.local === storage) {
    const values = await storage.get(WEBHOOK_STORAGE_KEY);
    return values?.[WEBHOOK_STORAGE_KEY] || "";
  }

  return new Promise((resolve) => {
    storage.get([WEBHOOK_STORAGE_KEY], (values) => {
      resolve(values?.[WEBHOOK_STORAGE_KEY] || "");
    });
  });
}

async function getStoredLocalValue(storageKey) {
  const storage = getStorageArea();
  if (!storage) {
    return null;
  }

  if (typeof browser !== "undefined" && browser.storage?.local === storage) {
    const values = await storage.get(storageKey);
    return values?.[storageKey];
  }

  return new Promise((resolve) => {
    storage.get([storageKey], (values) => {
      resolve(values?.[storageKey]);
    });
  });
}

async function getStoredLocalValues(keys = null) {
  const storage = getStorageArea();
  if (!storage) {
    return {};
  }

  if (typeof browser !== "undefined" && browser.storage?.local === storage) {
    return storage.get(keys);
  }

  return new Promise((resolve) => {
    storage.get(keys, (values) => {
      resolve(values || {});
    });
  });
}

async function getStoredShortFormVisibilityConfig() {
  const storedConfig = await getStoredLocalValue(SHORT_FORM_VISIBILITY_STORAGE_KEY);
  return normalizeShortFormVisibilityConfig(storedConfig);
}

async function setStoredWebhookURL(webhookURL) {
  const storage = getStorageArea();
  if (!storage) {
    return false;
  }

  if (typeof browser !== "undefined" && browser.storage?.local === storage) {
    await storage.set({
      [WEBHOOK_STORAGE_KEY]: webhookURL
    });
    return true;
  }

  return new Promise((resolve) => {
    storage.set({
      [WEBHOOK_STORAGE_KEY]: webhookURL
    }, () => {
      resolve(!chrome.runtime?.lastError);
    });
  });
}

async function setStoredLocalValue(storageKey, value) {
  return setStoredLocalValues({
    [storageKey]: value
  });
}

async function setStoredShortFormVisibilityConfig(config) {
  return setStoredLocalValue(
    SHORT_FORM_VISIBILITY_STORAGE_KEY,
    normalizeShortFormVisibilityConfig(config)
  );
}

async function setStoredLocalValues(values) {
  const storage = getStorageArea();
  if (!storage) {
    return false;
  }

  const payload = values || {};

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

async function clearStoredLocalValuesWithPrefix(prefix) {
  const storedValues = await getStoredLocalValues(null);
  const matchingKeys = Object.keys(storedValues || {}).filter((key) =>
    key === prefix || key.startsWith(`${prefix}:`)
  );

  if (matchingKeys.length === 0) {
    return true;
  }

  const clearedValues = Object.fromEntries(
    matchingKeys.map((key) => [key, null])
  );
  return setStoredLocalValues(clearedValues);
}

async function getNativeWebhookConfig(traceId = null) {
  const nativeConfig = await sendNativeCommand("getWebhookConfig", {});
  const nativeWebhookURL = (nativeConfig?.webhookURL || "").trim();
  const nativeProfileName = normalizeProfileName(nativeConfig?.profileName);
  log("native webhook read", {
    traceId,
    ok: nativeConfig?.ok === true,
    hasWebhookURL: nativeWebhookURL.length > 0,
    hasProfileName: nativeProfileName.length > 0,
    webhookURL: sanitizeWebhookURL(nativeWebhookURL),
    error: nativeConfig?.ok === true ? null : nativeConfig?.error || null
  });

  return {
    ok: nativeConfig?.ok === true,
    webhookURL: nativeWebhookURL,
    profileName: nativeProfileName,
    error: nativeConfig?.ok === true ? null : nativeConfig?.error || null
  };
}

async function getNativeShortFormVisibilityConfig(traceId = null) {
  const nativeConfig = await sendNativeCommand("getShortFormVisibilityConfig", {});
  const normalizedConfig = normalizeShortFormVisibilityConfig(nativeConfig);
  log("native short form visibility read", {
    traceId,
    ok: nativeConfig?.ok === true,
    hideYouTubeShorts: normalizedConfig.hideYouTubeShorts,
    hideInstagramReels: normalizedConfig.hideInstagramReels,
    error: nativeConfig?.ok === true ? null : nativeConfig?.error || null
  });

  return {
    ok: nativeConfig?.ok === true,
    ...normalizedConfig,
    error: nativeConfig?.ok === true ? null : nativeConfig?.error || null
  };
}

async function syncWebhookURLToNative(webhookURL, traceId = null) {
  const response = await sendNativeCommand("saveWebhookConfig", {
    webhookURL
  });
  log("native webhook sync", {
    traceId,
    ok: response?.ok === true,
    webhookURL: sanitizeWebhookURL(webhookURL),
    error: response?.ok === true ? null : response?.error || null
  });
  return response;
}

async function getNativeTrackingResetConfig(traceId = null) {
  const nativeConfig = await sendNativeCommand("getTrackingResetConfig", {});
  const trackingResetToken = typeof nativeConfig?.trackingResetToken === "string"
    ? nativeConfig.trackingResetToken.trim()
    : "";
  log("native tracking reset read", {
    traceId,
    ok: nativeConfig?.ok === true,
    hasTrackingResetToken: trackingResetToken.length > 0,
    error: nativeConfig?.ok === true ? null : nativeConfig?.error || null
  });

  return {
    ok: nativeConfig?.ok === true,
    trackingResetToken,
    error: nativeConfig?.ok === true ? null : nativeConfig?.error || null
  };
}

async function appendNativeDebugLog(event, details = {}, traceId = null) {
  const entry = {
    at: new Date().toISOString(),
    source: "extension-background",
    event,
    traceId,
    ...cloneForLog(details)
  };

  const response = await sendNativeCommand("appendDebugLog", {
    entry
  });

  log("native debug log append", {
    traceId,
    event,
    ok: response?.ok === true,
    error: response?.ok === true ? null : response?.error || null
  });

  return response;
}

function buildResolvedWebhookConfig(resolvedInputURL, source, traceId = null) {
  if (!resolvedInputURL) {
    return withTraceId(traceId, {
      ok: true,
      webhookURL: "",
      source,
      normalized: false,
      normalizedFromSuffix: null
    });
  }

  const validation = validateNotificationEndpointURL(resolvedInputURL);
  if (!validation.ok) {
    log("stored webhook validation failed", {
      traceId,
      error: validation.error,
      webhookURL: sanitizeWebhookURL(resolvedInputURL),
      source
    });
    return withTraceId(traceId, {
      ok: false,
      error: validation.error,
      webhookURL: resolvedInputURL,
      source,
      normalized: false,
      normalizedFromSuffix: null
    });
  }

  return withTraceId(traceId, {
    ok: true,
    webhookURL: validation.url.toString(),
    transport: validation.transport,
    source,
    normalized: Boolean(validation.normalized),
    normalizedFromSuffix: validation.normalizedFromSuffix || null
  });
}

function summarizeNotificationRequestForDebug(transport, requestPayload) {
  if (transport === "relay") {
    return {
      requestShape: "relay-envelope",
      requestKeys: Object.keys(requestPayload || {}),
      detailsKeys: Object.keys(requestPayload?.details || {}),
      discordPayloadKeys: Object.keys(requestPayload?.discordPayload || {}),
      contentPreview: truncateDebugText(requestPayload?.discordPayload?.content || "")
    };
  }

  return {
    requestShape: "discord-webhook",
    requestKeys: Object.keys(requestPayload || {}),
    contentPreview: truncateDebugText(requestPayload?.content || "")
  };
}

function parseInteger(value) {
  const numericValue = typeof value === "number"
    ? value
    : (typeof value === "string" && value.trim() ? Number(value) : Number.NaN);

  if (!Number.isFinite(numericValue)) {
    return null;
  }

  return Math.round(numericValue);
}

function getWarningReasons(details) {
  if (!details || !Array.isArray(details.warningReasons)) {
    return [];
  }

  return details.warningReasons.filter((reason) => reason && typeof reason === "object");
}

function getWarningTriggerValue(details, violationType) {
  const matchingReason = getWarningReasons(details).find((reason) => reason.violationType === violationType);
  return parseInteger(matchingReason?.triggerValue);
}

function getPlatformDisplayName(details) {
  const platformDisplayName = typeof details?.platformDisplayName === "string"
    ? details.platformDisplayName.trim()
    : "";
  if (platformDisplayName) {
    return platformDisplayName;
  }

  const platformId = typeof details?.platformId === "string"
    ? details.platformId.trim().toLowerCase()
    : "";
  if (platformId === "instagram") {
    return "Instagram";
  }

  return "YouTube";
}

function getProfileName(details) {
  return normalizeProfileName(details?.profileName);
}

function getDisplayDetails(details) {
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(details).filter(([key]) => key !== "profileName")
  );
}

function getShortFormLabels(details) {
  const singular = typeof details?.shortFormLabelSingular === "string" && details.shortFormLabelSingular.trim()
    ? details.shortFormLabelSingular.trim()
    : "Short";
  const plural = typeof details?.shortFormLabelPlural === "string" && details.shortFormLabelPlural.trim()
    ? details.shortFormLabelPlural.trim()
    : `${singular}s`;

  return {
    singular,
    plural
  };
}

function getShortsCountForMessage(details) {
  const triggerValue = getWarningTriggerValue(details, "shorts");
  if (Number.isInteger(triggerValue) && triggerValue > 0) {
    return triggerValue;
  }

  const dailyShortsCount = parseInteger(details?.dailyShortFormCount ?? details?.dailyShortsCount);
  if (Number.isInteger(dailyShortsCount) && dailyShortsCount > 0) {
    return dailyShortsCount;
  }

  return null;
}

function getTimeMinutesForMessage(details) {
  const seconds = getWarningTriggerValue(details, "time")
    ?? parseInteger(details?.dailyUsageSeconds ?? details?.dailyYoutubeSeconds);
  if (!Number.isInteger(seconds) || seconds <= 0) {
    return null;
  }

  return Math.max(1, Math.round(seconds / 60));
}

function buildShortsViolationContent(shortsCount, details = {}) {
  const normalizedCount = Math.max(1, shortsCount);
  const templateIndex = Math.floor((normalizedCount - 1) / SHORTS_RETRIGGER_COUNT) % SHORTS_VIOLATION_TEMPLATES.length;
  const labels = getShortFormLabels(details);
  const shortsLabel = `${normalizedCount} ${normalizedCount === 1 ? labels.singular : labels.plural}`;
  return buildNamedViolationSentence(
    getProfileName(details),
    SHORTS_VIOLATION_TEMPLATES[templateIndex](shortsLabel)
  );
}

function buildTimeViolationContent(totalMinutes, details = {}) {
  const normalizedMinutes = Math.max(FIRST_TIME_TRIGGER_MINUTES, totalMinutes);
  const templateIndex = Math.floor((normalizedMinutes - FIRST_TIME_TRIGGER_MINUTES) / TIME_RETRIGGER_MINUTES) % TIME_VIOLATION_TEMPLATES.length;
  const minuteLabel = `${normalizedMinutes} minute${normalizedMinutes === 1 ? "" : "s"}`;
  return buildNamedViolationSentence(
    getProfileName(details),
    TIME_VIOLATION_TEMPLATES[templateIndex](
      minuteLabel,
      getPlatformDisplayName(details)
    )
  );
}

function buildGenericDiscordContent(payload) {
  const details = payload.details || {};
  const displayDetails = getDisplayDetails(details);
  const contentLines = [
    ...(getProfileName(details)
      ? [buildNamedViolationSentence(getProfileName(details), "triggered this violation.")]
      : []),
    `Violation: ${payload.violationType || "unknown"}`,
    `When: ${payload.occurredAt || new Date().toISOString()}`
  ];

  if (payload.title) {
    contentLines.push(`Title: ${payload.title}`);
  }

  if (payload.url) {
    contentLines.push(`URL: ${payload.url}`);
  }

  if (Object.keys(displayDetails).length > 0) {
    contentLines.push(`Details: ${JSON.stringify(displayDetails)}`);
  }

  return contentLines.join("\n");
}

function buildDiscordContent(payload) {
  const details = payload.details || {};

  if (payload.violationType === "shorts") {
    const shortsCount = getShortsCountForMessage(details);
    if (Number.isInteger(shortsCount)) {
      return buildShortsViolationContent(shortsCount, details);
    }
  }

  if (payload.violationType === "time") {
    const totalMinutes = getTimeMinutesForMessage(details);
    if (Number.isInteger(totalMinutes)) {
      return buildTimeViolationContent(totalMinutes, details);
    }
  }

  return buildGenericDiscordContent(payload);
}

function buildDiscordPayload(payload) {
  return {
    username: VIOLATION_BOT_NAME,
    content: buildDiscordContent(payload)
  };
}

function withProfileNameInDetails(payload, profileName) {
  const normalizedProfileName = normalizeProfileName(profileName);
  const details = payload?.details && typeof payload.details === "object" && !Array.isArray(payload.details)
    ? payload.details
    : {};

  if (!normalizedProfileName || getProfileName(details)) {
    return payload;
  }

  return {
    ...payload,
    details: {
      ...details,
      profileName: normalizedProfileName
    }
  };
}

function buildRequestPayloadForTransport(payload, transport) {
  const details = payload.details || {};
  const discordPayload = buildDiscordPayload(payload);
  if (transport === "relay") {
    return {
      relayVersion: 1,
      source: "phone-productivity-extension",
      violationType: payload.violationType || "unknown",
      url: payload.url || "",
      title: payload.title || "",
      occurredAt: payload.occurredAt || new Date().toISOString(),
      details,
      discordPayload
    };
  }

  return discordPayload;
}

async function sendNotificationViaNative(payload, resolvedWebhookConfig, traceId) {
  if (resolvedWebhookConfig.source !== "native") {
    const syncResponse = await syncWebhookURLToNative(resolvedWebhookConfig.webhookURL, traceId);
    if (syncResponse?.ok !== true) {
      return withTraceId(traceId, {
        ok: false,
        error: syncResponse?.error || "native webhook sync failed",
        transport: resolvedWebhookConfig.transport || "backend",
        deliveryMethod: "native"
      });
    }
  }

  const requestPayload = buildRequestPayloadForTransport(payload, "backend");
  log("notification request starting", {
    traceId,
    transport: resolvedWebhookConfig.transport,
    deliveryMethod: "native",
    violationType: payload.violationType,
    webhookURL: sanitizeWebhookURL(resolvedWebhookConfig.webhookURL)
  });
  await appendNativeDebugLog("notification-request-start", {
    transport: resolvedWebhookConfig.transport,
    deliveryMethod: "native",
    webhookURL: sanitizeWebhookURL(resolvedWebhookConfig.webhookURL),
    request: summarizeNotificationRequestForDebug("backend", requestPayload)
  }, traceId);

  const response = await sendNativeCommand("reportViolation", {
    violationType: payload.violationType || "unknown",
    url: payload.url || "",
    title: payload.title || "",
    occurredAt: payload.occurredAt || new Date().toISOString(),
    details: payload.details || {}
  });

  if (response?.ok !== true) {
    await appendNativeDebugLog("notification-request-native-error", {
      transport: resolvedWebhookConfig.transport,
      webhookURL: sanitizeWebhookURL(resolvedWebhookConfig.webhookURL),
      error: response?.error || "native notification failed",
      statusCode: response?.statusCode || null
    }, traceId);
    return withTraceId(traceId, {
      ok: false,
      error: response?.error || "native notification failed",
      statusCode: response?.statusCode || null,
      transport: resolvedWebhookConfig.transport || "backend",
      deliveryMethod: "native"
    });
  }

  const successPayload = withTraceId(traceId, {
    ok: true,
    transport: resolvedWebhookConfig.transport || "backend",
    deliveryMethod: "native",
    violationType: payload.violationType,
    statusCode: response?.statusCode || null
  });
  await appendNativeDebugLog("notification-request-success", {
    transport: resolvedWebhookConfig.transport,
    deliveryMethod: "native",
    webhookURL: sanitizeWebhookURL(resolvedWebhookConfig.webhookURL),
    statusCode: response?.statusCode || null
  }, traceId);
  return successPayload;
}

async function prepareTrackingStateForCurrentBuild(traceId = null) {
  const nativeResetConfig = await getNativeTrackingResetConfig(traceId);
  if (!nativeResetConfig.ok || !nativeResetConfig.trackingResetToken) {
    return withTraceId(traceId, {
      ok: false,
      didResetTracking: false,
      trackingResetToken: "",
      error: nativeResetConfig.error || "tracking reset token unavailable"
    });
  }

  const appliedTrackingResetToken = String(
    (await getStoredLocalValue(TRACKING_RESET_TOKEN_STORAGE_KEY)) || ""
  );
  if (appliedTrackingResetToken === nativeResetConfig.trackingResetToken) {
    return withTraceId(traceId, {
      ok: true,
      didResetTracking: false,
      trackingResetToken: nativeResetConfig.trackingResetToken,
      previousTrackingResetToken: appliedTrackingResetToken || null
    });
  }

  const resetStateSaved = await clearStoredLocalValuesWithPrefix(TRACKING_STATE_STORAGE_KEY);
  const resetHistorySaved = await clearStoredLocalValuesWithPrefix(TRACKING_HISTORY_STORAGE_KEY);
  const resetTokenSaved = await setStoredLocalValue(
    TRACKING_RESET_TOKEN_STORAGE_KEY,
    nativeResetConfig.trackingResetToken
  );
  const nativeDashboardClearResponse = await sendNativeCommand("clearDashboardSnapshot", {});
  const resetApplied = resetStateSaved && resetHistorySaved && resetTokenSaved;
  log("tracking state reset prepared for current build", {
    traceId,
    resetApplied,
    previousTrackingResetToken: appliedTrackingResetToken || null,
    trackingResetToken: nativeResetConfig.trackingResetToken,
    resetStateSaved,
    resetHistorySaved,
    resetTokenSaved,
    nativeDashboardClearOk: nativeDashboardClearResponse?.ok === true,
    nativeDashboardClearError: nativeDashboardClearResponse?.ok === true
      ? null
      : nativeDashboardClearResponse?.error || null
  });

  return withTraceId(traceId, {
    ok: resetApplied,
    didResetTracking: resetApplied,
    trackingResetToken: nativeResetConfig.trackingResetToken,
    previousTrackingResetToken: appliedTrackingResetToken || null,
    error: resetApplied ? null : "failed to persist tracking reset state"
  });
}

async function getResolvedStoredWebhookConfig(traceId = null) {
  const storedWebhookURL = ((await getStoredWebhookURL()) || "").trim();
  log("stored webhook read", {
    traceId,
    hasWebhookURL: storedWebhookURL.length > 0,
    webhookURL: sanitizeWebhookURL(storedWebhookURL)
  });

  const nativeConfig = await getNativeWebhookConfig(traceId);
  if (nativeConfig.ok) {
    if (storedWebhookURL !== nativeConfig.webhookURL) {
      const saved = await setStoredWebhookURL(nativeConfig.webhookURL);
      log("native webhook synced to extension storage", {
        traceId,
        webhookURL: sanitizeWebhookURL(nativeConfig.webhookURL),
        saved
      });
    }

    const resolvedNativeConfig = buildResolvedWebhookConfig(nativeConfig.webhookURL, "native", traceId);
    if (resolvedNativeConfig.ok && resolvedNativeConfig.normalized && resolvedNativeConfig.webhookURL !== nativeConfig.webhookURL) {
      const saved = await setStoredWebhookURL(resolvedNativeConfig.webhookURL);
      const nativeSaved = await syncWebhookURLToNative(resolvedNativeConfig.webhookURL, traceId);
      log("native webhook normalized", {
        traceId,
        originalWebhookURL: sanitizeWebhookURL(nativeConfig.webhookURL),
        normalizedWebhookURL: sanitizeWebhookURL(resolvedNativeConfig.webhookURL),
        normalizedFromSuffix: resolvedNativeConfig.normalizedFromSuffix,
        saved,
        nativeSaved: nativeSaved?.ok === true
      });
    }

    return {
      ...resolvedNativeConfig,
      profileName: nativeConfig.profileName || ""
    };
  }

  const resolvedStoredConfig = buildResolvedWebhookConfig(
    storedWebhookURL,
    storedWebhookURL ? "storage" : "none",
    traceId
  );
  if (resolvedStoredConfig.ok && resolvedStoredConfig.normalized && resolvedStoredConfig.webhookURL !== storedWebhookURL) {
    const saved = await setStoredWebhookURL(resolvedStoredConfig.webhookURL);
    log("stored webhook normalized", {
      traceId,
      originalWebhookURL: sanitizeWebhookURL(storedWebhookURL),
      normalizedWebhookURL: sanitizeWebhookURL(resolvedStoredConfig.webhookURL),
      normalizedFromSuffix: resolvedStoredConfig.normalizedFromSuffix,
      saved
    });
  }

  return {
    ...resolvedStoredConfig,
    profileName: ""
  };
}

async function getResolvedStoredShortFormVisibilityConfig(traceId = null) {
  const storedConfigRaw = await getStoredLocalValue(SHORT_FORM_VISIBILITY_STORAGE_KEY);
  const storedConfig = normalizeShortFormVisibilityConfig(storedConfigRaw);
  const nativeConfig = await getNativeShortFormVisibilityConfig(traceId);
  if (nativeConfig.ok) {
    if (!shortFormVisibilityConfigsEqual(storedConfig, nativeConfig)) {
      const saved = await setStoredShortFormVisibilityConfig(nativeConfig);
      log("native short form visibility synced to extension storage", {
        traceId,
        hideYouTubeShorts: nativeConfig.hideYouTubeShorts,
        hideInstagramReels: nativeConfig.hideInstagramReels,
        saved
      });
    }

    return {
      ok: true,
      hideYouTubeShorts: nativeConfig.hideYouTubeShorts,
      hideInstagramReels: nativeConfig.hideInstagramReels,
      source: "native"
    };
  }

  return {
    ok: true,
    hideYouTubeShorts: storedConfig.hideYouTubeShorts,
    hideInstagramReels: storedConfig.hideInstagramReels,
    source: storedConfigRaw && typeof storedConfigRaw === "object" ? "storage" : "defaults",
    readError: nativeConfig.error || null
  };
}

async function sendNotificationWebhook(payload) {
  const traceId = payload.traceId || null;
  const runtime = getRuntime();
  if (!runtime) {
    log("runtime unavailable", { traceId });
    return withTraceId(traceId, {
      ok: false,
      error: "runtime unavailable"
    });
  }

  try {
    log("discord request pipeline started", {
      traceId,
      violationType: payload.violationType,
      url: payload.url || null
    });
    await appendNativeDebugLog("notification-pipeline-start", {
      violationType: payload.violationType || "unknown",
      url: payload.url || null
    }, traceId);

    const resolvedWebhookConfig = await getResolvedStoredWebhookConfig(traceId);
    const webhookURL = resolvedWebhookConfig.webhookURL || "";
    if (!webhookURL) {
      await appendNativeDebugLog("notification-config-missing", {
        source: resolvedWebhookConfig.source || "none"
      }, traceId);
      return withTraceId(traceId, {
        ok: false,
        error: "notification endpoint URL is not configured"
      });
    }

    if (!resolvedWebhookConfig.ok) {
      log("notification endpoint validation failed", {
        traceId,
        error: resolvedWebhookConfig.error,
        webhookURL: sanitizeWebhookURL(webhookURL)
      });
      await appendNativeDebugLog("notification-config-invalid", {
        source: resolvedWebhookConfig.source || "unknown",
        webhookURL: sanitizeWebhookURL(webhookURL),
        error: resolvedWebhookConfig.error || "invalid notification endpoint"
      }, traceId);
      return resolvedWebhookConfig;
    }

    const { url, transport } = validateNotificationEndpointURL(webhookURL);
    log("notification endpoint resolved", {
      traceId,
      transport,
      webhookURL: sanitizeWebhookURL(webhookURL)
    });
    await appendNativeDebugLog("notification-config-resolved", {
      source: resolvedWebhookConfig.source || "unknown",
      transport,
      webhookURL: sanitizeWebhookURL(webhookURL),
      normalized: Boolean(resolvedWebhookConfig.normalized),
      normalizedFromSuffix: resolvedWebhookConfig.normalizedFromSuffix || null
    }, traceId);

    const payloadWithProfileName = withProfileNameInDetails(
      payload,
      resolvedWebhookConfig.profileName || ""
    );

    if (transport === "backend") {
      return sendNotificationViaNative(payloadWithProfileName, resolvedWebhookConfig, traceId);
    }

    const requestPayload = buildRequestPayloadForTransport(payloadWithProfileName, transport);
    const requestBody = JSON.stringify(requestPayload);

    const requestDiagnostics = getFetchDiagnostics(url, requestBody, transport);
    log("notification request starting", {
      traceId,
      transport,
      violationType: payload.violationType,
      ...requestDiagnostics
    });
    await appendNativeDebugLog("notification-request-start", {
      transport,
      webhookURL: sanitizeWebhookURL(url.toString()),
      diagnostics: requestDiagnostics,
      request: summarizeNotificationRequestForDebug(transport, requestPayload)
    }, traceId);

    const response = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: requestBody
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      const allowHeader = response.headers.get("allow") || "";
      const contentTypeHeader = response.headers.get("content-type") || "";
      log("notification request rejected", {
        traceId,
        transport,
        status: response.status,
        errorText,
        allowHeader,
        contentTypeHeader,
        ...requestDiagnostics
      });
      await appendNativeDebugLog("notification-request-http-error", {
        transport,
        webhookURL: sanitizeWebhookURL(url.toString()),
        statusCode: response.status,
        errorText: truncateDebugText(errorText),
        allowHeader,
        contentTypeHeader
      }, traceId);
      return withTraceId(traceId, {
        ok: false,
        error: `Notification endpoint returned HTTP ${response.status}`,
        statusCode: response.status,
        errorText,
        allowHeader,
        contentTypeHeader,
        transport,
        diagnostics: requestDiagnostics
      });
    }

    const successPayload = withTraceId(traceId, {
      ok: true,
      transport,
      violationType: payload.violationType,
      statusCode: response.status,
      diagnostics: requestDiagnostics
    });
    log("notification request delivered", successPayload);
    await appendNativeDebugLog("notification-request-success", {
      transport,
      webhookURL: sanitizeWebhookURL(url.toString()),
      statusCode: response.status
    }, traceId);
    return successPayload;
  } catch (error) {
    const message = error?.message || String(error);
    log("notification request failed", {
      traceId,
      error: message
    });
    await appendNativeDebugLog("notification-request-exception", {
      error: message
    }, traceId);
    return withTraceId(traceId, {
      ok: false,
      error: message
    });
  }
}

async function getTransportDiagnostics() {
  const nativeConfig = await getNativeWebhookConfig();
  const resolvedWebhookConfig = await getResolvedStoredWebhookConfig();
  const trimmedWebhookURL = (resolvedWebhookConfig.webhookURL || "").trim();

  return {
    ok: true,
    instanceId: BACKGROUND_INSTANCE_ID,
    bootedAt: BACKGROUND_BOOTED_AT,
    runtime: typeof browser !== "undefined" && browser.runtime ? "browser" : (
      typeof chrome !== "undefined" && chrome.runtime ? "chrome" : "unknown"
    ),
    userAgent: globalThis.navigator?.userAgent || "unknown",
    hasWebhookURL: trimmedWebhookURL.length > 0,
    webhookURL: sanitizeWebhookURL(trimmedWebhookURL),
    resolvedWebhookURL: trimmedWebhookURL,
    nativeReadOk: nativeConfig.ok,
    nativeReadError: nativeConfig.ok ? null : nativeConfig.error || "native read failed",
    nativeWebhookURL: nativeConfig.ok ? nativeConfig.webhookURL : "",
    transport: resolvedWebhookConfig.transport || null,
    source: resolvedWebhookConfig.source || "none",
    normalized: resolvedWebhookConfig.normalized,
    normalizedFromSuffix: resolvedWebhookConfig.normalizedFromSuffix,
    validationError: resolvedWebhookConfig.ok ? null : resolvedWebhookConfig.error || null
  };
}

async function queryActiveTabId() {
  const tabsApi = getTabsApi();
  if (!tabsApi?.query) {
    return null;
  }

  if (typeof browser !== "undefined" && browser.tabs === tabsApi) {
    const tabs = await tabsApi.query({
      active: true,
      currentWindow: true
    });
    const activeTab = Array.isArray(tabs)
      ? tabs.find((tab) => Number.isInteger(tab?.id))
      : null;
    return activeTab?.id ?? null;
  }

  return new Promise((resolve) => {
    tabsApi.query({
      active: true,
      currentWindow: true
    }, (tabs) => {
      const activeTab = Array.isArray(tabs)
        ? tabs.find((tab) => Number.isInteger(tab?.id))
        : null;
      resolve(activeTab?.id ?? null);
    });
  });
}

async function closeTabById(tabId) {
  const tabsApi = getTabsApi();
  if (!tabsApi?.remove) {
    return {
      ok: false,
      error: "tabs.remove unavailable"
    };
  }

  if (typeof browser !== "undefined" && browser.tabs === tabsApi) {
    await tabsApi.remove(tabId);
    return {
      ok: true,
      tabId
    };
  }

  return new Promise((resolve) => {
    tabsApi.remove(tabId, () => {
      if (chrome.runtime?.lastError) {
        resolve({
          ok: false,
          error: chrome.runtime.lastError.message || "tabs.remove failed"
        });
        return;
      }

      resolve({
        ok: true,
        tabId
      });
    });
  });
}

async function handleBackOutWarning(message, sender, traceId) {
  const senderTabId = Number.isInteger(sender?.tab?.id) ? sender.tab.id : null;
  const targetTabId = senderTabId ?? await queryActiveTabId();
  log("warning back out relay requested", {
    traceId,
    senderTabId,
    targetTabId,
    url: message?.url || null
  });

  if (!Number.isInteger(targetTabId)) {
    return withTraceId(traceId, {
      ok: false,
      navigationHandled: false,
      error: "target tab unavailable"
    });
  }

  try {
    const closeResult = await closeTabById(targetTabId);
    if (!closeResult.ok) {
      log("warning back out tab close unavailable", {
        traceId,
        targetTabId,
        error: closeResult.error
      });
      return withTraceId(traceId, {
        ok: false,
        navigationHandled: false,
        error: closeResult.error
      });
    }

    const response = withTraceId(traceId, {
      ok: true,
      navigationHandled: true,
      strategy: "close-tab",
      tabId: targetTabId
    });
    log("warning back out tab close requested", response);
    return response;
  } catch (error) {
    const messageText = error?.message || String(error);
    log("warning back out tab close failed", {
      traceId,
      targetTabId,
      error: messageText
    });
    return withTraceId(traceId, {
      ok: false,
      navigationHandled: false,
      error: messageText
    });
  }
}

async function handleMessage(message, sender = {}) {
  if (!message || !message.command) {
    return undefined;
  }

  const traceId = message.traceId || null;
  log("message received", {
    traceId,
    command: message.command,
    violationType: message.violationType,
    hasWebhookURL: typeof message.webhookURL === "string" && message.webhookURL.trim().length > 0
  });

  if (message.command === "reportViolation") {
    log("violation relay requested", {
      traceId,
      violationType: message.violationType,
      url: message.url
    });
    return sendNotificationWebhook(message);
  }

  if (message.command === "backOutWarning") {
    return handleBackOutWarning(message, sender, traceId);
  }

  if (message.command === "debugTransport") {
    return getTransportDiagnostics();
  }

  if (message.command === "prepareTrackingStateForCurrentBuild") {
    return prepareTrackingStateForCurrentBuild(traceId);
  }

  if (message.command === "saveDashboardSnapshot") {
    if (!message.snapshot || typeof message.snapshot !== "object" || Array.isArray(message.snapshot)) {
      return withTraceId(traceId, {
        ok: false,
        error: "missing dashboard snapshot payload"
      });
    }

    const nativeResponse = await sendNativeCommand("saveDashboardSnapshot", {
      snapshot: message.snapshot
    });

    log("dashboard snapshot saved", {
      traceId,
      ok: nativeResponse?.ok === true,
      error: nativeResponse?.ok === true ? null : nativeResponse?.error || null,
      hasData: Boolean(message.snapshot.hasData),
      dayWindow: message.snapshot.dayWindow || null
    });

    return withTraceId(traceId, {
      ok: nativeResponse?.ok === true,
      error: nativeResponse?.ok === true ? null : nativeResponse?.error || "dashboard snapshot save failed"
    });
  }

  if (message.command === "ping") {
    return withTraceId(traceId, {
      ok: true,
      instanceId: BACKGROUND_INSTANCE_ID,
      bootedAt: BACKGROUND_BOOTED_AT
    });
  }

  if (message.command === "getBackgroundLogs") {
    return withTraceId(traceId, {
      ok: true,
      logs: debugLogBuffer.slice()
    });
  }

  if (message.command === "setWebhookConfig") {
    const webhookURL = (message.webhookURL || "").trim();
    const validation = webhookURL ? validateNotificationEndpointURL(webhookURL) : { ok: true };
    const webhookURLToSave = validation.ok && validation.url ? validation.url.toString() : webhookURL;
    const saved = await setStoredWebhookURL(webhookURLToSave);
    const nativeSaveResponse = await syncWebhookURLToNative(webhookURLToSave, traceId);
    const response = withTraceId(traceId, {
      ok: saved,
      webhookURL: webhookURLToSave,
      transport: validation.ok ? validation.transport || null : null,
      source: nativeSaveResponse?.ok === true ? "native" : "storage",
      normalized: Boolean(validation.ok && validation.normalized),
      normalizedFromSuffix: validation.ok ? validation.normalizedFromSuffix || null : null,
      validationError: validation.ok ? null : validation.error
    });
    log("webhook config updated", {
      traceId,
      ok: saved,
      webhookURL: sanitizeWebhookURL(webhookURLToSave),
      transport: response.transport,
      source: response.source,
      normalized: response.normalized,
      normalizedFromSuffix: response.normalizedFromSuffix,
      validationError: response.validationError,
      nativeSyncOk: nativeSaveResponse?.ok === true,
      nativeSyncError: nativeSaveResponse?.ok === true ? null : nativeSaveResponse?.error || null
    });
    return response;
  }

  if (message.command === "getWebhookConfig") {
    const resolvedWebhookConfig = await getResolvedStoredWebhookConfig(traceId);
    return withTraceId(traceId, {
      ok: true,
      webhookURL: resolvedWebhookConfig.webhookURL,
      transport: resolvedWebhookConfig.transport || null,
      source: resolvedWebhookConfig.source || "none",
      normalized: resolvedWebhookConfig.normalized,
      normalizedFromSuffix: resolvedWebhookConfig.normalizedFromSuffix,
      validationError: resolvedWebhookConfig.ok ? null : resolvedWebhookConfig.error
    });
  }

  if (message.command === "getShortFormVisibilityConfig") {
    const resolvedVisibilityConfig = await getResolvedStoredShortFormVisibilityConfig(traceId);
    return withTraceId(traceId, {
      ok: true,
      hideYouTubeShorts: resolvedVisibilityConfig.hideYouTubeShorts,
      hideInstagramReels: resolvedVisibilityConfig.hideInstagramReels,
      source: resolvedVisibilityConfig.source || "defaults",
      readError: resolvedVisibilityConfig.readError || null
    });
  }

  return withTraceId(traceId, {
    ok: false,
    error: `unknown command: ${message.command}`
  });
}

const runtime = getRuntime();
log("background script boot", {
  instanceId: BACKGROUND_INSTANCE_ID,
  bootedAt: BACKGROUND_BOOTED_AT,
  hasRuntime: Boolean(runtime?.onMessage),
  hasStorageArea: Boolean(getStorageArea())
});
if (runtime?.onMessage) {
  runtime.onMessage.addListener((message, sender, sendResponse) => {
    const startedAt = Date.now();
    Promise.resolve(handleMessage(message, sender))
      .then((response) => {
        log("message responded", {
          traceId: message?.traceId || null,
          command: message?.command,
          durationMs: Date.now() - startedAt,
          hasResponse: response !== undefined,
          ok: response?.ok
        });
        if (typeof sendResponse === "function") {
          sendResponse(response);
        }
      })
      .catch((error) => {
        const failure = withTraceId(message?.traceId || null, {
          ok: false,
          error: error?.message || String(error)
        });
        log("message handling failed", {
          traceId: message?.traceId || null,
          command: message?.command,
          durationMs: Date.now() - startedAt,
          error: failure.error
        });
        if (typeof sendResponse === "function") {
          sendResponse(failure);
        }
      });

    return true;
  });
}
