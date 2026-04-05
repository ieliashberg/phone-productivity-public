# Next Stage: Discord Webhook + Daily Usage / Violation Tracking

## Goal

Turn the current prototype into a working accountability loop.

By the end of this stage, the system should be able to:

- detect daily YouTube usage on Safari,
- detect daily Instagram usage on Safari,
- detect direct violation events such as watching Shorts,
- detect direct violation events such as watching Reels,
- warn the user loudly when a violation threshold is crossed,
- send a Discord webhook notification if the user continues anyway,
- and persist daily tracking across Safari closes/reopens.

---

## Scope

This stage includes four main capabilities:

1. **Discord webhook notification sending**
2. **Daily YouTube usage tracking**
3. **Direct violation tracking**
4. **Clear violation handling**

The architecture should stay simple, local-first, and testable.

---

## Notification Direction

Discord webhook delivery is the primary notification path for this stage.

Requirements:

- The iPhone app / extension should send a webhook payload to a configured Discord webhook URL.
- Avoid introducing a separate backend for this stage unless a platform constraint clearly forces it.
- Webhook delivery should be testable independently from the Safari extension logic.

---

## Simplified Tracking Model

For this stage, track only the minimum useful daily state:

- how much total YouTube time has been used today
- how many Shorts have been watched today
- the next trigger point for time-based violations
- the next trigger point for Shorts-based violations
- the currently active warning state
- whether a notification has already been sent for the current active warning

Do not introduce a database unless it becomes clearly necessary. Prefer simple persistent local extension/app storage.

When the same behavior is applied to multiple supported platforms, keep the threshold logic the same and make the labels platform-specific in the UI and notifications.
Example: YouTube should say `Short` / `Shorts`, while Instagram should say `Reel` / `Reels`.

---

## Violation Types

This stage has two primary violation types:

1. **Shorts-based violation**
2. **Time-based violation**

### Shorts-based violation

- The user is allowed **0 Shorts** before the first trigger.
- The first Shorts violation threshold is crossed when the user watches their **1st Short**.
- If the user chooses **Continue Anyway** on that first **Shorts-only** warning, no notification is sent and the user is then allowed **10 additional Shorts** before the next Shorts warning.
- After that, the Shorts violation retriggers only after **10 additional Shorts** each time the user continues anyway.
- Shorts trigger counts are therefore:

`1, 11, 21, 31, ...`

### Time-based violation

- The first time-based violation threshold is crossed when daily YouTube usage reaches **30 minutes**.
- After that, the time-based violation retriggers only after **15 additional minutes**.
- Time trigger points are therefore:

`30, 45, 60, 75, ... minutes`

---

## Violation Handling Model

A threshold crossing should **not** immediately send a message.

Threshold checks should run whenever relevant tracking state updates, not only once per session.

- Time-based thresholds should be evaluated whenever daily YouTube watch time is synchronized or incremented.
- Shorts-based thresholds should be evaluated whenever a newly detected Short is counted.
- If a threshold is newly crossed during that update, the warning/interstitial should be shown immediately.

The intended flow is:

1. The system processes a relevant tracking update.
2. The system detects that one or more violation thresholds were newly crossed.
3. The active warning is recorded locally.
4. The system shows a **loud warning/interstitial** immediately.
5. If the user stops, leaves, or backs out, **no message is sent**.
6. If the user continues anyway after the warning, that becomes the actionable violation event.
7. Exception: if the presented warning is the first **Shorts-only** warning, the system grants a one-time local pass, advances the next Shorts threshold, and does **not** send a notification.
8. Otherwise, the system sends a Discord webhook notification to the accountability destination.
9. The system advances the next threshold for each violation type included in that warning.
10. The active warning is cleared and tracking resumes.

This should be deterministic and easy to debug.

### Combined warning rule

- More than one warning reason may be active at the same time.
- If both Shorts and time-based reasons are active, the warning/interstitial should mention **all active warning reasons** in the UI message before the user chooses **Back Out** or **Continue Anyway**.
- The implementation may still persist a single combined active warning object, as long as that combined warning can represent every currently active warning reason.

### Detailed flow document

The full warning/violation flow, including the Mermaid diagram, lives in [violation-flow.md](./violation-flow.md).

---

## Daily Time Tracking

Time must be tracked on a **daily cumulative basis**, not only per session.

Example:

- user watches YouTube for 15 minutes
- closes Safari
- later reopens Safari on the same day
- watches another 15 minutes

This should count as **30 total minutes for that day** and should trigger the first time-based violation threshold.

Requirements:

- daily watch time must persist across:
  - Safari closes/reopens
  - extension reloads
  - normal app restarts
- the daily counter should reset at the start of a **new local day**
- the implementation should avoid double-counting

---

## Required Behavior

When a violation-relevant event occurs, the system should clearly separate these responsibilities:

### 1. Detection
Detect that the user:
- watched a Short,
- watched a Reel,
- accumulated more YouTube time,
- accumulated more Instagram time,
- crossed a Shorts trigger point,
- or crossed a time trigger point.

### 2. Warning
Show a loud warning/interstitial immediately when a trigger point is newly crossed.

### 3. Persistence
Persist the minimum local state needed to:
- track daily cumulative YouTube time,
- track daily Shorts count,
- know the next time trigger point,
- know the next Shorts trigger point,
- know whether a warning is active,
- know whether a notification has already been sent for the active warning,
- and survive Safari/session restarts.

### 4. Handling
If the user continues after the warning, treat that as the actionable violation event.

### 5. Notification
Trigger the Discord webhook flow exactly once for that active warning event, except for the first **Shorts-only** continue action, which stays local and only advances the next Shorts threshold.

---

## Minimum Local State

At minimum, persist:

- `dayKey`
- `dailyUsageSeconds`
- `dailyShortFormCount`
- `nextTimeTriggerSeconds`
- `nextShortFormTriggerCount`
- `activeWarning`
- `lastNotifiedWarningKey`

The daily state should reset when the local day changes.

### Suggested semantics

- `dayKey`: local calendar day identifier
- `dailyUsageSeconds`: cumulative supported-platform usage for the day
- `dailyShortFormCount`: cumulative short-form views for the day, using the platform-specific label in the UI
- `nextTimeTriggerSeconds`: next time threshold, starting at `1800`
- `nextShortFormTriggerCount`: next short-form threshold, starting at `1`
- `activeWarning`: currently active warning/interstitial state, if any. This may be a combined warning that contains more than one active warning reason.
- `lastNotifiedWarningKey`: helps prevent duplicate sends for the same warning continue action

---

## Engineering Priorities

- keep the architecture simple
- separate tracking, warning/interstitial, persistence, and notification logic
- maximize automated testing and fast feedback loops
- keep manual real-device testing minimal and isolated
- make the violation flow observable and easy to debug
- prefer deterministic behavior over clever behavior

---

## Testing Priorities

This stage should be built in a way that allows as much automated testing as possible.

Automate as much as practical for:

- daily cumulative time logic
- Shorts counting logic
- trigger-threshold logic
- retrigger logic
- state transitions
- persistence behavior
- Discord webhook request/notification plumbing
- deduplication behavior

Manual real-device testing should be reserved mainly for:

- Safari extension enablement / permissions
- real YouTube behavior on iPhone Safari
- final confirmation that the end-to-end flow works on device

---

## Desired Outcome

This stage is complete when:

- daily YouTube usage is tracked correctly across sessions,
- Shorts watched today are tracked correctly,
- the first Shorts threshold triggers at 1 Short,
- if the user continues anyway on the first **Shorts-only** warning, no notification is sent and the next Shorts threshold triggers after 10 additional Shorts,
- later Shorts continue actions send a notification and then advance the next Shorts threshold after 10 additional Shorts,
- later Shorts thresholds then continue every 10 additional Shorts,
- the first time threshold triggers at 30 minutes,
- later time thresholds trigger only after 15 additional minutes each time,
- the user is warned loudly,
- if more than one warning reason is active, the warning message mentions all active warning reasons,
- backing out after warning does not send a notification,
- continuing past the warning records the violation consistently,
- and a real Discord webhook message is successfully delivered.

---

## Out of Scope for This Stage

Unless needed for the basic flow, do not expand into:

- broad rule customization
- multiple primary notification providers
- public/App Store distribution concerns
- complex analytics dashboards
- large UI redesigns
- advanced anti-tamper mechanisms
- a full database-backed event history

The focus of this stage is a **working, testable, end-to-end accountability loop with simple daily tracking**.
