const DASHBOARD_WINDOW_DAYS = 7;
const DASHBOARD_PLATFORM_ORDER = ["youtube", "instagram"];
const ACTIVE_SCREEN_STORAGE_KEY = "phoneProductivity.activeScreen";

const tabButtons = Array.from(document.querySelectorAll(".tab-button"));
const screens = Array.from(document.querySelectorAll(".screen"));
const heroTitle = document.getElementById("hero-title");
const chart = document.getElementById("chart");
const chartEmptyState = document.getElementById("chart-empty-state");
const dashboardMeta = document.getElementById("dashboard-meta");
const weekTotal = document.getElementById("week-total");
const weekAverage = document.getElementById("week-average");
const weekShortForm = document.getElementById("week-short-form");
const platformBreakdown = document.getElementById("platform-breakdown");
const profileNameInput = document.getElementById("profile-name");
const webhookInput = document.getElementById("webhook-url");
const hideYouTubeShortsInput = document.getElementById("hide-youtube-shorts");
const hideInstagramReelsInput = document.getElementById("hide-instagram-reels");
const settingsSyncStatus = document.getElementById("settings-sync-status");
const savedActiveScreen = localStorage.getItem(ACTIVE_SCREEN_STORAGE_KEY);

const appState = {
    activeScreen: savedActiveScreen === "settings" ? "settings" : "dashboard",
    profileName: "",
    webhookURL: "",
    hideYouTubeShorts: true,
    hideInstagramReels: true,
    dashboardSnapshot: createDefaultSnapshot()
};

let saveSettingsTimeoutId = null;
let settingsDirty = false;

function createDayKey(date) {
    const year = String(date.getFullYear());
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function buildRecentDayKeys(dayCount = DASHBOARD_WINDOW_DAYS) {
    const anchor = new Date();
    anchor.setHours(12, 0, 0, 0);

    const keys = [];
    for (let offset = dayCount - 1; offset >= 0; offset -= 1) {
        const day = new Date(anchor);
        day.setDate(anchor.getDate() - offset);
        keys.push(createDayKey(day));
    }
    return keys;
}

function parseDayKey(dayKey) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey || "");
    if (!match) {
        return new Date();
    }

    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
}

function normalizeNonNegativeInteger(value, fallback = 0) {
    const normalizedValue = Number(value);
    if (!Number.isFinite(normalizedValue)) {
        return fallback;
    }

    return Math.max(0, Math.floor(normalizedValue));
}

function normalizeBoolean(value, fallback = false) {
    if (typeof value === "boolean") {
        return value;
    }

    return fallback;
}

function roundedMinutesFromSeconds(totalSeconds) {
    if (totalSeconds <= 0) {
        return 0;
    }

    return Math.max(1, Math.round(totalSeconds / 60));
}

function formatDuration(totalSeconds) {
    const seconds = normalizeNonNegativeInteger(totalSeconds, 0);
    if (seconds <= 0) {
        return "0m";
    }

    const hours = Math.floor(seconds / 3600);
    const minutes = Math.round((seconds % 3600) / 60);
    if (hours > 0 && minutes > 0) {
        return `${hours}h ${minutes}m`;
    }

    if (hours > 0) {
        return `${hours}h`;
    }

    return `${Math.max(1, minutes)}m`;
}

function formatSyncTimestamp(value) {
    if (!value) {
        return "Pull to refresh for the latest totals.";
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "Pull to refresh for the latest totals.";
    }

    return `Last refreshed ${date.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
    })}.`;
}

function formatWeekday(dayKey) {
    return new Intl.DateTimeFormat(undefined, {
        weekday: "short"
    }).format(parseDayKey(dayKey));
}

function createDefaultSlice({
    platformId = "all-media",
    platformDisplayName = "All media",
    shortFormLabelSingular = "Short-form view",
    shortFormLabelPlural = "Short-form views"
} = {}) {
    const recentDayKeys = buildRecentDayKeys();
    return {
        platformId,
        platformDisplayName,
        shortFormLabelSingular,
        shortFormLabelPlural,
        updatedAt: "",
        hasData: false,
        chartMaxUsageSeconds: 1,
        days: recentDayKeys.map((dayKey, index) => ({
            dayKey,
            usageSeconds: 0,
            usageMinutes: 0,
            shortFormCount: 0,
            isToday: index === recentDayKeys.length - 1
        })),
        week: {
            totalUsageSeconds: 0,
            totalUsageMinutes: 0,
            averageDailyUsageSeconds: 0,
            averageDailyUsageMinutes: 0,
            totalShortFormCount: 0
        }
    };
}

function createDefaultSnapshot() {
    const aggregate = createDefaultSlice();

    return {
        ...aggregate,
        platforms: {
            youtube: createDefaultSlice({
                platformId: "youtube",
                platformDisplayName: "YouTube",
                shortFormLabelSingular: "Short",
                shortFormLabelPlural: "Shorts"
            }),
            instagram: createDefaultSlice({
                platformId: "instagram",
                platformDisplayName: "Instagram",
                shortFormLabelSingular: "Reel",
                shortFormLabelPlural: "Reels"
            })
        }
    };
}

function normalizeDashboardSlice(snapshot, fallback) {
    const sliceFallback = fallback || createDefaultSlice();
    if (!snapshot || typeof snapshot !== "object") {
        return sliceFallback;
    }

    const inputDays = Array.isArray(snapshot.days) ? snapshot.days : [];
    const mergedDays = sliceFallback.days.map((defaultDay) => {
        const matchingDay = inputDays.find((entry) => entry?.dayKey === defaultDay.dayKey);
        const resolvedDay = matchingDay && typeof matchingDay === "object"
            ? matchingDay
            : defaultDay;

        return {
            dayKey: defaultDay.dayKey,
            usageSeconds: normalizeNonNegativeInteger(resolvedDay.usageSeconds, 0),
            usageMinutes: roundedMinutesFromSeconds(resolvedDay.usageSeconds),
            shortFormCount: normalizeNonNegativeInteger(resolvedDay.shortFormCount, 0),
            isToday: Boolean(resolvedDay.isToday)
        };
    });

    const totalUsageSeconds = mergedDays.reduce((sum, day) => sum + day.usageSeconds, 0);

    return {
        platformId: typeof snapshot.platformId === "string" && snapshot.platformId
            ? snapshot.platformId
            : sliceFallback.platformId,
        platformDisplayName: typeof snapshot.platformDisplayName === "string" && snapshot.platformDisplayName
            ? snapshot.platformDisplayName
            : sliceFallback.platformDisplayName,
        shortFormLabelSingular: typeof snapshot.shortFormLabelSingular === "string" && snapshot.shortFormLabelSingular
            ? snapshot.shortFormLabelSingular
            : sliceFallback.shortFormLabelSingular,
        shortFormLabelPlural: typeof snapshot.shortFormLabelPlural === "string" && snapshot.shortFormLabelPlural
            ? snapshot.shortFormLabelPlural
            : sliceFallback.shortFormLabelPlural,
        updatedAt: typeof snapshot.updatedAt === "string" ? snapshot.updatedAt : "",
        hasData: Boolean(snapshot.hasData),
        chartMaxUsageSeconds: Math.max(
            normalizeNonNegativeInteger(snapshot.chartMaxUsageSeconds, 1),
            1
        ),
        days: mergedDays,
        week: {
            totalUsageSeconds,
            totalUsageMinutes: roundedMinutesFromSeconds(totalUsageSeconds),
            averageDailyUsageSeconds: Math.round(totalUsageSeconds / DASHBOARD_WINDOW_DAYS),
            averageDailyUsageMinutes: roundedMinutesFromSeconds(totalUsageSeconds / DASHBOARD_WINDOW_DAYS),
            totalShortFormCount: mergedDays.reduce((sum, day) => sum + day.shortFormCount, 0)
        }
    };
}

function normalizeDashboardSnapshot(snapshot) {
    const fallback = createDefaultSnapshot();
    const aggregate = normalizeDashboardSlice(snapshot, fallback);
    const inputPlatforms = snapshot && typeof snapshot === "object" && snapshot.platforms && typeof snapshot.platforms === "object"
        ? snapshot.platforms
        : {};
    const platforms = {};

    for (const platformId of DASHBOARD_PLATFORM_ORDER) {
        platforms[platformId] = normalizeDashboardSlice(
            inputPlatforms[platformId],
            fallback.platforms[platformId]
        );
    }

    return {
        ...aggregate,
        platforms
    };
}

function formatShortFormCountLabel(count, singular, plural) {
    const normalizedCount = normalizeNonNegativeInteger(count, 0);
    const singularLabel = singular || "Short-form view";
    const pluralLabel = plural || `${singularLabel}s`;
    return `${normalizedCount} ${normalizedCount === 1 ? singularLabel : pluralLabel}`;
}

function setSettingsStatus(kind = "idle", message = "") {
    if (!settingsSyncStatus) {
        return;
    }

    settingsSyncStatus.dataset.kind = kind || "idle";
    settingsSyncStatus.textContent = message || "";
    settingsSyncStatus.hidden = !message;
}

function renderTabs() {
    tabButtons.forEach((button) => {
        const isActive = button.dataset.screen === appState.activeScreen;
        button.classList.toggle("is-active", isActive);
        button.setAttribute("aria-pressed", isActive ? "true" : "false");
    });

    screens.forEach((screen) => {
        const isActive = screen.dataset.screen === appState.activeScreen;
        screen.classList.toggle("is-active", isActive);
    });
}

function renderHero() {
    heroTitle.textContent = "Your last 7 days of usage";
}

function renderChart() {
    const snapshot = appState.dashboardSnapshot;
    const maxUsageSeconds = Math.max(
        snapshot.chartMaxUsageSeconds,
        ...snapshot.days.map((day) => day.usageSeconds),
        1
    );

    chart.innerHTML = `
        <div class="chart-grid">
            ${snapshot.days.map((day) => {
                const heightPercent = day.usageSeconds > 0
                    ? Math.max(6, Math.round((day.usageSeconds / maxUsageSeconds) * 100))
                    : 0;
                return `
                    <article class="chart-column${day.isToday ? " is-today" : ""}">
                        <span class="chart-column-value">${formatDuration(day.usageSeconds)}</span>
                        <div class="chart-track">
                            <div class="chart-bar" style="height:${heightPercent}%"></div>
                        </div>
                        <span class="chart-column-label">${formatWeekday(day.dayKey)}</span>
                    </article>
                `;
            }).join("")}
        </div>
    `;

    chartEmptyState.hidden = snapshot.hasData;
    dashboardMeta.textContent = formatSyncTimestamp(snapshot.updatedAt);
    weekTotal.textContent = formatDuration(snapshot.week.totalUsageSeconds);
    weekAverage.textContent = formatDuration(snapshot.week.averageDailyUsageSeconds);
    if (weekShortForm) {
        weekShortForm.textContent = String(snapshot.week.totalShortFormCount);
    }
    if (platformBreakdown) {
        platformBreakdown.innerHTML = DASHBOARD_PLATFORM_ORDER.map((platformId) => {
            const platformSnapshot = snapshot.platforms?.[platformId] || createDefaultSnapshot().platforms[platformId];
            return `
                <article class="platform-row">
                    <div class="platform-row-copy">
                        <strong class="platform-row-title">${platformSnapshot.platformDisplayName}</strong>
                        <span class="platform-row-meta">${formatShortFormCountLabel(
                            platformSnapshot.week.totalShortFormCount,
                            platformSnapshot.shortFormLabelSingular,
                            platformSnapshot.shortFormLabelPlural
                        )}</span>
                    </div>
                    <div class="platform-row-values">
                        <strong class="metric-value">${formatDuration(platformSnapshot.week.totalUsageSeconds)}</strong>
                    </div>
                </article>
            `;
        }).join("");
    }
}

function renderSettings() {
    if (document.activeElement !== hideYouTubeShortsInput) {
        hideYouTubeShortsInput.checked = appState.hideYouTubeShorts;
    }

    if (document.activeElement !== hideInstagramReelsInput) {
        hideInstagramReelsInput.checked = appState.hideInstagramReels;
    }

    if (document.activeElement !== profileNameInput) {
        profileNameInput.value = appState.profileName;
    }

    if (document.activeElement !== webhookInput) {
        webhookInput.value = appState.webhookURL;
    }

    if (!settingsDirty && settingsSyncStatus?.dataset.kind === "idle") {
        setSettingsStatus("idle", "");
    }
}

function renderAll() {
    renderTabs();
    renderHero();
    renderChart();
    renderSettings();
}

function setScreen(screenName) {
    appState.activeScreen = screenName;
    localStorage.setItem(ACTIVE_SCREEN_STORAGE_KEY, appState.activeScreen);
    renderTabs();
}

function queueSettingsSave() {
    settingsDirty = true;
    setSettingsStatus("pending", "Saving settings...");

    window.clearTimeout(saveSettingsTimeoutId);
    saveSettingsTimeoutId = window.setTimeout(() => {
        postMessageToNative({
            command: "saveAppSettings",
            hideYouTubeShorts: hideYouTubeShortsInput.checked,
            hideInstagramReels: hideInstagramReelsInput.checked,
            profileName: profileNameInput.value.trim(),
            webhookURL: webhookInput.value.trim()
        });
    }, 220);
}

function postMessageToNative(payload, options = {}) {
    const controller = window.webkit?.messageHandlers?.controller;
    if (!controller?.postMessage) {
        if (!options.silentFailure) {
            setSettingsStatus("error", "Native bridge unavailable in this context.");
        }
        return;
    }

    controller.postMessage(payload);
}

function requestLatestAppState() {
    postMessageToNative({
        command: "getAppState"
    }, {
        silentFailure: true
    });
}

tabButtons.forEach((button) => {
    button.addEventListener("click", () => {
        setScreen(button.dataset.screen || "dashboard");
    });
});

profileNameInput?.addEventListener("input", queueSettingsSave);
webhookInput?.addEventListener("input", queueSettingsSave);
hideYouTubeShortsInput?.addEventListener("input", queueSettingsSave);
hideInstagramReelsInput?.addEventListener("input", queueSettingsSave);

window.appLoadState = (payload) => {
    appState.profileName = typeof payload?.profileName === "string" ? payload.profileName : "";
    appState.webhookURL = typeof payload?.webhookURL === "string" ? payload.webhookURL : "";
    appState.hideYouTubeShorts = normalizeBoolean(payload?.hideYouTubeShorts, true);
    appState.hideInstagramReels = normalizeBoolean(payload?.hideInstagramReels, true);
    appState.dashboardSnapshot = normalizeDashboardSnapshot(payload?.dashboardSnapshot);
    settingsDirty = false;
    setSettingsStatus("idle", "");
    renderAll();
};

window.appSetStatus = (payload) => {
    const kind = payload?.kind || "idle";
    if (kind === "success" || kind === "idle") {
        setSettingsStatus("idle", "");
        return;
    }

    setSettingsStatus(kind, payload?.message || "");
};

renderAll();
requestLatestAppState();

window.addEventListener("pageshow", requestLatestAppState);
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        requestLatestAppState();
    }
});
